"""Vercel Python Serverless Function: POST /api/import-docx"""

import base64
import json
import os
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from docx_importer import parse_docx_to_project


class handler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0:
                return self._send_json(400, {"ok": False, "error": "File .docx kosong."})
            raw = self.rfile.read(length)
            ctype = (self.headers.get("Content-Type") or "").lower()
            filename = urllib.parse.unquote(self.headers.get("X-Filename") or "Dokumen.docx")

            if "application/json" in ctype:
                payload = json.loads(raw.decode("utf-8"))
                filename = payload.get("filename") or filename
                docx_bytes = base64.b64decode(payload.get("base64") or "")
            else:
                docx_bytes = raw

            result = parse_docx_to_project(docx_bytes, filename=filename)
            return self._send_json(200, result)
        except Exception as e:
            return self._send_json(400, {"ok": False, "error": f"Gagal membaca file .docx: {e}"})
