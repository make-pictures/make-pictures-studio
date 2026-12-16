---
name: cinema-storyboard-omni
description: >-
  Track 2 (Cinema) end-to-end production workflow combining Gemini Nano Banana 3
  (3-proposal style gate, 1:1 PIL architectural blueprints, surgical feather
  edits, Cast & 360° Set Bibles, 2K 3D surface normal maps), Gemini Omni 1.2
  Flash (3-camera 35° studio, SPEAKER LOCK, zero fal.ai), Stabilizer v4 (6-DOF
  + ghost-free freeze + DIS MC-deboil + polygonal locks with foreground hand
  occlusion protection, pure 24p without minterpolate), two-point ElevenLabs
  eleven_v4 lip-sync (computeTwoPointLipSync + `cinema lipsync` 8-point mouth
  audit), and 60 FPS Remotion finishing (`@make-pictures/remotion/kits/cinema`:
  CinemaSequence, CinemaShotPlate, NormalLitPlate, LightDustDissipation).
---

# Track 2 — Cinema: Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs (`make-pictures cinema`)

> **Tandem Skills Contract (`remotion-dev/skills`):** Base Remotion APIs (`<Composition>`, `<Series>`, `<OffthreadVideo>`, `staticFile()`, `npx remotion studio`, and `remotion render`) belong to official **`remotion-dev/skills`** (`npx remotion skills add`). Use this skill for the complete **Track 2 (Cinema)** pipeline — from 3-proposal visual direction through 60 FPS Remotion finishing and normal-map relighting.

---

## 1. Track 2 Keys, Layout & Zero-Spend Safety

- **Required Keys (`.env.local` — never print or ask in chat):**
  - `ELEVENLABS_API_KEY` — ElevenLabs `eleven_v4` voices, dialogue, music & SFX.
  - `GEMINI_API_KEY` (Paid Tier from Google AI Studio: `https://aistudio.google.com/apikey`) — `gemini-nano-banana-3` (`1K/2K/4K/8K`, native RGBA, layer decomposition, normal maps) + `gemini-omni-1.2-flash` video.
- **Zero-Spend Dry Runs & Offline Mocks:** Always validate plans, ref caps, and cache hits with `--dry-run` before paid runs; use `--mock` for end-to-end offline testing.
- **ZERO `fal.ai`:** Never introduce expensive third-party lip-sync APIs (`fal.ai`). **Nano Banana 3 + Gemini Omni 1.2 + Stabilizer v4 + Two-Point Lip-Sync** delivers studio-grade character dialogue at a fraction of the cost.

```text
src/videos/<slug>/
├── cinema.json          # Project config (aspectRatio: 16:9|9:16, lang: pl|en, styleId, models, resolutions)
├── cast.json            # Cast Bible (characters[], baseRefs[], views{}, transparent?)
├── sets/main.json       # Set Bible (master_wide + 35° MCU angles + optical crops + stateRules{})
├── scenes/s01.json      # Scene manifest (locationSet, castIds[], music, shots[])
├── audio.json           # ElevenLabs eleven_v4 voiceovers/SFX/score
└── generated/
    ├── audio-manifest.ts   # Word-level timestamps for lip-sync & timecoded prompts
    └── cinema-manifest.ts  # Emitted by `cinema export-remotion`

out/cinema/<slug>/
├── cast/                # <charId>.png + <charId>_<view>.png
├── sets/<locationId>/   # master_wide.png + angle_<name>.png (35° MCUs, 180° reverses, optical crops)
└── scenes/<sceneId>/
    ├── keyframes/       # <shotId>_start.png (+ <shotId>_end.png for first_last)
    ├── shots/           # <shotId>_raw.mp4, <shotId>_stab.mp4 (+ .stab.json), <shotId>_final.mp4
    ├── lipsync-audit.json & mouth-audit-<sceneId>.png
    ├── review.html      # Interactive storyboard, v4 metrics & timecoded dialogue cues
    └── <sceneId>-master.mp4
```

---

## 2. The 6 Guided Cinema Gates (Lead the User Step by Step)

