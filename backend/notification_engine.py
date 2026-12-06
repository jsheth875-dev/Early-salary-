from __future__ import annotations

import base64
import json
import os
import time
import uuid
from datetime import datetime, timedelta
from typing import Any, Callable, Dict, List, Optional
from urllib import request as urlrequest
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

import jwt
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field


NOTIFICATION_CATEGORIES = {
    "authentication",
    "profile",
    "early_salary",
    "insurance_management",
    "credit_score",
    "loans",
    "employee_wellness",
    "documents",
    "wallet",
    "payments",
    "offers",
    "system",
}

NOTIFICATION_PRIORITIES = {"low", "normal", "high", "critical"}
NOTIFICATION_STATUSES = {"draft", "scheduled", "sending", "sent", "failed", "deleted"}
LOG_STATUSES = {"pending", "sent", "read", "failed", "deleted"}


class NotificationTokenRequest(BaseModel):
    device_id: str
    device_name: str = ""
    device_type: str = "android"
    fcm_token: str = ""
    expo_push_token: str = ""
    app_version: str = ""


class NotificationCreateRequest(BaseModel):
    title: str
    body: str
    category: str
    image: str = ""
    icon: str = ""
    deep_link: str = ""
    priority: str = "normal"
    scheduled_time: str = ""
    target_type: str = "users"
    target_user_ids: List[str] = Field(default_factory=list)
    employer_id: str = ""
    employee_id: str = ""
    topic: str = ""
    data: Dict[str, Any] = Field(default_factory=dict)
    send_now: bool = True


class EmployerNotificationRequest(BaseModel):
    title: str
    body: str
    category: str = "system"
    deep_link: str = ""
    priority: str = "normal"
    employee_ids: List[str] = Field(default_factory=list)  # empty = all of this employer's employees


class NotificationDuplicateRequest(BaseModel):
    scheduled_time: str = ""
    send_now: bool = False


