#!/usr/bin/env python3
"""
Prism Trade - Official Antigravity CLI (`agy -p`) Local OpenAI-Compatible Bridge.
Allows the Dockerized Golang engine to invoke Antigravity's headless print mode
using the host user's authenticated Antigravity quota.
"""

import ipaddress
import json
import os
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

AGY_BIN = os.environ.get("AGY_BIN", "/home/popmusicbbq/.local/bin/agy")
BRIDGE_PORT = int(os.environ.get("AGY_BRIDGE_PORT", "8090"))
BRIDGE_TOKEN = os.environ.get("AGY_BRIDGE_TOKEN", "prism-agy-local-bridge-2026")
WORK_DIR = "/tmp/prism-agy-headless"

os.makedirs(WORK_DIR, exist_ok=True)

ALLOWED_NETS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("192.168.0.0/16"),
]


def is_allowed_ip(ip_str: str) -> bool:
    try:
        if ip_str.startswith("::ffff:"):
            ip_str = ip_str[7:]
        addr = ipaddress.ip_address(ip_str)
        return any(addr in net for net in ALLOWED_NETS)
    except ValueError:
        return False


def cleanup_transient_conversation(conv_id: str) -> None:
    if not conv_id:
        return

    def _clean():
        time.sleep(1.0)
        try:
            subprocess.run(
                [AGY_BIN, "conversations", "clean", "-y", conv_id],
                cwd=WORK_DIR,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=10,
            )
        except Exception:
            pass

    threading.Thread(target=_clean, daemon=True).start()


class AgyBridgeHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _check_auth(self) -> bool:
        client_ip = self.client_address[0]
        if not is_allowed_ip(client_ip):
            self._send_json(403, {"error": f"Forbidden client IP: {client_ip}"})
            return False
        auth = self.headers.get("Authorization", "")
        if BRIDGE_TOKEN and auth != f"Bearer {BRIDGE_TOKEN}":
            self._send_json(401, {"error": "Invalid or missing bridge token"})
            return False
        return True

    def do_GET(self):
        if self.path == "/health":
            self._send_json(200, {"status": "ok", "agy_bin": AGY_BIN})
            return
        if not self._check_auth():
            return
        if self.path.startswith("/v1/models"):
            try:
                proc = subprocess.run(
                    [AGY_BIN, "models"],
                    cwd=WORK_DIR,
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
                models = []
                for line in proc.stdout.splitlines():
                    parts = line.strip().split()
                    if parts and (
                        parts[0].startswith("gemini-") or parts[0].startswith("claude-")
                    ):
                        models.append({"id": parts[0], "object": "model"})
                self._send_json(200, {"object": "list", "data": models})
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        if not self._check_auth():
            return
        if not self.path.startswith("/v1/chat/completions"):
            self._send_json(404, {"error": "Not found"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length).decode("utf-8"))
        model = body.get("model") or "gemini-4-hydrogen-low"
        messages = body.get("messages") or []

        prompt_parts = []
        for msg in messages:
            role = msg.get("role", "user").upper()
            content = msg.get("content", "")
            prompt_parts.append(f"[{role}]\n{content}")
        combined_prompt = (
            "IMPORTANT: Do NOT call any tools or read any files. "
            "Answer directly and strictly in pure JSON format only.\n\n"
            + "\n\n".join(prompt_parts)
        )

        cmd = [
            AGY_BIN,
            "-p",
            combined_prompt,
            "--model",
            model,
            "--disable-slash-commands",
            "--output-format",
            "json",
            "--print-timeout",
            "55s",
        ]

        try:
            proc = subprocess.run(
                cmd,
                cwd=WORK_DIR,
                capture_output=True,
                text=True,
                timeout=62,
            )
            if proc.returncode != 0:
                err_msg = (proc.stderr or proc.stdout or "agy exited non-zero").strip()
                self._send_json(502, {"error": f"agy headless error: {err_msg}"})
                return

            envelope = json.loads(proc.stdout.strip().splitlines()[-1])
            conv_id = envelope.get("conversation_id", "")
            cleanup_transient_conversation(conv_id)

            if envelope.get("status") != "SUCCESS":
                self._send_json(502, {"error": envelope.get("error", "agy non-success")})
                return

            reply_text = envelope.get("response", "").strip()
            usage = envelope.get("usage") or {}
            self._send_json(
                200,
                {
                    "id": f"chatcmpl-{uuid.uuid4().hex[:12]}",
                    "object": "chat.completion",
                    "created": int(time.time()),
                    "model": model,
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": reply_text},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {
                        "prompt_tokens": usage.get("input_tokens", 0),
                        "completion_tokens": usage.get("output_tokens", 0),
                        "total_tokens": usage.get("total_tokens", 0),
                    },
                },
            )
        except Exception as exc:
            self._send_json(500, {"error": f"bridge exception: {exc}"})

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", BRIDGE_PORT), AgyBridgeHandler)
    print(f"[agy-bridge] listening on port {BRIDGE_PORT} (RFC1918/localhost only)", flush=True)
    server.serve_forever()
