"""Local HTTP sidecar. Listens on 127.0.0.1 only and needs the shared secret header.

GET  /status             provider, device, depth, model loaded
POST /capture-embedding  short burst -> {embedding, liveness, model_version}; never images
POST /compare            {template, embedding, model_version} -> {score, result}
POST /replay/select      replay provider only: choose which fictional person is "in view"
"""
from __future__ import annotations

import hmac
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import config, providers, vision


class State:
    def __init__(self, provider_name: str):
        self.lock = threading.Lock()
        self.provider = None
        self.notes = []
        self.engine = None
        self.model_error = None
        try:
            self.provider, self.notes = providers.choose(provider_name)
        except providers.ProviderUnavailable as e:
            self.notes = [str(e)]
        if self.provider:
            synthetic = isinstance(self.provider, providers.ReplayProvider) and self.provider.kind == "synthetic"
            try:
                self.engine = vision.Engine(self.provider, use_synthetic_embedder=synthetic)
            except FileNotFoundError as e:
                self.model_error = str(e)

    def status(self) -> dict:
        d = {
            "ok": True,
            "provider": self.provider.name if self.provider else "none",
            "device": self.provider.device_name if self.provider else "",
            "depth_available": bool(self.provider and self.provider.depth_available),
            "model_loaded": self.engine is not None,
            "model_version": self.engine.embedder.version if self.engine else None,
            "model_error": self.model_error,
            "fallback_notes": self.notes,
            "demo": True,
        }
        if self.provider:
            info = self.provider.info()
            d["warnings"] = info.get("warnings", [])
            for k in ("replay_kind", "replay_people", "replay_person"):
                if k in info:
                    d[k] = info[k]
        return d


def make_handler(state: State, secret: str):
    class Handler(BaseHTTPRequestHandler):
        server_version = "SafeScanCamera/0.1"

        def log_message(self, fmt, *args):  # method, path and status only: never bodies
            sys.stderr.write(f"camera-sidecar {self.command} {self.path.split('?')[0]} {args[1] if len(args) > 1 else ''}\n")

        def _send(self, code: int, body: dict):
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _authorised(self) -> bool:
            got = self.headers.get(config.SECRET_HEADER, "")
            if secret and hmac.compare_digest(got.encode(), secret.encode()):
                return True
            self._send(401, {"error": "unauthorised", "message": "missing or wrong shared secret"})
            return False

        def _body(self) -> dict:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 256 * 1024:
                raise ValueError("request too large")
            return json.loads(self.rfile.read(n) or b"{}")

        def do_GET(self):
            if not self._authorised():
                return
            if self.path == "/status":
                return self._send(200, state.status())
            self._send(404, {"error": "not_found"})

        def do_POST(self):
            if not self._authorised():
                return
            try:
                body = self._body()
            except (ValueError, json.JSONDecodeError):
                return self._send(400, {"error": "bad_request"})
            if self.path == "/capture-embedding":
                if state.engine is None:
                    return self._send(503, {"error": "camera_unavailable", "message": state.model_error or "No camera is available.", **state.status()})
                with state.lock:
                    try:
                        r = state.engine.capture()
                    except vision.QualityRejected as e:
                        return self._send(422, {"error": "quality_rejected", "message": str(e)})
                    except Exception:
                        return self._send(503, {"error": "camera_unavailable", "message": "The camera stopped responding. Check the cable and try again."})
                r["provider"] = state.provider.name
                return self._send(200, r)
            if self.path == "/compare":
                try:
                    score = vision.compare(body["template"], body["embedding"])
                    version = body.get("model_version") or config.MODEL_VERSION_SFACE
                    return self._send(200, {"score": round(score, 4), "result": vision.outcome(score, version), "thresholds": config.THRESHOLDS[version]})
                except (KeyError, ValueError, TypeError) as e:
                    return self._send(400, {"error": "bad_request", "message": str(e)})
            if self.path == "/replay/select":
                p = state.provider
                if not isinstance(p, providers.ReplayProvider):
                    return self._send(409, {"error": "not_replay", "message": "Only the replay provider has selectable people."})
                try:
                    p.select(str(body.get("person", "")))
                except ValueError as e:
                    return self._send(400, {"error": "bad_request", "message": str(e)})
                return self._send(200, {"ok": True, "replay_person": p.current})
            self._send(404, {"error": "not_found"})

    return Handler


def serve(port: int = config.PORT, provider_name: str = config.PROVIDER, secret: str = config.SECRET):
    if not secret:
        sys.exit("FACE_SIDECAR_SECRET is not set. The SafeScan backend passes it when it starts the sidecar.")
    state = State(provider_name)
    httpd = ThreadingHTTPServer((config.HOST, port), make_handler(state, secret))
    s = state.status()
    print(f"SafeScan camera sidecar (DEMO) on http://{config.HOST}:{port}  provider={s['provider']} device={s['device']!r} depth={s['depth_available']} model={s['model_version']}", flush=True)
    for n in s["fallback_notes"]:
        print("  note:", n, flush=True)
    try:
        httpd.serve_forever()
    finally:
        if state.provider:
            state.provider.close()
    return httpd


if __name__ == "__main__":
    serve()
