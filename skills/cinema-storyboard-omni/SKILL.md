---
name: cinema-storyboard-omni
description: >-
  End-to-end AI Cinema Storyboard & Gemini Omni 1.2 production workflow via
  `npx make-pictures cinema` (init, cast, set, keyframes, render, audio,
  export-remotion) and `@make-pictures/remotion/kits/cinema` (CinemaSequence,
  CinemaShotPlate). Use when deciding between Cinema Track, Programmatic
  Remotion (2D/2.5D/3D), or Hybrid (export-remotion), authoring Cast/Set Bibles
  and scene JSONs, inspecting review.html keyframes, stabilizing shots, mixing
  A2 -14 LUFS audio, or mounting cinema plates inside Remotion.
---

# Cinema Storyboard & Gemini Omni Pipeline (`make-pictures cinema`)

> **Tandem Skills Contract (`remotion-dev/skills`):** Base Remotion APIs (`<Composition>`, `<Series>`, `<OffthreadVideo>`, `staticFile()`, `npx remotion studio`, and `remotion render`) belong to official **`remotion-dev/skills`** (`npx remotion skills add`). Use this skill for the `make-pictures cinema` pipeline, Nano Banana 2.1 + Gemini Omni 1.2 continuity rules, v3 6-DOF stabilization, A2 `-14 LUFS` audio mixing, and `@make-pictures/remotion/kits/cinema` (`<CinemaSequence />`, `<CinemaShotPlate />`).

---

## 1. Choosing Your Track: Cinema vs. Programmatic Remotion vs. Hybrid

| Track | When to Choose | Output & Tooling |
| :--- | :--- | :--- |
| **Cinema Track** (`make-pictures cinema`) | Photorealistic, painterly, or character-driven narrative films requiring expressive human/creature acting, natural lighting transitions, and cinematic motion from `gemini-nano-banana-2.1` + `gemini-omni-1.2-flash`. | Stabilized shot MP4s + `-14 LUFS` A2 `<sceneId>-master.mp4` + `review.html`. |
| **Programmatic Remotion** (`2D / 2.5D / 3D`) | Deterministic `60 FPS` motion graphics, SaaS/UI walkthroughs, data storytelling, precision diagrams, kinetic typography, or exact 3D camera/OBB-SAT choreography (`kits-2d`, `kits-3d-and-kinematics`). | React `<Composition>` in `src/Root.tsx` (`qa` + `render`). |
| **Hybrid (`cinema export-remotion`)** | AI cinema plates combined with crisp Remotion typography (`>= 18 px`), HUDs, callouts, `<ContinuousSceneFlow />`, or `<SmartMusicBed />` composited at `60 FPS`. | `generated/cinema-manifest.ts` + `<CinemaSequence />` / `<CinemaShotPlate />` (`@make-pictures/remotion/kits/cinema`). |

---

## 2. Production Layout & Keys

`npx make-pictures cinema init <slug>` scaffolds a Cinema production under `src/videos/<slug>/` (respecting `make-pictures.json` `videosDir` / `--dir`):

```text
src/videos/<slug>/
├── cinema.json          # Project config (aspectRatio: 16:9|9:16, lang: en|pl, styleId, models, resolutions)
├── cast.json            # Cast Bible (characters[], baseRefs[], views{}, prompt)
├── sets/
│   └── main.json        # Set Bible (locationId, topologyPrompt, baseRefs[], stateRules{}, cameraAngles{})
├── scenes/
│   └── s01.json         # Scene manifest (sceneId, locationSet, castIds[], castRefs[], music, shots[])
├── audio.json           # ElevenLabs TTS/Dialogue/SFX/score manifest (clipId targets for shot.audioA2)
└── generated/
    └── cinema-manifest.ts  # Emitted by `cinema export-remotion`

out/cinema/<slug>/
├── cast/                # <charId>.png + <charId>_<view>.png
├── sets/<locationId>/   # master_wide.png + angle_<name>.png
└── scenes/<sceneId>/
    ├── keyframes/       # <shotId>_start.png (+ <shotId>_end.png for first_last)
    ├── shots/           # <shotId>_raw.mp4, <shotId>_stab.mp4 (+ .stab.json), <shotId>_final.mp4
    ├── review.html      # Interactive visual storyboard & QA board
    └── <sceneId>-master.mp4
```

