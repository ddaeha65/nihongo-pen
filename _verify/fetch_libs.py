#!/usr/bin/env python3
"""Fetch missing shared libs (Debian trixie .deb) into a local root without root access."""
import io, lzma, os, sys, tarfile, urllib.request, pathlib, re

MIRROR = "https://deb.debian.org/debian"
SUITE = "trixie"
OUT = pathlib.Path("/workspace/tmp/libroot")
PKGS = ["libnspr4", "libnss3", "libatk1.0-0t64", "libatk-bridge2.0-0t64", "libdbus-1-3",
        "libxcomposite1", "libxdamage1", "libxfixes3", "libxrandr2", "libxkbcommon0",
        "libasound2t64", "libatspi2.0-0t64", "libcups2t64", "libpango-1.0-0", "libpangocairo-1.0-0",
        "libcairo2", "libxcb1", "libxi6", "libxtst6", "libdrm2", "libgbm1",
        "libxrender1", "libxext6", "libfontconfig1", "libfreetype6", "libpixman-1-0",
        "libpng16-16t64", "libharfbuzz0b", "libgraphite2-3", "libthai0", "libdatrie1",
        "libfribidi0", "libxcb-render0", "libxcb-shm0", "libsm6", "libice6",
        "libwayland-client0", "libwayland-server0", "libxkbcommon-x11-0", "libepoxy0",
        "libgdk-pixbuf-2.0-0", "libgtk-3-0t64", "libx11-6", "libxcb-util1"]

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()

def ar_entries(data):
    assert data[:8] == b"!<arch>\n", "not an ar archive"
    off = 8
    while off + 60 <= len(data):
        hdr = data[off:off+60]
        name = hdr[:16].decode().strip().rstrip("/")
        size = int(hdr[48:58].decode().strip())
        body = data[off+60:off+60+size]
        yield name, body
        off += 60 + size + (size % 2)

def main():
    idx_url = f"{MIRROR}/dists/{SUITE}/main/binary-amd64/Packages.xz"
    print("fetching index…", flush=True)
    idx = lzma.decompress(get(idx_url)).decode("utf-8", "replace")
    entries = {}
    for block in idx.split("\n\n"):
        name = re.search(r"^Package: (.+)$", block, re.M)
        fn = re.search(r"^Filename: (.+)$", block, re.M)
        if name and fn:
            entries[name.group(1)] = fn.group(1)
    OUT.mkdir(parents=True, exist_ok=True)
    for p in PKGS:
        if p not in entries:
            print("  skip (not in index):", p); continue
        url = f"{MIRROR}/{entries[p]}"
        try:
            data = get(url)
        except Exception as e:
            print("  fail", p, e); continue
        got = False
        for name, body in ar_entries(data):
            if not name.startswith("data.tar"):
                continue
            with tarfile.open(fileobj=io.BytesIO(body), mode="r:*") as tf:
                for m in tf.getmembers():
                    if m.isfile() or m.issym():
                        try:
                            tf.extract(m, OUT, filter="tar")
                        except TypeError:
                            tf.extract(m, OUT)
            got = True
        print(("  ok   " if got else "  nodata ") + p)

if __name__ == "__main__":
    main()
