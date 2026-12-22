"""
SkripsiFormat Local Web Server (Python 3.14 standard library, zero dependencies).
Serves the SPA frontend and provides:
  - POST /api/export-docx : Generates native Word-compliant OOXML .docx
  - GET  /api/doi?doi=... : Proxies CrossRef metadata lookup for quick DOI fill
"""

import json
import mimetypes
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from docx_engine import build_docx_bytes
from docx_importer import parse_docx_to_project

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(ROOT_DIR, "static")
PORT = int(os.environ.get("PORT", "8765"))

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")


def fetch_crossref_doi(doi: str):
    clean = re.sub(r"^https?://(dx\.)?doi\.org/", "", doi.strip(), flags=re.I)
    url = f"https://api.crossref.org/works/{urllib.parse.quote(clean)}"
    req = urllib.request.Request(url, headers={"User-Agent": "SkripsiFormat/1.0 (mailto:admin@skripsiformat.local)"})
    with urllib.request.urlopen(req, timeout=8) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    msg = payload.get("message") or {}

    authors = []
    for a in msg.get("author") or []:
        if a.get("name"):
            authors.append({"firstName": "", "lastName": a["name"], "isInstitution": True})
        else:
            authors.append({"firstName": a.get("given", ""), "lastName": a.get("family", "")})

    year = ""
    for key in ("published-print", "published-online", "issued", "created"):
        parts = ((msg.get(key) or {}).get("date-parts") or [[]])[0]
        if parts:
            year = str(parts[0])
            break

    cr_type = (msg.get("type") or "").lower()
    ref_type = "journal"
    if "book-chapter" in cr_type:
        ref_type = "book_chapter"
    elif "book" in cr_type or "monograph" in cr_type:
        ref_type = "book"
    elif "proceedings" in cr_type:
        ref_type = "proceedings"

    return {
        "type": ref_type,
        "authors": authors or [{"firstName": "", "lastName": ""}],
        "year": year or "t.t.",
        "title": ((msg.get("title") or [""])[0] or "").strip(),
        "sourceName": ((msg.get("container-title") or [""])[0] or "").strip(),
        "volume": str(msg.get("volume") or ""),
        "issue": str(msg.get("issue") or ""),
        "pages": str(msg.get("page") or ""),
        "publisher": str(msg.get("publisher") or ""),
        "doi": clean,
    }


class SkripsiHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        print(f"[SkripsiFormat] {self.address_string()} - {format % args}")

    def _send_json(self, code: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/health":
            return self._send_json(200, {"ok": True, "service": "SkripsiFormat UPI 2024"})

        if parsed.path == "/api/config":
            env_url = os.environ.get("SUPABASE_URL", "").strip()
            env_key = os.environ.get("SUPABASE_ANON_KEY", "").strip()
            env_file = os.path.join(ROOT_DIR, ".env")
            if (not env_url or not env_key) and os.path.isfile(env_file):
                with open(env_file, "r", encoding="utf-8") as ef:
                    for line in ef:
                        line = line.strip()
                        if not line or line.startswith("#") or "=" not in line:
                            continue
                        k, v = line.split("=", 1)
                        k, v = k.strip(), v.strip().strip('"').strip("'")
                        if k == "SUPABASE_URL" and not env_url:
                            env_url = v
                        elif k == "SUPABASE_ANON_KEY" and not env_key:
                            env_key = v
            return self._send_json(200, {"supabaseUrl": env_url, "supabaseAnonKey": env_key})

        if parsed.path == "/api/doi":
            qs = urllib.parse.parse_qs(parsed.query)
            doi = (qs.get("doi") or [""])[0]
            if not doi:
                return self._send_json(400, {"ok": False, "error": "Parameter DOI kosong."})
            try:
                item = fetch_crossref_doi(doi)
                return self._send_json(200, {"ok": True, "item": item})
            except urllib.error.HTTPError:
                return self._send_json(404, {"ok": False, "error": "DOI tidak ditemukan di CrossRef. Silakan input manual."})
            except Exception as e:
                return self._send_json(502, {"ok": False, "error": f"Gagal menghubungi CrossRef ({e}). Silakan input manual."})

        # Serve static files
        rel_path = parsed.path.lstrip("/") or "index.html"
        full_path = os.path.normpath(os.path.join(STATIC_DIR, rel_path))
        if not full_path.startswith(STATIC_DIR) or not os.path.isfile(full_path):
            full_path = os.path.join(STATIC_DIR, "index.html")

        mime, _ = mimetypes.guess_type(full_path)
        with open(full_path, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/import-docx":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0:
                    return self._send_json(400, {"ok": False, "error": "File .docx kosong."})
                raw = self.rfile.read(length)
                filename = urllib.parse.unquote(self.headers.get("X-Filename") or "Dokumen.docx")
                result = parse_docx_to_project(raw, filename=filename)
                return self._send_json(200, result)
            except Exception as e:
                return self._send_json(400, {"ok": False, "error": f"Gagal membaca file .docx: {e}"})
        if parsed.path == "/api/export-docx":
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
                return self._send_json(500, {"ok": False, "error": f"Gagal membuat .docx: {e}"})
            return

        self._send_json(404, {"ok": False, "error": "Endpoint tidak ditemukan"})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), SkripsiHandler)
    print(f"SkripsiFormat UPI 2024 berjalan di http://127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer dihentikan.")
