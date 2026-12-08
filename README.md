<p align="center">
  <a href="https://make.pictures"><img src="./public/brand/make-pictures-logo.svg" alt="make.pictures — Production, AI Cinema & Audio/QA Toolkit for Remotion + AI Agents" width="480" /></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@make-pictures/remotion"><img src="https://img.shields.io/npm/v/@make-pictures/remotion?style=for-the-badge&labelColor=0F172A&color=2563EB&label=npm" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/Remotion-4.0.545%2B_•_React_19-0096C7?style=for-the-badge&labelColor=0F172A" alt="Remotion 4 + React 19" />
  <img src="https://img.shields.io/badge/Audio-ElevenLabs_v4_•_-14_LUFS-7209B7?style=for-the-badge&labelColor=0F172A" alt="ElevenLabs v4 and -14 LUFS" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-FF2A85?style=for-the-badge&labelColor=0F172A" alt="MIT License" /></a>
</p>

<h3 align="center">Production, AI Cinema &amp; Audio/QA Toolkit for Remotion + AI Agents.</h3>

<p align="center">
  <a href="https://make.pictures">🌐 make.pictures</a> •
  <a href="https://www.youtube.com/@makepicturestv">📺 YouTube (EN)</a> •
  <a href="https://www.youtube.com/@makepicturespl">📺 YouTube (PL)</a> •
  <a href="./docs/MIGRATION-v3.md">🔄 v3 Migration Guide</a> •
  <a href="./CHANGELOG.md">📋 Changelog</a> •
  <a href="./README.pl.md">🇵🇱 Polska wersja</a>
</p>

---

> **Remotion is the engine and editing studio** (`npx remotion studio`, `remotion render`, `@remotion/player`).
> **`make.pictures` is the production layer and director harness for AI agents:** 2D / 2.5D / 3D visual kits, 10 art-direction styles, declarative **AI Cinema Studio** (Cast &amp; 360° Set Bibles, NB2.1 keyframes, Omni 1.2 video, Stabilizer v4), ElevenLabs `eleven_v4` audio + `-14 LUFS` mastering, Remotion Elements, and a hard visual QA gate — with **zero lock-in**.

## ⚡ Start with one prompt

`1. Paste into Antigravity, Claude Code, Cursor, or Codex` → `2. Describe your idea & pick a style in StyleLab` → `3. Preview & export in native Remotion Studio`

```text
Set up make.pictures for me: run `npx -y @make-pictures/cli@latest onboard --lang=en` and follow every step until Remotion Studio is running.
```

Works seamlessly in **three modes**:
1. **Empty directory** → scaffolds a clean Remotion 4 + React 19 project (`create-make-pictures`) with `StyleLab` in `src/Root.tsx`.
2. **Existing Remotion project** (`npx create-video@latest`) → runs `npx make-pictures init` in-place without touching your existing `src/Root.tsx`.
3. **Existing web / SaaS app** (Next.js, Vite, etc.) → initializes an isolated `--dir=videos` Remotion workspace.

---

## 🎥 Cinema Studio v4 + Native Remotion Studio (`60 FPS`)

<p align="center">
  <img src="./docs/showcase/cinema-clockmakers-lantern.jpg" alt="The Clockmaker's Lantern — Cinema Studio v4 Showreel rendered with Cast & 360° Set Bibles, optical crops, NB2.1 keyframes, Omni 1.2, Stabilizer v4, and 60 FPS Remotion hybrid export" width="840" />
  <br />
  <sub><strong>🎥 Cinema Studio v4 — <em>The Clockmaker's Lantern</em></strong> (<code>examples/clockmakers-lantern</code>) — Cast Bible, 360° Set Bible + deterministic optical crops, Shot-Reverse-Shot lip-sync (<code>eleven_v4</code>), <code>first_last</code> starlight transformation, Stabilizer v4, and 60 FPS hybrid export via <code>@make-pictures/remotion/kits/cinema</code>.</sub>
</p>

<p align="center">
  <a href="https://make.pictures"><img src="./docs/showcase/showreel-preview.gif" alt="make.pictures 49s Showreel — One Page, Five Worlds: Tactile 3D, 2D Product Flow, 2.5D Paper Cutouts, Soft-Clay 3D Dialogue &amp; Editorial Panorama" width="760" /></a>
  <br />
  <sub>▶ <strong>49s Motion Graphics Showreel — One Page, Five Worlds</strong> — <strong>Tactile 3D • 2D Product Flow • 2.5D Paper Cutouts • Soft-Clay 3D Dialogue • Editorial Panorama</strong> (watch with voice &amp; music at <a href="https://make.pictures">make.pictures</a>).</sub>
</p>

---

## 🎬 What you can build in minutes

| Product Launch &amp; Live Sync (`product-frames`) | 2D Systems Choreography (`motion-diagrams-2d`) |
| :---: | :---: |
| <img src="./docs/showcase/kit-product-promo.png" alt="Product launch frame with side-by-side live dispatch map and synced mobile tracker" width="440" /> | <img src="./docs/showcase/kit-architecture-2d.png" alt="2D systems choreography with staggered nodes and luminous Bézier flow" width="440" /> |
| **Editorial Panorama &amp; Pinned Media (`editorial-collage`)** | **Data Storytelling &amp; Bar Races (`data-storytelling`)** |
| <img src="./docs/showcase/kit-editorial-data-2d.png" alt="Editorial collage panorama and museum-matted pinned media story" width="440" /> | <img src="./docs/showcase/kit-data-storytelling-2d.png" alt="Animated bar race and data storytelling visualization" width="440" /> |
| **2.5D Paper Cutouts &amp; Dioramas (`paper-diorama-3d`)** | **Soft-Clay 3D &amp; Text-to-Dialogue (`isometric-3d`)** |
| <img src="./docs/showcase/kit-paper-diorama-3d.png" alt="2.5D paper cutout cosmic diorama with pop-up moon and rocket" width="440" /> | <img src="./docs/showcase/kit-isometric-dialogue-3d.png" alt="Soft-Clay 3D studio scene with expressive multi-speaker Text-to-Dialogue" width="440" /> |

