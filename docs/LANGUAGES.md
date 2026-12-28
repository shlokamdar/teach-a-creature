# Languages & Localisation

Centralised in [`app/language.py`](../app/language.py) and exposed via `/api/content`.

## Independent Language Controls

Wobble separates three persisted preferences (accessible from **Language settings** in the header and inside Learn onboarding; synced per account when `AUTH_MODE=accounts`):

- **Interface language (`uiLang`):** Localises static UI chrome, menus, buttons, placeholders, loading states, and errors via [`static/i18n.js`](../static/i18n.js) with **zero API calls on page load**. Currently supported: **English (`en`)**, **Natural Gujarati (`gu`)**, and **Marathi (`mr`)**. Other languages fall back to English UI.
- **Conversation / speech language (`speechLang`):** Controls STT hints, Bulbul TTS output voice, and phrasing style — including separate **Natural Gujarati** (`mode="modern-colloquial"`, idiom simplification, `pooja_gu_conversational` speaker) vs **Gujarati + English (Mixed)** (`mode="code-mixed"`).
- **Display / transcript language (`displayLang`):** Optionally translates Wobble's spoken text and explanations into another language while **preserving `original_text`** in a collapsible transcript drawer.

Script readability toggles between **Roman letters** and **Native script** (`X-Caption-Script: roman | native`). Practice defaults to English rehearsal with an optional native-language coaching toggle.

## 11-Language Support Matrix

| Language | BCP-47 | Translate + Captions | Static UI (`i18n.js`) | Bulbul TTS + Saaras STT | Live Voice Agents | Native-speaker quality audit |
|---|---|---|---|---|---|---|
| English | `en-IN` | Yes | Yes | Tested (`ishita_en_social`) | Supported | Tested |
| Hindi | `hi-IN` | Yes | Fallback to EN | Tested (`ishita_hi_social`) | Supported | Tested |
| Gujarati | `gu-IN` | Yes (Natural & Mixed) | Yes (`gu`) | Updated to `pooja_gu_conversational` | Supported | Needs re-audit after Natural Gujarati update |
| Bengali | `bn-IN` | Yes | Fallback to EN | API smoke tested (`roopa_bn_conversational`) | Voice turns only | Needs native human review |
| Marathi | `mr-IN` | Yes | Yes (`mr`) | API smoke tested (`ishita_mr_conversational`) | Voice turns only | Needs native human review |
| Tamil | `ta-IN` | Yes | Fallback to EN | API smoke tested (`gokul_ta_narration`) | Voice turns only | Needs native human review |
| Telugu | `te-IN` | Yes | Fallback to EN | API smoke tested (`kavitha_te_conversation`) | Voice turns only | Needs native human review |
| Kannada | `kn-IN` | Yes | Fallback to EN | API smoke tested (`chaitra_kn_conversation`) | Voice turns only | Needs native human review |
| Malayalam | `ml-IN` | Yes | Fallback to EN | API smoke tested (`ishita_en_social`) | Voice turns only | Needs native human review |
| Punjabi | `pa-IN` | Yes | Fallback to EN | API smoke tested (`anand_pa_conversation`) | Voice turns only | Needs native human review |
| Odia | `od-IN` | Yes | Fallback to EN | API smoke tested (`ishita_en_social`) | Voice turns only | Needs native human review |

*Note: Non-Hindi/Gujarati regional languages are verified via automated end-to-end API smoke tests (English → Mayura translation → Bulbul v4 Flash MP3 → Saaras v4 STT round-trip), not human native-speaker linguistic audits. Live Voice Agents currently support `en`, `hi`, and `gu` only.*
