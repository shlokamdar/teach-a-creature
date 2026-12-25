"""Look at a whole lesson that Sarvam wrote, with the facts and what the check dropped.

Run from the project folder. This shows the answers, so do not read it before teaching the topic.
    .venv\\Scripts\\python scripts\\try_topic.py "Phishing"
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app import lessons, sarvam  # noqa: E402


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if len(sys.argv) != 2:
        sys.exit('Try it like this:  .venv\\Scripts\\python scripts\\try_topic.py "Phishing"')
    draft = lessons.write(sys.argv[1])
    problems = lessons.check(draft)
    print(f"\nLESSON: {draft['title']}\n  {draft['prompt']}")
    for i, problem in problems.items():
        if i == "s1":
            print(f"\nNEW SITUATION\n  {draft['situation']}")
        idea = draft[i]
        name = f"  [{lessons.heading(idea, draft['title'])}]" if "short" in idea else ""
        print(f"\n  {'DROPPED' if problem else 'KEPT'}: {idea['label']}{name}")
        print(f"    fact:    {idea['fact']}\n    mistake: {idea['misconception']}")
        if problem:
            print(f"    why:     {problem}")


if __name__ == "__main__":
    try:
        main()
    except sarvam.SarvamError as err:
        sys.exit(f"STOPPED: {err}")