<sub>10 tree-shakeable visual kits in `@make-pictures/remotion/kits/*` across **`2D` / `2.5D` / `3D` / `AI Cinema`** (`editorial-collage`, `vector-scene-2d`, `motion-diagrams-2d`, `kinetic-typography`, `data-storytelling`, `product-frames`, `paper-diorama-3d`, `isometric-3d`, `tactile-3d`, `cinema`) — with optional 3D peer dependencies so 2D and Cinema projects never install Three.js.</sub>

---

## 📺 Watch a full example film

<p align="center">
  <a href="https://www.youtube.com/watch?v=IL4jrUKzkOA"><img src="./docs/showcase/thumbnail-en-1280x720.png" alt="Watch full example film on YouTube" width="640" /></a>
  <br />
  <sub>▶ <a href="https://www.youtube.com/watch?v=IL4jrUKzkOA"><strong>Watch the full 2:42 film on YouTube</strong></a> — voice, music, sound effects and every camera move created with <code>make.pictures</code> + Remotion.</sub>
</p>

---

## 🛠️ For developers — 6 ways to use

```bash
# 1. Start a fresh Remotion 4 + React 19 project
npx create-make-pictures@latest my-films --lang=en && cd my-films && npx remotion studio

# 2. Add to ANY existing Remotion project (zero lock-in, preserves your src/Root.tsx)
npm i @make-pictures/remotion && npm i -D @make-pictures/cli
npx make-pictures init

# 3. Embed inside an existing Next.js / Vite / SaaS repo
npx make-pictures init --dir=videos

# 4. Run declarative AI Cinema pipeline (Cast & 360° Set Bibles -> NB2.1 -> Omni 1.2 -> Stabilizer v4 -> Remotion)
npx make-pictures cinema init my-short --lang=en
npx make-pictures cinema cast my-short && npx make-pictures cinema set my-short
npx make-pictures cinema keyframes my-short --scene=s01 && npx make-pictures cinema render my-short --scene=s01
npx make-pictures cinema export-remotion my-short --scene=s01

# 5. Install tandem AI Agent Skills (official Remotion API + 6 lean make.pictures production skills)
npx remotion skills add
npx skills add make-pictures/make-pictures-studio

# 6. Export standalone Remotion Elements (@remotion/studio-protocol)
npx make-pictures elements build --out=dist/elements
```

<details>
<summary><strong>📦 Packages &amp; CLI quick reference</strong></summary>

<br />

| Package | Purpose |
| :--- | :--- |
| `@make-pictures/remotion` | Unified `60 FPS` runtime: 10 visual kits (including `kits/cinema`), 10 `StylePreset` worlds, `ContinuousSceneFlow`, Shot DSL cameras, Disney kinematics + 15-axis 3D SAT collision audit, `SmartMusicBed`, `SoundCue`, `<StyleLabComposition />`, and 7 Remotion Elements (`sideEffects: false`, zero-`three` root &amp; 2D kits) |
| `@make-pictures/cli` | Universal Remotion &amp; AI Cinema CLI: `onboard`, `init`, `new`, `audio` (`eleven_v4` TTS / Text-to-Dialogue / Music / SFX), `voices`, `image`, `cutout`, `assets`, `cinema` (Cast/Set/Keyframes/Render/Stabilizer v4/A2/Remotion export), native `selectComposition` `qa`, `-14 LUFS` `render`, `elements build`, plus 6 bundled `SKILL.md` modules |
| `create-make-pictures` | Ultra-thin scaffolder for fresh Remotion 4 + React 19 projects with native `StyleLab` |

| Command | Action |
| :--- | :--- |
| `npx make-pictures onboard` | 3-mode onboarding + tandem skills + optional ElevenLabs `.env.local` auth |
| `npx make-pictures init` | Add toolkit to an existing Remotion repo (or `--dir=videos` in a SaaS app) |
| `npx make-pictures studio` | Launch native **`npx remotion studio`** |
| `npx make-pictures new <slug>` | Scaffold `src/videos/<slug>/` (`audio.json` + component) and register `<Composition>` in `src/Root.tsx` |
| `npx make-pictures styles` | List 10 built-in &amp; custom `styles/*.style.json` presets (`style new <slug>` to fork) |
| `npx make-pictures audio [slug]` | Generate word-aligned `eleven_v4` voiceovers, multi-speaker Text-to-Dialogue, music &amp; SFX (`--mock` offline) |
| `npx make-pictures cinema <stage> <slug>` | Declarative AI Cinema (`init`, `cast`, `set`, `keyframes`, `render`, `audio`, `export-remotion`) with Stabilizer v4 &amp; `review.html` |
| `npx make-pictures qa <Id>` | Native `selectComposition` Director QA gate &amp; Contact-Sheet PNG (`out/qa-<Id>.png`) with `9:16` safe zones |
| `npx make-pictures render <Id>` | Export `60 FPS` MP4 (auto `--gl=angle` for 3D) mastered to `-14 LUFS` |
| `npx make-pictures elements build` | Build `@remotion/studio-protocol` JSON/HTML payloads for all 7 flagship Remotion Elements |

</details>

---

<p align="center">
  MIT License • <a href="https://make.pictures">make.pictures</a> • <a href="./docs/MIGRATION-v3.md">Migration Guide (v2 → v3)</a> • <a href="https://buycoffee.to/makepictures">☕ Buy me a coffee</a>
</p>
