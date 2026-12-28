"""Make the always-on demo site: the same pages, with no server behind them.

Run:  python scripts/build_demo_site.py
Then: serve the dist-demo folder. Needs nothing outside Python's standard library.

Set WOBBLE_LIVE_URL to hand visitors to a different live server.
"""
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "demo-site"
OUT = ROOT / "dist-demo"
LIVE = (os.getenv("WOBBLE_LIVE_URL") or "https://learnwithwobble.onrender.com").rstrip("/")

CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; "
    f"img-src 'self' data: {LIVE}; font-src 'self'; media-src 'self' blob:; connect-src 'self' {LIVE}; "
    "object-src 'none'; base-uri 'self'; form-action 'self'"
)


def put_before(page: str, anchor: str, extra: str) -> str:
    if page.count(anchor) != 1:
        raise SystemExit(f"static/index.html changed: expected one {anchor!r}, found {page.count(anchor)}.")
    return page.replace(anchor, extra + anchor)


def main() -> None:
    shutil.rmtree(OUT, ignore_errors=True)
    shutil.copytree(ROOT / "static", OUT)
    clips = OUT / "api" / "demo" / "audio"
    clips.mkdir(parents=True)
    for clip in sorted((SITE / "audio").glob("*.mp3")):
        shutil.copy(clip, clips / clip.name)
    for name in ("static-host.js", "handoff.css"):
        shutil.copy(SITE / name, OUT / name)
    shutil.copy(SITE / "content.json", OUT / "demo-content.json")

    page = (OUT / "index.html").read_text(encoding="utf-8")
    page = put_before(page, "</head>",
                      f'  <meta http-equiv="Content-Security-Policy" content="{CSP}">\n'
                      '  <meta name="referrer" content="no-referrer">\n'
                      f'  <meta name="wobble-live" content="{LIVE}">\n'
                      '  <link rel="stylesheet" href="handoff.css">\n')
    page = put_before(page, '  <script src="icons.js',
                      (SITE / "handoff.html").read_text(encoding="utf-8") + '\n  <script src="static-host.js"></script>\n')
    note = "prerecorded audio, and sample transcripts—zero live recording or AI calls."
    if page.count(note) != 1:
        raise SystemExit("static/index.html changed: the walkthrough note was not found.")
    page = page.replace(note, note + " The sample voices are synthetic stand-ins, not Sarvam's.")
    (OUT / "index.html").write_text(page, encoding="utf-8")
    print(f"Built {OUT.name}: {sum(1 for f in OUT.rglob('*') if f.is_file())} files, live server {LIVE}")


if __name__ == "__main__":
    main()
