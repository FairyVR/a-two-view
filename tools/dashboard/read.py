#!/usr/bin/env python3
"""Pull the readable parts out of the saved dashboard files (see fetch.py). Text only.

    python3 -I tools/dashboard/read.py routes               which file serves which page
    python3 -I tools/dashboard/read.py templates 29 30      HTML templates in nodes/chunks
    python3 -I tools/dashboard/read.py calls 0 29           API calls with params and body
    python3 -I tools/dashboard/read.py calls                every API call in the bundle

A name is a file's first dot-separated part: "29" for nodes/29.<hash>.js, or a chunk name.
Set A2VIEW_DASHBOARD to read a folder other than ~/.cache/a-two-view/dashboard.
"""
import os
import re
import sys
from pathlib import Path

ROOT = Path(os.environ.get("A2VIEW_DASHBOARD", Path.home() / ".cache/a-two-view/dashboard")) / "_app/immutable"


def show(line):
    # The bundle is untrusted: drop control characters so it cannot drive the terminal.
    print(re.sub(r"[\x00-\x1f\x7f-\x9f]", "", line))


def files(names):
    for sub in ("nodes", "chunks", "entry"):
        if not (ROOT / sub).is_dir():
            continue
        for file in sorted((ROOT / sub).iterdir()):
            if not names or file.name.split(".")[0] in names:
                yield sub, file, file.read_text(encoding="utf-8", errors="replace")


def routes():
    for _, _, text in files([]):
        found = re.search(r'\{"/":\[.*?\}\s*[,;)]', text, re.S)
        if found:
            # A value is the page node then layout and error arrays, like [5,[0],[1]] or [~3,[0,1]].
            for route, nodes in re.findall(r'"(/[^"]*)":\[((?:[^\[\]"]|\[[^\[\]"]*\])*)\]', found.group(0)):
                show(f"{route:62} {nodes}")


def templates(names):
    for sub, file, text in files(names):
        imports = sorted(set(re.findall(r"chunks/([\w-]+)\.", text)))
        print()
        show(f"===== {sub}/{file.name} ({len(text)} bytes); imports: {imports}")
        # A string literal that starts with a tag and ends at its own unescaped quote.
        for found in re.finditer(r"""([`'"])(<(?:!>|[a-zA-Z])(?:\\.|(?!\1)[^\\])*?)\1\s*[,)]""", text):
            html = re.sub(r"\s+", " ", found.group(2))
            if len(html) > 25:
                show(f"  • {html[:2000]}")


def calls(names):
    for sub, file, text in files(names):
        for found in re.finditer(r'\.(GET|POST|PUT|PATCH|DELETE)\(\s*"(/v\d/[^"]+)"', text):
            tail = text[found.end():found.end() + 500]
            depth, end, quote, escaped = 1, len(tail), None, False
            # shortcut: a `template ${expr}` is treated as plain text; fine for the options seen so far.
            for index, char in enumerate(tail):
                if quote:
                    if escaped:
                        escaped = False
                    elif char == "\\":
                        escaped = True
                    elif char == quote:
                        quote = None
                    continue
                if char in "\"'`":
                    quote = char
                    continue
                depth += char in "([{"
                depth -= char in ")]}"
                if depth == 0:
                    end = index
                    break
            options = re.sub(r"\s+", " ", tail[:end])
            show(f"{sub}/{file.name.split('.')[0]:>9} {found.group(1):6} {found.group(2)}  {options}")


if __name__ == "__main__":
    command, names = (sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
    if command not in ("routes", "templates", "calls") or not ROOT.is_dir():
        sys.exit(__doc__ if ROOT.is_dir() else f"No saved dashboard files under {ROOT}. Run fetch.py first.")
    if command == "routes":
        routes()
    else:
        (templates if command == "templates" else calls)(names)
