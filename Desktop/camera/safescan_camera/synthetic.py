"""Synthetic (fictional) faces for tests and the no-camera replay demo.

Every face is drawn from a numeric seed: the same seed is the same fictional
"person", and `jitter` adds small changes (position, lighting, noise) as if the
same person stood in front of the camera again. Nothing here is a real person.
"""
import cv2
import numpy as np

SIZE = 480


def face(seed: int, jitter: int = 0, size: int = SIZE) -> np.ndarray:
    """BGR image of fictional person `seed`."""
    r = np.random.default_rng(seed)
    j = np.random.default_rng(7919 * seed + jitter + 1)
    w = h = size
    g = np.linspace(170, 215, h)[:, None]
    g = np.repeat(g, w, 1)
    img = np.dstack([g * 0.95, g, g * 1.02]).astype(np.float32)

    s = r.uniform(70, 210)
    skin = np.array([s * 0.70, s * 0.82, s * 1.0])
    fw = w * r.uniform(0.20, 0.25)
    fh = fw * r.uniform(1.25, 1.45)
    cx = w / 2 + j.normal(0, 2)
    cy = h * 0.52 + j.normal(0, 2)

    cv2.rectangle(img, (int(cx - fw * 0.45), int(cy + fh * 0.7)), (int(cx + fw * 0.45), h), tuple((skin * 0.85).tolist()), -1)
    cv2.ellipse(img, (int(cx), h), (int(fw * 2.2), int(fh * 0.55)), 0, 180, 360, tuple(r.uniform(40, 200, 3).tolist()), -1)
    hair = tuple([float(r.uniform(10, 50))] * 3)
    cv2.ellipse(img, (int(cx), int(cy - fh * 0.15)), (int(fw * 1.12), int(fh * 1.0)), 0, 180, 360, hair, -1)

    mask = np.zeros((h, w), np.float32)
    cv2.ellipse(mask, (int(cx), int(cy)), (int(fw), int(fh)), 0, 0, 360, 1.0, -1)
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt(((xx - cx) / fw) ** 2 + ((yy - cy) / fh) ** 2)
    light = 1.0 + j.normal(0, 0.03)
    shade = ((1.08 - 0.30 * d ** 2) * light)[..., None]
    img = img * (1 - mask[..., None]) + (skin * shade) * mask[..., None]

    for sg in (-1, 1):
        cv2.ellipse(img, (int(cx + sg * fw * 0.98), int(cy)), (int(fw * 0.12), int(fh * 0.16)), 0, 0, 360, tuple((skin * 0.9).tolist()), -1)
    eye_dx = fw * r.uniform(0.36, 0.48)
    eye_y = cy - fh * r.uniform(0.12, 0.22)
    eye_w = fw * r.uniform(0.16, 0.22)
    iris = [tuple(r.uniform(20, 90, 3).tolist()) for _ in range(2)]
    for k, sg in enumerate((-1, 1)):
        x = cx + sg * eye_dx
        cv2.ellipse(img, (int(x), int(eye_y)), (int(eye_w), int(eye_w * 0.48)), 0, 0, 360, (235, 238, 240), -1)
        cv2.circle(img, (int(x), int(eye_y)), int(eye_w * 0.42), iris[k], -1)
        cv2.circle(img, (int(x), int(eye_y)), int(eye_w * 0.2), (10, 10, 10), -1)
        by = eye_y - eye_w * r.uniform(0.9, 1.4)
        cv2.line(img, (int(x - eye_w * 1.1), int(by + 3)), (int(x + eye_w * 1.1), int(by - 2)), hair, max(4, int(w / 70)))
    nose_y = cy + fh * r.uniform(0.12, 0.22)
    nw = fw * r.uniform(0.12, 0.2)
    cv2.ellipse(img, (int(cx), int(nose_y)), (int(nw), int(nw * 0.55)), 0, 0, 360, tuple((skin * 0.72).tolist()), -1)
    cv2.line(img, (int(cx), int(eye_y)), (int(cx - nw * 0.3), int(nose_y - nw * 0.4)), tuple((skin * 0.8).tolist()), 3)
    mouth_y = cy + fh * r.uniform(0.40, 0.52)
    mw = fw * r.uniform(0.32, 0.48)
    cv2.ellipse(img, (int(cx), int(mouth_y)), (int(mw), int(mw * 0.28)), 0, 0, 180, (70, 70, int(130 + s * 0.2)), -1)
    cv2.line(img, (int(cx - mw), int(mouth_y)), (int(cx + mw), int(mouth_y)), (50, 50, 90), 3)

    img = cv2.GaussianBlur(np.clip(img, 0, 255).astype(np.uint8), (3, 3), 0).astype(np.float32)
    img += j.normal(0, 2.5, img.shape)
    return np.clip(img, 0, 255).astype(np.uint8)


def blend(seed_a: int, seed_b: int, t: float = 0.5, jitter: int = 0) -> np.ndarray:
    """A face part-way between two fictional people: used to test the UNSURE band."""
    return cv2.addWeighted(face(seed_a, jitter), 1 - t, face(seed_b, jitter), t, 0)


def depth_live(size: int = SIZE, dist_m: float = 0.6) -> np.ndarray:
    """Depth map (metres) of a 3-D face-like bump in front of a wall."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy, rx, ry = w / 2, h * 0.52, w * 0.23, w * 0.31
    d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    z = np.full((h, w), 1.5, np.float32)
    inside = d < 1
    z[inside] = dist_m + 0.06 * (d[inside] ** 0.8)  # nose ~6 cm nearer than the face edge
    return z


def depth_flat(size: int = SIZE, dist_m: float = 0.6, tilt: float = 0.02) -> np.ndarray:
    """Depth map of a flat, slightly tilted plane: what a held-up photo or phone looks like."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return (dist_m + tilt * (xx / w) + 0.01 * (yy / h)).astype(np.float32)
