#!/usr/bin/env python3
"""Concatenate _src parts into the single-file app: work/nihongo-pen/index.html"""
import pathlib

root = pathlib.Path(__file__).parent
parts = ["_src/01_head.html", "_src/02_body.html", "_src/03_data.js", "_src/04_app.js"]
html = "".join((root / p).read_text(encoding="utf-8") for p in parts)
if not html.lstrip().startswith("<!DOCTYPE"):
    raise SystemExit("head part must start with <!DOCTYPE html>")
if not html.rstrip().endswith("</html>"):
    raise SystemExit("last part must end with </html>")
out = root / "index.html"
out.write_text(html, encoding="utf-8")
print(f"wrote {out} · {len(html):,} chars · {html.count(chr(10)):,} lines")
