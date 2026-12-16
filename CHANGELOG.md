# Changelog

All notable changes to **`make.pictures`** (`@make-pictures/remotion`, `@make-pictures/cli`, and `create-make-pictures`; previously `@make-pictures/{core,kits,studio,cli}`) are documented in this file.

The project adheres to [Semantic Versioning](https://semver.org/) and is released under the [MIT License](./LICENSE).

---

## [3.3.0] — 2026-12-16

### Added
- **Two-Track Studio Architecture & Guided Onboarding (`onboard`, `doctor`, `init`, `create-make-pictures`):**
  - Rebuilt the entire onboarding and documentation flow around **two clear production tracks** (retiring the confusing third "Hybrid" positioning):
    - **Track 1 — Motion:** 100% code-generated `2D / 2.5D / 3D` in Remotion + ElevenLabs (`ELEVENLABS_API_KEY` only, or `--mock`).
    - **Track 2 — Cinema:** Gemini Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs + optional `60 FPS` Remotion overlays & 2K normal-map relighting (`ELEVENLABS_API_KEY` + `GEMINI_API_KEY` from Google AI Studio).
  - Added `--track=motion|cinema` to `onboard`, `init`, and `create-make-pictures`, persisting `"track"` in `make-pictures.json`, guiding Google AI Studio key setup for Cinema, and reporting per-track readiness + AI skills hygiene in `npx make-pictures doctor`.
  - `create-make-pictures` now wires `"cinema": "make-pictures cinema"` and automatically includes 3D peer dependencies when `--space=2.5d|3d` is requested while keeping 2D/Cinema scaffolds zero-`three`.
- **Two-Point Lip-Sync Calibration & Mouth Audit (`cinema lipsync`, `computeTwoPointLipSync`):**
  - Added `npx make-pictures cinema lipsync <slug> [--points=8]` stage to detect active speech windows (`22%` peak RMS, reporting `hasSpeech: false` on silent clips), compute exact two-point `startFrom` + `playbackRate` with EOF-freeze prevention, flag `recommendLCutAtSec` before silent tails, generate uniform `320×180` mouth-audit contact sheets, and wire `lipSync` end-to-end into `cinema-manifest.ts` → `<CinemaSequence />` → `<CinemaShotPlate />`.
- **WebGL2 2K Normal-Map Relighting & Organic Cinema Overlays (`@make-pictures/remotion/kits/cinema`):**
  - Added zero-`three` `<NormalLitPlate />` (WebGL2 mipmapped 2K albedo + OpenGL/DirectX normal-map dynamic lighting with deterministic `delayRender` synchronization and Clean Frame 0 support).
  - Added `<LightDustDissipation />` (`2.4 s` deterministic seeded dust dissipation) and `createBorderlessScrimStyle()` (edge-free radial scrims accepting RGB triplets or `#RGB`/`#RRGGBB` hex colors).
- **Stabilizer v4 Polygonal Architecture Locks (`--lock-polygon`, `lockPolygons`):**
  - Extended `stabilize_cinema_shot.py` and `StabilizeConfigSchema` with arbitrary polygonal structural locks, border-ring foreground occlusion protection (so moving hands pass cleanly over locked backgrounds), per-frame FFmpeg streaming, and `lock_zone_mad_raw`/`lock_zone_mad_out` audit metrics.

### Changed & Simplified
- **Two Flagship Showcase Examples (`examples/`, `src/Root.tsx`):** Simplified the monorepo showcase to `StyleLab` + 1 flagship Track 1 Motion demo (`IsometricDialogueDemo`, upgraded with a full 28s non-looping ElevenLabs score and 100% procedural wall art) + 1 flagship Track 2 Cinema demo (`ClockmakersLantern` on `gemini-nano-banana-3`), removing 4 redundant examples and 11 orphaned `docs/showcase/` binaries (~9.2 MB).
- **Rebuilt Documentation & 6 Canonical AI Skills:** Streamlined all 6 READMEs (`README.md`, `README.pl.md`, `packages/{cli,remotion,create-make-pictures}/README.md`, `styles/README.md`), `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/make-pictures-studio.mdc`, and all 6 canonical skills (`skills/*`) with concrete production standards (3-proposal Cinema style gate, 1:1 blueprints, 3-camera 35° framing, pedagogical storytelling, scientific/anatomical review gates, and zero-overlap sound demonstrations).

### Fixed
- **CLI & Render Reliability:** Stopped `make-pictures render` from overriding composition native FPS unless `--fps=<n>` is explicitly passed; enabled automatic `--gl=angle` detection for `<NormalLitPlate />`; fixed `parseImportedModuleMap` when preceded by side-effect CSS imports; hardened `qa-contact-sheet` example-origin detection, voice audition path sanitization, `generate-image` exit code when `GEMINI_API_KEY` is missing, live ElevenLabs duration alignment, Polish `lang: 'pl'` voice override guard, music cache hash duration inclusion, and `dialogueInputs` cadence auditing.
- **Gemini Transport & Batch Resilience:** Added retry/backoff (honoring `Retry-After`) on `429/5xx` & network errors, tightened `pollInteraction` deadline clamping, eliminated positional batch fallback cross-contamination in NB3, and added `SafeCinemaIdSchema` / duplicate-ID / fade-color / `endSec > startSec` validation.
- **Remotion Runtime & Release Hygiene:** Fixed React 19 StrictMode cache poisoning in `fontLoader.ts`, overlapping shot snap in `DirectorCamera3D`, Clean Frame 0 on `BrowserFrame`/`PhoneFrame`, cloud wraparound jump in `ScenicBackdropLayers`, grid shift in `HorizontalFeatureGrid2x2`, empty-needle guard in `getWordTriggerFrame`, zero-duration guard in `SmartMusicBed`, `--otp` redaction & prerelease tag detection in `publish-packages.ts`, and expanded zero-`three` verification in `verify-npm-pack.ts` across all 6 2D kits.

🔗 [GitHub Release `v3.3.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v3.3.0)

---

## [3.2.0] — 2026-12-08

### Added
- **Gemini Nano Banana 3 (`gemini-nano-banana-3`) Full Integration (`v1beta` / `Api-Revision: 2026-05-20`):**
  - **Shared Interactions API Client (`gemini-transport.ts`, `gemini-nb3.ts`, `gemini-client.ts`):** Upgraded default image/keyframe model from `gemini-2.5-flash-image` / `gemini-nano-banana-2.1` to `gemini-nano-banana-3` with `300s` timeouts, RGBA preservation in `writePngNormalized`, all 14 aspect ratios (including ultrawide `4:1`, `8:1`, `1:4`, `1:8`, `21:9`), `1K`/`2K`/`4K`/`8K` support, and removal of shut-down legacy `imagen-*` paths.
  - **Native RGBA & Layered SVG Image CLI (`npx make-pictures image`):** Added `--transparent` (native alpha PNG cutouts), `--svg` (`task: "svg_layering"` editable multi-`<g>` vector SVGs with optional `--preview-out`), `--size=1K|2K|4K|8K`, `--refs` (up to 14 refs), `--thinking=minimal|medium|high`, and offline `--mock`.
  - **AI Object Segmentation (`npx make-pictures cutout --ai`):** Added `--ai [--subject="..."] [--size=2K]` using Nano Banana 3 Object Segmentation (preserving input aspect ratios) routed through existing `detectInteriorAlphaHoles` + `#0F172A`/`#1E293B` Dark Checkerboard QA.
  - **Layer Decomposition & Dense Visual Perception (`npx make-pictures assets decompose|maps`):** Added `assets decompose` (3–6 full-canvas PNG layers with original-background preservation outside dilated foreground masks, `layers.json`, and automatic QA contact sheet) and `assets maps` (lossless pixel-aligned `depth`, `normals`, and `instances` PNGs + `maps.json`).
  - **Cinema Studio NB3 Upgrades:** Added `"transparent": true` on `cast.json`, `"masterSize": "8K"` + `"upscale": "2K"|"4K"|"8K"` (direct `task: "upscale"` with automatic `1K → 2K → 8K` two-stepping) in `cinema set`, Hard Mask-Based Editing (`startMask`/`endMask`) in `cinema keyframes`, asynchronous `--batch` (`:batchGenerateContent`, `-50%` cost) across `cast`/`set`/`keyframes`, and `stabilize.sharedBg` / `stabilize.autoCleanBg` (auto Layer 0 clean background plate) in `cinema render`.
  - **60 FPS Remotion 2.5D/3D NB3 Components:** Added zero-`three` `<ParallaxPlate25D />` (`@make-pictures/remotion/kits/editorial-collage`) and `<DepthLayeredTitlePlate />` (`@make-pictures/remotion/kits/cinema`, depth-occluded typography between Layer 0 and foreground RGBA layers), plus `frontNormalMap`/`normalScale`/`frontDisplacementMap`/`displacementScale` on `<DeformableSheet3D />` (`@make-pictures/remotion/kits/tactile-3d`).
- **Cinema Studio v4 Pipeline Upgrades:**
  - **Stabilizer v4 (`stabilize_cinema_shot.py` + `stabilizer.ts`):** Ghost-free temporal background freeze (`bgFreeze`, `p95 - p05` activity gate), 5-frame DIS motion-compensated de-boil (`mcDeboil`), explicit `cameraMode` (`'auto' | 'static' | 'moving'`), and `lockRois` / `lockRoiSource` static-region anchoring.
  - **Declarative 360° Optical Crop Angles (`cinema set` Phase 3):** Zero-cost deterministic FFmpeg Lanczos crop angles (`cropFrom` + normalized `crop: { x, y, w, h }`) inside `SetBible.cameraAngles`.
  - **Keyframes v4 (`cinema keyframes`):** `ROOM TOPOLOGY LOCK` injection, `skipSetTopology` for macro cut-ins, `startFromKeyframe` anchored returns (allowing omitted `startPrompt`), and clean `first_last` `endRefs` isolation.
  - **Audio A2 & Director Review:** Continuous looped `scene.music` (`loop: true` default), `alimiter=limit=0.72` true-peak ceiling, `Timecoded Dialogue Reference` (with inline expression tags stripped) and v4 stabilizer metrics inside `review.html`.
- **Flagship Cinema Studio v4 Showreel (`examples/clockmakers-lantern`):** Added *The Clockmaker's Lantern* (`ClockmakersLantern`, 50s `60 FPS` hybrid Remotion composition demonstrating Cast & 360° Set Bibles, optical crops, `skipSetTopology`, `startFromKeyframe` + `first_last` transformation, Shot-Reverse-Shot `eleven_v4` lip-sync, and Stabilizer v4).
- **Shared Camera Pose Synchronization (`DirectorCamera3D`):** Added `evaluatedPose` prop (discriminated union) so Three.js cameras and camera-locked `<ScreenGlassLayer3D>` meshes share the exact pose with zero seed drift.

### Changed & Cleaned Up (Breaking Cleanup)
- **Retired Legacy v2 & Overlapping Remotion Modules (~6,500 LOC removed):**
  - Moved `StagePostProcessing3D` and `ContactShadowDisc3D` from `kits/vfx` into `@make-pictures/remotion/kits/tactile-3d` and retired `@make-pictures/remotion/kits/vfx` (fixing top-level `three`/`@react-three/fiber` leakage into 2D kits).
  - Eliminated root-barrel `"../.."` imports across all 2D kits so no 2D subpath pulls `@remotion/media-utils` or `three`.
  - Consolidated `EditorialDeskStage`, `VectorSceneStage2D`, and `DataStoryStage2D` onto shared `OpticalPaperStageBase`, and deduplicated `useOptionalRemotionFrame`.
  - Removed unused legacy v2 exports: `PaperPopUpBook3D` (legacy book/backdrop props; `PopUpHinge3D` remains in `PaperCutout3D`), `ScenicCutoutMotifs` (`lunarMotifs`/`natureMotifs`), `Stylized3DCharacter`, `IsometricStudioEnvironment`, `IsometricScenicSet3D`, `RetroPcWindowStage2D`, `CameraRig`, `VoiceoverCaptionBar`, `utils/dialogue`, global `registerVoiceoverManifest`, and unpublished `kits/index.ts`.
  - Cleaned `@make-pictures/remotion` `peerDependencies` (removed unused `@remotion/google-fonts`, `@remotion/zod-types`, and `lucide-react` runtime peer requirements; `SystemNode` uses a structural icon type).
- **CLI & Repository Hygiene:**
  - Removed legacy v2 `BASELINE_STUDIO_SFX` / `ensureBaselineStudioAssets`, `productions/` scans and directory, untracked 14 legacy `docs/superpowers/` plans/specs, removed obsolete v2 `docs/showcase/` images (`calcutta`, old `style-lab-grid.png`), and removed raw root `render:*` scripts that bypassed `-14 LUFS` mastering.
  - Deduplicated style preset resolution (`resolveWorkspaceStylePreset`), `hasAudioStream`, and `computeCinemaTotalFrames`; removed redundant double `init` / triple `remotion skills add` in `onboard`.

### Fixed
- **Live Gemini Interactions API Schema (`gemini-client.ts`):** Added `steps[].content` (`type: "model_output"`) extraction alongside `outputs`, moved API keys out of `?key=` URL query strings into `x-goog-api-key` headers, and added `AbortSignal.timeout()` guards on Gemini HTTP requests.
- **Cinema Pipeline Reliability:** Fixed unreachable `startInteractionId` fallback in `keyframes.ts`, guarded `master_wide` metadata reads in `set.ts` for crop-only runs, fixed `audio.ts` mixed fade/copy concat stream normalization & probed-duration music offset accumulation, stopped `export-remotion.ts` from copying unused `*_start.png` files into `public/`, and made `stabilizer.ts` JSON writes atomic.
- **Cross-Platform & QA Fixes:** Added `shell: process.platform === 'win32'` on `.cmd` spawns (`render`, `init`, `onboard`, `create-make-pictures`, build/publish scripts), fixed `qa-contact-sheet.ts` / `audit-direction.ts` false-positive `0f` outro violations when `--duration` is omitted, and added `invalidate()` to `PaperCameraRig3D`.

🔗 [GitHub Release `v3.2.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v3.2.0)

---

## [3.1.0] — 2026-12-04

### Added
- **Cinema Studio Pipeline (`npx make-pictures cinema <init|cast|set|keyframes|render|audio|export-remotion>`):** First-class declarative AI Cinema track (Cast Bible → Set Bible with `StylePreset` + `stateRules` → Nano Banana 2.1 multi-turn 2K keyframes → self-contained `review.html` Director Gate → Gemini Omni 1.2 Flash 1080p video → A2 ElevenLabs/SFX/music mix with 2-pass `-14 LUFS` mastering & `DECODE_OK` concat), supporting `16:9` and `9:16`, SHA-256 content-addressed caching, `--dry-run`, and `--mock` with zero extra npm dependencies.
- **Upgraded v3 Stabilizer (`stabilize_cinema_shot.py` + `stabilizer.ts`):** 6-DOF `MOTION_AFFINE` global lock (with `MOTION_EUCLIDEAN` fallback), 25-frame long-window median DIS micro-de-jitter, `atadenoise` de-boil, and 4-corner displacement jitter audit via optional `uv` OpenCV runner with automatic FFmpeg fallback.
- **Zero-Three.js Remotion Cinema Kit (`@make-pictures/remotion/kits/cinema`):** Added `<CinemaShotPlate />` and `<CinemaSequence />` plus `cinema export-remotion` bridge for mixing stabilized AI Cinema shots with Remotion titles, captions, and 2D/3D overlays.
- **6th Canonical Skill & Diagnostics:** Added `skills/cinema-storyboard-omni/SKILL.md` (auto-synced by `init`/`onboard`), updated `AGENTS.md`/`CLAUDE.md`, and added `GEMINI_API_KEY` + `uv` diagnostics to `npx make-pictures doctor`.

🔗 [GitHub Release `v3.1.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v3.1.0)

---

## [3.0.0] — 2026-11-25

### Breaking Changes
- **Consolidated Runtime (`@make-pictures/remotion`):** Merged `@make-pictures/core` and `@make-pictures/kits` into a single tree-shakeable package (`sideEffects: false`, dual ESM/CJS, 23 subpath exports, zero-`three` root barrel, optional 3D peer dependencies). Removed the legacy `theme/` layer (replaced by `style/`; `VoiceoverCaptionBar` moved to `@make-pictures/remotion/audio`).
- **Native Remotion Studio & Zero Lock-In:** Removed the custom Vite-based `@make-pictures/studio` (~20k LOC), `src/compositions/registry.ts`, `defineProduction`, and `*.props.json` sidecars. Compositions now register directly in standard `src/Root.tsx` with Zod schemas editable in native `npx remotion studio`. Renamed `production.json` manifests to lean `audio.json` manifests with optional `make-pictures.json` workspace overrides.
- **Stack Upgrade:** Upgraded monorepo to **Remotion `^4.0.545`** (including `@remotion/studio-protocol` and `@remotion/zod-types`), **React 19** (`peerDependencies: "^18.0.0 || ^19.0.0"`), **Three.js `^0.187`**, **@react-three/fiber `^9`**, and **@react-three/drei `^10`**. See [`docs/MIGRATION-v3.md`](./docs/MIGRATION-v3.md) for step-by-step migration instructions.

### Added
- **Native `<StyleLabComposition />` (`@make-pictures/remotion/style-lab`):** Interactive Remotion composition with Zod props (`StyleLabSchema`, `DEFAULT_STYLE_LAB_PROPS`) for live 60 FPS previewing of all `2D / 2.5D / 3D` dimensional spaces and 10 built-in art-direction styles directly inside Remotion Studio (zero top-level `three` imports).
- **Remotion Elements Catalog & `@remotion/studio-protocol` Exporter (`@make-pictures/remotion/elements`, `npx make-pictures elements build`):** Added 7 flagship standalone Remotion Elements (`editorial-media-card`, `floating-editorial-display`, `animated-bar-race`, `product-browser-frame`, `motion-diagram-stage`, `paper-cutout-3d`, `smart-music-bed`) with JSON payloads, HTML embeds, `index.json`, and `version: null` for `@remotion/*` dependencies.
- **3-Mode Onboarding & Universal Remotion QA (`@make-pictures/cli`, `create-make-pictures`):** Updated `onboard` / `init` to detect empty directories (`create-make-pictures`), existing Remotion projects (in-place `init` without modifying `src/Root.tsx`), and existing apps (`--dir=videos`), installing tandem skills (`remotion-dev/skills` + 5 canonical `make.pictures` skills). Refactored `qa` to resolve compositions natively via `@remotion/renderer` `selectComposition()`, working cleanly on any standard Remotion project with or without `audio.json`.
- **Dual-Path Hermetic E2E Pack Verification (`scripts/verify-npm-pack.ts`):** Verifies both fresh `create-make-pictures` scaffolds (including `new`, `audio --mock`, `qa StyleLab`, `elements build`, and short `remotion render`) and `make-pictures init` inside a bare Remotion repository.

### Changed
- **Single Source of Truth for AI Skills (`skills/`):** Consolidated 9 duplicated skills across `plugins/` and `.agents/` into 5 lean, non-overlapping skills (`make-pictures-director`, `art-direction-and-styles`, `sound-and-music-design`, `kits-2d`, `kits-3d-and-kinematics`) copied into `packages/cli/assets/skills/` only during `npm run build:packages`. Streamlined `AGENTS.md` and `CLAUDE.md` by ~60%.
- **Flagship Examples Migrated (`examples/`, `src/Root.tsx`):** Migrated `StyleLab`, `StarterStory`, `StarterStoryVertical`, `ProductPromo`, `PaperDioramaDemo`, `IsometricDialogueDemo`, and `Tactile3DShowcase` to pure `@make-pictures/remotion/*` imports and direct `<Composition>` registration in `src/Root.tsx`.

🔗 [GitHub Release `v3.0.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v3.0.0)

---

## [2.5.0] — 2026-11-25

### Added
- **ElevenLabs `eleven_v4` Default & Multi-Speaker Text-to-Dialogue (`@make-pictures/core`, `@make-pictures/cli`):** Upgraded `DEFAULT_ELEVENLABS_MODEL_ID` to `eleven_v4` (plus `eleven_v4_turbo`), added native multi-speaker `dialogueInputs` synthesis via `textToDialogue.convertWithTimestamps` returning unified audio with per-turn `voiceSegments` (for lip-sync, camera cuts, and proportional `--mock` synthesis), and extended SHA-256 caching and `phonetics-lint.ts` to validate expressive audio tags across every dialogue turn.
- **Live Elastic-Cord 2D Diagram Primitives (`@make-pictures/kits/motion-diagrams-2d`):** Added `computeLiveNodePort` (exact center-origin `scale → rotate → translate` port anchor math) and `buildElasticCordPath` (spring-tethered elastic cubic Bézier curves that stay locked `0.00 px` to bouncing/tilting nodes while stretching taut or bowing naturally with whip follow-through).
- **Overhauled Built-In Flagship Showcase (`examples/`, `docs/showcase/`):** Rebuilt `PaperDioramaDemo` (*Skyward: Paper Rocket Ascent* with Keplerian lunar slingshot and `540°` double-sided Moon flip), `IsometricDialogueDemo` (*Five Seconds to Air* with 6-turn `eleven_v4` Text-to-Dialogue, bouncing mug, and live LED countdown), `StarterStory` / `StarterStoryVertical` (*How a Bullet Train Never Spills a Cup* with 5-act editorial gouache panorama, sub-pixel `PinnedMediaStage`, and `AnimatedBarRace` in `16:9` + `9:16`), and `ProductPromo` (*One Tap to Your Door* with `PhoneFrame`, zero-jitter `MotionDiagramStage2D`, 27-point road/park trail `BrowserFrame` sync, and illustrated `2×2` finale), plus refreshed `docs/showcase/` GIF and hero gallery frames.

### Fixed
- **Zero-Jitter 2D Overlays & Motion Diagrams (`@make-pictures/core`, `@make-pictures/kits`):** Eliminated Chromium multi-worker sub-pixel text jitter across `<FloatingEditorialDisplay />`, `<PaperRibbonTimeline />`, `<DirectorCamera2D />` (default `handheldIntensity = 0`, settled identity `transform: 'none'`, integer snap on settled unit-zoom pans, omitting permanent `willChange`), `<SystemNode />`, `<DataFlowEdge />`, `<CodePayloadToast />`, and `<RetroPcWindowStage2D />`.
- **Studio Web 60 FPS Live Playback Performance (`@make-pictures/studio`):** Isolated high-frequency playhead updates in an imperative `<TransportScrubber />`, memoized `<Player>` mounts, unmounted closed drawers, and removed redundant `translateZ(0)` compositor pinning for silky-smooth live preview playback.
- **Canonical Skills & Rules Sync (`plugins/make-pictures/`, `skills/`, `.agents/plugins/make-pictures/`):** Updated all bundled agent skills and rulebooks (`sound-and-music-design`, `make-pictures-director`, `kit-motion-diagrams-2d`, `AGENTS.md`, `CLAUDE.md`) for `eleven_v4`, `dialogueInputs`, elastic cords, and zero-jargon storytelling copy.

🔗 [GitHub Release `v2.5.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.5.0)

---

## [2.4.1] — 2026-11-22

### Fixed
- **R3F Per-Frame Stability & Offline PBR Seams (`@make-pictures/kits`):** Eliminated per-frame light, geometry, and shader-material churn in `<DaylightArcRig3D />`, `<StudioHdrRig3D />`, `<ScreenGlassLayer3D />`, and `<DeformableSheet3D />`; wired `DaylightArcRig3D` tone-mapping exposure sync with clean unmount restore; ensured immediate `PMREMGenerator` disposal and `environmentIntensity` restore in `<SyncStudioIbl3D />`; hardened `usePreloadedTextures3D` against synchronous loader exceptions, duplicate `continueRender` calls, and anisotropy cache collisions; and fixed procedural PBR texture generators (`linen-weave`, `wood-grain`, `brushed-metal`, `cotton-paper`) to tile seamlessly with exact integer harmonics.
- **9:16 Safe Box & Contrast in Editorial Overlays (`@make-pictures/kits/editorial-collage`):** Adapted `<PaperRibbonTimeline />` and `<FloatingEditorialDisplay />` for vertical `9:16` Golden Safe Box bounds, made `resolveActivePaperMilestoneId` order-independent, and added high-contrast accent fallbacks for `light-on-dark` overlays on light styles.
- **3D Kinematics, Camera Recoil & Showcase Collision Proof (`@make-pictures/core`, `examples/tactile-3d-showcase`):** Upgraded `computeDeformedSheetAabb3D` to a `9×9` deformed surface grid, sorted keyframes and applied impulse recoil along camera `up`/`-forward` in `evaluateCameraKeyframes3D`, fixed `evaluateSecondaryCascade` index bounds, and hardened `Tactile3DShowcase` with 0 deformed-sheet pairwise penetration across all 360 frames and smooth continuous quaternion orientation.
- **ElevenLabs `eleven_v3` Stability Snapping & Audio Tag Linting (`@make-pictures/core`, `@make-pictures/cli`):** Added `snapStabilityForElevenLabsModel` (snapping `eleven_v3` stability to discrete `{0.0, 0.5, 1.0}`) across `voices.ts`, `commands/audio.ts`, and `commands/voices.ts`; broadened `ELEVENLABS_V3_TAG_RE` for timing/descriptive tags while ignoring numeric footnotes; and stripped v3 tags in synthetic mock word timestamps.
- **Assets CLI Premultiplied Alpha, Flag Validation & Subpath Packaging (`@make-pictures/cli`, `create-make-pictures`, `scripts/build-packages.ts`):** Switched `assets sheet` resampling to premultiplied-alpha bilinear interpolation (eliminating dark fringe halos on transparent cutouts), added dimension/tile/canvas-pixel bounds, tiny-image corner caps, Polish diacritic normalization + `[ ] @ ,` 5×7 glyphs, negative/valueless numeric CLI flag validation, `--dir`-relative asset path resolution, clean `@make-pictures/core/kinematics` subpath mapping in built kits, and synced v2.4.1 fallback rules + `voices`/`assets` package scripts.

🔗 [GitHub Release `v2.4.1`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.4.1)

---

## [2.4.0] — 2026-11-22

### Added
- **Disney Kinematics & 3D Collision Guard (`@make-pictures/core/kinematics`):** Added a zero-`three` kinematics and geometry subpath featuring deterministic Disney animation curves (`disneyEase`, `evaluateAnticipation`, `evaluateArc3D`, `evaluateSurfaceImpact`, `evaluateVelocityStretch`, `evaluateSecondaryCascade`) alongside 3D AABB, GPU-deformed sheet bounds (`computeDeformedSheetAabb3D`), 15-axis 3D OBB SAT (`obbClearanceSat3D`, `obbIntersectsSat3D`), and `auditSceneCollisions3D`.
- **Tactile 3D Kit (`@make-pictures/kits/tactile-3d`):** Added domain-agnostic physical 3D primitives: parametric 3-material rounded `<DeformableSheet3D />` with GPU vertex bending (`attachSheetBendShader`) and true curved shadows (`createBentSheetDepthMaterial`), camera-locked `<ScreenGlassLayer3D />` + `<ScreenGlassSlot />` with analytical 2D SDF contact shadows, synchronous Frame-1 offline HDR `<SyncStudioIbl3D />` (`THREE.PMREMGenerator`), deterministic `usePreloadedTextures3D`, offline procedural PBR map generators (`getProceduralPbrMaps`: `linen-weave`, `wood-grain`, `cotton-paper`, `brushed-metal`), 5 `SHEET_MATERIAL_FINISHES` presets, and `<DaylightArcRig3D />` (`evaluateTimeOfDayLighting`).
- **Orthonormal 3D Camera Basis, `'macro'` Shot & Screen-Glass Projection (`@make-pictures/core/camera`):** Added `computeCameraBasis3D` with automatic overhead gimbal-singularity protection (`|forward.y| > 0.995`), `'macro'` framing in `DirectorCamera3D`, `evaluateCameraKeyframes3D`, `projectScreenGlassPose`, and `computeGlassLightingBlend`.
- **Frameless Editorial Overlays (`@make-pictures/kits/editorial-collage`):** Added `<PaperRibbonTimeline />` and `<FloatingEditorialDisplay />` (`>= 19–22 px` typography floor, zero dark box chrome, Clean Frame `0`).
- **Asset & Scan Hygiene CLI (`@make-pictures/cli`):** Added `npx make-pictures assets clean-scan` (exterior perimeter flood-fill removing dark scanner corner artifacts while protecting interior ink) and `npx make-pictures assets sheet` (checkerboard QA contact sheet with 5×7 bitmap labels, zero dependencies beyond `ffmpeg`).
- **Domain-Agnostic Showcase (`examples/tactile-3d-showcase`):** Added `Tactile3DShowcase` verified across all 360 frames with an exhaustive 0-collision OBB SAT proof and Director QA.

### Improved
- **Synchronous Frame-1 HDR in `StudioHdrRig3D` (`@make-pictures/kits/isometric-3d`):** Upgraded `StudioHdrRig3D` to use synchronous `<SyncStudioIbl3D />` (`PMREMGenerator`) so existing 3D kits render rich HDR reflections from Frame 1 under Remotion `frameloop="never"`.
- **ElevenLabs `eleven_v3` Audio-Tag & Stability Linting (`@make-pictures/cli`):** Updated `phonetics-lint.ts` to strip `[thoughtful]`/`[warmly]` v3 tags before phonetic analysis, warn when v3 tags are used on non-v3 models (preventing literal spoken tags), and validate discrete `eleven_v3` `stability ∈ {0.0, 0.5, 1.0}` across both PL and EN productions.
- **Canonical Agent Skills & Rules (`plugins/make-pictures/`):** Synced all 9 canonical skills, `AGENTS.md`, and `CLAUDE.md` with tactile 3D, SAT collision tests, `eleven_v3` expressive acting direction, pilot-demo workflows, and mandatory pre-audio fact-checking.

🔗 [GitHub Release `v2.4.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.4.0)

---

## [2.3.2] — 2026-11-19

### Added
- **Native Language Voice Catalog (`@make-pictures/core/audio/voices`):** Added a React-free voice catalog with verified native Polish (`Luiza`, `Asia`, `Arleta`, `Rafał`) and native English voice archetypes (`VOICE_ARCHETYPE_TO_ELEVENLABS_ID_BY_LANG`), so `--lang=pl` projects scaffold and onboard with native Polish voices instead of English cross-lingual premades.
- **Voice Discovery & Audition CLI (`@make-pictures/cli`):** Added `npx make-pictures voices [--lang=pl|en|all] [--gender=female|male] [--query="..."] [--mine] [--json] [--audition="..." --voice=<id>]` to browse curated native presets, user account voices, and ElevenLabs Voice Library entries with 0-credit preview URLs and 1-sentence sample auditions.
- **Studio Web Voice Picker (`@make-pictures/studio`):** Added `GET /api/studio/voices` and an interactive Voice Picker in `SceneScriptEditor` featuring 0-credit preview playback, TTS model override (`modelId`), and a 1-click native Polish fix banner when an English premade voice is detected in a Polish scene.
- **Per-Scene & Per-Manifest `modelId` / `languageCode` (`@make-pictures/core`, `@make-pictures/cli`):** Added `modelId` and `languageCode` support to `ProductionManifest` and `SceneDefinition` (automatically passing ISO 639-1 `languageCode` only on compatible models such as `eleven_v3`, `eleven_turbo_v2_5`, and `eleven_flash_v2_5`).

### Fixed
- **Audio Cache Invalidation (`@make-pictures/cli`):** Included `modelId` and `languageCode` in SHA-256 voiceover cache validation so switching TTS models regenerates audio without requiring `--force`.
- **Polish Voice Selection Linter (`@make-pictures/cli`):** Extended `lintManifestVoiceovers` to warn whenever a Polish production uses a known English-native premade voice (such as Liam, Sarah, Brian, George, or Daniel).

🔗 [GitHub Release `v2.3.2`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.3.2)

---

## [2.3.1] — 2026-11-17

### Added
- **Cutout CLI (`@make-pictures/cli`):** Added `npx make-pictures cutout` for deterministic background removal, soft alpha ramp feathering, interior alpha-hole detection, and automatic QA sheet generation.
- **Polish Phonetics Linter (`@make-pictures/cli`):** Added automatic pronunciation and phonetic linting before ElevenLabs voiceover synthesis in `npx make-pictures audio`.
- **Expanded 2D Kits (`@make-pictures/kits`):** Added `<EditorialPanoramaTrack />` (`editorial-collage`), `<HorizontalFeatureGrid2x2 />`, and `<PinnedMediaStage />` (`vector-scene-2d`).
- **Auto-Grid Contact-Sheet QA (`@make-pictures/cli`):** Upgraded `npx make-pictures qa` with adaptive multi-frame contact-sheet grids and stricter JSX source audits.

### Improved
- **18px Typography Readability Floor (`@make-pictures/core`, `@make-pictures/kits`):** Enforced an `18 px` minimum typography scale across built-in 2D/3D kits and Director QA checks.
- **Image Generation Guardrails (`@make-pictures/cli`):** Added `NO_RASTER_TEXT_GUARD_CLAUSE` and style-token injection in `npx make-pictures image`.

🔗 [GitHub Release `v2.3.1`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.3.1)

---

## [2.3.0] — 2026-11-16

### Added
- **2D / 2.5D / 3D Dimensional Spaces (`@make-pictures/core`, `@make-pictures/studio`, `@make-pictures/cli`):** Two-axis art direction combining `DimensionalSpace` (`--space=2d|2.5d|3d`) with **10 built-in style presets** (including `soft-clay`, `retro-pc`, and `glass-studio`) and custom `styles/*.style.json` presets in **🎨 Style Lab**.
- **Soft-Clay 3D & Offline Spatial IBL (`@make-pictures/kits/isometric-3d`):** Added zero-network `<StudioHdrRig3D />` (`<Lightformer>` rig + `<ContactShadowDisc3D />`), expressive sculpted `<ClayCharacter3D />`, and `<PodcastStudioSet3D />`.
- **Retro-PC 2D & Cosmic 2.5D Cutout Motifs (`@make-pictures/kits`):** Added `<RetroPcWindowStage2D />` (`system7` / `win95` / `terminal` chrome) and layered lunar/cosmic 2.5D diorama cutouts.
- **Continuous Scene Flow (`@make-pictures/core`):** Added `<ContinuousSceneFlow />`, `<OpticalCrossDissolve />`, `<ClippedSurfaceChrome />`, and `<ScenicBackdropLayers />` with Clean Frame `0` QA gates.

🔗 [GitHub Release `v2.3.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.3.0)

---

## [2.2.0] — 2026-11-13

### Added
- **Studio Web Liquid Glass UI (`@make-pictures/studio`):** Adaptive `System / Light / Dark` theme engine (`useStudioTheme`), full-bleed stage with `⌘K` / `Ctrl+K` project & style picker, QuickTime-style floating transport bar, and responsive tablet/mobile drawers.
- **3-Tab Scene Inspector (`@make-pictures/studio`):** Live Zod parameter controls, inline voiceover script & ElevenLabs SSE synthesis tab, and bidirectional JSON sync (`GET/POST /api/studio/scenes` & `/api/studio/styles`).
- **Player Lifecycle Hardening (`@make-pictures/studio`):** Callback-ref synchronization in `useRemotionPlayer` across HMR reloads, aspect-ratio switches, and keyboard shortcuts.

🔗 [GitHub Release `v2.2.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.2.0)

---

## [2.1.1] — 2026-11-12

### Fixed
- **Lightweight 2D Onboarding (`@make-pictures/cli`, `@make-pictures/kits`):** Decoupled optional Three.js / React Three Fiber peer dependencies (`2.1.0` → `2.1.1`) so `npx -y @make-pictures/cli@latest onboard` and 2D-only workspaces start cleanly without requiring 3D packages upfront.

---

## [2.0.3] — 2026-11-12

### Fixed
- **Browser Audio Tag Pool Safety (`@make-pictures/core`, `@make-pictures/studio`):** Bounded `<VoiceoverTrack />` and `<SoundCue />` `<Html5Audio />` lifetimes and raised Studio Web's audio tag pool to prevent browser media element exhaustion on multi-scene timelines.

---

## [2.0.2] — 2026-11-12

### Added
- **One-Paste Zero-Terminal Agent Onboarding (`@make-pictures/cli`):** Added `npx -y @make-pictures/cli@latest onboard` state machine with browser-based ElevenLabs connection, offline mock fallback, and automatic Studio Web launch on `127.0.0.1:3000`.

---

## [2.0.0] — 2026-11-11

### Added
- **Modular 5-Package MIT Architecture:** Initial release of `create-make-pictures`, `@make-pictures/core`, `@make-pictures/kits`, `@make-pictures/studio`, and `@make-pictures/cli` with 9 bundled `SKILL.md` modules for Google Antigravity, Claude Code, and Cursor.
- **Deterministic 60 FPS Runtime & Audio Mastering:** `DirectorCamera3D/2D` Shot DSL, `9:16` Golden Safe Box enforcement, 12-frame Contact-Sheet QA, and ElevenLabs TTS + sidechain-ducked music + SFX mastered to `-14 LUFS`.

🔗 [GitHub Release `v2.0.0`](https://github.com/make-pictures/make-pictures-studio/releases/tag/v2.0.0)