class NotificationRepository:
    def __init__(self, supabase: Any, logger: Any, now_iso: Callable[[], str]):
        self.supabase = supabase
        self.logger = logger
        self.now_iso = now_iso
        self.tokens: Dict[str, Dict[str, Any]] = {}
        self.notifications: Dict[str, Dict[str, Any]] = {}
        self.logs: Dict[str, Dict[str, Any]] = {}

    def _insert(self, table: str, row: Dict[str, Any], memory: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
        try:
            res = self.supabase.table(table).insert(row).execute()
            return (res.data or [row])[0]
        except Exception as exc:
            self.logger.warning("Notification insert fallback for %s: %s", table, exc)
            memory[row["id"]] = row
            return row

    def _upsert(self, table: str, row: Dict[str, Any], memory: Dict[str, Dict[str, Any]], on_conflict: str = "") -> Dict[str, Any]:
        try:
            query = self.supabase.table(table).upsert(row)
            if on_conflict:
                query = self.supabase.table(table).upsert(row, on_conflict=on_conflict)
            res = query.execute()
            return (res.data or [row])[0]
        except Exception as exc:
            self.logger.warning("Notification upsert fallback for %s: %s", table, exc)
            memory[row["id"]] = row
            return row

    def _select_all(self, table: str, memory: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
        try:
            return self.supabase.table(table).select("*").execute().data or []
        except Exception as exc:
            self.logger.warning("Notification read fallback for %s: %s", table, exc)
            return list(memory.values())

    def _update(self, table: str, row_id: str, updates: Dict[str, Any], memory: Dict[str, Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        try:
            res = self.supabase.table(table).update(updates).eq("id", row_id).execute()
            if res.data:
                return res.data[0]
        except Exception as exc:
            self.logger.warning("Notification update fallback for %s: %s", table, exc)
        if row_id in memory:
            memory[row_id].update(updates)
            return memory[row_id]
        return None

    def save_token(self, user_id: str, payload: NotificationTokenRequest) -> Dict[str, Any]:
        token_value = payload.fcm_token or payload.expo_push_token
        if not token_value:
            raise HTTPException(status_code=400, detail="FCM token is required")
        row = {
            "id": f"{user_id}:{payload.device_id}",
            "user_id": user_id,
            "device_id": payload.device_id,
            "device_name": payload.device_name[:120],
            "device_type": payload.device_type[:40],
            "fcm_token": token_value,
            "app_version": payload.app_version[:40],
            "last_seen": self.now_iso(),
            "created_at": self.now_iso(),
            "updated_at": self.now_iso(),
        }
        existing = next((t for t in self.tokens.values() if t.get("user_id") == user_id and t.get("device_id") == payload.device_id), None)
        if existing:
            row["created_at"] = existing.get("created_at", row["created_at"])
        return self._upsert("notification_tokens", row, self.tokens, "user_id,device_id")

    def delete_token(self, user_id: str, device_id: str) -> None:
        try:
            self.supabase.table("notification_tokens").delete().eq("user_id", user_id).eq("device_id", device_id).execute()
        except Exception as exc:
            self.logger.warning("Notification token delete fallback: %s", exc)
        for token_id, row in list(self.tokens.items()):
            if row.get("user_id") == user_id and row.get("device_id") == device_id:
                self.tokens.pop(token_id, None)

    def get_tokens_for_users(self, user_ids: List[str]) -> List[Dict[str, Any]]:
        if not user_ids:
            return []
        try:
            return self.supabase.table("notification_tokens").select("*").in_("user_id", user_ids).execute().data or []
        except Exception as exc:
            self.logger.warning("Notification token read fallback: %s", exc)
            return [row for row in self.tokens.values() if row.get("user_id") in set(user_ids)]

    def create_notification(self, row: Dict[str, Any]) -> Dict[str, Any]:
        return self._insert("notifications", row, self.notifications)

    def update_notification(self, notification_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        return self._update("notifications", notification_id, updates, self.notifications)

    def find_notification(self, notification_id: str) -> Optional[Dict[str, Any]]:
        try:
            rows = self.supabase.table("notifications").select("*").eq("id", notification_id).limit(1).execute().data or []
            return rows[0] if rows else None
        except Exception as exc:
            self.logger.warning("Notification detail fallback: %s", exc)
            return self.notifications.get(notification_id)

    def list_notifications(self) -> List[Dict[str, Any]]:
        rows = self._select_all("notifications", self.notifications)
        return sorted(rows, key=lambda row: row.get("created_at", ""), reverse=True)

    def create_log(self, row: Dict[str, Any]) -> Dict[str, Any]:
        return self._insert("notification_logs", row, self.logs)

    def update_log(self, log_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        return self._update("notification_logs", log_id, updates, self.logs)

    def find_log(self, log_id: str) -> Optional[Dict[str, Any]]:
        try:
            rows = self.supabase.table("notification_logs").select("*").eq("id", log_id).limit(1).execute().data or []
            return rows[0] if rows else None
        except Exception as exc:
            self.logger.warning("Notification log detail fallback: %s", exc)
            return self.logs.get(log_id)

    def list_logs_for_user(self, user_id: str) -> List[Dict[str, Any]]:
        try:
            rows = self.supabase.table("notification_logs").select("*").eq("user_id", user_id).neq("status", "deleted").execute().data or []
        except Exception as exc:
            self.logger.warning("Notification log read fallback: %s", exc)
            rows = [row for row in self.logs.values() if row.get("user_id") == user_id and row.get("status") != "deleted"]
        return sorted(rows, key=lambda row: row.get("sent_at") or row.get("created_at", ""), reverse=True)

    def mark_all_read(self, user_id: str) -> int:
        now = self.now_iso()
        try:
            res = self.supabase.table("notification_logs").update({"status": "read", "opened_at": now}).eq("user_id", user_id).in_("status", ["pending", "sent"]).execute()
            return len(res.data or [])
        except Exception as exc:
            self.logger.warning("Notification mark-all fallback: %s", exc)
            count = 0
            for row in self.logs.values():
                if row.get("user_id") == user_id and row.get("status") in {"pending", "sent"}:
                    row.update({"status": "read", "opened_at": now})
                    count += 1
            return count

    def dedupe_exists(self, key: str) -> bool:
        if not key:
            return False
        try:
            rows = self.supabase.table("notifications").select("id").eq("dedupe_key", key).limit(1).execute().data or []
            return bool(rows)
        except Exception:
            return any(row.get("dedupe_key") == key for row in self.notifications.values())


class FCMService:
    def __init__(self, logger: Any):
        self.logger = logger
        self._cached_token = ""
        self._cached_until = 0

    def _service_account(self) -> Optional[Dict[str, Any]]:
        raw_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON", "")
        raw_b64 = os.environ.get("FIREBASE_SERVICE_ACCOUNT_BASE64", "")
        if raw_b64 and not raw_json:
            raw_json = base64.b64decode(raw_b64).decode("utf-8")
        if not raw_json:
            return None
        try:
            return json.loads(raw_json)
        except Exception:
            self.logger.error("Invalid Firebase service account JSON")
            return None

    def _post_json(self, url: str, payload: Dict[str, Any], headers: Dict[str, str]) -> Dict[str, Any]:
        data = json.dumps(payload).encode("utf-8")
        req = urlrequest.Request(url, data=data, headers={"Content-Type": "application/json", **headers}, method="POST")
        try:
            with urlrequest.urlopen(req, timeout=15) as response:
                body = response.read().decode("utf-8")
                return json.loads(body or "{}")
        except HTTPError as exc:
            error_body = exc.read().decode("utf-8", errors="ignore")
            return {"error": error_body or str(exc), "http_status": exc.code}
        except URLError as exc:
            return {"error": str(exc)}

    def _post_form(self, url: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        data = urlencode(payload).encode("utf-8")
        req = urlrequest.Request(url, data=data, headers={"Content-Type": "application/x-www-form-urlencoded"}, method="POST")
        try:
            with urlrequest.urlopen(req, timeout=15) as response:
                body = response.read().decode("utf-8")
                return json.loads(body or "{}")
        except HTTPError as exc:
            error_body = exc.read().decode("utf-8", errors="ignore")
            return {"error": error_body or str(exc), "http_status": exc.code}
        except URLError as exc:
            return {"error": str(exc)}

    def access_token(self) -> str:
        if self._cached_token and time.time() < self._cached_until:
            return self._cached_token
        account = self._service_account()
        if not account:
            return ""
        issued_at = int(time.time())
        assertion = {
            "iss": account["client_email"],
            "scope": "https://www.googleapis.com/auth/firebase.messaging",
            "aud": "https://oauth2.googleapis.com/token",
            "iat": issued_at,
            "exp": issued_at + 3500,
        }
        signed = jwt.encode(assertion, account["private_key"], algorithm="RS256")
        token_response = self._post_form(
            "https://oauth2.googleapis.com/token",
            {"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": signed},
        )
        self._cached_token = token_response.get("access_token", "")
        self._cached_until = time.time() + int(token_response.get("expires_in", 3300) or 3300) - 60
        return self._cached_token

    def send(self, token: str, notification: Dict[str, Any], data: Dict[str, Any]) -> Dict[str, Any]:
        project_id = os.environ.get("FIREBASE_PROJECT_ID", "")
        access_token = self.access_token()
        if not project_id or not access_token:
            return {"status": "skipped", "error": "FCM credentials are not configured"}
        message = {
            "message": {
                "token": token,
                "notification": {
                    "title": notification.get("title", ""),
                    "body": notification.get("body", ""),
                    **({"image": notification.get("image")} if notification.get("image") else {}),
                },
                "data": {key: str(value) for key, value in data.items() if value is not None},
                "android": {
                    "priority": "HIGH" if notification.get("priority") in {"high", "critical"} else "NORMAL",
                    "notification": {
                        "channel_id": "advance_money_default",
                        "click_action": "FLUTTER_NOTIFICATION_CLICK",
                    },
                },
                "apns": {"payload": {"aps": {"sound": "default"}}},
            }
        }
        return self._post_json(
            f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send",
            message,
            {"Authorization": f"Bearer {access_token}"},
        )


def dispatch_notification_to_users(
    supabase: Any,
    logger: Any,
    now_iso: Callable[[], str],
    notification: Dict[str, Any],
    recipients: List[Dict[str, Any]],
) -> Dict[str, Any]:
    repo = NotificationRepository(supabase, logger, now_iso)
    fcm = FCMService(logger)
    tokens_by_user: Dict[str, List[Dict[str, Any]]] = {}
    for token_row in repo.get_tokens_for_users([row["id"] for row in recipients if row.get("id")]):
        tokens_by_user.setdefault(token_row.get("user_id", ""), []).append(token_row)
    sent = 0
    failed = 0
    for recipient in recipients:
        log = repo.create_log({
            "id": str(uuid.uuid4()),
            "notification_id": notification["id"],
            "user_id": recipient["id"],
            "status": "pending",
            "provider_response": {},
            "error": "",
            "sent_at": "",
            "opened_at": "",
            "clicked_at": "",
            "created_at": now_iso(),
        })
        user_tokens = tokens_by_user.get(recipient["id"], [])
        if not user_tokens:
            repo.update_log(log["id"], {"status": "sent", "sent_at": now_iso(), "provider_response": {"in_app_only": True}})
            sent += 1
            continue
        responses = []
        log_failed = False
        for token_row in user_tokens:
            response = fcm.send(
                token_row.get("fcm_token", ""),
                notification,
                {
                    "notification_id": notification["id"],
                    "log_id": log["id"],
                    "category": notification.get("category", ""),
                    "deep_link": notification.get("deep_link", ""),
                    **(notification.get("data") or {}),
                },
            )
            responses.append(response)
            if response.get("error") and response.get("status") != "skipped":
                log_failed = True
        repo.update_log(log["id"], {
            "status": "failed" if log_failed else "sent",
            "provider_response": {"responses": responses},
            "error": "FCM provider error" if log_failed else "",
            "sent_at": now_iso(),
        })
        failed += 1 if log_failed else 0
        sent += 0 if log_failed else 1
    repo.update_notification(notification["id"], {"status": "failed" if failed and not sent else "sent", "updated_at": now_iso()})
    return {"sent": sent, "failed": failed, "total": len(recipients)}


def send_employee_notification(
    supabase: Any,
    logger: Any,
    now_iso: Callable[[], str],
    employee_id: str,
    *,
    title: str,
    body: str,
    category: str,
    deep_link: str = "/notifications",
    priority: str = "normal",
    icon: str = "bell-outline",
    data: Optional[Dict[str, Any]] = None,
    dedupe_key: str = "",
    created_by: str = "system",
) -> Dict[str, Any]:
    if not employee_id or category not in NOTIFICATION_CATEGORIES:
        return {"sent": 0, "failed": 0, "total": 0, "skipped": True}
    repo = NotificationRepository(supabase, logger, now_iso)
    if dedupe_key and repo.dedupe_exists(dedupe_key):
        return {"sent": 0, "failed": 0, "total": 0, "duplicate": True}
    try:
        recipients = supabase.table("users").select("id,email,name,role,employee_id").eq("employee_id", employee_id).execute().data or []
    except Exception as exc:
        logger.warning("Unable to resolve employee notification recipient: %s", exc)
        recipients = []
    if not recipients:
        return {"sent": 0, "failed": 0, "total": 0, "skipped": True}
    notification = repo.create_notification({
        "id": str(uuid.uuid4()),
        "title": title[:180],
        "body": body[:1200],
        "category": category,
        "image": "",
        "icon": icon,
        "deep_link": deep_link,
        "priority": priority,
        "status": "draft",
        "scheduled_time": "",
        "created_by": created_by,
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "target_type": "employee",
        "target_user_ids": [],
        "target_employer_id": "",
        "target_employee_id": employee_id,
        "topic": "",
        "data": data or {},
        "dedupe_key": dedupe_key,
    })
    return dispatch_notification_to_users(supabase, logger, now_iso, notification, recipients)


def run_due_notification_jobs(supabase: Any, logger: Any, now_iso: Callable[[], str], created_by: str = "scheduler") -> Dict[str, Any]:
    repo = NotificationRepository(supabase, logger, now_iso)
    today = datetime.utcnow().date()
    generated = 0
    try:
        policies = supabase.table("insurance_policies").select("*").execute().data or []
    except Exception as exc:
        logger.warning("Insurance scheduler read failed: %s", exc)
        policies = []
    labels = {
        30: "Premium due in 30 days",
        15: "Premium due in 15 days",
        7: "Premium due in 7 days",
        1: "Premium due tomorrow",
        0: "Premium due today",
        -1: "Premium overdue",
    }
    for policy in policies:
        due_raw = policy.get("renewal_date") or policy.get("expiry_date") or ""
        if not due_raw:
            continue
        try:
            due_date = datetime.fromisoformat(str(due_raw)[:10]).date()
        except Exception:
            continue
        days = (due_date - today).days
        title = labels.get(days)
        if not title:
            continue
        dedupe_key = f"insurance:{policy.get('id')}:{title}:{today.isoformat()}"
        result = send_employee_notification(
            supabase,
            logger,
            now_iso,
            policy.get("employee_id", ""),
            title=title,
            body=f"{policy.get('provider_name') or 'Policy'} renewal/premium reminder for {policy.get('policy_number') or 'your saved policy'}.",
            category="insurance_management",
            deep_link=f"/my-insurance?policy_id={policy.get('id')}",
            priority="high" if days <= 1 else "normal",
            icon="shield-checkmark",
            data={"policy_id": policy.get("id"), "dedupe_key": dedupe_key},
            dedupe_key=dedupe_key,
            created_by=created_by,
        )
        generated += 0 if result.get("duplicate") or result.get("skipped") else 1
    cutoff = datetime.utcnow()
    for notification in repo.list_notifications():
        if notification.get("status") != "scheduled" or not notification.get("scheduled_time"):
            continue
        try:
            scheduled_at = datetime.fromisoformat(str(notification["scheduled_time"]).replace("Z", "+00:00")).replace(tzinfo=None)
        except Exception:
            continue
        if scheduled_at > cutoff:
            continue
        payload = NotificationCreateRequest(
            title=notification["title"],
            body=notification["body"],
            category=notification["category"],
            target_type=notification.get("target_type", "users"),
            target_user_ids=notification.get("target_user_ids") or [],
            employer_id=notification.get("target_employer_id", ""),
            employee_id=notification.get("target_employee_id", ""),
            send_now=True,
        )
        try:
            if payload.target_type == "employee":
                recipients = supabase.table("users").select("*").eq("employee_id", payload.employee_id).execute().data or []
            elif payload.target_type == "corporate":
                employees = supabase.table("users").select("*").eq("employer_id", payload.employer_id).execute().data or []
                employer = supabase.table("users").select("*").eq("id", payload.employer_id).execute().data or []
                recipients = employees + employer
            elif payload.target_type == "all":
                recipients = supabase.table("users").select("*").execute().data or []
            else:
                recipients = supabase.table("users").select("*").in_("id", payload.target_user_ids).execute().data or []
        except Exception as exc:
            logger.warning("Scheduled notification recipient read failed: %s", exc)
            recipients = []
        dispatch_notification_to_users(supabase, logger, now_iso, notification, recipients)
        generated += 1
    return {"generated": generated}


def build_notification_router(
    supabase: Any,
    require_user: Callable[..., Dict[str, Any]],
    require_admin: Callable[..., Dict[str, Any]],
    now_iso: Callable[[], str],
    logger: Any,
) -> APIRouter:
    router = APIRouter()
    repo = NotificationRepository(supabase, logger, now_iso)
    fcm = FCMService(logger)
    rate_limits: Dict[str, List[float]] = {}

    def check_rate(user_id: str, action: str, max_calls: int, window_seconds: int = 60) -> None:
        key = f"{user_id}:{action}"
        cutoff = time.time() - window_seconds
        hits = [item for item in rate_limits.get(key, []) if item > cutoff]
        if len(hits) >= max_calls:
            raise HTTPException(status_code=429, detail="Too many notification requests")
        hits.append(time.time())
        rate_limits[key] = hits

    def validate_notification_request(payload: NotificationCreateRequest) -> None:
        if not payload.title.strip() or not payload.body.strip():
            raise HTTPException(status_code=400, detail="Title and body are required")
        if payload.category not in NOTIFICATION_CATEGORIES:
            raise HTTPException(status_code=400, detail="Invalid notification category")
        if payload.priority not in NOTIFICATION_PRIORITIES:
            raise HTTPException(status_code=400, detail="Invalid notification priority")
        if payload.target_type not in {"all", "users", "corporate", "employee", "topic", "employees", "employers"}:
            raise HTTPException(status_code=400, detail="Invalid notification target")

    def user_rows_for_target(payload: NotificationCreateRequest) -> List[Dict[str, Any]]:
        query = supabase.table("users").select("id,email,name,role,employee_id,employer_id,company_name,department,designation")
        try:
            if payload.target_type == "all":
                rows = query.execute().data or []
            elif payload.target_type == "employees":
                rows = supabase.table("users").select("*").eq("role", "employee").execute().data or []
            elif payload.target_type == "employers":
                rows = supabase.table("users").select("*").eq("role", "employer").execute().data or []
            elif payload.target_type == "users":
                if not payload.target_user_ids:
                    raise HTTPException(status_code=400, detail="Select at least one user")
                rows = supabase.table("users").select("*").in_("id", payload.target_user_ids).execute().data or []
            elif payload.target_type == "corporate":
                if not payload.employer_id:
                    raise HTTPException(status_code=400, detail="Employer is required")
                employees = supabase.table("users").select("*").eq("employer_id", payload.employer_id).execute().data or []
                employer = supabase.table("users").select("*").eq("id", payload.employer_id).execute().data or []
                rows = employees + employer
            elif payload.target_type == "employee":
                if not payload.employee_id:
                    raise HTTPException(status_code=400, detail="Employee is required")
                rows = supabase.table("users").select("*").eq("employee_id", payload.employee_id).execute().data or []
            else:
                rows = []
        except HTTPException:
            raise
        except Exception as exc:
            logger.warning("Unable to resolve notification recipients: %s", exc)
            rows = []
        unique: Dict[str, Dict[str, Any]] = {}
        for row in rows:
            if row.get("id"):
                unique[row["id"]] = row
        return list(unique.values())

    def create_logs(notification: Dict[str, Any], recipients: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        logs = []
        for recipient in recipients:
            log = {
                "id": str(uuid.uuid4()),
                "notification_id": notification["id"],
                "user_id": recipient["id"],
                "status": "pending",
                "provider_response": {},
                "error": "",
                "sent_at": "",
                "opened_at": "",
                "clicked_at": "",
                "created_at": now_iso(),
            }
            logs.append(repo.create_log(log))
        return logs

    def dispatch(notification: Dict[str, Any], recipients: List[Dict[str, Any]]) -> Dict[str, Any]:
        repo.update_notification(notification["id"], {"status": "sending", "updated_at": now_iso()})
        logs = create_logs(notification, recipients)
        tokens_by_user: Dict[str, List[Dict[str, Any]]] = {}
        for token_row in repo.get_tokens_for_users([row["id"] for row in recipients]):
            tokens_by_user.setdefault(token_row.get("user_id", ""), []).append(token_row)
        sent = 0
        failed = 0
        for log in logs:
            user_tokens = tokens_by_user.get(log["user_id"], [])
            if not user_tokens:
                repo.update_log(log["id"], {"status": "sent", "sent_at": now_iso(), "provider_response": {"in_app_only": True}})
                sent += 1
                continue
            responses = []
            log_failed = False
            for token_row in user_tokens:
                response = fcm.send(
                    token_row.get("fcm_token", ""),
                    notification,
                    {
                        "notification_id": notification["id"],
                        "log_id": log["id"],
                        "category": notification.get("category", ""),
                        "deep_link": notification.get("deep_link", ""),
                        **(notification.get("data") or {}),
                    },
                )
                responses.append(response)
                if response.get("error") and response.get("status") != "skipped":
                    log_failed = True
            repo.update_log(log["id"], {
                "status": "failed" if log_failed else "sent",
                "provider_response": {"responses": responses},
                "error": "FCM provider error" if log_failed else "",
                "sent_at": now_iso(),
            })
            if log_failed:
                failed += 1
            else:
                sent += 1
        final_status = "failed" if failed and not sent else "sent"
        repo.update_notification(notification["id"], {"status": final_status, "updated_at": now_iso()})
        return {"sent": sent, "failed": failed, "total": len(logs)}

    def notification_with_details(log: Dict[str, Any]) -> Dict[str, Any]:
        notification = repo.find_notification(log.get("notification_id", "")) or {}
        return {**notification, "log_id": log["id"], "log_status": log.get("status", ""), "opened_at": log.get("opened_at", ""), "clicked_at": log.get("clicked_at", ""), "sent_at": log.get("sent_at", "")}

    @router.post("/notifications/register-token")
    def register_notification_token(payload: NotificationTokenRequest, user: Dict[str, Any] = Depends(require_user)):
        check_rate(user["sub"], "register-token", 20)
        row = repo.save_token(user["sub"], payload)
        return {"success": True, "token": {key: row.get(key) for key in ["id", "device_id", "device_type", "last_seen"]}}

    @router.delete("/notifications/token/{device_id}")
    def delete_notification_token(device_id: str, user: Dict[str, Any] = Depends(require_user)):
        repo.delete_token(user["sub"], device_id)
        return {"success": True}

    @router.get("/notifications")
    def list_user_notifications(
        category: str = "",
        search: str = "",
        page: int = Query(1, ge=1),
        page_size: int = Query(20, ge=1, le=100),
        user: Dict[str, Any] = Depends(require_user),
    ):
        logs = repo.list_logs_for_user(user["sub"])
        items = [notification_with_details(log) for log in logs]
        if category:
            items = [item for item in items if item.get("category") == category]
        if search:
            needle = search.lower()
            items = [item for item in items if needle in (item.get("title", "") + " " + item.get("body", "")).lower()]
        start = (page - 1) * page_size
        return {"success": True, "notifications": items[start:start + page_size], "page": page, "page_size": page_size, "total": len(items)}

    @router.get("/notifications/unread-count")
    def get_unread_count(user: Dict[str, Any] = Depends(require_user)):
        logs = repo.list_logs_for_user(user["sub"])
        return {"success": True, "unread_count": len([row for row in logs if row.get("status") in {"pending", "sent"}])}

    @router.patch("/notifications/{log_id}/read")
    def mark_notification_read(log_id: str, user: Dict[str, Any] = Depends(require_user)):
        log = repo.find_log(log_id)
        if not log:
            raise HTTPException(status_code=404, detail="Notification not found")
        if log.get("user_id") != user["sub"] and user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Access denied")
        updated = repo.update_log(log_id, {"status": "read", "opened_at": now_iso()})
        return {"success": True, "notification": updated}

    @router.patch("/notifications/{log_id}/clicked")
    def mark_notification_clicked(log_id: str, user: Dict[str, Any] = Depends(require_user)):
        log = repo.find_log(log_id)
        if not log:
            raise HTTPException(status_code=404, detail="Notification not found")
        if log.get("user_id") != user["sub"] and user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Access denied")
        updated = repo.update_log(log_id, {"status": "read", "opened_at": log.get("opened_at") or now_iso(), "clicked_at": now_iso()})
        return {"success": True, "notification": updated}

    @router.post("/notifications/mark-all-read")
    def mark_all_notifications_read(user: Dict[str, Any] = Depends(require_user)):
        return {"success": True, "updated": repo.mark_all_read(user["sub"])}

    @router.delete("/notifications/{log_id}")
    def delete_user_notification(log_id: str, user: Dict[str, Any] = Depends(require_user)):
        log = repo.find_log(log_id)
        if not log:
            raise HTTPException(status_code=404, detail="Notification not found")
        if log.get("user_id") != user["sub"] and user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Access denied")
        repo.update_log(log_id, {"status": "deleted"})
        return {"success": True}

    @router.post("/admin/notifications")
    def create_admin_notification(payload: NotificationCreateRequest, user: Dict[str, Any] = Depends(require_admin)):
        check_rate(user["sub"], "admin-create", 60)
        validate_notification_request(payload)
        status = "scheduled" if payload.scheduled_time and not payload.send_now else "draft"
        notification = {
            "id": str(uuid.uuid4()),
            "title": payload.title.strip()[:180],
            "body": payload.body.strip()[:1200],
            "category": payload.category,
            "image": payload.image,
            "icon": payload.icon,
            "deep_link": payload.deep_link,
            "priority": payload.priority,
            "status": status,
            "scheduled_time": payload.scheduled_time,
            "created_by": user["sub"],
            "created_at": now_iso(),
            "updated_at": now_iso(),
            "target_type": payload.target_type,
            "target_user_ids": payload.target_user_ids,
            "target_employer_id": payload.employer_id,
            "target_employee_id": payload.employee_id,
            "topic": payload.topic,
            "data": payload.data,
            "dedupe_key": payload.data.get("dedupe_key", ""),
        }
        saved = repo.create_notification(notification)
        recipients = user_rows_for_target(payload)
        result = dispatch(saved, recipients) if payload.send_now and payload.target_type != "topic" else {"sent": 0, "failed": 0, "total": 0}
        return {"success": True, "notification": repo.find_notification(saved["id"]) or saved, "delivery": result}

    # ---- employer: send only to the employer's own employees ----
    def employer_only(user: Dict[str, Any]) -> str:
        if user.get("role") != "employer" or not user.get("sub"):
            raise HTTPException(status_code=403, detail="Employer access required")
        return str(user["sub"])

    @router.post("/employer/notifications")
    def create_employer_notification(payload: EmployerNotificationRequest, user: Dict[str, Any] = Depends(require_user)):
        employer_id = employer_only(user)
        check_rate(employer_id, "employer-create", 10)
        if not payload.title.strip() or not payload.body.strip():
            raise HTTPException(status_code=400, detail="Title and message are required")
        category = payload.category if payload.category in NOTIFICATION_CATEGORIES else "system"
        priority = payload.priority if payload.priority in NOTIFICATION_PRIORITIES else "normal"
        try:
            staff = supabase.table("users").select("*").eq("employer_id", employer_id).eq("role", "employee").execute().data or []
        except Exception as exc:
            logger.warning("Employer notification recipients failed: %s", exc)
            raise HTTPException(status_code=503, detail="Your employees could not be loaded right now. Please try again.")
        if payload.employee_ids:
            wanted = {str(x) for x in payload.employee_ids}
            staff = [r for r in staff if str(r.get("id")) in wanted or str(r.get("employee_id")) in wanted]
        if not staff:
            raise HTTPException(status_code=400, detail="No employees of your company to send to.")
        notification = {
            "id": str(uuid.uuid4()), "title": payload.title.strip()[:180], "body": payload.body.strip()[:1200],
            "category": category, "image": "", "icon": "", "deep_link": payload.deep_link if str(payload.deep_link or "").startswith("/") else "",
            "priority": priority, "status": "draft", "scheduled_time": "", "created_by": employer_id, "created_at": now_iso(), "updated_at": now_iso(),
            "target_type": "corporate", "target_user_ids": [str(r.get("id")) for r in staff], "target_employer_id": employer_id,
            "target_employee_id": "", "topic": "", "data": {"sender": "employer", "employer_id": employer_id}, "dedupe_key": "",
        }
        saved = repo.create_notification(notification)
        unique = {str(r["id"]): r for r in staff if r.get("id")}
        result = dispatch(saved, list(unique.values()))
        return {"success": True, "notification": repo.find_notification(saved["id"]) or saved, "delivery": result}

    @router.get("/employer/notifications")
    def list_employer_notifications(user: Dict[str, Any] = Depends(require_user)):
        employer_id = employer_only(user)
        rows = [n for n in repo.list_notifications() if n.get("created_by") == employer_id]
        return {"success": True, "notifications": rows}

    @router.get("/admin/notifications")
    def list_admin_notifications(user: Dict[str, Any] = Depends(require_admin)):
        return {"success": True, "notifications": repo.list_notifications()}

    @router.get("/admin/notifications/{notification_id}/reports")
    def get_notification_report(notification_id: str, user: Dict[str, Any] = Depends(require_admin)):
        notification = repo.find_notification(notification_id)
        if not notification:
            raise HTTPException(status_code=404, detail="Notification not found")
        logs = [row for row in repo._select_all("notification_logs", repo.logs) if row.get("notification_id") == notification_id]
        summary = {
            "total": len(logs),
            "sent": len([row for row in logs if row.get("status") in {"sent", "read"}]),
            "read": len([row for row in logs if row.get("opened_at")]),
            "clicked": len([row for row in logs if row.get("clicked_at")]),
            "failed": len([row for row in logs if row.get("status") == "failed"]),
        }
        return {"success": True, "notification": notification, "summary": summary, "logs": logs}

    @router.post("/admin/notifications/{notification_id}/send")
    def send_admin_notification(notification_id: str, user: Dict[str, Any] = Depends(require_admin)):
        notification = repo.find_notification(notification_id)
        if not notification:
            raise HTTPException(status_code=404, detail="Notification not found")
        payload = NotificationCreateRequest(
            title=notification["title"],
            body=notification["body"],
            category=notification["category"],
            image=notification.get("image", ""),
            icon=notification.get("icon", ""),
            deep_link=notification.get("deep_link", ""),
            priority=notification.get("priority", "normal"),
            target_type=notification.get("target_type", "users"),
            target_user_ids=notification.get("target_user_ids") or [],
            employer_id=notification.get("target_employer_id", ""),
            employee_id=notification.get("target_employee_id", ""),
            topic=notification.get("topic", ""),
            data=notification.get("data") or {},
            send_now=True,
        )
        recipients = user_rows_for_target(payload)
        return {"success": True, "delivery": dispatch(notification, recipients)}

    @router.post("/admin/notifications/{notification_id}/duplicate")
    def duplicate_admin_notification(notification_id: str, payload: NotificationDuplicateRequest, user: Dict[str, Any] = Depends(require_admin)):
        existing = repo.find_notification(notification_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Notification not found")
        clone = {**existing, "id": str(uuid.uuid4()), "status": "scheduled" if payload.scheduled_time and not payload.send_now else "draft", "scheduled_time": payload.scheduled_time, "created_by": user["sub"], "created_at": now_iso(), "updated_at": now_iso(), "dedupe_key": ""}
        saved = repo.create_notification(clone)
        return {"success": True, "notification": saved}

    @router.delete("/admin/notifications/{notification_id}")
    def delete_admin_notification(notification_id: str, user: Dict[str, Any] = Depends(require_admin)):
        if not repo.find_notification(notification_id):
            raise HTTPException(status_code=404, detail="Notification not found")
        repo.update_notification(notification_id, {"status": "deleted", "updated_at": now_iso()})
        return {"success": True}

    @router.post("/admin/notifications/run-scheduler")
    def run_notification_scheduler(user: Dict[str, Any] = Depends(require_admin)):
        return {"success": True, **run_due_notification_jobs(supabase, logger, now_iso, created_by=user["sub"])}

    @router.api_route("/notifications/run-scheduler", methods=["GET", "POST"])
    def run_cron_notification_scheduler(authorization: str = Header(default="")):
        cron_secret = os.environ.get("CRON_SECRET", "")
        if not cron_secret or authorization != f"Bearer {cron_secret}":
            raise HTTPException(status_code=401, detail="Scheduler authorization required")
        return {"success": True, **run_due_notification_jobs(supabase, logger, now_iso)}

    return router