### Gate 1: Scaffold & Story/Pedagogy Lock (`cinema init`)
```bash
npx make-pictures cinema init <slug> [--title="..."] [--style=tactile-craft] [--aspect=16:9|9:16] [--lang=pl|en]
```
- Apply the editorial & pedagogical standards from `make-pictures-director` & `sound-and-music-design`: warm opening invitation before any sound/visual demo, respectful plain language (no patronizing hooks, no *"załóż słuchawki"*, no stiff metaphors), 1 deep phenomenon per Short, and verified facts.

### Gate 2: Mandatory 3-Proposal Style Gate (Nano Banana 3)
- **Before generating cast, sets, or video**, generate **3 distinct stylized 2K proposals** (`npx make-pictures image ... --size=2K`) that avoid uncanny-valley photorealism (favor warm, expressive stylized 3D like *Coco/Luca/Encanto* or cohesive painterly worlds with clean, uncluttered sets).
- Present all 3 proposals to the user and get **explicit approval** on the winning visual direction before continuing.

### Gate 3: Cast Bible, 3-Camera 35° Set Bible, 1:1 Blueprints & 2K Normal Maps
1. **Cast Bible (`cinema cast`):**
   ```bash
   npx make-pictures cinema cast <slug> --dry-run
   npx make-pictures cinema cast <slug> [--only=id1] [--concurrency=4] [--batch] [--mock] [--force]
   ```
   - Chains character views via `previous_interaction_id` so silhouette, wardrobe, and facial proportions stay locked. Optional `"transparent": true` creates native RGBA character sheets so studio backdrops never leak into keyframes.
2. **3-Camera Studio Set Bible (`cinema set` — True 35° Cuts, ZERO Axial Zoom Jumps!):**
   ```bash
   npx make-pictures cinema set <slug> [--set=main] --dry-run
   npx make-pictures cinema set <slug> [--set=main] [--concurrency=4] [--batch] [--mock] [--force]
   ```
   - Build a true **3-camera studio**: `master_wide.png` (supports `"masterSize": "8K"`) + dedicated **`~35°` Medium Close-Up (`MCU`) plates** for each character (obeying the 30° & 180° eyeline rules — Speaker A looks right, Speaker B looks left) + optional 180° opposite-wall plates and deterministic optical crops (`cropFrom` + normalized `crop` + optional NB3 `upscale`).
   - Encode lighting/prop transitions in `stateRules` and select them per shot via `locationState` / `endLocationState`.
3. **1:1 Architectural Blueprints & Surgical Pixel-Locked Edits (`cinema keyframes`):**
   ```bash
   npx make-pictures cinema keyframes <slug> [--scene=s01] --dry-run
   npx make-pictures cinema keyframes <slug> [--scene=s01] [--concurrency=4] [--batch] [--mock] [--force]
   ```
   - **Exact Geometry / Anatomy via PIL Blueprints:** Whenever a shot requires real-world geometry or scientific proportions (e.g., piano keys `2+3` edge-to-edge with realistic length, pin-to-pin `2:1` & `3:2` strings, 3-string trichords, precision instruments), draw a clean 1:1 pixel-exact PIL blueprint guide first and pass `[style_ref, blueprint_guide]` with `thinking_level: "high"`.
   - **Surgical Pixel-Locked Edits:** When fixing only one band of an approved keyframe, use `startMask`/`endMask` hard-mask editing or feather-composite (`20–30 px` smoothstep) the untouched region from the original image to guarantee `0.00 px` coordinate drift on measured overlays.
   - Use `skipSetTopology: true` on cutaways/macros/180° angles so wide-room refs never contaminate tight frames; use `startFromKeyframe` for anchored returns; keep `endRefs` clean on `first_last` transformations.
4. **2K 3D Surface Normal Maps for Dynamic 60 FPS Relighting:**
   ```bash
   npx make-pictures assets maps <keyframe.png> --out-dir=<mapsDir> --types=normals --size=2K
   ```
   Generate a pixel-locked camera-space normal map (`*_normals.png`) for every keyframe that will receive dynamic 60 FPS light or acoustic/scientific visualizations.
5. **MANDATORY ANATOMICAL & VISUAL REVIEW GATE:** Open `review.html` and every generated keyframe via `read_file` with the user. Check anatomy, instrument proportions, framing, and clutter **before** spending a single video credit!

