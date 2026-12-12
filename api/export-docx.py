"""Vercel Python Serverless Function: POST /api/export-docx"""

import json
import os
import re
import sys
from http.server import BaseHTTPRequestHandler

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from docx_engine import build_docx_bytes


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8"))
            project = payload.get("project") or {}
            options = payload.get("options") or {}
            docx_bytes = build_docx_bytes(project, options)

            author = re.sub(r"[^a-zA-Z0-9_-]+", "_", (project.get("metadata") or {}).get("authorName") or "Mahasiswa")
            nim = re.sub(r"[^a-zA-Z0-9_-]+", "", (project.get("metadata") or {}).get("nim") or "")
            mode = (project.get("mode") or "skripsi").capitalize()
            filename = f"{mode}_{author}_{nim}.docx" if nim else f"{mode}_{author}.docx"

            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.send_header("Content-Length", str(len(docx_bytes)))
            self.end_headers()
            self.wfile.write(docx_bytes)
        except Exception as e:
            body = json.dumps({"ok": False, "error": f"Gagal membuat .docx: {e}"}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
