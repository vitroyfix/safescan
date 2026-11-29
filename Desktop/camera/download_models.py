"""Install-time download of the open face models (never at runtime).

YuNet  (face detection)   MIT licence         github.com/opencv/opencv_zoo
SFace  (face embedding)   Apache-2.0 licence  github.com/opencv/opencv_zoo
Files are checked against fixed SHA-256 hashes.
"""
import hashlib
import sys
import urllib.request
from pathlib import Path

BASE = "https://github.com/opencv/opencv_zoo/raw/main/models"
MODELS = {
    "face_detection_yunet_2023mar.onnx": (f"{BASE}/face_detection_yunet/face_detection_yunet_2023mar.onnx", "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"),
    "face_recognition_sface_2021dec.onnx": (f"{BASE}/face_recognition_sface/face_recognition_sface_2021dec.onnx", "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79"),
}


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main(dest: Path) -> int:
    dest.mkdir(parents=True, exist_ok=True)
    for name, (url, digest) in MODELS.items():
        target = dest / name
        if target.exists() and sha256(target) == digest:
            print(f"ok      {name}")
            continue
        print(f"get     {name}")
        tmp = target.with_suffix(".part")
        urllib.request.urlretrieve(url, tmp)
        got = sha256(tmp)
        if got != digest:
            tmp.unlink(missing_ok=True)
            print(f"FAILED  {name}: checksum {got} does not match {digest}")
            return 1
        tmp.replace(target)
        print(f"ok      {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main(Path(__file__).resolve().parent / "models"))
