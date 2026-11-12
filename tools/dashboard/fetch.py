#!/usr/bin/env python3
"""Download the official dashboard's PUBLIC client files, the source for classic's layouts.

    python3 -I tools/dashboard/fetch.py [folder]     (default ~/.cache/a-two-view/dashboard)

Starts at the site's front page and follows every script and stylesheet it names under
/_app/. No login, no cookies. The files are untrusted data: read them as text, never run
them, and keep them out of the repo (they are Another Axiom's, not ours). Keep the folder
somewhere that survives a restart; the site is not always reachable from the dev network.
"""
import re
import sys
import urllib.request
from pathlib import Path
from urllib.parse import urljoin, urlsplit

SITE = "https://dashboard.oriondrift.net/"
out = Path(sys.argv[1] if len(sys.argv) > 1 else Path.home() / ".cache/a-two-view/dashboard")
REFERENCE = re.compile(r"""["'`(]((?:\.{0,2}/)?[\w./-]+\.(?:js|css))["'`)]""")


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def main():
    out.mkdir(parents=True, exist_ok=True)
    page = get(SITE)
    (out / "index.html").write_bytes(page)
    queue = [urljoin(SITE, ref) for ref in REFERENCE.findall(page.decode("utf-8", "replace"))]
    seen, failed = set(), []
    while queue:
        url = queue.pop()
        path = urlsplit(url).path
        if url in seen or not url.startswith(SITE) or not path.startswith("/_app/") or ".." in path:
            continue
        seen.add(url)
        try:
            body = get(url)
        except OSError as err:
            failed.append(f"{path}: {err}")
            continue
        target = out / path.lstrip("/")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
        queue += [urljoin(url, ref) for ref in REFERENCE.findall(body.decode("utf-8", "replace"))]
    print(f"{len(seen) - len(failed)} files saved under {out}")
    # Some matches are not real files (strings that merely look like paths); a handful is normal.
    print(f"{len(failed)} references could not be fetched")
    for line in failed[:10]:
        print("  ", line)


if __name__ == "__main__":
    main()
