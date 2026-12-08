---
name: cinema-storyboard-omni
description: >-
  End-to-end AI Cinema Storyboard & Gemini Omni 1.2 production workflow via
  `npx make-pictures cinema` (init, cast, set, keyframes, render, audio,
  export-remotion) and `@make-pictures/remotion/kits/cinema` (CinemaSequence,
  CinemaShotPlate). Use when deciding between Cinema Track, Programmatic
  Remotion (2D/2.5D/3D), or Hybrid (export-remotion), authoring Cast/Set Bibles
  (including 360° angles and deterministic optical crops) and scene JSONs,
  inspecting review.html keyframes and timecoded dialogue cues, stabilizing
  shots with Stabilizer v4, mixing A2 -14 LUFS audio, or mounting cinema plates
  inside Remotion.
---

# Cinema Storyboard & Gemini Omni Pipeline (`make-pictures cinema`)

> **Tandem Skills Contract (`remotion-dev/skills`):** Base Remotion APIs (`<Composition>`, `<Series>`, `<OffthreadVideo>`, `staticFile()`, `npx remotion studio`, and `remotion render`) belong to official **`remotion-dev/skills`** (`npx remotion skills add`). Use this skill for the `make-pictures cinema` pipeline, Nano Banana 3 (`gemini-nano-banana-3`) + Gemini Omni 1.2 continuity rules, **Stabilizer v4** (6-DOF + ghost-free freeze + DIS MC-deboil + ROI lock), A2 `-14 LUFS` audio mixing, and `@make-pictures/remotion/kits/cinema` (`<CinemaSequence />`, `<CinemaShotPlate />`).

---

## 1. Choosing Your Track: Cinema vs. Programmatic Remotion vs. Hybrid

| Track | When to Choose | Output & Tooling |
| :--- | :--- | :--- |
| **Cinema Track** (`make-pictures cinema`) | Photorealistic, painterly, or character-driven narrative films requiring expressive human/creature acting, natural lighting transitions, and cinematic motion from `gemini-nano-banana-3` (up to `8K`) + `gemini-omni-1.2-flash`. | Stabilized v4 shot MP4s + `-14 LUFS` A2 `<sceneId>-master.mp4` + `review.html`. |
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
    ├── audio-manifest.ts   # ElevenLabs voiceover word timestamps (used by review.html lip-sync reference)
    └── cinema-manifest.ts  # Emitted by `cinema export-remotion`

out/cinema/<slug>/
├── cast/                # <charId>.png + <charId>_<view>.png
├── sets/<locationId>/   # master_wide.png + angle_<name>.png (AI-derived & deterministic optical crops)
└── scenes/<sceneId>/
    ├── keyframes/       # <shotId>_start.png (+ <shotId>_end.png for first_last)
    ├── shots/           # <shotId>_raw.mp4, <shotId>_stab.mp4 (+ .stab.json), <shotId>_final.mp4
    ├── review.html      # Interactive visual storyboard, v4 metrics & timecoded dialogue board
    └── <sceneId>-master.mp4
