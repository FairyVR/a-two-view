#!/usr/bin/env python3
"""Open a UI pack in an ordinary browser with fake data: no app build, no API key.

    python3 tools/preview/preview.py [port]      (default 8765)
    then open http://127.0.0.1:8765/classic/index.html

It serves ui/ and adds a stand-in for the app's commands (stub.js) to every page.
endpoint_call answers from tools/preview/fixtures/*.json, keyed by endpoint id.
The real app is stricter in one way: its content security policy is not applied here.
"""
import json
import sys
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
UI = (ROOT / "ui").resolve()
TAG = b'<script src="/__preview/stub.js"></script>'


def data():
    fixtures = {}
    for file in sorted((HERE / "fixtures").glob("*.json")):
        fixtures.update(json.loads(file.read_text(encoding="utf-8")))
    packs = []
    for file in sorted((ROOT / "ui").glob("*/pack.json")):
        packs.append({"id": file.parent.name, **json.loads(file.read_text(encoding="utf-8"))})
    registry = json.loads((ROOT / "crates/core/endpoints.json").read_text(encoding="utf-8"))
    return {"fixtures": fixtures, "packs": packs, "registry": registry, "grants": grants()}


def grants():
    """Commands each window may call, from crates/app/capabilities/*.json ("allow-fleet-logo" -> fleet_logo)."""
    found = {}
    for file in sorted((ROOT / "crates/app/capabilities").glob("*.json")):
        capability = json.loads(file.read_text(encoding="utf-8"))
        names = [p.removeprefix("allow-").replace("-", "_") for p in capability["permissions"] if p.startswith("allow-")]
        for window in capability["windows"]:
            found.setdefault(window, []).extend(names)
    return found


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/__preview/wait":
            # The page's load event waits for this, which holds back a headless screenshot.
            ms = query or "0"
            if not (ms.isascii() and ms.isdigit()):
                return self.send_error(400, "wait takes milliseconds as a whole number")
            time.sleep(min(int(ms), 20000) / 1000)
            return self.reply(b"", "text/javascript")
        if path == "/__preview/stub.js":
            return self.reply((HERE / "stub.js").read_bytes(), "text/javascript")
        if path == "/__preview/data.json":
            return self.reply(json.dumps(data()).encode(), "application/json")
        file = Path(self.translate_path(path)).resolve()
        if self.refused(file):
            return self.send_error(404)
        if file.suffix == ".html" and file.is_file():
            return self.reply(file.read_bytes().replace(b"<head>", b"<head>" + TAG, 1), "text/html")
        return super().do_GET()

    def do_HEAD(self):
        if self.refused(Path(self.translate_path(self.path.partition("?")[0])).resolve()):
            return self.send_error(404)
        return super().do_HEAD()

    @staticmethod
    def refused(file):
        # A symlink inside ui/ must not let the server hand out files from elsewhere.
        # Folders are refused too: serving one would pick its index file without this check.
        return not file.is_relative_to(UI) or file.is_dir()

    def reply(self, body, kind):
        self.send_response(200)
        self.send_header("content-type", f"{kind}; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.send_header("cache-control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("cache-control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(UI)))
    print(f"Preview: http://127.0.0.1:{port}/classic/index.html", flush=True)
    server.serve_forever()