- **API Keys (`.env.local` — never print or commit):** `GEMINI_API_KEY` powers `gemini-nano-banana-2.1` and `gemini-omni-1.2-flash`; `ELEVENLABS_API_KEY` powers `npx make-pictures audio <slug>`.
- **Zero-Spend Dry Runs & Offline Mocks:** Always run `--dry-run` before paid API calls to validate schemas, ref caps, and SHA-256 cache hits; use `--mock` for end-to-end offline testing.

---

## 3. The 6-Step Cinema Director Workflow (+ Hybrid Export)

### Step 1: Scaffold Production (`cinema init`)
```bash
npx make-pictures cinema init <slug> [--title="..."] [--style=tactile-craft] [--aspect=16:9|9:16] [--lang=en|pl] [--force] [--dir=<subdir>]
```
Refine `cast.json`, `sets/main.json`, `scenes/s01.json`, and `audio.json` (load `sound-and-music-design` for native PL/EN voices and phonetics, then run `npx make-pictures audio <slug>` when ready to synthesize `public/audio/<slug>/*.mp3`).

### Step 2: Cast Bible (`cinema cast`)
```bash
npx make-pictures cinema cast <slug> --dry-run
npx make-pictures cinema cast <slug> [--only=id1,id2] [--concurrency=4] [--mock] [--force]
```
Generates base character sheets (`<id>.png`) in parallel, then chains every entry in `views` (`<id>_<view>.png`) via `previous_interaction_id` so wardrobe, silhouette, and facial proportions stay locked.

### Step 3: Set Bible & `stateRules` (`cinema set`)
```bash
npx make-pictures cinema set <slug> [--set=main] --dry-run
npx make-pictures cinema set <slug> [--set=main] [--only=angle1] [--concurrency=4] [--mock] [--force]
```
Generates `master_wide.png` first, then chains all `cameraAngles` (`angle_<name>.png`) via `previous_interaction_id` to preserve architectural continuity. Encode lighting/prop transitions in `stateRules` (e.g., `lamp.off` / `lamp.on`, `timeOfDay.afternoon` / `dusk`) and select them per shot via `locationState` and `endLocationState`.

### Step 4: Keyframes & Mandatory `review.html` Inspection (`cinema keyframes`)
```bash
npx make-pictures cinema keyframes <slug> [--scene=s01] --dry-run
npx make-pictures cinema keyframes <slug> [--scene=s01] [--only=s01_01] [--concurrency=4] [--mock] [--force]
```
- Generates `<shotId>_start.png` in parallel, binding `scene.castIds` + `scene.castRefs` + `angle_<cameraAngle>.png` + `master_wide.png` + `shot.extraRefs`.
- For `mode: "first_last"`, chains `<shotId>_end.png` via the start keyframe's `previous_interaction_id` with `endLocationState` + `endRefs`.
- Writes `out/cinema/<slug>/scenes/<sceneId>/review.html`.
- **MANDATORY VISUAL INSPECTION GATE:** Inspect `review.html` and the generated `*_start.png` / `*_end.png` keyframes via `read_file` **before** running `cinema render`. Fix cast drift, framing issues, or unwanted props at the keyframe stage before spending video credits.

### Step 5: Omni 1.2 Render & v3 6-DOF Stabilization (`cinema render`)
```bash
npx make-pictures cinema render <slug> [--scene=s01] --dry-run
npx make-pictures cinema render <slug> [--scene=s01] [--only=s01_01] [--concurrency=3] [--stabilize=auto|opencv|ffmpeg] [--skip-audio] [--mock] [--force]
```
- **Omni 1.2 Natural-Language Binding:** Describe input images in plain prose inside `motionPrompt` (e.g., *"Use the first image as the starting frame and the second image as the final frame..."*).
- **Static Tripod Discipline:** Keep locked/static camera shots free of unsolicited dolly, pan, or handheld drift wording in `motionPrompt`.
- **v3 6-DOF Stabilizer (`stabilize_cinema_shot.py`):** Runs automatically after raw Omni render (`stabilize: { enabled: true, mode: "auto", deboil: "mild" }`, `deboil: "off" | "mild" | "medium"`). In `auto` mode, uses `uv` (`opencv-python-headless` + `numpy`) for 3-stage 6-DOF affine lock, trajectory smoothing, and 25-frame DIS de-jitter, falling back cleanly to FFmpeg `atadenoise` when `uv` is unavailable (`mode: "ffmpeg"`). Outputs `<shotId>_stab.mp4` + `.stab.json` audit metrics (cached under `v: 3`).
- Runs `cinema audio` automatically at the end unless `--skip-audio` is set.

