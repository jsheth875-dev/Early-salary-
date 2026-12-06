from datetime import datetime
import sys
from pathlib import Path
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from notification_engine import build_notification_router


class Result:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, rows: List[Dict[str, Any]]):
        self.rows = rows
        self.filters = []
        self.update_values = None
        self.limit_value = None

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, key, value):
        self.filters.append(("eq", key, value))
        return self

    def neq(self, key, value):
        self.filters.append(("neq", key, value))
        return self

    def in_(self, key, values):
        self.filters.append(("in", key, set(values)))
        return self

    def limit(self, value):
        self.limit_value = value
        return self

    def update(self, values):
        self.update_values = values
        return self

    def execute(self):
        rows = self.rows
        for op, key, value in self.filters:
            if op == "eq":
                rows = [row for row in rows if row.get(key) == value]
            elif op == "neq":
                rows = [row for row in rows if row.get(key) != value]
            elif op == "in":
                rows = [row for row in rows if row.get(key) in value]
        if self.update_values is not None:
            for row in rows:
                row.update(self.update_values)
        if self.limit_value:
            rows = rows[: self.limit_value]
        return Result(rows)


class FakeTable:
    def __init__(self, rows: List[Dict[str, Any]]):
        self.rows = rows

    def select(self, *_args, **_kwargs):
        return FakeQuery(self.rows)

    def update(self, values):
        return FakeQuery(self.rows).update(values)


class FakeSupabase:
    def __init__(self):
        self.tables = {
            "notification_logs": [
                {
                    "id": "log_user_b",
                    "notification_id": "notice_1",
                    "user_id": "user_b",
                    "status": "sent",
                    "sent_at": datetime.utcnow().isoformat(),
                }
            ],
            "notifications": [
                {
                    "id": "notice_1",
                    "title": "Private notice",
                    "body": "Only user B can update this log",
                    "category": "system",
                    "status": "sent",
                }
            ],
            "notification_tokens": [],
        }

    def table(self, table_name):
        return FakeTable(self.tables.setdefault(table_name, []))


def build_client():
    from fastapi import FastAPI

    def require_user(x_user_id: str = Header(default=""), x_role: str = Header(default="employee")):
        if not x_user_id:
            raise HTTPException(status_code=401, detail="Authentication required")
        return {"sub": x_user_id, "role": x_role, "employee_id": f"emp_{x_user_id}"}

    def require_admin(user: Dict[str, Any] = Depends(require_user)):
        if user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Admin access required")
        return user

    app = FastAPI()
    api = APIRouter(prefix="/api")
    api.include_router(build_notification_router(FakeSupabase(), require_user, require_admin, lambda: datetime.utcnow().isoformat(), logger=type("Logger", (), {"warning": lambda *args, **kwargs: None, "error": lambda *args, **kwargs: None})()))
    app.include_router(api)
    return TestClient(app)


def test_user_cannot_mark_another_users_notification_read():
    client = build_client()
    response = client.patch("/api/notifications/log_user_b/read", headers={"x-user-id": "user_a", "x-role": "employee"})
    assert response.status_code == 403


def test_user_cannot_delete_another_users_notification():
    client = build_client()
    response = client.delete("/api/notifications/log_user_b", headers={"x-user-id": "user_a", "x-role": "employee"})
    assert response.status_code == 403


def test_admin_notification_list_requires_admin_role():
    client = build_client()
    response = client.get("/api/admin/notifications", headers={"x-user-id": "user_a", "x-role": "employee"})
    assert response.status_code == 403


def build_client_with_users():
    from fastapi import FastAPI
    import notification_engine as ne
    sb = FakeSupabase()
    sb.tables["users"] = [
        {"id": "emp1_u", "role": "employee", "employee_id": "E1", "employer_id": "acme"},
        {"id": "emp2_u", "role": "employee", "employee_id": "E2", "employer_id": "acme"},
        {"id": "other_u", "role": "employee", "employee_id": "E9", "employer_id": "globex"},
        {"id": "acme", "role": "employer", "employer_id": ""},
        {"id": "globex", "role": "employer", "employer_id": ""},
    ]

    def require_user(x_user_id: str = Header(default=""), x_role: str = Header(default="employee")):
        if not x_user_id:
            raise HTTPException(status_code=401, detail="Authentication required")
        return {"sub": x_user_id, "role": x_role}

    def require_admin(user: Dict[str, Any] = Depends(require_user)):
        if user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Admin access required")
        return user

    app = FastAPI()
    api = APIRouter(prefix="/api")
    log = type("Logger", (), {"warning": lambda *a, **k: None, "error": lambda *a, **k: None, "info": lambda *a, **k: None})()
    api.include_router(ne.build_notification_router(sb, require_user, require_admin, lambda: datetime.utcnow().isoformat(), logger=log))
    app.include_router(api)
    return TestClient(app), sb


def test_employer_notifies_only_own_employees():
    client, sb = build_client_with_users()
    body = {"title": "Office closed", "body": "Friday is a holiday"}
    assert client.post("/api/employer/notifications", json=body, headers={"x-user-id": "E1", "x-role": "employee"}).status_code == 403
    r = client.post("/api/employer/notifications", json=body, headers={"x-user-id": "acme", "x-role": "employer"})
    assert r.status_code == 200, r.text
    n = r.json()["notification"]
    assert sorted(n["target_user_ids"]) == ["emp1_u", "emp2_u"]
    # asking for someone else's employee sends nothing
    r = client.post("/api/employer/notifications", json={**body, "employee_ids": ["E9"]}, headers={"x-user-id": "acme", "x-role": "employer"})
    assert r.status_code == 400
    lst = client.get("/api/employer/notifications", headers={"x-user-id": "acme", "x-role": "employer"}).json()["notifications"]
    assert all(x["created_by"] == "acme" for x in lst)
