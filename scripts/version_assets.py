#!/usr/bin/env python3
"""Stamp the site's own CSS and JS links in index.html with a version: ?v=<first 8 hex of the file's sha256>.

GitHub Pages tells browsers to keep files for 10 minutes, so after a deploy a visitor could get the new
index.html with an old radar.js (or the other way round). With the version in the link, a changed file
gets a new URL and is fetched fresh, while unchanged files stay cached.

    python3 scripts/version_assets.py          # check: exit 1 and list what's stale
    python3 scripts/version_assets.py --write  # update index.html

Run --write after changing anything under static/css or static/js.
"""

import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
LINK = re.compile(r'((?:src|href)=")(static/(?:css|js)/[^"?]+\.(?:css|js))(?:\?v=[0-9a-f]*)?(")')


def stamp(match: re.Match) -> str:
    path = match.group(2)
    digest = hashlib.sha256((ROOT / path).read_bytes()).hexdigest()[:8]
    return f"{match.group(1)}{path}?v={digest}{match.group(3)}"


def main() -> int:
    old = INDEX.read_text(encoding="utf-8")
    new = LINK.sub(stamp, old)
    if "--write" in sys.argv[1:]:
        if new != old:
            INDEX.write_text(new, encoding="utf-8")
        print(f"index.html: {len(LINK.findall(new))} links versioned")
        return 0
    stale = [m.group(2) for m, n in zip(LINK.finditer(old), LINK.finditer(new)) if m.group(0) != n.group(0)]
    if stale:
        print("stale versions in index.html (run with --write): " + ", ".join(stale))
        return 1
    print("index.html versions match the files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
