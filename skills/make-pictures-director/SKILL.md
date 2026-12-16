---
name: make-pictures-director
description: >-
  Two-Track guided production router for 60 FPS Remotion videos with
  @make-pictures/remotion and @make-pictures/cli: Track 1 Motion (code-generated
  2D/2.5D/3D + ElevenLabs, only ELEVENLABS_API_KEY) and Track 2 Cinema (Gemini
  Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs + optional 60 FPS Remotion
  overlays & 2K normal-map relighting, ELEVENLABS_API_KEY + GEMINI_API_KEY). Use
  whenever starting a new film, guiding the user step-by-step through approval
  gates, writing audio.json, configuring make-pictures.json, pacing scenes
  (>= 4.5 s) with ContinuousSceneFlow, running qa, exporting Remotion Elements,
  or rendering -14 LUFS MP4s.
---

# make.pictures Director — Two-Track Guided Production Workflow (`60 FPS`)

> **Tandem Skills Contract (`remotion-dev/skills`):** Base Remotion APIs (`<Composition>`, `spring()`, `interpolate()`, `<Img>`, `<OffthreadVideo>`, `<Sequence>`, `calculateMetadata`, Remotion Studio, and `remotion render`) are owned by official **`remotion-dev/skills`** (`npx remotion skills add`). Load `remotion-dev/skills` for base Remotion API questions, and use `make.pictures` skills for track routing, guided directing, art direction, visual kits, Cinema Omni storyboards, ElevenLabs audio/mastering, and Director QA.

---

## 0. Step 0 — Pick Your Track & Lead the User by the Hand

Every project follows **one of two crystal-clear tracks** (the user can switch or combine anytime — never overwhelm them with a third "Hybrid" track):

| Track | Best For | Visual Engine | Required Keys (`.env.local`) |
| :--- | :--- | :--- | :--- |
| **Track 1 — Motion** | Explainers, SaaS/product launches, data storytelling, architecture diagrams, kinetic typography, 2.5D paper dioramas, 3D soft-clay podcasts | 100% code-generated `2D / 2.5D / 3D` in Remotion (`@make-pictures/remotion/kits/*`) + optional offline `cutout` / `clean-scan` | **`ELEVENLABS_API_KEY` only** *(or `--mock` offline)* |
| **Track 2 — Cinema** | Character-driven stories, stylized animated explainers, narrative films, expressive dialogue, sound-as-light & 2K normal-map visual experiments | **Gemini Nano Banana 3** (keyframes, blueprints, 2K normal maps) + **Gemini Omni 1.2** (video) + optional `60 FPS` Remotion overlays & relighting | **`ELEVENLABS_API_KEY` + `GEMINI_API_KEY`** *(Google AI Studio)* |

### Hand-Holding Communication Contract (CRITICAL)
Keep the barrier to entry as low as possible — the user should **always know where they are, what just happened, and what they are approving**:
1. **Check `make-pictures.json` (`track`) & keys** (`npx make-pictures doctor` or `onboard`) without ever printing `.env.local`. If the user hasn't picked a track yet, briefly present the 2-row table above and recommend the best fit for their idea.
2. **Announce every step & gate clearly** (e.g. *"Etap 2/6 — Bramka Stylu: oto 3 propozycje wizualne. Wybierz kierunek zanim przejdziemy do audio i wideo"*).
3. **Never spend paid API credits (ElevenLabs / Gemini) without an explicit approval gate** on the script/style/keyframes first.
4. **Never suggest Gemini-only tools** (`image`, `assets decompose`, `assets maps`, `cinema`) to a Track 1 (**Motion**) user unless they explicitly choose to upgrade to Track 2 (**Cinema**).

---

## 1. Universal Editorial, Pedagogical & Scientific Standards (Both Tracks)

1. **Respect the Viewer — Plain, Warm, Intelligent Copy:**
   - **Ban patronizing clickbait hooks** (e.g., *"every piano lies to you"*) and **ban *"put on headphones"* prompts** (they drop retention).
   - **Ban stiff theatrical metaphors** (e.g., *"don't insult the staff"*, *"what did you leave outside the door"*) — speak naturally, warmly, and directly.
   - **Ban engine-spec flexing & SKUs** (`"60 FPS"`, `"-14 LUFS"`, `"GPU"`, `"PBR"`, `"SAT"`, `DK-940X-TB4`) in spoken copy or titles.
