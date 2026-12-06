"""App versions for the Play Store / App Store apps.

GET  /api/app/version            (no sign-in needed) the latest and the oldest supported app version.
GET  /api/v2/admin/app-version   admin: current values
PUT  /api/v2/admin/app-version   admin: change them (for example after a new store release)

The phone app compares its own version with these on start and when it comes back to the screen:
  older than "min_version"    -> a full screen asks to update (the old app cannot be used any more)
  older than "latest_version" -> a small "Update available" message, once per new version
The screens inside the app (public/claude) come from the website, so they update without a store release;
public/claude/version.json changes with every website deploy and open apps reload to the new screens.

Defaults come from the environment: APP_LATEST_VERSION, APP_MIN_VERSION, APP_ANDROID_URL, APP_IOS_URL.
"""
from __future__ import annotations

import os
import re
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

T_REL = "app_release_config"
REL_ID = "app_release_config"
VERSION_RX = re.compile(r"^\d{1,3}(\.\d{1,3}){0,3}$")


class ReleaseBody(BaseModel):
    latest_version: Optional[str] = None
    min_version: Optional[str] = None
    message: Optional[str] = None
    android_url: Optional[str] = None
    ios_url: Optional[str] = None


def vtuple(v: str) -> tuple:
    parts = [int(p) for p in re.findall(r"\d+", str(v or ""))[:4]]
    return tuple(parts + [0] * (4 - len(parts)))


def build_release_router(srv: Any) -> APIRouter:
    router = APIRouter()
    require_admin = srv.require_admin

    def defaults() -> Dict[str, Any]:
        return {
            "latest_version": os.environ.get("APP_LATEST_VERSION", "").strip() or "1.0.3",
            "min_version": os.environ.get("APP_MIN_VERSION", "").strip() or "1.0.0",
            "message": "A new version of Advance Money is ready with fixes and new features.",
            "android_url": os.environ.get("APP_ANDROID_URL", "").strip() or "https://play.google.com/store/apps/details?id=advancemoney.app",
            "ios_url": os.environ.get("APP_IOS_URL", "").strip(),
        }

    def current() -> Dict[str, Any]:
        out = defaults()
        try:
            saved = srv.get_fallback_record(T_REL, REL_ID) or {}
        except Exception:
            saved = {}
        for k in out:
            if saved.get(k):
                out[k] = saved[k]
        return out

    @router.get("/app/version")
    def app_version():
        return {"success": True, **current()}

    @router.get("/v2/admin/app-version")
    def admin_get(user: Dict[str, Any] = Depends(require_admin)):
        return {"success": True, **current()}

    @router.put("/v2/admin/app-version")
    def admin_put(body: ReleaseBody, user: Dict[str, Any] = Depends(require_admin)):
        cfg = current()
        for k in ("latest_version", "min_version"):
            v = getattr(body, k)
            if v is not None:
                v = v.strip()
                if not VERSION_RX.match(v):
                    raise HTTPException(status_code=400, detail="Versions look like 1.0.4")
                cfg[k] = v
        if vtuple(cfg["min_version"]) > vtuple(cfg["latest_version"]):
            raise HTTPException(status_code=400, detail="The oldest supported version cannot be newer than the latest version")
        for k in ("android_url", "ios_url"):
            v = getattr(body, k)
            if v is not None:
                v = v.strip()
                if v and not v.startswith("https://"):
                    raise HTTPException(status_code=400, detail="Store links must start with https://")
                cfg[k] = v
        if body.message is not None:
            cfg["message"] = body.message.strip()[:200] or defaults()["message"]
        srv.save_fallback_record(T_REL, {"id": REL_ID, "employee_id": "admin_config", **cfg, "updated_at": srv.now_iso()})
        return {"success": True, **cfg}

    return router
