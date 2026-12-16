<p align="center">
  <a href="https://make.pictures"><img src="https://make.pictures/brand/make-pictures-logo.svg" alt="make.pictures CLI — Two-Track Video Production for Remotion" width="400" /></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@make-pictures/cli"><img src="https://img.shields.io/npm/v/@make-pictures/cli?style=for-the-badge&labelColor=0F172A&color=FF2A85&label=%40make-pictures%2Fcli" alt="@make-pictures/cli on npm" /></a>
  <img src="https://img.shields.io/badge/Remotion-4.x-7209B7?style=for-the-badge&labelColor=0F172A" alt="Remotion 4" />
  <a href="https://make.pictures"><img src="https://img.shields.io/badge/make.pictures-Two--Track_CLI-2563EB?style=for-the-badge&labelColor=0F172A" alt="make.pictures CLI" /></a>
</p>

# `@make-pictures/cli`

Guided two-track CLI for **Remotion 4 + AI Agents**:

1. **Track 1 — Motion** (*Code-generated `2D / 2.5D / 3D` + ElevenLabs*): requires **`ELEVENLABS_API_KEY` only** (or `--mock` offline).
2. **Track 2 — Cinema** (*Gemini Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs + optional `60 FPS` Remotion overlays*): requires **`ELEVENLABS_API_KEY` + `GEMINI_API_KEY`** ([Google AI Studio](https://aistudio.google.com/apikey)).

## Quickstart

```bash
# Guided onboarding: pick Motion or Cinema, install AI skills & connect keys safely
npx -y @make-pictures/cli@latest onboard --lang=en

# Check readiness for both tracks
npx make-pictures doctor
```

## Track 1 — Motion (`ELEVENLABS_API_KEY` only)

```bash
npx make-pictures new my-explainer --space=2d --style=minimal-product
npx make-pictures audio my-explainer           # ElevenLabs eleven_v4 TTS / Dialogue / Music / SFX (--mock offline)
npx remotion studio                            # Live 60 FPS preview + StyleLab
npx make-pictures qa MyExplainer               # Contact-sheet QA gate
npx make-pictures render MyExplainer           # 60 FPS MP4 mastered to -14 LUFS
```

Offline helpers (zero Gemini required): `styles`, `style new`, `voices`, `music`, `sfx`, `cutout`, `assets clean-scan`, `assets sheet`.

## Track 2 — Cinema (`ELEVENLABS_API_KEY` + `GEMINI_API_KEY`)

```bash
npx make-pictures cinema init my-story --lang=en
npx make-pictures cinema cast my-story && npx make-pictures cinema set my-story
npx make-pictures cinema keyframes my-story --scene=s01     # Nano Banana 3 keyframes + review.html
npx make-pictures audio my-story                            # ElevenLabs eleven_v4 dialogue + timestamps
npx make-pictures cinema render my-story --scene=s01        # Gemini Omni 1.2 + Stabilizer v4 (polygonal locks)
npx make-pictures cinema lipsync my-story --scene=s01       # Two-point lip-sync + 8-point visual mouth audit
npx make-pictures cinema export-remotion my-story --scene=s01
```

Gemini visual helpers: `image` (Nano Banana 3 `1K–8K`, `--transparent`, `--svg`), `assets decompose`, `assets maps --types=normals`.

## Links

- Documentation & guide: [github.com/make-pictures/make-pictures-studio](https://github.com/make-pictures/make-pictures-studio)
- Website: [make.pictures](https://make.pictures)
- License: MIT
