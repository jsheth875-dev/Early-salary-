"""Advance Pay face check service (its own small Vercel project, so the main server stays under
Vercel's 500 MB limit). Free OpenCV models in face-service/models, no API, no per-check cost.

POST /api/check  (header x-face-secret: FACE_SERVICE_SECRET)
  {"selfie": base64, "turned": base64, "id_photo": base64}
-> {"decision": "match" | "no_match" | "review" | "retake", "score": float, "liveness": bool, "reason": str}
GET  /api/check  -> {"status": "ready" | "..."}  (health check, no images)
"""
import base64
import hashlib
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from typing import Any, Dict, Optional

FACE_MODEL_DIR = Path(__file__).resolve().parent.parent / "models"
FACE_DET_FILE = os.environ.get("FACE_DET_MODEL", "face_detection_yunet_2023mar.onnx")
FACE_REC_FILE = os.environ.get("FACE_REC_MODEL", "face_recognition_sface_2021dec.onnx")
FACE_MATCH_SCORE = float(os.environ.get("FACE_MATCH_SCORE", "0.363"))    # OpenCV's own "same person" line
FACE_REVIEW_SCORE = float(os.environ.get("FACE_REVIEW_SCORE", "0.28"))   # between the two -> admin looks
_FACE: Dict[str, Any] = {"rec": None, "error": None}

def _face_libs():
    try:
        import cv2  # type: ignore
        import numpy as np  # type: ignore
        return cv2, np
    except Exception:
        return None, None

def face_engine_status() -> str:
    cv2, _ = _face_libs()
    if cv2 is None:
        return "opencv not installed"
    missing = [f for f in (FACE_DET_FILE, FACE_REC_FILE) if not (FACE_MODEL_DIR / f).exists()]
    if missing:
        return "model files missing in face-service/models"
    if (FACE_MODEL_DIR / FACE_REC_FILE).stat().st_size < 1_000_000:
        return "face model file is broken, download it again"
    return "ready"

def _face_recognizer():
    cv2, _ = _face_libs()
    if _FACE["rec"] is None:
        _FACE["rec"] = cv2.FaceRecognizerSF.create(str(FACE_MODEL_DIR / FACE_REC_FILE), "")
    return _FACE["rec"]

def _face_image(raw: bytes):
    cv2, np = _face_libs()
    img = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return None
    h, w = img.shape[:2]
    biggest = max(h, w)
    if biggest > 1280:  # phone photos: smaller is faster and just as accurate
        scale = 1280.0 / biggest
        img = cv2.resize(img, (int(w * scale), int(h * scale)))
    elif biggest < 400:  # the Aadhaar photo is tiny: enlarge so the face can be found
        scale = 400.0 / biggest
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
    return img

def _faces(img, threshold: float = 0.7):
    cv2, np = _face_libs()
    h, w = img.shape[:2]
    det = cv2.FaceDetectorYN.create(str(FACE_MODEL_DIR / FACE_DET_FILE), "", (w, h), threshold, 0.3, 5000)
    det.setInputSize((w, h))
    _, found = det.detect(img)
    if found is None:
        return []
    return sorted([f for f in found], key=lambda f: float(f[2] * f[3]), reverse=True)

def _yaw(face) -> float:
    """How far the head is turned: about 0 looking straight, bigger when turned (either side)."""
    rex, rey, lex, ley, nx = float(face[4]), float(face[5]), float(face[6]), float(face[7]), float(face[8])
    eye_gap = max(1.0, ((lex - rex) ** 2 + (ley - rey) ** 2) ** 0.5)
    return abs(nx - (rex + lex) / 2.0) / eye_gap

def _feature(img, face):
    rec = _face_recognizer()
    return rec.feature(rec.alignCrop(img, face))

