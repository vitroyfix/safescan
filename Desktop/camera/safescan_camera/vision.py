"""Face detection, quality checks, embeddings, liveness and 1:1 comparison.

Models: OpenCV YuNet (detector, MIT) and SFace (embedding, Apache-2.0), run
offline on CPU through OpenCV's DNN module. Frames are never stored.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import List, Optional

import cv2
import numpy as np

from . import config, synthetic


class QualityRejected(Exception):
    """Capture rejected; `str(e)` is a plain-language instruction for staff."""


@dataclass
class Face:
    box: np.ndarray      # x, y, w, h
    landmarks: np.ndarray  # 5 x 2: right eye, left eye, nose, right mouth, left mouth
    score: float
    raw: np.ndarray      # YuNet row (needed by SFace alignCrop)


class Detector:
    def __init__(self, model_file=config.YUNET_FILE):
        if not model_file.exists():
            raise FileNotFoundError(f"face detector model missing: {model_file}. Run download_models.py")
        self.net = cv2.FaceDetectorYN.create(str(model_file), "", (320, 320), config.DETECT_SCORE, 0.3, 5000)

    def detect(self, img: np.ndarray) -> List[Face]:
        h, w = img.shape[:2]
        self.net.setInputSize((w, h))
        _, found = self.net.detect(img)
        if found is None:
            return []
        return [Face(f[0:4].copy(), f[4:14].reshape(5, 2).copy(), float(f[14]), f.copy()) for f in found]


def check_quality(img: np.ndarray, faces: List[Face]) -> Face:
    """Return the single usable face, or raise QualityRejected with a reason."""
    if cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).mean() < config.MIN_BRIGHTNESS * 0.8:
        raise QualityRejected("Too dark. Turn on a light or face the window.")
    if not faces:
        raise QualityRejected("No face found. Ask the patient to look at the camera.")
    if len(faces) > 1:
        raise QualityRejected("More than one face. Only the patient should be in view.")
    f = faces[0]
    x, y, w, h = [int(v) for v in f.box]
    if w < config.MIN_FACE_PX:
        raise QualityRejected("Face too small. Move closer to the camera.")
    H, W = img.shape[:2]
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if x1 - x0 < 10 or y1 - y0 < 10:
        raise QualityRejected("Face is at the edge of the picture. Centre the face.")
    grey = cv2.cvtColor(img[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY)
    if grey.mean() < config.MIN_BRIGHTNESS:
        raise QualityRejected("Too dark. Turn on a light or face the window.")
    if cv2.Laplacian(grey, cv2.CV_64F).var() < config.MIN_SHARPNESS:
        raise QualityRejected("Picture is blurry. Hold still.")
    re, le, nose = f.landmarks[0], f.landmarks[1], f.landmarks[2]
    iod = float(np.linalg.norm(le - re))
    roll = abs(math.degrees(math.atan2(le[1] - re[1], le[0] - re[0])))
    roll = min(roll, 180 - roll)
    yaw = abs(float(nose[0] - (re[0] + le[0]) / 2)) / max(iod, 1.0)
    if roll > config.MAX_ROLL_DEG or yaw > config.MAX_YAW_RATIO:
        raise QualityRejected("Face the camera directly.")
    return f


class SFaceEmbedder:
    """Real face embedding (128-d, SFace). Used for every real camera."""

    version = config.MODEL_VERSION_SFACE

    def __init__(self, model_file=config.SFACE_FILE):
        if not model_file.exists():
            raise FileNotFoundError(f"face embedding model missing: {model_file}. Run download_models.py")
        self.net = cv2.FaceRecognizerSF.create(str(model_file), "")

    def embed(self, img: np.ndarray, face: Face) -> np.ndarray:
        v = self.net.feature(self.net.alignCrop(img, face.raw)).ravel().astype(np.float32)
        return v / (np.linalg.norm(v) + 1e-9)


class SyntheticDemoEmbedder:
    """DEMO ONLY: pixel-pattern embedding of the aligned face crop.

    SFace was trained on real faces and cannot tell drawn synthetic faces apart
    (they all look like "the same cartoon"). For the no-camera replay demo with
    synthetic people we compare the aligned, standardised face crops instead
    (an eigenface-style measure). It is NEVER used with a real camera.
    """

    version = config.MODEL_VERSION_SYNTHETIC

    def __init__(self, detector: Detector, sface: SFaceEmbedder):
        self.sface = sface
        ref = []
        for seed in range(100, 140):  # reference fictional faces, not the demo people
            img = synthetic.face(seed)
            faces = detector.detect(img)
            if len(faces) == 1:
                ref.append(self._pixels(img, faces[0]))
        self.mean = np.mean(ref, 0)
        self.std = np.std(ref, 0) + 1e-3

    def _pixels(self, img, face):
        crop = cv2.cvtColor(self.sface.net.alignCrop(img, face.raw), cv2.COLOR_BGR2GRAY)
        return cv2.resize(crop, (24, 24), interpolation=cv2.INTER_AREA).astype(np.float32).ravel()

    def embed(self, img: np.ndarray, face: Face) -> np.ndarray:
        v = (self._pixels(img, face) - self.mean) / self.std
        return (v / (np.linalg.norm(v) + 1e-9)).astype(np.float32)


def liveness(depth: Optional[np.ndarray], face: Face) -> str:
    """'passed' | 'failed' | 'not_available'.

    A simple anti-spoof HEURISTIC, not certified presentation-attack detection:
    a real face has 3-D relief; a photo or phone screen is (nearly) a flat plane.
    """
    if depth is None:
        return "not_available"
    x, y, w, h = [int(v) for v in face.box]
    # central part of the face box (avoid hair / background at the edges)
    x0, x1 = x + w // 5, x + w - w // 5
    y0, y1 = y + h // 6, y + h - h // 6
    H, W = depth.shape[:2]
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
    if x1 - x0 < 8 or y1 - y0 < 8:
        return "failed"
    roi = depth[y0:y1, x0:x1].astype(np.float64)
    valid = (roi > 0.1) & (roi < 3.0)
    if valid.mean() < config.LIVENESS_MIN_VALID:
        return "failed"
    yy, xx = np.nonzero(valid)
    z = roi[valid]
    A = np.column_stack([xx, yy, np.ones_like(xx)]).astype(np.float64)
    coef, *_ = np.linalg.lstsq(A, z, rcond=None)
    resid = z - A @ coef
    relief = float(np.percentile(resid, 90) - np.percentile(resid, 10))
    if resid.std() >= config.LIVENESS_MIN_RESIDUAL_M and relief >= config.LIVENESS_MIN_RELIEF_M:
        return "passed"
    return "failed"


def outcome(score: float, model_version: str) -> str:
    """Three outcomes, never a single yes/no."""
    t = config.THRESHOLDS[model_version]
    if score >= t["match"]:
        return "match"
    if score < t["no_match"]:
        return "no_match"
    return "unsure"


def compare(template: List[float], embedding: List[float]) -> float:
    a = np.asarray(template, np.float32)
    b = np.asarray(embedding, np.float32)
    if a.shape != b.shape:
        raise ValueError("template and embedding sizes differ (different model versions?)")
    return float(a @ b / ((np.linalg.norm(a) * np.linalg.norm(b)) + 1e-9))


class Engine:
    """Capture -> quality -> embedding (+ liveness). Holds no frames after returning."""

    def __init__(self, provider, use_synthetic_embedder: bool):
        self.provider = provider
        self.detector = Detector()
        self.sface = SFaceEmbedder()
        self.embedder = SyntheticDemoEmbedder(self.detector, self.sface) if use_synthetic_embedder else self.sface

    def capture(self) -> dict:
        frames = self.provider.grab(config.BURST_FRAMES)
        if not frames:
            raise QualityRejected("The camera did not return a picture. Check the camera.")
        embeddings, live, last_reason = [], [], None
        try:
            for fr in frames:
                try:
                    face = check_quality(fr.color, self.detector.detect(fr.color))
                except QualityRejected as e:
                    last_reason = str(e)
                    continue
                embeddings.append(self.embedder.embed(fr.color, face))
                live.append(liveness(fr.depth, face))
        finally:
            for fr in frames:  # drop pixel data immediately
                fr.color = None
                fr.depth = None
            del frames
        if len(embeddings) < config.MIN_GOOD_FRAMES:
            raise QualityRejected(last_reason or "Could not get a clear picture. Try again.")
        e = np.mean(embeddings, 0)
        e = e / (np.linalg.norm(e) + 1e-9)
        if "not_available" in live:
            lv = "not_available"
        else:
            lv = "passed" if live.count("passed") >= max(1, len(live) // 2 + 1) else "failed"
        return {"embedding": [round(float(x), 6) for x in e], "liveness": lv, "model_version": self.embedder.version, "frames_used": len(embeddings)}
