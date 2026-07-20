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
