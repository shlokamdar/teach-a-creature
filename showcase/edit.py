"""Cuts the takes into the showcase, 30 to 40 seconds. usage: python3 showcase/edit.py [out.mp4]"""
import json, os, subprocess, sys
from pathlib import Path
HERE = Path(__file__).parent
T = Path(os.getenv("OUT") or HERE / "takes")
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else HERE / "takes" / "wobble-day2.mp4")
D = json.loads((T / "marks.json").read_text()); M = D["marks"]
STAGE = os.getenv("WATERMARK", "")
# take, starts at mark, offset, seconds, heading, detail, note
CUTS = [
 ("home", "home", .2, 3.0, "Meet Wobble", "Voice-first interview practice", ""),
 ("practice", "topic", .1, 2.4, "Practice", "Technical topics", ""),
 ("practice", "hr", .4, 2.4, "Practice", "HR & behavioural questions", ""),
 ("practice", "upload", -.6, 1.2, "Practice", "Your job-prep PDF", "Sample PDF"),
 ("practice", "pdfTopics", .3, 2.0, "Practice", "Topics pulled from the PDF", "Sample PDF · wait trimmed"),
 ("learn", "shuffled", -.7, 1.3, "Learn", "Shuffle a concept", ""),
 ("learn", "explained", 0, 4.9, "Learn", "Wobble explains it out loud", "Wait trimmed"),
 ("voice", "mic", .55, 3.5, "Powered by Sarvam", "Speak your answer", "AI sample voice"),
 ("voice", "transcript", .1, 2.4, "Sarvam Dictate", "Speech to text", "AI sample voice · wait trimmed"),
 ("voice", "followUp", 0, 8.2, "Sarvam 105B + Bulbul v4 Flash", "Feedback and spoken follow-up", "Wait trimmed"),
 ("quickprep", "qpBuild", -.6, 1.1, "Quick Prep", "Last-minute revision", ""),
 ("quickprep", "qpPlan", .3, 2.2, "Quick Prep", "A plan for the time you have", "Wait trimmed"),
 ("wobbles", "wobbles", .4, 2.3, "My Wobbles", "Weak concepts, saved to revisit", ""),
 ("home", "home", .9, 3.0, "", "", ""),
]
# The app sits above a caption strip, so labels never cover it.
FRAME = ",scale=1680:945:flags=lanczos,pad=1920:1080:120:0:color=0x0b0e22"
TOTAL = sum(c[3] for c in CUTS); FADE = .2
work = T / "edit"; work.mkdir(exist_ok=True)
fonts = (HERE.parent / "static/fonts").resolve().as_uri()
css = f"""@font-face{{font-family:I;src:url({fonts}/instrument-sans-latin-600-normal.woff2)}}@font-face{{font-family:R;src:url({fonts}/recursive-latin-400-normal.woff2)}}
*{{margin:0}}body{{width:1920px;height:1080px;color:#f4f0e8;font-family:R;position:relative}}
.l{{position:absolute;left:120px;bottom:0;height:135px;display:flex;align-items:center;gap:32px}}
.l b{{font:600 46px I;color:#f5b864}}.l span{{font-size:34px}}
.n{{position:absolute;right:120px;bottom:36px;border:2px solid #a78bdf;border-radius:16px;padding:12px 22px;font-size:27px}}
.e{{position:absolute;inset:0;background:#0b0e22d9;display:grid;place-content:center;justify-items:center;gap:26px;text-align:center}}
.e small{{font-size:32px;color:#f5b864}}.e h1{{font:600 84px I}}.e p{{font-size:42px}}.e img{{height:270px;image-rendering:auto}}
.w{{position:absolute;top:0;left:0;right:0;text-align:center;font-size:44px;background:#c00}}"""
wm = f'<div class="w">{STAGE}</div>' if STAGE else ""
mascot = next(iter(sorted((HERE.parent / "static/art").glob("*celebrating*"))), None) or next(iter(sorted((HERE.parent / "static/art").rglob("*happy*"))), None)
pages = []
for t, m, o, s, h, d, n in CUTS:
    body = (f'<div class="l"><b>{h.replace("&","&amp;")}</b><span>{d.replace("&","&amp;")}</span></div>' + (f'<div class="n">{n}</div>' if n else "")) if h else \
      f'<div class="e">{f"<img src={mascot.resolve().as_uri()}>" if mascot else ""}<small>Day 2 progress</small><h1>Wobble · Built with Sarvam AI</h1><p>learnwithwobble.onrender.com</p></div>'
    pages.append(f"<style>{css}</style><body>{body}{wm}")