2. **Clarity for Non-Experts (*Show, Don't Tell*):**
   - In Short format (`60–100 s`), explain **one phenomenon deeply and visually** rather than rushing two superficially.
   - Never start a film abruptly with a raw acoustic/visual demo without a brief warm invitation (e.g., *"Listen to these three sounds..."*).
   - Whenever you ask the viewer to *"hear or see the difference"*, make the contrast unmistakably audible and visually step-by-step (e.g., show `2:1` before `3:2`, build layers one at a time, give generous breathing room).
3. **Mandatory Scientific, Mathematical & Anatomical Review:**
   - Verify every fact, ratio, date, quotation, and visual detail (instrument anatomy, exact proportions, coordinate alignment) **before** paid audio/video synthesis and again before final render.

---

## 2. Workspace Modes & Native `npx remotion studio`

`@make-pictures/cli` works in any standard Remotion 4 project with zero lock-in:
1. **Fresh project:** `npx -y @make-pictures/cli@latest onboard --lang=pl` (or `npx create-make-pictures@latest my-films`).
2. **Existing Remotion repo:** `npx make-pictures init` (preserves your existing `src/Root.tsx`).
3. **Inside a SaaS / web app:** `npx make-pictures init --dir=videos`.
4. **Optional `make-pictures.json`:**
   ```json
   {
     "entryPoint": "src/index.ts",
     "publicDir": "public",
     "videosDir": "src/videos",
     "stylesDir": "styles",
     "lang": "pl",
     "fps": 60,
     "track": "motion"
   }
   ```
5. Preview live at `60 FPS` anytime with **`npx remotion studio`** (or `npx make-pictures studio`).

---

## 3. Track 1 — Motion (6 Guided Steps, Code + ElevenLabs Only)

### Step 1 (Gate 1): Creative Brief & Art Direction (`art-direction-and-styles`)
- Load **`art-direction-and-styles`**. Never default blindly to `paper-diorama-3d` or `3×2` blinking tile grids.
- Confirm with the user: **topic, audience, language (`pl` | `en`), aspect ratio (`16:9` or `9:16`), Dimensional Space (`2d` | `2.5d` | `3d`), Kit, and StylePreset** (preview live in `StyleLab` inside `npx remotion studio`, or list via `npx make-pictures styles`).
- Scaffold the film and register `<Composition>` in `src/Root.tsx`:
  ```bash
  npx make-pictures new <slug> --space=2d --style=minimal-product --lang=pl
  npx make-pictures new <slug> --space=3d --style=soft-clay --lang=pl
  ```

### Step 2 (Gate 2): Storyboard Pacing & `audio.json` (`sound-and-music-design`)
- Load **`sound-and-music-design`** and write `src/videos/<slug>/audio.json` (`modelId: "eleven_v4"`, language-native voices only — never English premade voices for Polish!).
- **Director Pacing Law (enforced by `npx make-pictures qa`):**
  - Every scene spans **`>= 4.5 s` (`270f` @ `60 FPS`)**, connected via `<ContinuousSceneFlow crossDissolveFrames={54} />` inside one `<StyleProvider style={props.styleId} renderBackdrop>`.
  - Compute exact scene durations with `computeSceneTimingFromVoiceover(voiceoverDurationSeconds, { isFinalScene })`:
    1. **Pre-Speech Settle:** `~0.7 s` (`42f`; hard min `36f`)
    2. **Post-Speech Hold:** `~1.5–1.7 s` (`90–102f`; hard min `90f`)
    3. **Final Outro Hold:** `+2.2–2.5 s` (`132–150f`; hard min `132f`) paired with `<SmartMusicBed fadeOutFrames={90} />`
  - **Max `2` sub-views per scene** (`<SceneSubViewDissolve switchAtFrame={...} dissolveFrames={54} />`).
  - **Calm cadence (`<= 2.8 words/s`)**, Polish *Sentence case*, `TYPOGRAPHY_FLOOR_1080P` (`>= 18–19 px`), **"Headline (`26–32 px`, `2–5` words) + 1 sentence (`19–22 px`, `6–11` words)"**, `height: 'auto'`, `justifyContent: 'center'`, `boxSizing: 'border-box'`, `>= 60%` visual area, `<ClippedSurfaceChrome />`, and `<Img>` from `'remotion'`.
- **Gate:** Present the script + scene outline for user approval and fact-check before generating paid audio.

### Step 3 (Gate 3): Audio Synthesis & Mandatory `.mp3` Audition
```bash
npx make-pictures audio <slug>   # add --mock for zero-credit dry runs
```
- Writes `public/audio/<slug>/*.mp3` + `src/videos/<slug>/generated/audio-manifest.ts`.
- **MANDATORY:** Audition every newly generated `.mp3` via `read_file` to verify phonetics (`"api"` vs `"u-es-be"`) and unclipped word endings.
- If using user-provided photos/PDFs/scans (offline, zero Gemini required): clean with `npx make-pictures cutout`, `npx make-pictures assets clean-scan`, and verify with `npx make-pictures assets sheet` + `SOURCES.md`.

### Step 4: `60 FPS` Code Implementation (`kits-2d` / `kits-3d-and-kinematics`)
- Load **`kits-2d`** and/or **`kits-3d-and-kinematics`**.
- Enforce **Clean Frame `0`** (pure `palette.bgCanvas`, `0.00` RGB variance, springs starting at `frame - 2`), deterministic `createSeededRandom(seed)`, and `<VoiceoverTrack />` / `<SmartMusicBed />` / `<SoundCue />`.

### Step 5 (Gate 4): 3D Collision Audit & Hard Director QA Gate (`qa`)
- For 2.5D/3D choreography, run a unit test with `auditSceneCollisions3D`.
- Run native `selectComposition` QA + Contact Sheet:
  ```bash
  npx make-pictures qa <CompositionId>
  ```
- Open `out/qa-<CompositionId>.png` via `read_file` and verify `f=0`, `>= 18 px` legibility, Polish diacritics, alignment, and `9:16` **Golden Safe Box `x ∈ [40, 910], y ∈ [220, 1380]`**.

### Step 6 (Gate 5): Typecheck, Broadcast Render (`-14 LUFS`) & Final `.mp4` Audition
```bash
npm run typecheck
npx make-pictures render <CompositionId> out/<slug>.mp4
```
- Audition the final `.mp4` mix via `read_file` before delivery.

---

## 4. Track 2 — Cinema (6 Guided Gates, Gemini NB3 + Omni + ElevenLabs)

Whenever the user chooses **Track 2 (Cinema)**, load **`cinema-storyboard-omni`** immediately and guide them through these 6 explicit checkpoints (never skipping a gate before spending video credits):

1. **Gate 1 — Brief, Script & Pedagogy:** Lock story, warm intro, plain respectful dialogue, and scientific accuracy.
2. **Gate 2 — 3-Proposal Style Gate (Nano Banana 3):** Generate 3 distinct stylized 2K style proposals (avoiding uncanny-valley realism; clean, warm sets) and get explicit user approval before building cast/set/keyframes.
3. **Gate 3 — Cast, 3-Camera Set (`Wide` + `35° MCU A/B`), 1:1 PIL Blueprints, 2K Normal Maps & Anatomical Review:** Inspect `review.html` and every keyframe for exact anatomy/proportions before generating video.
4. **Gate 4 — `eleven_v4` Audio & Acoustic Demos:** Synthesize dialogue (`eleven_v4` + emotion tags) and any solo acoustic demos (strict zero speech overlap & `0.00` music during demos), then audition every `.mp3`/`.wav`.
5. **Gate 5 — Omni 1.2 (`SPEAKER LOCK`) + Stabilizer v4 + Two-Point Lip-Sync & Visual Mouth Audit (`cinema lipsync`):** Render short punchy takes (`4–7 s`, zero `fal.ai`), stabilize at pure `24p` (polygonal architecture locks + foreground occlusion protection, zero `minterpolate`), run `npx make-pictures cinema lipsync <slug> --points=8`, and inspect the mouth-audit PNG + add L-cuts before any silent-mouth tail.
6. **Gate 6 — Optional `60 FPS` Remotion Finishing (`export-remotion` + `<NormalLitPlate />` + `<LightDustDissipation />`) → Scientific Review → `qa` → `-14 LUFS` Render.**

---

## 5. Remotion Elements Export (`@make-pictures/remotion/elements`)

```bash
npx make-pictures elements build --out=dist/elements
```
Builds `@remotion/studio-protocol` payloads (`version: null` for `@remotion/*`) for the 7 flagship standalone elements: `editorial-media-card`, `floating-editorial-display`, `animated-bar-race`, `product-browser-frame`, `motion-diagram-stage`, `paper-cutout-3d`, and `smart-music-bed`.
