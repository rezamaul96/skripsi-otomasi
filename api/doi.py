"""Vercel Python Serverless Function: GET /api/doi?doi=..."""

import json
import re
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler


def fetch_crossref_doi(doi: str):
    clean = re.sub(r"^https?://(dx\.)?doi\.org/", "", doi.strip(), flags=re.I)
    url = f"https://api.crossref.org/works/{urllib.parse.quote(clean)}"
    req = urllib.request.Request(url, headers={"User-Agent": "SkripsiFormat/1.0 (mailto:admin@skripsiformat.app)"})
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


class handler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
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