```

- **API Keys (`.env.local` — never print or commit):** `GEMINI_API_KEY` (Paid Tier) powers `gemini-nano-banana-3` (default, `1K/2K/4K/8K`, native RGBA transparency) and `gemini-omni-1.2-flash`; `ELEVENLABS_API_KEY` powers `npx make-pictures audio <slug>`.
- **Zero-Spend Dry Runs & Offline Mocks:** Always run `--dry-run` before paid API calls to validate schemas, ref caps, and SHA-256 cache hits; use `--mock` for end-to-end offline testing.

---

## 3. The 6-Step Cinema Director Workflow (+ Hybrid Export)

### Step 1: Scaffold Production (`cinema init`)
```bash
npx make-pictures cinema init <slug> [--title="..."] [--style=tactile-craft] [--aspect=16:9|9:16] [--lang=en|pl] [--force] [--dir=<subdir>]
```
Refine `cast.json`, `sets/main.json`, `scenes/s01.json`, and `audio.json` (load `sound-and-music-design` for native PL/EN voices and phonetics, then run `npx make-pictures audio <slug>` to synthesize `public/audio/<slug>/*.mp3` and `generated/audio-manifest.ts`).

### Step 2: Cast Bible (`cinema cast`)
```bash
npx make-pictures cinema cast <slug> --dry-run
npx make-pictures cinema cast <slug> [--only=id1,id2] [--concurrency=4] [--batch] [--mock] [--force]
```
Generates base character sheets (`<id>.png`) in parallel, then chains every entry in `views` (`<id>_<view>.png`) via `previous_interaction_id` so wardrobe, silhouette, and facial proportions stay locked. Set optional `"transparent": true` on `cast.json` or an individual character to generate native RGBA PNG character sheets with Nano Banana 3 so studio backdrop lighting never leaks into scene keyframes. Pass `--batch` to submit uncached generations via the asynchronous Gemini Batch API (`-50%` cost).

### Step 3: 360° Set Bible, `8K` Master, Optical Crops (`upscale`) & `stateRules` (`cinema set`)
```bash
npx make-pictures cinema set <slug> [--set=main] --dry-run
npx make-pictures cinema set <slug> [--set=main] [--only=angle1] [--concurrency=4] [--batch] [--mock] [--force]
```
- **Phase 1 (`master_wide.png`):** Establishes the primary wall / room topology (e.g., North wall). Set optional `"masterSize": "8K"` in `sets/<id>.json` to render `master_wide.png` at `10880×6120` (`16:9`) so downstream optical crops remain `> 2K` native sharpness at zero extra API cost per angle.
- **Phase 2 (AI-derived `cameraAngles`):** Chains `{ prompt, refs? }` angles via `previous_interaction_id` — including **180° opposite-wall reverse plates** (e.g., `kitchen_south`) to build a complete **360° room plan** with zero contradictory furniture.
- **Phase 3 (Deterministic Optical Crop Angles — 0 architectural drift, optional NB3 `upscale`):** Declare medium/close-up framing plates (`50mm` / `65mm`) directly in `cameraAngles` using normalized `[0, 1]` coordinates (with optional `"upscale": "2K" | "4K" | "8K"` for Nano Banana 3 direct upsampling without changing composition):
  ```json
  "clock_full_50mm": {
    "cropFrom": "master_wide",
    "crop": { "x": 0.04, "y": 0.02, "w": 0.56, "h": 0.56 },
    "upscale": "2K"
  }
  ```
  Without `upscale`, `cinema set` crops and Lanczos-scales back to the parent plate's exact resolution at zero API cost; with `upscale`, it extracts native crop pixels and runs Nano Banana 3 `task: "upscale"` (automatically two-stepping `1K → 2K → 8K` when needed) with SHA-256 caching.
- Encode lighting/prop transitions in `stateRules` (e.g., `lamp.off` / `lamp.on`, `magic_world.warm_timber` / `sapphire_crystal`) and select them per shot via `locationState` and `endLocationState`.

### Step 4: Keyframes, Hard-Mask Edits (`startMask`/`endMask`) & Mandatory `review.html` Inspection (`cinema keyframes`)
```bash
npx make-pictures cinema keyframes <slug> [--scene=s01] --dry-run
npx make-pictures cinema keyframes <slug> [--scene=s01] [--only=s01_01] [--concurrency=4] [--batch] [--mock] [--force]
```
- **Standard Shots (`skipSetTopology` omitted/`false`):** Automatically injects `ROOM TOPOLOGY LOCK (MUST MATCH MASTER SET)` from `setBible.topologyPrompt` and binds `angle_<cameraAngle>.png` + `master_wide.png` + `scene.castIds` + `scene.castRefs` + `shot.extraRefs`.
- **Cutaways, Macros, 180° Angles & Optical Crops (`skipSetTopology: true`):** Omits `topologyPrompt`, `angle_<cameraAngle>.png`, `master_wide.png`, and `scene.castRefs`, sending **only `shot.extraRefs`** (falling back to `master_wide.png` only when `extraRefs` is empty) so wide-room references never contaminate tight macros, opposite walls, or cross-scene continuation plates.
- **Anchored Returns (`startFromKeyframe`) & Hard-Mask Edits (`startMask` / `endMask`):** Set `startFromKeyframe: "<shotId>_end"` (or a relative/cross-scene path) to copy an existing keyframe PNG + `.meta.json` as `<shotId>_start.png` without regenerating. Add a binary PNG `startMask` (with `startFromKeyframe` + `startPrompt`) or `endMask` (on `first_last` shots) to run Nano Banana 3 Hard Mask-Based Editing (white `> 127` = edited region, black `<= 127` = 1:1 frozen pixels) for surgical state/prop transitions with zero background drift.
- **Clean `first_last` End Keyframes:** Chains `<shotId>_end.png` via `previous_interaction_id` + **only `shot.endRefs`** (never re-attaching prior-state `startRefs`, enabling clean world/lighting state transformations such as `warm_timber → sapphire_crystal` and back). Pass `--batch` for asynchronous `-50%` Batch API keyframe generation on large scenes.
- Writes `out/cinema/<slug>/scenes/<sceneId>/review.html`, including a copy-pasteable **Timecoded Dialogue Reference** computed from `generated/audio-manifest.ts` + each VO cue's `offsetSec`.
- **MANDATORY VISUAL INSPECTION GATE:** Inspect `review.html` and the generated `*_start.png` / `*_end.png` keyframes via `read_file` **before** running `cinema render`. Fix cast drift, framing issues, or unwanted props at the keyframe stage before spending video credits.

### Step 5: Omni 1.2 Render & Stabilizer v4 (`cinema render`)
```bash
npx make-pictures cinema render <slug> [--scene=s01] --dry-run
npx make-pictures cinema render <slug> [--scene=s01] [--only=s01_01] [--concurrency=3] [--stabilize=auto|opencv|ffmpeg] [--skip-audio] [--mock] [--force]
```
- **Omni 1.2 Natural-Language Binding:** Describe input images in plain prose inside `motionPrompt` (e.g., *"Use the first image as the starting frame and the second image as the final frame..."*).
- **Stabilizer v4 (`stabilize_cinema_shot.py`):** Runs automatically after raw Omni render (cached under `v: 4`). Schema options under `shot.stabilize`:
  - `enabled` (`boolean`, default `true`)
  - `mode`: `"auto" | "opencv" | "ffmpeg"` — execution backend (`auto` uses `uv` + `opencv-python-headless` + `numpy`, falling back cleanly to FFmpeg `atadenoise` when `uv` is absent).
  - `cameraMode`: `"auto" | "static" | "moving"` — forces tripod lock, smooth trajectory, or auto-detection (if omitted, automatically infers `"static"` whenever `motionPrompt` declares `"LOCKED-OFF STATIC TRIPOD"`).
  - `bgFreeze`: `0.0..1.0` (default `1.0`) — ghost-free static background plate freeze protected by a shot-wide `(p95 - p05)` `static_eligible` corridor gate (zero ghost trails behind leaning/moving actors). **Tuning rule:** use `0.92–1.0` for static dialogue/acting shots; lower to `0.55–0.65` for full-frame magic/lighting transformations.
  - `mcDeboil`: `"on" | "off"` (default `"on"`) — 5-frame DIS motion-compensated temporal de-boil with tight occlusion gating (`16.0`) to keep fast lip-sync and blinks sharp while eliminating 2D contour boil.
  - `deboil`: `"off" | "mild" | "medium"` (default `"mild"`, `atadenoise=0.04/0.09/s=7`).
  - `lockRois`: optional `[[x, y, w, h], ...]` + `lockRoiSource` — deterministic illumination-adapted ROI locks for delicate background props (clocks, hanging birdcages) with automatic passthrough for bright luminous FX and darker/warm foreground occluders.
  - `sharedBg` / `autoCleanBg`: pass an explicit clean background plate PNG (`sharedBg`) or set `autoCleanBg: true` to automatically decompose `<shotId>_start.png` via Nano Banana 3 Layer Decomposition and feed Layer 0 (`layer_0_bg.png`) into Stabilizer v4's `--shared-bg` flag for artifact-free `bgFreeze` even when actors occlude the set.
  - Emits `<shotId>_stab.mp4` + `.stab.json` (`backend: "opencv_v4"`, `mad_reduction_pct`, `residual_adj_tx_std_px`, `moving_zone_ghost_p99`), surfaced automatically in `review.html`.
- Runs `cinema audio` automatically at the end unless `--skip-audio` is set.

### Step 6: A2 Audio Mix & Master Concat (`cinema audio`)
```bash
npx make-pictures cinema audio <slug> [--scene=s01] [--only=s01_01] [--dry-run] [--mock]
```
- Mixes `audioA2.voiceovers[]`, `audioA2.sfx[]`, continuous ducked `scene.music` (`loop: true` by default via `-stream_loop -1` so scenes longer than the score track never drop to silence; `baseVolume` vs `duckedVolume` during voiceovers), and optional `keepOmniFoley` (`boolean` or `{ startSec, endSec, gain }`).
- Each cue accepts an explicit `path` or a `clipId` (resolved from `public/audio/<slug>/<clipId>.mp3`, `generated/audio-manifest.ts`, or `public/audio/<slug>/{voiceovers,sfx,music}/<clipId>.mp3`).
- Applies **2-pass EBU R128 `-14 LUFS`** linear `loudnorm` (`I=-14.0:TP=-2.2:LRA=11`) + `alimiter=limit=0.72` (holding True Peak safely `<= -1.9 dBFS`), optional `videoFadeInSec` / `videoFadeOutSec`, writes `<shotId>_final.mp4`, losslessly concatenates `<sceneId>-master.mp4`, verifies **`DECODE_OK`** via `ffmpeg`, and updates `review.html`.

### Optional Step 7: Hybrid Remotion Export (`cinema export-remotion`)
```bash
npx make-pictures cinema export-remotion <slug> [--scene=s01] [--use-stab] [--dry-run]
```
- Copies `<shotId>_final.mp4` (or `<shotId>_stab.mp4` with `--use-stab`, setting `muted: true`) and `<shotId>_start.png` into `public/cinema/<slug>/<sceneId>/`, probes exact durations via `ffprobe`, and generates `src/videos/<slug>/generated/cinema-manifest.ts` (`CINEMA_MANIFEST`, `CINEMA_TOTAL_FRAMES`).
- Render in Remotion with `@make-pictures/remotion/kits/cinema` (zero `three` imports):
  - `<CinemaSequence manifest={CINEMA_MANIFEST} cleanFirstFrame renderOverlay={(shot, index) => ...} />`
  - `<CinemaShotPlate src={...} cleanFirstFrame fadeInFrames={12} fadeOutFrames={12} />`
  - `<DepthLayeredTitlePlate backgroundSrc={...} foregroundSrc={...} title="..." subtitle="..." />` — sandwiches crisp Remotion typography (`>= 18 px`) between Layer 0 background and Layer 1..N foreground RGBA plates from `npx make-pictures assets decompose`.
- Keep Frame `0` clean (`cleanFirstFrame={true}`), keep any Remotion overlay typography `>= 18 px` (`TYPOGRAPHY_FLOOR_1080P`), then verify with `npm run typecheck`, `npx make-pictures qa <CompositionId>`, and `npx make-pictures render <CompositionId>`.

---

## 4. Cinema Directing Craft (Battle-Tested Omni 1.2 Rules)

1. **Zero Same-Angle Cuts (Shot-Reverse-Shot Cinema Edit):** NEVER cut consecutively between two separate Omni clips sharing the exact same camera axis — separate AI generations subtly redraw clothing folds and background patches, causing visible jumps. Alternate camera setups like real cinema (wide master ↔ speaker MCU ↔ listener two-shot ↔ macro/prop insert) and use longer `single_frame` takes (up to `15 s`) for sustained continuous beats.
2. **Timecoded Dialogue in `motionPrompt` (Lip-Sync IoU `0.75–0.95`):** For every speaking shot, embed the exact target-language dialogue with `[start-end]` timestamps (copy from `review.html`'s `Timecoded Dialogue Reference`) directly inside `motionPrompt`, e.g.:
   `[2.46-3.58s] "Widzicie teraz?" [3.82-5.42s] "Świat nigdy nie był niemy."`
   Explicitly direct non-speaking characters to keep mouths closed while staying physically alive (*expressive silent acting* — glances, nods, gestures, breathing; never frozen statues!).
3. **Never Leak Omni Vocals Into Dubbed Audio (`keepOmniFoley`):** Only enable `keepOmniFoley` on strictly non-vocal physical foley (footsteps, creaks, shutters). For laughs, giggles, gasps, or dialogue shots, use dedicated studio SFX/VO files so Omni's native English vocalizations never bleed into Polish or other language tracks.
4. **Static Tripod Discipline & Zero On-Screen SFX Text:** Start locked shots with `LOCKED-OFF STATIC TRIPOD CAMERA (zero zoom, zero pan, zero cuts, zero camera shake)` (which also auto-selects Stabilizer v4 `cameraMode: "static"`). On knocking/impact SFX shots, explicitly add `STRICTLY ZERO TEXT, ZERO LETTERS, ZERO COMIC-BOOK WORDS ANYWHERE ON SCREEN` so Omni does not paint comic-book onomatopoeia.
5. **Explicit Physical Action Order:** When a character enters or exits through a door, cabinet, or portal, spell out the exact physical sequence in `motionPrompt` (e.g., *walks step-by-step completely inside first → ONLY AFTER disappearing completely does the door swing shut*).

---

## 5. Hard Cinema Invariants (Enforced by Schemas & Client)

1. **No Deprecated Omni Tags (`DEPRECATED_OMNI_TAG_RE`):** `motionPrompt` MUST NOT contain `<FIRST_FRAME>`, `<LAST_FRAME>`, `<IMAGE_REF_*>`, or `<VIDEO_REF_*>`. Use natural-language frame descriptions only.
2. **Nano Banana 3 Reference Cap (`<= 14` refs, `MAX_IMAGE_REFS = MAX_NB21_REFS = 14`):** Cast `baseRefs`, view `refs`, set `baseRefs`/angle `refs`, and keyframe refs MUST NOT exceed **14** images (up to 10 objects + 4 characters).
3. **Omni Input Image Cap (`<= 6` images, `MAX_OMNI_IMAGES = 6`):** `start` keyframe (+ `end` keyframe in `first_last`) + `shot.omniRefs` MUST NOT exceed **6** images.
4. **Shot Duration Bounds (`3..10 s` for `first_last`, `3..15 s` for `single_frame`):** `CinemaShotSchema` rejects `durationSec < 3` or `durationSec > 15`, requires `durationSec <= 10` plus non-empty `endPrompt` whenever `mode === 'first_last'`, and requires `startPrompt` unless `startFromKeyframe` is provided.
5. **`NO_RASTER_TEXT` Guard (`NO_RASTER_TEXT_GUARD_CLAUSE`):** `resolveStylePrompt` appends strict zero-text instructions to every Cast, Set, and Keyframe prompt so generated rasters contain no baked-in letters, UI labels, or watermarks.
6. **`--dry-run` Before Paid Runs:** Validate plans, ref counts, and cache hits with `--dry-run` before running uncached Nano Banana 3 or Omni 1.2 generations.
