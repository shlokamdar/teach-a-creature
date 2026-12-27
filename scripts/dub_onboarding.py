"""Offline / admin-only Sarvam Content Studio dubbing generator for Wobble onboarding clips.

NEVER exposed as a public endpoint. Defaults to --dry-run (zero paid API calls).
Requires BOTH --execute and --approve-credits to submit a real Content Studio dubbing job.

Usage:
  python scripts/dub_onboarding.py --source path/to/wobble-intro.mp4
  python scripts/dub_onboarding.py --source path/to/wobble-intro.mp4 --execute --approve-credits
"""
import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "static" / "media" / "onboarding" / "manifest.json"

APPROVED_SCRIPT_EN = (
    "Hi, I'm Wobble! Tell me what you know out loud, and I'll gently spot where it wobbles. "
    "You can practise interviews, prep from your own study guide PDF, or explore a fresh curiosity "
    "in English, Hindi, Gujarati, Marathi, and more."
)

TARGET_LANGUAGES = ["hi-IN", "gu-IN"]


def build_plan(source: Path, target_langs: list[str], use_voice_cloning: bool) -> dict:
    return {
        "source_file": str(source),
        "target_languages": target_langs,
        "voice_strategy": "cloned_authorized" if use_voice_cloning else "preset_voice",
        "translation_style": "conversational",
        "approved_script_en": APPROVED_SCRIPT_EN,
        "estimated_duration_seconds": 18,
        "manifest_path": str(MANIFEST_PATH),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Admin-only Content Studio onboarding dubbing script")
    parser.add_argument("--source", required=True, help="Approved source video/audio file (mp4/wav)")
    parser.add_argument("--langs", default=",".join(TARGET_LANGUAGES), help="Comma-separated target locales")
    parser.add_argument("--allow-cloning", action="store_true", help="Only set if speaker explicitly authorized cloning")
    parser.add_argument("--execute", action="store_true", help="Actually submit a paid Sarvam dubbing job")
    parser.add_argument("--approve-credits", action="store_true", help="Confirm credit spend approval")
    args = parser.parse_args(argv)

    source = Path(args.source)
    target_langs = [x.strip() for x in args.langs.split(",") if x.strip()]
    plan = build_plan(source, target_langs, use_voice_cloning=args.allow_cloning)

    if not args.execute or not args.approve_credits:
        print("DRY RUN — zero paid API calls made.")
        print(json.dumps(plan, indent=2, ensure_ascii=False))
        print("\nTo submit a real Content Studio job after checking pricing and obtaining approval:")
        print("  python scripts/dub_onboarding.py --source <file> --execute --approve-credits")
        return 0

    if not source.exists():
        print(f"ERROR: Source file not found: {source}", file=sys.stderr)
        return 2

    api_key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not api_key or api_key == "offline-audit":
        print("ERROR: Set a valid SARVAM_API_KEY in environment before executing.", file=sys.stderr)
        return 2

    try:
        from sarvamai import SarvamAI
    except ImportError:
        print("ERROR: sarvamai SDK is not installed.", file=sys.stderr)
        return 2

    client = SarvamAI(api_subscription_key=api_key, timeout=60, follow_redirects=False)
    print("Submitting Content Studio dubbing job for:", target_langs)
    # Use documented SDK entrypoint when available in installed SDK version
    dub_api = getattr(client, "dubbing", None)
    if dub_api is None:
        print(
            "NOTICE: Installed sarvamai SDK does not expose client.dubbing yet. "
            "Use the official Content Studio web UI or REST API docs at "
            "https://docs.sarvam.ai/creative/api/dubbing/overview to generate clips, "
            "then save outputs under static/media/onboarding/ and update manifest.json.",
            file=sys.stderr,
        )
        return 3

    job = dub_api.create(
        file=source.open("rb"),
        target_languages=target_langs,
        translation_style="conversational",
        preserve_speaker_voice=bool(args.allow_cloning),
    )
    print("Dub job submitted:", getattr(job, "job_id", str(job)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