### Gate 4: `eleven_v4` Audio Synthesis & Audition
- Follow **`sound-and-music-design`** (`ELEVENLABS_MODEL_ID=eleven_v4`, native PL/EN voices, emotion tags, `.` instead of `!` for Rafał).
- Run `npx make-pictures audio <slug>` and audition every `.mp3` via `read_file`.
- During solo acoustic/sound demonstrations: **strict zero speech overlap** and **`0.00` music bed** (`~0.3 s` breath before, `2.4 s` dissipation after, smooth `1.2 s` music crossfades).

### Gate 5: Omni 1.2 Render, Stabilizer v4 & Two-Point Lip-Sync Audit
1. **Render & Stabilize (`cinema render`):**
   ```bash
   npx make-pictures cinema render <slug> [--scene=s01] --dry-run
   npx make-pictures cinema render <slug> [--scene=s01] [--concurrency=3] [--stabilize=auto|opencv|ffmpeg] [--skip-audio]
   ```
   - **Short, Punchy Single-Speaker Takes (`4–7 s`, max `11 s`):** Avoid multi-sentence drift! Keep prompts neutral (no celebrity names or safety triggers), forbid hallucinated sparkles/particles (so our 60 FPS engine owns 100% of light), and enforce **`SPEAKER LOCK`**:
     - Quote the exact spoken line with `[start-end]` timestamps from `review.html`'s `Timecoded Dialogue Reference`.
     - Lock every listener's mouth explicitly (`CRITICAL SILENCE LOCK: lips MUST remain 100% SEALED CLOSED throughout the entire shot`, while keeping subtle nods/glances/breathing alive).
   - **Stabilizer v4 (`stabilize_cinema_shot.py` — Pure `24p`, NEVER `minterpolate`!):**
     - Runs 6-DOF affine lock + ghost-free `bgFreeze` (`0.92–1.0` static acting, `0.55–0.65` full-frame magic transforms) + 5-frame DIS `mcDeboil` + optional `lockRois` / **`lockPolygons`** (polygonal static architecture locks for diagonal props like lid struts, with built-in **foreground hand/limb occlusion protection** so actors' hands never vanish behind locked props!) + optional `sharedBg` / `autoCleanBg`.
     - **NEVER run `ffmpeg minterpolate`** on Omni clips (it amplifies optical-flow shimmer). Keep stabilized character clips at pure cinematic `24p` while 60 FPS overlays run natively above them.
     - Verify every `.stab.json`: `residual_adj_tx_std_px < 0.002 px`, `mad_reduction_pct >= 85%`, `anchor_fallbacks == 0`.
2. **Two-Point Lip-Sync & Dense Visual Mouth Audit (`cinema lipsync`):**
   ```bash
   npx make-pictures cinema lipsync <slug> [--scene=s01] [--points=8]
   ```
   - Measures active speech span (`22%` peak RMS) directly on `<shotId>_raw.mp4` scratch audio, computes exact Remotion two-point `startFrom` + `playbackRate` (`computeTwoPointLipSync`), scans every ElevenLabs word for silent-mouth drift (`silentWordCount`), recommends `recommendLCutAtSec` whenever VO outlasts Omni speech, and renders a dense 8-point (`12%..95%`) visual mouth-audit contact sheet (`mouth-audit-<sceneId>.png`).
   - **MANDATORY:** Inspect `mouth-audit-<sceneId>.png` via `read_file`. If any shot shows closed lips on late syllables, shorten the take or trigger a motivated **L-cut** to a macro/visualization before the dead-mouth tail!
3. **A2 Broadcast Audio Mix (`cinema audio`):**
   ```bash
   npx make-pictures cinema audio <slug> [--scene=s01]
   ```
   Mixes `audioA2.voiceovers[]`, `audioA2.sfx[]`, looping ducked `scene.music`, and optional non-vocal `keepOmniFoley` through 2-pass EBU R128 **`-14 LUFS`** (`TP <= -1.9 dBFS`) and verifies `DECODE_OK`. Never enable `keepOmniFoley` on dialogue/vocal shots so Omni's native vocalizations never bleed into dubbed tracks.

### Gate 6: 60 FPS Remotion Finishing, Relighting & Final QA (`cinema export-remotion`)
```bash
npx make-pictures cinema export-remotion <slug> [--scene=s01] [--use-stab]
```
Generates `src/videos/<slug>/generated/cinema-manifest.ts` and copies plates into `public/cinema/<slug>/<sceneId>/`. Compose in Remotion with `@make-pictures/remotion/kits/cinema` (zero `three` imports!):
- **`<CinemaSequence />` & `<CinemaShotPlate lipSync={...} cleanFirstFrame />`:** Ghost-free motivated cuts between `Wide ↔ 35° MCU A ↔ 35° MCU B` and macro inserts (NEVER alpha cross-dissolve two same-camera Omni takes — causes double-exposure ghosts; NEVER axial `1.00× ↔ 1.13×` zoom jumps when a true 35° MCU plate exists!). Use cinematic **L-cuts / J-cuts** into macros at the end of sentences.
- **`<NormalLitPlate albedoSrc={...} normalMapSrc={...} lights={[...]} />`:** Pure WebGL2 2K normal-map relighting with hardware mipmaps, `anisotropy = 8`, locked `zoom = 1.0` (`0.00 px` overlay drift), and smooth continuous float light coordinates (NEVER snap lights with `Math.floor()`).
- **`<LightDustDissipation startFrame={...} durationFrames={144} />` & `createBorderlessScrimStyle()`:** Dissolve acoustic/light visualizations organically over `2.3–2.5 s` into drifting seeded dust motes (never abrupt cutoffs); stop visual beats cleanly the instant the last sound ends; keep floating serif titles on borderless radial scrims (`0%` alpha by `76%`) and keep ALL light/chart overlays strictly off character faces (`0 px` overlap).
- **`<DepthLayeredTitlePlate />`:** Sandwich crisp `>= 18 px` titles between Layer 0 background and Layer 1..N foreground RGBA plates from `assets decompose`.
- **Clean Localization (`pl` | `en`):** Share one visual engine with parameterized labels, notation (`Es4` vs `E♭4`, comma vs dot decimals), and native `eleven_v4` audio per language.
- **Final Verification:** Run `npm run typecheck`, `npx make-pictures qa <CompositionId>`, inspect `out/qa-<CompositionId>.png` + peak hero stills + final scientific/anatomical checklist, then `npx make-pictures render <CompositionId>` (`-14 LUFS`) and audition the final `.mp4`.

---

## 3. Hard Cinema Invariants (Enforced by Schemas & Client)

1. **No Deprecated Omni Tags (`DEPRECATED_OMNI_TAG_RE`):** `motionPrompt` MUST NOT contain `<FIRST_FRAME>`, `<LAST_FRAME>`, `<IMAGE_REF_*>`, or `<VIDEO_REF_*>`. Use natural-language frame descriptions only.
2. **Nano Banana 3 Reference Cap (`<= 14` refs, `MAX_IMAGE_REFS = 14`):** Cast, set, and keyframe refs MUST NOT exceed **14** images.
3. **Omni Input Image Cap (`<= 6` images, `MAX_OMNI_IMAGES = 6`):** `start` (+ `end` in `first_last`) + `shot.omniRefs` MUST NOT exceed **6** images.
4. **Shot Duration Bounds (`3..10 s` for `first_last`, `3..15 s` for `single_frame`):** Enforced by `CinemaShotSchema`.
5. **`NO_RASTER_TEXT` Guard (`NO_RASTER_TEXT_GUARD_CLAUSE`):** Automatically appended to every Cast, Set, and Keyframe prompt so generated rasters contain zero baked-in text, letters, or watermarks.
6. **Static Tripod Discipline & Action Order:** Prefix locked shots with `LOCKED-OFF STATIC TRIPOD CAMERA (zero zoom, zero pan, zero cuts, zero camera shake)`, add `STRICTLY ZERO TEXT, ZERO LETTERS, ZERO COMIC-BOOK WORDS ANYWHERE ON SCREEN` on impact SFX shots, and spell out physical enter/exit action order step-by-step.
7. **`--dry-run` Before Paid Runs:** Always dry-run before uncached Nano Banana 3 or Omni 1.2 calls.