for i, x in enumerate(pages): (work / f"{i}.html").write_text(x)
(work / "shot.js").write_text("const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});for(let i=0;i<%d;i++){await p.goto('file://%s/'+i+'.html');await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:'%s/'+i+'.png',omitBackground:true})}await b.close()})()" % (len(pages), work.resolve(), work.resolve()))
subprocess.run(["node", work / "shot.js"], check=True)

cmd = ["ffmpeg", "-y", "-loglevel", "error"]; f = []; at = 0
for i, (t, m, o, s, h, d, n) in enumerate(CUTS):
    cmd += ["-ss", f"{max(0, M[m] - M['take:'+t] + o):.3f}", "-t", f"{s + FADE}", "-i", T / f"{t}.mp4", "-loop", "1", "-framerate", "30", "-t", f"{s + FADE}", "-i", work / f"{i}.png"]
    f.append(f"[{2*i}:v]setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=6,trim=duration={s+FADE},fps=30{',gblur=9' if not h else FRAME}[b{i}];[b{i}][{2*i+1}:v]overlay=shortest=1,settb=1/30,format=yuv420p[v{i}]")
last = "v0"
for i in range(1, len(CUTS)):
    at += CUTS[i-1][3]
    f.append(f"[{last}][v{i}]xfade=transition=fade:duration={FADE}:offset={at:.3f}[x{i}]"); last = f"x{i}"
f.append(f"[{last}]trim=duration={TOTAL},fade=t=in:d=0.3,fade=t=out:st={TOTAL-.4}:d=0.4[v]")
# Sound: only what was really playing during each cut, at the moment it played.
length = lambda p: float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]))
sounds = [(a["t"], Path(a["f"])) for a in D["audio"] if a.get("f")] + [(M["mic"], T / "mic.wav")]
k = 2 * len(CUTS); names = []; at = 0
for t, m, o, s, *_ in CUTS:
    if m in ("explained", "mic", "transcript", "followUp"):
        a0 = M[m] + o
        for st, p in sounds:
            if t == "voice" and m != "mic" and p.name == "mic.wav": continue
            if st < M["take:" + t]: continue  # leaving a page stops its voice, so nothing carries over from an earlier take
            beg, end = max(a0, st), min(a0 + s, st + length(p))
            if end - beg < .15: continue
            cmd += ["-i", p]; dur = end - beg
            f.append(f"[{k}:a]atrim={beg-st:.3f}:{end-st:.3f},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-17:TP=-2,aresample=48000,afade=t=in:d=0.05,afade=t=out:st={max(0,dur-.35):.3f}:d=0.35,adelay={int((at+beg-a0)*1000)}:all=1[a{k}]")
            names.append(f"[a{k}]"); k += 1
    at += s
f.append("anullsrc=r=48000:cl=stereo,atrim=duration=%s[q]" % TOTAL)
f.append("[q]" + "".join(names) + f"amix=inputs={len(names)+1}:normalize=0:duration=first[a]")
cmd += ["-filter_complex", ";".join(f), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "fast", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", OUT]
subprocess.run([str(c) for c in cmd], check=True)
print(OUT, f"{TOTAL:.1f}s", len(names), "sounds")
