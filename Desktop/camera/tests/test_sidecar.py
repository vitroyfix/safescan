"""Sidecar tests: no camera needed (replay provider + synthetic fictional faces)."""
import json
import os
import threading
import unittest
import urllib.request
from pathlib import Path

import numpy as np

from safescan_camera import config, providers, synthetic, vision
from safescan_camera.server import State, make_handler
from http.server import ThreadingHTTPServer

P1, P2 = providers.SYNTHETIC_PEOPLE["demo-person-1"], providers.SYNTHETIC_PEOPLE["demo-person-2"]


class Engines:
    _det = _sf = _syn = None

    @classmethod
    def get(cls):
        if cls._det is None:
            cls._det = vision.Detector()
            cls._sf = vision.SFaceEmbedder()
            cls._syn = vision.SyntheticDemoEmbedder(cls._det, cls._sf)
        return cls._det, cls._sf, cls._syn


def embed(img):
    det, _, syn = Engines.get()
    return syn.embed(img, vision.check_quality(img, det.detect(img)))


class ProviderTests(unittest.TestCase):
    def test_fallback_to_replay_when_no_hardware(self):
        class Missing(providers.CameraProvider):
            def __init__(self, n):
                super().__init__(); self.name = n
            def open(self):
                raise providers.ProviderUnavailable(f"no {self.name}")

        def factory(name):
            return providers.ReplayProvider() if name == "replay" else Missing(name)

        p, notes = providers.choose("realsense", factory=factory)
        self.assertEqual(p.name, "replay")
        self.assertFalse(p.depth_available)  # synthetic replay has no depth: honest
        self.assertTrue(any("realsense" in n for n in notes))

    def test_replay_select_person(self):
        p = providers.ReplayProvider(); p.open()
        p.select("demo-person-2")
        self.assertEqual(len(p.grab(3)), 3)
        with self.assertRaises(ValueError):
            p.select("someone-else")


class QualityTests(unittest.TestCase):
    def setUp(self):
        self.det = Engines.get()[0]

    def reason(self, img):
        with self.assertRaises(vision.QualityRejected) as cm:
            vision.check_quality(img, self.det.detect(img))
        return str(cm.exception)

    def test_good_face_passes(self):
        img = synthetic.face(P1)
        self.assertIsNotNone(vision.check_quality(img, self.det.detect(img)))

    def test_no_face(self):
        self.assertIn("No face", self.reason(np.full((480, 480, 3), 180, np.uint8)))

    def test_too_small(self):
        import cv2
        small = cv2.resize(synthetic.face(P1), (120, 120))
        canvas = np.full((480, 480, 3), 190, np.uint8); canvas[180:300, 180:300] = small
        self.assertIn("closer", self.reason(canvas))

    def test_too_dark(self):
        self.assertIn("dark", self.reason((synthetic.face(P1) * 0.2).astype(np.uint8)))

    def test_blurry(self):
        import cv2
        self.assertIn("blurry", self.reason(cv2.GaussianBlur(synthetic.face(P1), (0, 0), 6)))

    def test_two_faces(self):
        import cv2
        two = np.hstack([cv2.resize(synthetic.face(P1), (360, 360)), cv2.resize(synthetic.face(P2), (360, 360))])
        self.assertIn("More than one", self.reason(two))

    def test_not_frontal(self):
        import cv2
        img = synthetic.face(P1)
        M = cv2.getRotationMatrix2D((240, 240), 26, 1.0)
        self.assertIn("Face the camera", self.reason(cv2.warpAffine(img, M, (480, 480), borderMode=cv2.BORDER_REPLICATE)))


