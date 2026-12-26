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
#demo { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 18px; padding: 8px 16px; background: var(--ink); color: #fff; font-size: 14px; }
#demo label { display: inline-flex; align-items: center; gap: 8px; }
#demo select { min-height: 44px; padding: 4px 10px; border: 1.5px solid #fff; border-radius: 12px; background: var(--ink); color: #fff; font: inherit; }
#demo :focus-visible { outline-color: var(--wobbly); }
#hear { display: none !important; }
"""

page = read(STATIC / "index.html")
page = re.sub(r'\s*<link rel="(icon|apple-touch-icon)"[^>]*>', "", page)
page = page.replace("<title>Wobble</title>", """<title>Wobble demo</title>
  <meta name="claude:search" content="A clickable demo of Wobble, a voice-first interview practice app where the folds of a cartoon brain are a live map of what you explained well. Try a warm up, an interview, a pressure round or a call. A bold colour for each mode, coral brain with purple headphones, chunky rounded type. Sample answers, no server.">""")
page = page.replace('  <link rel="stylesheet" href="tokens.css">\n', "<style>" + css("tokens.css") + "</style>\n")
page = page.replace('  <link rel="stylesheet" href="style.css">\n', "<style>" + css("style.css") + STRIP_CSS + "</style>\n")
page = page.replace('  <header>', STRIP + "\n  <header>", 1)
page = page.replace('  <script src="vendor/voice-agents.js"></script>\n', "")
page = page.replace('  <script src="icons.js"></script>', f'  <script type="application/json" id="demo-data">{data()}</script>\n  <script>{read(HERE / "before.js")}</script>\n  <script src="icons.js"></script>')
page = re.sub(r'<script src="([^"]+)"></script>', lambda m: "<script>\n" + read(STATIC / m[1]) + "</script>", page)
page = page.replace("</body>", f'<script>\n{read(HERE / "after.js")}</script>\n</body>')
out = HERE / "Wobble-demo.html"
out.write_text(page, encoding="utf-8", newline="\n")
print(f"{out.name}: {out.stat().st_size // 1024} KB")
