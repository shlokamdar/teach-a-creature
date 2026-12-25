"""Measure how well answers to the creature and to the new situation are judged.

This calls the real Sarvam API. Run it from the project folder:
    .venv\\Scripts\\python tests\\run_followup_eval.py

The cases were written before the first run, with right and wrong answers in all three languages.
"""
import json
import sys
import time
from datetime import datetime

from run_eval import HERE, MEASURES, slow_down  # it also adds the project folder to the path

from app import creatures, engine, sarvam

RESULTS = HERE / "results-followup-2.json"  # results-followup.json is the first run, before the loop
RUNS = 2


def judge(case: dict) -> list:
    if "asked" in case:
        question = creatures.QUESTIONS[case["topic"]][case["asked"]][case["creature"]]["en"]
        return engine.assess_answer(case["topic"], case["asked"], question, case["words"],
                                    {case["asked"]: case["earlier"]} if "earlier" in case else None)["results"]
    return engine.assess_scenario(case["topic"], case["words"])["results"]


def judge_politely(case: dict) -> list:
    for attempt in (1, 2):
        try:
            return judge(case)
        except sarvam.SarvamError as err:
            if attempt == 2:
                sys.exit(f"\n\nSTOPPED at {case['id']}: {err}")
            time.sleep(20)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    cases = json.loads((HERE / "followup_cases.json").read_text(encoding="utf-8"))
    print(f"{len(cases)} answers, {RUNS} runs each. This takes about a minute.\n")
    sarvam.chat_json, state = slow_down(sarvam.chat_json)

    rows, extras = [], []
    for run in range(1, RUNS + 1):
        print(f"run {run} of {RUNS} ", end="", flush=True)
        for case in cases:
            for r in judge_politely(case):
                row = {"case": case["id"], "run": run, "point": r["id"], "got": r["verdict"], "evidence": r["evidence"]}
                if r["id"] in case["expected"]:
                    rows.append({**row, "want": case["expected"][r["id"]]})
                elif r["verdict"] != "missing":  # not what was asked, so listed but not scored
                    extras.append(row)
            print(".", end="", flush=True)
        print()

    print(f"\nRESULTS ({len(rows)} verdicts, {state['calls']} API calls)")
    summary = {label: sum(test(r["want"], r["got"]) for r in rows) for label, test in MEASURES.items()}
    for label, total in summary.items():
        print(f"  {label:26}{total:>5}")

    print("\nMISMATCHES")
    for r in (r for r in rows if r["want"] != r["got"]):
        print(f"  {r['case']} / {r['point']} (run {r['run']}): wanted {r['want']}, got {r['got']}")
        if r["evidence"]:
            print(f"      quote: {r['evidence']}")
    print("\nOTHER POINTS IT ALSO JUDGED")
    for r in extras:
        print(f"  {r['case']} / {r['point']} (run {r['run']}): {r['got']}\n      quote: {r['evidence']}")

    RESULTS.write_text(json.dumps({
        "date": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "model": sarvam.CHAT_MODEL,
        "runs": RUNS,
        "api_calls": state["calls"],
        "summary": summary,
        "verdicts": rows,
        "other_points": extras,
    }, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved in tests/{RESULTS.name}. Paste everything from RESULTS down in chat.")


if __name__ == "__main__":
    main()