class MatchingTests(unittest.TestCase):
    V = config.MODEL_VERSION_SYNTHETIC

    def score(self, a, b):
        return vision.compare(embed(a).tolist(), embed(b).tolist())

    def test_same_person_matches(self):
        for seed in providers.SYNTHETIC_PEOPLE.values():
            s = self.score(synthetic.face(seed, 1), synthetic.face(seed, 2))
            self.assertEqual(vision.outcome(s, self.V), "match", f"seed {seed} score {s:.3f}")

    def test_different_people_do_not_match(self):
        seeds = list(providers.SYNTHETIC_PEOPLE.values())
        for i, a in enumerate(seeds):
            for b in seeds[i + 1:]:
                s = self.score(synthetic.face(a, 1), synthetic.face(b, 2))
                self.assertEqual(vision.outcome(s, self.V), "no_match", f"{a} vs {b} score {s:.3f}")

    def test_borderline_is_unsure(self):
        s = self.score(synthetic.face(P1, 1), synthetic.blend(P1, P2, 0.35, 2))
        self.assertEqual(vision.outcome(s, self.V), "unsure", f"score {s:.3f}")

    def test_three_outcomes_from_thresholds(self):
        t = config.THRESHOLDS[config.MODEL_VERSION_SFACE]
        self.assertEqual(vision.outcome(t["match"], config.MODEL_VERSION_SFACE), "match")
        self.assertEqual(vision.outcome((t["match"] + t["no_match"]) / 2, config.MODEL_VERSION_SFACE), "unsure")
        self.assertEqual(vision.outcome(t["no_match"] - 0.01, config.MODEL_VERSION_SFACE), "no_match")

    def test_real_sface_embedding_shape(self):
        det, sf, _ = Engines.get()
        img = synthetic.face(P1)
        v = sf.embed(img, vision.check_quality(img, det.detect(img)))
        self.assertEqual(v.shape, (128,))
        self.assertAlmostEqual(float(np.linalg.norm(v)), 1.0, places=4)


class LivenessTests(unittest.TestCase):
    def setUp(self):
        det = Engines.get()[0]
        img = synthetic.face(P1)
        self.face = vision.check_quality(img, det.detect(img))

    def test_3d_face_passes(self):
        self.assertEqual(vision.liveness(synthetic.depth_live(), self.face), "passed")

    def test_flat_photo_fails(self):
        self.assertEqual(vision.liveness(synthetic.depth_flat(), self.face), "failed")

    def test_no_depth_is_not_available(self):
        self.assertEqual(vision.liveness(None, self.face), "not_available")


class ServerTests(unittest.TestCase):
    SECRET = "test-secret"

    @classmethod
    def setUpClass(cls):
        state = State("replay")
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(state, cls.SECRET))
        cls.url = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def call(self, path, body=None, secret=SECRET):
        req = urllib.request.Request(self.url + path, data=None if body is None else json.dumps(body).encode(), method="GET" if body is None else "POST")
        if secret:
            req.add_header(config.SECRET_HEADER, secret)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_secret_required(self):
        self.assertEqual(self.call("/status", secret="")[0], 401)
        self.assertEqual(self.call("/status", secret="wrong")[0], 401)

    def test_status_reports_replay_honestly(self):
        code, s = self.call("/status")
        self.assertEqual(code, 200)
        self.assertEqual(s["provider"], "replay")
        self.assertFalse(s["depth_available"])
        self.assertTrue(s["model_loaded"])

    def test_capture_and_compare_end_to_end(self):
        self.call("/replay/select", {"person": "demo-person-1"})
        _, a = self.call("/capture-embedding", {})
        _, b = self.call("/capture-embedding", {})
        self.assertEqual(a["liveness"], "not_available")
        self.assertNotIn("image", json.dumps(a))
        _, same = self.call("/compare", {"template": a["embedding"], "embedding": b["embedding"], "model_version": a["model_version"]})
        self.assertEqual(same["result"], "match")
        self.call("/replay/select", {"person": "demo-person-3"})
        _, c = self.call("/capture-embedding", {})
        _, diff = self.call("/compare", {"template": a["embedding"], "embedding": c["embedding"], "model_version": a["model_version"]})
        self.assertEqual(diff["result"], "no_match")


class NoImagesOnDiskTests(unittest.TestCase):
    def test_capture_writes_no_files(self):
        root = Path(__file__).resolve().parent.parent
        before = {p for p in root.rglob("*") if ".venv" not in p.parts and "__pycache__" not in p.parts}
        p = providers.ReplayProvider(); p.open()
        det, sf, syn = Engines.get()
        eng = vision.Engine.__new__(vision.Engine)
        eng.provider, eng.detector, eng.sface, eng.embedder = p, det, sf, syn
        eng.capture()
        after = {p for p in root.rglob("*") if ".venv" not in p.parts and "__pycache__" not in p.parts}
        self.assertEqual(after - before, set())


if __name__ == "__main__":
    unittest.main()
