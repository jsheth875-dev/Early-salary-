"""Advance Money face check service (its own small Vercel project, so the main server stays under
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
# "Same person" lines for OpenCV SFace (cosine score, higher = more alike).
# Selfie vs Aadhaar: the Aadhaar photo is small, printed and often years old, so the line is a bit
# lower than OpenCV's 0.363 for two fresh photos. Both can be changed with Vercel env variables.
FACE_ID_MATCH_SCORE = float(os.environ.get("FACE_ID_MATCH_SCORE", "0.30"))
FACE_SELFIE_PAIR_SCORE = float(os.environ.get("FACE_SELFIE_PAIR_SCORE", "0.30"))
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
    # Real sizes: YuNet ~230 KB, SFace ~38 MB. A tiny file (a few hundred bytes) is a GitHub
    # "pointer" or a broken download, which OpenCV can't read ("Failed to parse onnx model").
    det_size = (FACE_MODEL_DIR / FACE_DET_FILE).stat().st_size
    rec_size = (FACE_MODEL_DIR / FACE_REC_FILE).stat().st_size
    if det_size < 100_000:
        return f"face DETECTION model file is broken ({det_size} bytes, should be about 230 KB): download it again"
    if rec_size < 1_000_000:
        return f"face RECOGNITION model file is broken ({rec_size} bytes, should be about 38 MB): download it again"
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

def _enhance(img):
    """Evens out light and contrast (the Aadhaar photo is often faded; selfies are often dim)."""
    cv2, _ = _face_libs()
    l, a, b = cv2.split(cv2.cvtColor(img, cv2.COLOR_BGR2LAB))
    l = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(l)
    return cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)

def _id_faces(raw: bytes):
    """Faces on the Aadhaar photo. That photo is small and the face fills almost the whole picture,
    which face finders miss, so we add a plain border around it, enlarge it and try twice."""
    cv2, np = _face_libs()
    img = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return None, []
    h, w = img.shape[:2]
    pad_y, pad_x = int(h * 0.35), int(w * 0.35)
    img = cv2.copyMakeBorder(img, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_REPLICATE)
    h, w = img.shape[:2]
    if max(h, w) < 640:
        scale = 640.0 / max(h, w)
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
    for threshold in (0.6, 0.4, 0.25):
        found = _faces(img, threshold=threshold)
        if found:
            return img, found
    return img, []

def local_face_check(selfie: bytes, id_photo: bytes, turned: Optional[bytes]) -> Dict[str, Any]:
    """Returns {decision: match | no_match | retake | id_unreadable, score, liveness, reason}.
    The model decides on its own:
      1. liveness: the two selfies are the same face and the head really turned;
      2. identity: the best of the two selfies vs the Aadhaar photo must reach FACE_ID_MATCH_SCORE."""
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
    if _yaw(s_face) > 0.45:
        return {"decision": "retake", "reason": "For the first selfie, look straight at the camera."}
    rec = _face_recognizer()
    s_feat = _feature(s_img, s_face)
    feats = [s_feat]
    liveness_ok = None
    same = None
    if turned:
        t_img = _face_image(turned)
        t_faces = _faces(t_img, threshold=0.5) if t_img is not None else []
        if not t_faces:
            return {"decision": "retake", "reason": "No face found in the second selfie. Turn your head only a little and keep your whole face in the frame."}
        if hashlib.sha256(turned).digest() == hashlib.sha256(selfie).digest():
            return {"decision": "retake", "reason": "Please take two different selfies: one straight, one with your head turned."}
        t_feat = _feature(t_img, t_faces[0])
        same = float(rec.match(s_feat, t_feat, cv2.FaceRecognizerSF_FR_COSINE))
        if same < FACE_SELFIE_PAIR_SCORE:
            return {"decision": "retake", "score_pair": round(same, 3),
                    "reason": "The two selfies look like different people. Please take both again."}
        if _yaw(t_faces[0]) - _yaw(s_face) < 0.08:
            return {"decision": "retake", "score_pair": round(same, 3),
                    "reason": "In the second selfie, turn your head a little to one side."}
        liveness_ok = True
        feats.append(t_feat)
    id_img, id_faces = _id_faces(id_photo)
    if not id_faces:
        return {"decision": "id_unreadable", "score": None, "liveness": liveness_ok,
                "reason": "The Aadhaar photo is not clear enough to compare."}
    # Compare as taken and with evened-out light; keep the best of both selfies.
    id_feats = [_feature(id_img, id_faces[0]), _feature(_enhance(id_img), id_faces[0])]
    feats = feats + [_feature(_enhance(s_img), s_face)]
    score = max(float(rec.match(f, i, cv2.FaceRecognizerSF_FR_COSINE)) for f in feats for i in id_feats)
    out = {"score": round(score, 3), "score_pair": round(same, 3) if same is not None else None, "liveness": liveness_ok}
    if score >= FACE_ID_MATCH_SCORE and liveness_ok is True:
        return {**out, "decision": "match"}
    return {**out, "decision": "no_match"}



MAX_BODY = 4_400_000  # Vercel accepts up to 4.5 MB per request


def _selftest() -> Dict[str, Any]:
    """Runs the detector and recognizer once on a plain test picture (no person needed)."""
    try:
        cv2, np = _face_libs()
        img = np.full((480, 360, 3), 200, dtype=np.uint8)
        cv2.circle(img, (180, 220), 90, (150, 170, 200), -1)
        faces = _faces(img, threshold=0.25)
        rec = _face_recognizer()
        dummy = np.array([[120, 130, 120, 150, 150, 190, 210, 190, 180, 225, 155, 255, 205, 255, 0.9]], dtype=np.float32)[0]
        feat = rec.feature(rec.alignCrop(img, dummy))
        return {"ok": True, "opencv": cv2.__version__, "numpy": np.__version__, "faces_on_test": len(faces), "feature_size": int(feat.size)}
    except Exception as exc:
        return {"ok": False, "error": f"{type(exc).__name__}: {str(exc)[:300]}"}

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
        # /api/check            -> {"status": "ready"}
        # /api/check?selftest=1 -> also loads both models and runs them once on a test picture
        out: Dict[str, Any] = {"status": face_engine_status()}
        try:
            out["model_sizes"] = {f: (FACE_MODEL_DIR / f).stat().st_size for f in (FACE_DET_FILE, FACE_REC_FILE)}
        except Exception:
            out["model_sizes"] = "missing"
        if "selftest" in (self.path or "") and out["status"] == "ready":
            out["selftest"] = _selftest()
        self._send(200, out)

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
            return self._send(500, {"error": f"face check failed: {type(exc).__name__}: {str(exc)[:150]}"})