"""Measure the assessment engine on explanations with known answers.

This calls the real Sarvam API. Run it from the project folder:
    .venv\\Scripts\\python tests\\run_eval.py

results.json and results-round-2.json hold the earlier rounds that led to this engine.
"""
import json
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app import engine, sarvam  # noqa: E402

HERE = ROOT / "tests"
RESULTS = HERE / "results-final.json"
RUNS = 2
SECONDS_PER_CALL = 1.1  # stays under 60 calls a minute

MEASURES = {
    "Verdicts that match": lambda want, got: want == got,
    "Right idea marked wrong": lambda want, got: want == "correct" and got == "misconception",
    "Mistake not caught": lambda want, got: want == "misconception" and got != "misconception",
    "Right idea not credited": lambda want, got: want == "correct" and got in ("missing", "unclear"),
    "Verdict on nothing said": lambda want, got: want == "missing" and got in ("correct", "misconception"),
    "Not sure on nothing said": lambda want, got: want == "missing" and got == "unclear",
}


def slow_down(chat_json):
    """Space out the calls and count them."""
    state = {"last": 0.0, "calls": 0}

    def spaced(*args, **kwargs):
        time.sleep(max(0.0, state["last"] + SECONDS_PER_CALL - time.monotonic()))
        state["last"] = time.monotonic()
        state["calls"] += 1
        return chat_json(*args, **kwargs)

    return spaced, state


def assess_politely(case: dict) -> list:
    for attempt in (1, 2):
        try:
            return engine.assess(case["topic"], case["explanation"])["results"]
        except sarvam.SarvamError as err:
            if attempt == 2:
                print(f"\n\nSTOPPED at {case['id']}: {err}")
                sys.exit(1)
            time.sleep(20)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    print(f"{len(cases)} explanations, {RUNS} runs each. This takes about a minute.\n")
    sarvam.chat_json, state = slow_down(sarvam.chat_json)

    rows = []
    for run in range(1, RUNS + 1):
        print(f"run {run} of {RUNS} ", end="", flush=True)
        for case in cases:
            for r in assess_politely(case):
                rows.append({
                    "case": case["id"],
                    "run": run,
                    "point": r["id"],
                    "want": case["expected"].get(r["id"], "missing"),
                    "got": r["verdict"],
                    "evidence": r["evidence"],
                })
            print(".", end="", flush=True)
        print()

    print(f"\nRESULTS ({len(rows)} verdicts, {state['calls']} API calls)")
    summary = {label: sum(test(r["want"], r["got"]) for r in rows) for label, test in MEASURES.items()}
    for label, total in summary.items():
        print(f"  {label:26}{total:>5}")

    print("\nMISMATCHES")
    for r in rows:
        if r["want"] != r["got"]:
            print(f"  {r['case']} / {r['point']} (run {r['run']}): wanted {r['want']}, got {r['got']}"
                  + (f'\n      quote: {r["evidence"]}' if r["evidence"] else ""))

    RESULTS.write_text(json.dumps({
        "date": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "model": sarvam.CHAT_MODEL,
        "runs": RUNS,
        "api_calls": state["calls"],
        "summary": summary,
        "verdicts": rows,
    }, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved in tests/{RESULTS.name}. Paste everything from RESULTS down in chat.")


if __name__ == "__main__":
    main()
