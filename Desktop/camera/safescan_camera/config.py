"""All tunable constants for the camera sidecar, in one place.

Thresholds are deliberately conservative. There are always THREE outcomes:
MATCH, NO_MATCH and UNSURE. Never a single yes/no.
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# --- service -------------------------------------------------------------------------------
HOST = "127.0.0.1"  # never 0.0.0.0: only the local SafeScan backend may call the sidecar
PORT = int(os.environ.get("FACE_SIDECAR_PORT", "4100"))
SECRET_HEADER = "X-SafeScan-Secret"
SECRET = os.environ.get("FACE_SIDECAR_SECRET", "")

# --- provider selection ---------------------------------------------------------------------
# Preferred provider; on failure the sidecar falls back along FALLBACK_ORDER.
PROVIDER = os.environ.get("CAMERA_PROVIDER", "realsense").lower()
FALLBACK_ORDER = ["realsense", "webcam", "replay"]
WEBCAM_INDEX = int(os.environ.get("WEBCAM_INDEX", "0"))
REPLAY_SOURCE = os.environ.get("REPLAY_SOURCE", "")  # folder of images, or a .bag file; empty = synthetic
REPLAY_PERSON = os.environ.get("REPLAY_PERSON", "")  # sub-folder to show first

# --- models (downloaded at install time by download_models.py, never at runtime) -----------
MODEL_DIR = Path(os.environ.get("FACE_MODEL_DIR", ROOT / "models"))
YUNET_FILE = MODEL_DIR / "face_detection_yunet_2023mar.onnx"
SFACE_FILE = MODEL_DIR / "face_recognition_sface_2021dec.onnx"
MODEL_VERSION_SFACE = "sface_2021dec"
MODEL_VERSION_SYNTHETIC = "synthetic_demo_v1"

# --- capture ---------------------------------------------------------------------------------
BURST_FRAMES = 6          # frames grabbed per capture; images are dropped right after use
MIN_GOOD_FRAMES = 2       # frames that must pass quality to accept a capture

# --- quality checks ------------------------------------------------------------------------
DETECT_SCORE = 0.80       # YuNet confidence for a face to count
MIN_FACE_PX = 90          # face box width in pixels  -> "move closer"
MIN_BRIGHTNESS = 60       # mean grey level of the face -> "too dark"
MIN_SHARPNESS = 40.0      # variance of Laplacian of the face -> "hold still"
MAX_ROLL_DEG = 15.0       # eye line tilt             -> "face the camera"
MAX_YAW_RATIO = 0.35      # nose offset / eye distance -> "face the camera"

# --- matching thresholds (cosine similarity) ------------------------------------------------
# SFace on real faces: OpenCV's reference same-person threshold is 0.363. We are stricter.
THRESHOLDS = {
    MODEL_VERSION_SFACE: {"match": 0.50, "no_match": 0.30},
    # Demo-only embedder for synthetic replay faces (see vision.SyntheticDemoEmbedder).
    MODEL_VERSION_SYNTHETIC: {"match": 0.85, "no_match": 0.60},
}

# --- liveness (depth relief across the face box) -------------------------------------------
LIVENESS_MIN_VALID = 0.5      # fraction of face pixels with a depth reading
LIVENESS_MIN_RELIEF_M = 0.010 # 10 mm nose-to-cheek range (p90-p10 after removing the best-fit plane)
LIVENESS_MIN_RESIDUAL_M = 0.003  # 3 mm residual std from a flat plane (photo / screen ~ < 1.5 mm)
