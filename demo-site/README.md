# Always-on demo site

A static copy of Wobble's landing page and guided demo. It needs no server, so it never sleeps.

- Build: `python3 scripts/build_demo_site.py` writes `dist-demo/`. It copies `static/` unchanged and adds the files in this folder.
- Going live: the page contacts the live server only after a visitor presses "Wake live Wobble". It tries for up to 6 minutes (30 tries at most), then stops and offers the guided demo. Closing the dialog stops it at once. There is no keep-alive traffic.
- `content.json` is a snapshot of the public `/api/content` list. It holds no codes, keys or quotas.
- `audio/` holds synthetic clips made with Kokoro-82M (Apache 2.0). They speak the words shown on screen. No person was recorded, and they are not Sarvam voices.

Render static site settings: branch `static-demo`, build command `python3 scripts/build_demo_site.py`, publish directory `dist-demo`.
