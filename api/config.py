"""Vercel Python Serverless Function: GET /api/config
Exposes public Supabase URL & Anon Key from Vercel Environment Variables.
(Anon Key is safe for browser use because PostgreSQL RLS enforces per-user access.)
"""

import json
import os
from http.server import BaseHTTPRequestHandler


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        payload = {
            "supabaseUrl": os.environ.get("SUPABASE_URL", "").strip(),
            "supabaseAnonKey": os.environ.get("SUPABASE_ANON_KEY", "").strip(),
        }
        body = json.dumps(payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
