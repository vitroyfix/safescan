"""CameraProvider abstraction: realsense, webcam and replay.

A provider returns short bursts of frames (colour + optional depth). Frames
live only in memory; callers drop them as soon as an embedding is computed.
"""
from __future__ import annotations

import os
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

import cv2
import numpy as np

from . import config, synthetic


@dataclass
class Frame:
    color: np.ndarray                    # BGR uint8
    depth: Optional[np.ndarray] = None   # metres, float32, aligned to colour; None if no depth


class ProviderUnavailable(Exception):
    pass


class CameraProvider:
    name = "base"
    device_name = ""
    depth_available = False
    warnings: List[str]

    def __init__(self):
        self.warnings = []

    def open(self) -> None:
        raise NotImplementedError

    def grab(self, n: int) -> List[Frame]:
        raise NotImplementedError

    def close(self) -> None:
        pass

    def info(self) -> dict:
        return {"provider": self.name, "device": self.device_name, "depth_available": self.depth_available, "warnings": list(self.warnings)}


# =============================================================================================
# Replay: synthetic faces, a folder of images, or a librealsense .bag recording
# =============================================================================================

# Fictional people for the no-camera demo. Seeds chosen to look clearly different.
SYNTHETIC_PEOPLE = {"demo-person-1": 4, "demo-person-2": 8, "demo-person-3": 9, "demo-person-4": 25}
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".bmp"}


class ReplayProvider(CameraProvider):
    """Plays recorded or synthetic frames so the module works with NO camera attached.

    REPLAY_SOURCE empty   -> synthetic fictional people (SYNTHETIC_PEOPLE)
    REPLAY_SOURCE folder  -> one sub-folder per person with images (and optional
                             <image>.npy depth in metres, aligned to the image)
    REPLAY_SOURCE x.bag   -> librealsense recording played with pyrealsense2
    The person "in front of the camera" is chosen with select().
    """

    name = "replay"

    def __init__(self, source: str = "", person: str = "", synthetic_depth: bool = False):
        super().__init__()
        self.source = source
        self.synthetic_depth = synthetic_depth
        self.kind = "synthetic"
        self.people: List[str] = []
        self.current = person
        self._bag = None
        self._counter = 0

    def open(self) -> None:
        src = self.source
        if not src:
            self.kind = "synthetic"
            self.people = list(SYNTHETIC_PEOPLE)
            self.device_name = "synthetic faces (DEMO)"
            self.depth_available = self.synthetic_depth
        elif src.lower().endswith(".bag"):
            self.kind = "bag"
            self._open_bag(src)
            self.people = [Path(src).stem]
        else:
            p = Path(src)
            if not p.is_dir():
                raise ProviderUnavailable(f"replay folder not found: {src}")
            self.kind = "folder"
            self.people = sorted(d.name for d in p.iterdir() if d.is_dir() and any(f.suffix.lower() in IMAGE_EXT for f in d.iterdir()))
            if not self.people:
                raise ProviderUnavailable(f"replay folder has no person sub-folders with images: {src}")
            self.device_name = f"image folder ({len(self.people)} people)"
            self.depth_available = any(f.suffix == ".npy" for d in p.iterdir() if d.is_dir() for f in d.iterdir())
        if self.current not in self.people:
            self.current = self.people[0]

    def _open_bag(self, path: str) -> None:
        try:
            import pyrealsense2 as rs
        except ImportError as e:
            raise ProviderUnavailable("pyrealsense2 is not installed, cannot play .bag files") from e
        if not os.path.isfile(path):
            raise ProviderUnavailable(f"bag file not found: {path}")
        pipe = rs.pipeline()
        cfg = rs.config()
        rs.config.enable_device_from_file(cfg, path, repeat_playback=True)
        profile = pipe.start(cfg)
        streams = {s.stream_type() for s in profile.get_streams()}
        self.depth_available = rs.stream.depth in streams
        scale = profile.get_device().first_depth_sensor().get_depth_scale() if self.depth_available else 0.001
        self._bag = (rs, pipe, rs.align(rs.stream.color), scale)
        self.device_name = f"recording {Path(path).name}"

    def select(self, person: str) -> None:
        if person not in self.people:
            raise ValueError(f"unknown replay person: {person}")
        self.current = person

    def grab(self, n: int) -> List[Frame]:
        if self.kind == "synthetic":
            seed = SYNTHETIC_PEOPLE[self.current]
            out = []
            for _ in range(n):
                self._counter += 1
                d = synthetic.depth_live() if self.synthetic_depth else None
                out.append(Frame(synthetic.face(seed, jitter=self._counter), d))
            return out
        if self.kind == "bag":
            return _grab_realsense(*self._bag, n)
        folder = Path(self.source) / self.current
        files = sorted(f for f in folder.iterdir() if f.suffix.lower() in IMAGE_EXT)
        out = []
        for i in range(n):
            f = files[(self._counter + i) % len(files)]
            img = cv2.imread(str(f))
            dfile = f.with_suffix(f.suffix + ".npy")
            depth = np.load(dfile) if dfile.exists() else None
            if img is not None:
                out.append(Frame(img, depth))
        self._counter += n
        return out

    def info(self) -> dict:
        d = super().info()
        d.update({"replay_kind": self.kind, "replay_people": self.people, "replay_person": self.current})
        return d

    def close(self) -> None:
        if self._bag:
            try:
                self._bag[1].stop()
            except Exception:
                pass
            self._bag = None


