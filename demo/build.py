"""Puts the real page and the pretend server into one file that opens without a server.

Run:  .venv\\Scripts\\python demo\\build.py
Then open demo\\Wobble-demo.html
"""
import base64
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
STATIC = ROOT / "static"
read = lambda path: path.read_text(encoding="utf-8")


def css(name: str) -> str:
    def inline(match):
        font = base64.b64encode((STATIC / match[1]).read_bytes()).decode()
        return f"url(data:font/woff2;base64,{font})"
    return re.sub(r"url\((fonts/[^)]+)\)", inline, read(STATIC / name))


def art(text: str) -> str:
    """Pictures travel inside the file too. The app itself loads them from static/art."""
    kinds = {"png": "image/png", "webp": "image/webp", "svg": "image/svg+xml"}
    return re.sub(r"(?:art/[\w-]+|favicon)\.(png|webp|svg)",
                  lambda m: f"data:{kinds[m[1]]};base64,{base64.b64encode((STATIC / m[0]).read_bytes()).decode()}", text)


def data() -> str:
    questions = json.loads(read(ROOT / "content/questions.json"))
    return json.dumps({
        "topics": json.loads(read(ROOT / "content/topics.json")),
        "questions": {t: {i: {who: q[who]["en"] for who in ("wobble", "duck")} for i, q in points.items()} for t, points in questions.items()},
        "reactions": json.loads(read(ROOT / "content/reactions.json"))["wobble"],
        "openings": json.loads(read(ROOT / "content/openings.json"))["wobble"],
    }, ensure_ascii=False).replace("</", "<\\/")


STRIP = """<aside id="demo" aria-label="About this demo">
  <p><b>Demo with sample answers.</b> The mic plays an example answer, and nothing is recorded or sent. A simple word match stands in for the AI.</p>
  <label>See a problem <select id="demo-problem"><option value="">None</option><option value="mic">Mic blocked</option><option value="slow">Slow answer</option><option value="voice">No voice</option><option value="unsure">Not sure</option><option value="credits">Credits run out</option><option value="offline">Connection lost</option><option value="nocall">Call won't connect</option><option value="drop">Line drops</option><option value="quiet">You go quiet on a call</option></select></label>
  <span id="demo-note" role="status"></span>
</aside>"""
STRIP_CSS = """
#demo { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 18px; padding: 8px 16px; position: relative; z-index: 3; background: #05070f; color: #f4f0e8; font: 500 14px/1.5 var(--body); }
#demo label { display: inline-flex; align-items: center; gap: 8px; }
#demo select { min-height: 44px; padding: 4px 10px; border: 1px solid #8f8bb5; border-radius: 12px; background: #161a33; color: #f4f0e8; font: inherit; }
#hear, .hear { display: none !important; }
"""

page = read(STATIC / "index.html")
page = re.sub(r'\s*<link rel="(icon|apple-touch-icon|preload)"[^>]*>', "", page)
page = page.replace("<title>Wobble</title>", """<title>Wobble demo</title>
  <meta name="claude:search" content="A clickable demo of Wobble, a voice-first interview practice app with a pixel-art brain in a night study room. You explain a topic out loud, and it shows which ideas are steady or shaky, with your own words as proof. Warm up, interview, pressure round, call and a sunrise recap. Sample answers, no server.">""")
page = page.replace('  <link rel="stylesheet" href="tokens.css">\n', "<style>" + css("tokens.css") + "</style>\n")
page = page.replace('  <link rel="stylesheet" href="style.css">\n', "<style>" + css("style.css") + STRIP_CSS + "</style>\n")
assert '  <header id="top">' in page
page = page.replace('  <header id="top">', STRIP + '\n  <header id="top">', 1)
page = page.replace('  <script src="vendor/voice-agents.js"></script>\n', "")
page = page.replace('  <script src="icons.js"></script>', f'  <script type="application/json" id="demo-data">{data()}</script>\n  <script>{read(HERE / "before.js")}</script>\n  <script src="icons.js"></script>')
page = re.sub(r'<script src="([^"]+)"></script>', lambda m: "<script>\n" + read(STATIC / m[1]) + "</script>", page)
page = page.replace("</body>", f'<script>\n{read(HERE / "after.js")}</script>\n</body>')
page = art(page)
out = HERE / "Wobble-demo.html"
out.write_text(page, encoding="utf-8", newline="\n")
print(f"{out.name}: {out.stat().st_size // 1024} KB")