def local_face_check(selfie: bytes, id_photo: bytes, turned: Optional[bytes]) -> Dict[str, Any]:
    """Returns {decision: match | review | no_match | retake, score, reason}."""
    cv2, _ = _face_libs()
    s_img = _face_image(selfie)
    if s_img is None:
        return {"decision": "retake", "reason": "We could not read your selfie. Please take it again."}
    s_faces = _faces(s_img)
    if not s_faces:
        return {"decision": "retake", "reason": "No face found in your selfie. Face the camera in good light and try again."}
    if len(s_faces) > 1 and float(s_faces[1][2] * s_faces[1][3]) > 0.25 * float(s_faces[0][2] * s_faces[0][3]):
        return {"decision": "retake", "reason": "Only you should be in the selfie. Please take it again."}
    s_face = s_faces[0]
    if _yaw(s_face) > 0.35:
        return {"decision": "retake", "reason": "For the first selfie, look straight at the camera."}
    s_feat = _feature(s_img, s_face)
    rec = _face_recognizer()
    liveness_ok = None
    if turned:
        t_img = _face_image(turned)
        t_faces = _faces(t_img) if t_img is not None else []
        if not t_faces:
            return {"decision": "retake", "reason": "No face found in the second selfie. Turn your head a little, keep your face in the frame."}
        if hashlib.sha256(turned).digest() == hashlib.sha256(selfie).digest():
            return {"decision": "retake", "reason": "Please take two different selfies: one straight, one with your head turned."}
        same = float(rec.match(s_feat, _feature(t_img, t_faces[0]), cv2.FaceRecognizerSF_FR_COSINE))
        turned_enough = _yaw(t_faces[0]) - _yaw(s_face) >= 0.12
        if same < FACE_REVIEW_SCORE:
            return {"decision": "retake", "reason": "The two selfies look like different people. Please take both again."}
        if not turned_enough:
            return {"decision": "retake", "reason": "In the second selfie, turn your head a little to one side."}
        liveness_ok = same >= FACE_MATCH_SCORE
    id_img = _face_image(id_photo)
    id_faces = _faces(id_img, threshold=0.5) if id_img is not None else []
    if not id_faces:
        return {"decision": "review", "score": None, "liveness": liveness_ok,
                "reason": "The Aadhaar photo is not clear enough for an automatic check."}
    score = float(rec.match(s_feat, _feature(id_img, id_faces[0]), cv2.FaceRecognizerSF_FR_COSINE))
    if score >= FACE_MATCH_SCORE and liveness_ok is True:
        return {"decision": "match", "score": round(score, 3), "liveness": True}
    if score >= FACE_REVIEW_SCORE:
        return {"decision": "review", "score": round(score, 3), "liveness": liveness_ok,
                "reason": "Close match: needs a quick manual check."}
    return {"decision": "no_match", "score": round(score, 3), "liveness": liveness_ok}



MAX_BODY = 4_400_000  # Vercel accepts up to 4.5 MB per request


class handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: Dict[str, Any]) -> None:
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self._send(200, {"status": face_engine_status()})

    def do_POST(self):
        secret = os.environ.get("FACE_SERVICE_SECRET", "")
        given = self.headers.get("x-face-secret", "")
        if not secret or not hmac.compare_digest(secret, given):
            return self._send(401, {"error": "not allowed"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._send(413, {"error": "photos too large"})
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
            selfie = base64.b64decode(str(payload.get("selfie") or "").split(",")[-1])
            id_photo = base64.b64decode(str(payload.get("id_photo") or "").split(",")[-1])
            turned_b64 = str(payload.get("turned") or "").split(",")[-1]
            turned = base64.b64decode(turned_b64) if turned_b64 else None
        except Exception:
            return self._send(400, {"error": "bad photos"})
        if not selfie or not id_photo:
            return self._send(400, {"error": "photos missing"})
        status = face_engine_status()
        if status != "ready":
            return self._send(503, {"error": status})
        try:
            return self._send(200, local_face_check(selfie, id_photo, turned))
        except Exception as exc:  # never crash: tell the server it could not run
            return self._send(500, {"error": f"face check failed: {type(exc).__name__}"})