# =============================================================================================
# Webcam: plain OpenCV camera, colour only
# =============================================================================================

class WebcamProvider(CameraProvider):
    name = "webcam"

    def __init__(self, index: int = 0):
        super().__init__()
        self.index = index
        self.cap = None

    def open(self) -> None:
        backend = cv2.CAP_DSHOW if os.name == "nt" else cv2.CAP_ANY
        cap = cv2.VideoCapture(self.index, backend)
        ok = cap.isOpened() and cap.read()[0]
        if not ok:
            cap.release()
            raise ProviderUnavailable(f"no webcam at index {self.index} (missing, or another app is using it)")
        self.cap = cap
        self.device_name = f"webcam {self.index}"
        self.depth_available = False

    def grab(self, n: int) -> List[Frame]:
        out = []
        for _ in range(n):
            ok, img = self.cap.read()
            if ok:
                out.append(Frame(img, None))
        return out

    def close(self) -> None:
        if self.cap is not None:
            self.cap.release()
            self.cap = None


# =============================================================================================
# RealSense: colour + aligned depth via pyrealsense2
# =============================================================================================

def _grab_realsense(rs, pipe, align, scale, n: int) -> List[Frame]:
    out = []
    for _ in range(n):
        frames = align.process(pipe.wait_for_frames(5000))
        c = frames.get_color_frame()
        if not c:
            continue
        d = frames.get_depth_frame()
        depth = (np.asanyarray(d.get_data()).astype(np.float32) * scale) if d else None
        out.append(Frame(np.asanyarray(c.get_data()).copy(), depth))
    return out


class RealSenseProvider(CameraProvider):
    """Any librealsense device with a colour stream (e.g. D435, D455); depth used when present."""

    name = "realsense"

    def __init__(self):
        super().__init__()
        self._rs = None

    def open(self) -> None:
        try:
            import pyrealsense2 as rs
        except ImportError as e:
            raise ProviderUnavailable("pyrealsense2 is not installed") from e
        ctx = rs.context()
        devices = list(ctx.query_devices())
        if not devices:
            raise ProviderUnavailable("no RealSense camera connected")
        dev = devices[0]
        info = lambda k: dev.get_info(k) if dev.supports(k) else ""
        self.device_name = f"{info(rs.camera_info.name)} ({info(rs.camera_info.serial_number)})".strip()
        usb = info(rs.camera_info.usb_type_descriptor)
        if usb and usb.startswith("2"):
            self.warnings.append("Camera is on USB 2. Use a USB 3 port and cable for reliable colour + depth.")
        has_depth = any(s.is_depth_sensor() for s in dev.query_sensors())
        pipe = rs.pipeline(ctx)
        cfg = rs.config()
        cfg.enable_device(info(rs.camera_info.serial_number))
        cfg.enable_stream(rs.stream.color, 640, 480, rs.format.bgr8, 30)
        if has_depth:
            cfg.enable_stream(rs.stream.depth, 640, 480, rs.format.z16, 30)
        try:
            profile = pipe.start(cfg)
        except RuntimeError as e:
            raise ProviderUnavailable(f"RealSense found but could not start (busy in another app, or USB problem): {e}") from e
        self.depth_available = has_depth
        scale = profile.get_device().first_depth_sensor().get_depth_scale() if has_depth else 0.001
        self._rs = (rs, pipe, rs.align(rs.stream.color), scale)
        for _ in range(10):  # let auto-exposure settle
            pipe.wait_for_frames(5000)

    def grab(self, n: int) -> List[Frame]:
        frames = _grab_realsense(*self._rs, n)
        if not self.depth_available:
            for f in frames:
                f.depth = None
        return frames

    def close(self) -> None:
        if self._rs:
            try:
                self._rs[1].stop()
            except Exception:
                pass
            self._rs = None


# =============================================================================================
# Selection with automatic fallback
# =============================================================================================

def make(name: str) -> CameraProvider:
    if name == "realsense":
        return RealSenseProvider()
    if name == "webcam":
        return WebcamProvider(config.WEBCAM_INDEX)
    if name == "replay":
        return ReplayProvider(config.REPLAY_SOURCE, config.REPLAY_PERSON, os.environ.get("REPLAY_SYNTHETIC_DEPTH") == "1")
    raise ValueError(f"unknown CAMERA_PROVIDER: {name}")


def choose(preferred: str, order: Optional[List[str]] = None, factory=make):
    """Open `preferred`, else the next providers in `order`. Returns (provider, fallback_notes)."""
    order = order or config.FALLBACK_ORDER
    start = order.index(preferred) if preferred in order else 0
    notes = []
    for name in order[start:]:
        p = factory(name)
        try:
            p.open()
            if name != preferred:
                notes.append(f"using {name} because {preferred} is not available")
            return p, notes
        except ProviderUnavailable as e:
            notes.append(f"{name}: {e}")
    raise ProviderUnavailable("; ".join(notes))