### Step 6: A2 Audio Mix & Master Concat (`cinema audio`)
```bash
npx make-pictures cinema audio <slug> [--scene=s01] [--only=s01_01] [--dry-run] [--mock]
```
- Mixes `audioA2.voiceovers[]`, `audioA2.sfx[]`, continuous ducked `scene.music` (`baseVolume` vs `duckedVolume` during voiceovers), and optional `keepOmniFoley` (`boolean` or `{ startSec, endSec, gain }`). Each cue accepts an explicit `path` or a `clipId` (resolved from `public/audio/<slug>/<clipId>.mp3`, `generated/audio-manifest.ts`, or `public/audio/<slug>/{voiceovers,sfx,music}/<clipId>.mp3`).
- Applies **2-pass EBU R128 `-14 LUFS`** linear `loudnorm` (`I=-14.0:TP=-2.2:LRA=11`) + `alimiter`, optional `videoFadeInSec` / `videoFadeOutSec`, writes `<shotId>_final.mp4`, losslessly concatenates `<sceneId>-master.mp4`, verifies **`DECODE_OK`** via `ffmpeg`, and updates `review.html`.

### Optional Step 7: Hybrid Remotion Export (`cinema export-remotion`)
```bash
npx make-pictures cinema export-remotion <slug> [--scene=s01] [--use-stab] [--dry-run]
```
- Copies `<shotId>_final.mp4` (or `<shotId>_stab.mp4` with `--use-stab`, setting `muted: true`) and `<shotId>_start.png` into `public/cinema/<slug>/<sceneId>/`, probes exact durations via `ffprobe`, and generates `src/videos/<slug>/generated/cinema-manifest.ts` (`CINEMA_MANIFEST`, `CINEMA_TOTAL_FRAMES`).
- Render in Remotion with `@make-pictures/remotion/kits/cinema` (zero `three` imports):
  - `<CinemaSequence manifest={CINEMA_MANIFEST} cleanFirstFrame renderOverlay={(shot, index) => ...} />`
  - `<CinemaShotPlate src={...} cleanFirstFrame fadeInFrames={12} fadeOutFrames={12} />`
- Keep Frame `0` clean (`cleanFirstFrame={true}`), keep any Remotion overlay typography `>= 18 px` (`TYPOGRAPHY_FLOOR_1080P`), then verify with `npm run typecheck`, `npx make-pictures qa <CompositionId>`, and `npx make-pictures render <CompositionId>`.

---

## 4. Hard Cinema Invariants (Enforced by Schemas & Client)

1. **No Deprecated Omni Tags (`DEPRECATED_OMNI_TAG_RE`):** `motionPrompt` MUST NOT contain `<FIRST_FRAME>`, `<LAST_FRAME>`, `<IMAGE_REF_*>`, or `<VIDEO_REF_*>`. Use natural-language frame descriptions only.
2. **NB2.1 Reference Cap (`<= 14` refs, `MAX_NB21_REFS = 14`):** Cast `baseRefs`, view `refs`, set `baseRefs`/angle `refs`, and keyframe refs (auto-bound cast + angle + `master_wide` + `extraRefs`/`endRefs`) MUST NOT exceed **14** images.
3. **Omni Input Image Cap (`<= 6` images, `MAX_OMNI_IMAGES = 6`):** `start` keyframe (+ `end` keyframe in `first_last`) + `shot.omniRefs` MUST NOT exceed **6** images.
4. **Shot Duration Bounds (`3..10 s` for `first_last`, `3..15 s` for `single_frame`):** `CinemaShotSchema` rejects `durationSec < 3` or `durationSec > 15`, and requires `durationSec <= 10` plus non-empty `endPrompt` whenever `mode === 'first_last'`.
5. **`NO_RASTER_TEXT` Guard (`NO_RASTER_TEXT_GUARD_CLAUSE`):** `resolveStylePrompt` appends strict zero-text instructions to every Cast, Set, and Keyframe prompt so generated rasters contain no baked-in letters, UI labels, or watermarks.
6. **`--dry-run` Before Paid Runs:** Validate plans, ref counts, and cache hits with `--dry-run` before running uncached NB2.1 or Omni 1.2 generations.
