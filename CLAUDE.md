# CLAUDE.md — make.pictures Instructions (Two-Track Remotion Studio)

**make.pictures** ([https://make.pictures](https://make.pictures)) is a `60 FPS` production & AI directing layer for **Remotion 4 + React 19**, organized around **two clear tracks**:

1. **Track 1 — Motion** (*Code-generated `2D / 2.5D / 3D` + ElevenLabs*): requires **only `ELEVENLABS_API_KEY`** (or `--mock` offline).
2. **Track 2 — Cinema** (*Gemini Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs + optional `60 FPS` Remotion overlays & 2K normal-map relighting*): requires **`ELEVENLABS_API_KEY` + `GEMINI_API_KEY`** (Google AI Studio).

> **Tandem Skills Contract:** Load official **`remotion-dev/skills`** (`npx remotion skills add`) for base Remotion APIs (`<Composition>`, `spring()`, `interpolate()`, `<Img>`, `<OffthreadVideo>`, `npx remotion studio`, `remotion render`). Read [`AGENTS.md`](./AGENTS.md) and progressively load the **6 canonical skills** in [`skills/`](./skills/).

## Guided Hand-Holding & Key Commands
Always tell the user which step/gate they are on and get explicit approval before spending paid API credits. Never print `.env.local` or ask for API keys in chat.

- **Setup & Preview:** `npx make-pictures onboard [--track=motion|cinema] [--lang=pl|en]`, `npx make-pictures doctor`, `npx make-pictures init [--dir=videos]`, `npx remotion studio` (`StyleLab`).
- **Track 1 (Motion):** `npx make-pictures new <slug> --space=2d|2.5d|3d`, `styles`, `audio <slug> [--mock]`, offline `cutout` / `assets clean-scan|sheet`, `qa <Id>`, `render <Id>` (`-14 LUFS`).
- **Track 2 (Cinema):** `npx make-pictures cinema <init|cast|set|keyframes|render|lipsync|audio|export-remotion> <slug>`, `image --size=2K`, `assets decompose`, `assets maps --types=normals --size=2K`.

## Core Directing & Engineering Invariants
1. **Respectful, Clear Copy & Scientific Review:** No patronizing hooks, no *"put on headphones"*, no stiff metaphors, no engine-spec flexing; open warmly before audio demos; explain 1 phenomenon deeply in Shorts (*Show, Don't Tell*); verify scientific and anatomical accuracy before final render.
2. **Track 1 (Motion):** Match `DimensionalSpace × 10 BUILT_IN_STYLES` (never blind `paper-diorama-3d` or `3×2` tile grids). Clean Frame `0`, `>= 4.5 s` (`270f`) scenes via `<ContinuousSceneFlow crossDissolveFrames={54} />`, `computeSceneTimingFromVoiceover`, `TYPOGRAPHY_FLOOR_1080P` (`>= 18 px`), `createSeededRandom`, `<Img>`, and `auditSceneCollisions3D` (3D).
3. **Track 2 (Cinema):** Always run the **3-Proposal Style Gate** (avoid uncanny-valley realism; zero `fal.ai`), use 1:1 PIL blueprints + surgical pixel-locked edits for exact anatomy, shoot true **3-Camera `35°` setups** (`Wide ↔ 35° MCU A ↔ 35° MCU B`, zero axial `1.00× ↔ 1.13×` zoom jumps or same-camera alpha cross-dissolves), stabilize with **Stabilizer v4** (`lockPolygons` + foreground hand occlusion protection, pure `24p` — never `minterpolate`), verify lips with `computeTwoPointLipSync` + `npx make-pictures cinema lipsync <slug> --points=8` + L-cuts, and finish at `60 FPS` with `<NormalLitPlate />` + `<LightDustDissipation />`.
4. **Audio (`eleven_v4`) & Final QA:** Language-native voices only (never English premade voices for Polish; `.` instead of `!` for Rafał), Polish głoskowce (`"api"`) vs hyphenated literowce (`"u-es-be"`), strict zero speech overlap & `0.00` music bed during solo acoustic demos, `.mp3` audition → `npx make-pictures qa` (`9:16` Safe Box `x ∈ [40, 910], y ∈ [220, 1380]`) → `npm run typecheck` → `npx make-pictures render` (`-14 LUFS`) → `.mp4` audition.

## 6 Canonical Skills (`skills/<name>/SKILL.md`)
- `make-pictures-director` — Two-Track router, hand-holding checkpoints, pacing, `qa`, `render`, `elements`
- `art-direction-and-styles` — Motion styles (`2D/2.5D/3D × 10 styles`, `StyleLab`, offline `cutout`) vs Cinema visual tools (`image`, `assets maps`)
- `sound-and-music-design` — ElevenLabs `eleven_v4`/`v3`, `dialogueInputs`, phonetics, respectful copy, silence on demos, `-14 LUFS`
- `kits-2d` — Track 1 (Motion) 2D kits, optics & 2D camera
- `kits-3d-and-kinematics` — Track 1 (Motion) 2.5D/3D kits, Disney kinematics & 15-axis OBB SAT audit
- `cinema-storyboard-omni` — Track 2 (Cinema) NB3 + Omni 1.2 + Stabilizer v4 + `cinema lipsync` + `<NormalLitPlate />`
