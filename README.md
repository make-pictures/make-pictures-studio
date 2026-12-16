<p align="center">
  <a href="https://make.pictures"><img src="./public/brand/make-pictures-logo.svg" alt="make.pictures — Create 60 FPS videos with AI agents and Remotion" width="460" /></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@make-pictures/remotion"><img src="https://img.shields.io/npm/v/@make-pictures/remotion?style=for-the-badge&labelColor=0F172A&color=2563EB&label=npm" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/Remotion-4_•_React_19-0096C7?style=for-the-badge&labelColor=0F172A" alt="Remotion 4 and React 19" />
  <img src="https://img.shields.io/badge/Audio-ElevenLabs_v4_•_-14_LUFS-7209B7?style=for-the-badge&labelColor=0F172A" alt="ElevenLabs v4 and -14 LUFS" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-FF2A85?style=for-the-badge&labelColor=0F172A" alt="MIT License" /></a>
</p>

<h3 align="center">Create studio-grade 60 FPS videos with your AI agent and Remotion — guided step by step.</h3>

<p align="center">
  <a href="https://make.pictures">🌐 make.pictures</a> •
  <a href="https://www.youtube.com/@makepicturestv">📺 YouTube (EN)</a> •
  <a href="https://www.youtube.com/@makepicturespl">📺 YouTube (PL)</a> •
  <a href="./CHANGELOG.md">📋 Changelog</a> •
  <a href="./README.pl.md">🇵🇱 Polska wersja</a>
</p>

---

## 🎯 Two clear ways to make a video

Pick the track that fits your story — you can switch or combine both at any time:

| Track | What it creates | API keys needed (`.env.local`) |
| :--- | :--- | :--- |
| **1. Motion** *(Code + Voice)* | Animated `2D / 2.5D / 3D` explainers, product launches, charts, diagrams & 3D dialogue generated 100% in code + ElevenLabs voice, music & SFX | **ElevenLabs only** *(or `--mock` offline)* |
| **2. Cinema** *(AI Film + Voice)* | Character-driven stories & visual explainers powered by **Gemini Nano Banana 3** (characters, sets, 2K normal maps) + **Gemini Omni 1.2** (video) + ElevenLabs voice + optional `60 FPS` Remotion light & overlays | **ElevenLabs** + **Google AI Studio** (`GEMINI_API_KEY`) |

---

## ⚡ Start in 3 simple steps

**1. Paste this single prompt** into Antigravity, Claude Code, Cursor, or Codex inside an empty folder (or an existing project):

```text
Set up make.pictures for me: run `npx -y @make-pictures/cli@latest onboard --lang=en` and guide me step by step until everything is ready.
```

**2. Pick your track & connect your key(s):**
- The agent asks whether you want to start with **Motion** or **Cinema** (and saves your choice in `make-pictures.json`).
- It installs Remotion + AI director skills and safely guides you to connect **ElevenLabs** (plus **Google AI Studio** at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) if you pick **Cinema**) inside `.env.local` — never pasting secrets in chat.

**3. Describe your idea — your agent directs you through clear checkpoints:**
- **On Track 1 (Motion):** Pick a visual style in live `StyleLab` (`npx remotion studio`) → approve script → generate & audition ElevenLabs voice → build `60 FPS` scenes → inspect QA contact sheet → render broadcast `-14 LUFS` MP4.
- **On Track 2 (Cinema):** Approve script → pick your favorite from **3 visual style proposals** (Nano Banana 3) → review characters, 3-camera `35°` set & keyframes before spending video credits → audition ElevenLabs voice → render Omni 1.2 + Stabilizer v4 + visual lip-sync mouth audit → optional `60 FPS` normal-map light/overlays → render `-14 LUFS` MP4.

---

## 🎬 Two flagship examples (one per track)

Open both in native **`npx remotion studio`** alongside the interactive **`StyleLab`** style picker:

| Track 1 — Motion (`examples/isometric-dialogue`) | Track 2 — Cinema (`examples/clockmakers-lantern`) |
| :---: | :---: |
| <img src="./docs/showcase/kit-isometric-dialogue-3d.png" alt="Track 1 Motion example — Isometric Dialogue 3D generated 100% in code with ElevenLabs Text-to-Dialogue" width="440" /> | <img src="./docs/showcase/cinema-clockmakers-lantern.jpg" alt="Track 2 Cinema example — The Clockmaker's Lantern created with Nano Banana 3, Gemini Omni 1.2, Stabilizer v4, and ElevenLabs" width="440" /> |
| **100% code-generated visuals + ElevenLabs.** Zero external images, zero Gemini key required. Multi-speaker Text-to-Dialogue, music ducking, SFX & 3D collision checks. | **Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs.** Cast & 360° Set Bibles, optical crops, Stabilizer v4, two-point lip-sync, `-14 LUFS` mix & `60 FPS` Remotion export. |

<p align="center">
  <a href="https://www.youtube.com/watch?v=IL4jrUKzkOA"><img src="./docs/showcase/thumbnail-en-1280x720.png" alt="Watch a full example film on YouTube" width="580" /></a>
  <br />
  <sub>▶ <a href="https://www.youtube.com/watch?v=IL4jrUKzkOA"><strong>Watch a full 2:42 example film on YouTube</strong></a> — voice, music, sound effects, and every camera move built with <code>make.pictures</code> + Remotion.</sub>
</p>

---

<details>
<summary><strong>🛠️ For developers: manual setup, existing repos &amp; CLI reference</strong></summary>

<br />

### Manual setup options (zero lock-in)
```bash
# Start a fresh Remotion 4 + React 19 project
npx create-make-pictures@latest my-films --lang=en && cd my-films && npm run onboard

# Add to an existing Remotion project (preserves your src/Root.tsx)
npm i @make-pictures/remotion && npm i -D @make-pictures/cli
npx make-pictures init --lang=en

# Embed inside an existing Next.js / Vite / SaaS repo
npx make-pictures init --dir=videos --lang=en

# Check readiness for both Track 1 (Motion) and Track 2 (Cinema)
npx make-pictures doctor
```

### Everyday CLI commands

| Command | Track | What it does |
| :--- | :---: | :--- |
| `npx make-pictures onboard [--track=motion\|cinema]` | Both | Guided setup, track choice, tandem skills (`remotion-dev/skills` + 6 local skills) & `.env.local` keys |
| `npx make-pictures doctor` | Both | Verifies Node.js, FFmpeg, Remotion, and readiness for both Motion & Cinema |
| `npx remotion studio` *(or `npx make-pictures studio`)* | Both | Live `60 FPS` preview & interactive `StyleLab` |
| `npx make-pictures new <slug> --space=2d\|2.5d\|3d` | Motion | Scaffolds `src/videos/<slug>/` and registers `<Composition>` in `src/Root.tsx` |
| `npx make-pictures styles` / `style new <slug>` | Motion | Lists 10 built-in styles or forks a custom `styles/<slug>.style.json` |
| `npx make-pictures cutout` / `assets clean-scan\|sheet` | Motion | Offline lossless RGBA cutouts, archival scan cleanup & QA contact sheets |
| `npx make-pictures audio [slug] [--mock]` | Both | ElevenLabs `eleven_v4` TTS, Text-to-Dialogue, AI Music & SFX + timestamps |
| `npx make-pictures cinema init\|cast\|set\|keyframes` | Cinema | Cast & 360° Set Bibles, Nano Banana 3 keyframes (`1K–8K`) & `review.html` |
| `npx make-pictures cinema render\|lipsync\|audio` | Cinema | Gemini Omni 1.2 video, Stabilizer v4 (polygonal locks + hand occlusion protection), 2-point lip-sync & 8-point mouth audit, `-14 LUFS` mix |
| `npx make-pictures cinema export-remotion <slug>` | Cinema | Mounts plates in Remotion with `<CinemaSequence />`, `<NormalLitPlate />` (2K normal-map relighting) & `<LightDustDissipation />` |
| `npx make-pictures image` / `assets decompose\|maps` | Cinema | Nano Banana 3 illustrations, native RGBA cutouts, layer decomposition & 2K depth/normal maps |
| `npx make-pictures qa <CompositionId>` | Both | Hard Director QA gate + Contact-Sheet PNG (`out/qa-<Id>.png`) |
| `npx make-pictures render <CompositionId>` | Both | Renders `60 FPS` MP4 mastered to `-14 LUFS` |
| `npx make-pictures elements build` | Both | Exports 7 standalone Remotion Elements (`@remotion/studio-protocol`) |

### Workspace packages

| Package | Role |
| :--- | :--- |
| `@make-pictures/remotion` | `60 FPS` React runtime: 10 visual kits (including zero-`three` `kits/cinema` with `<NormalLitPlate />` & `computeTwoPointLipSync`), 10 styles, `StyleLab`, `ContinuousSceneFlow`, `SmartMusicBed`, Disney kinematics & 3D SAT collision audit |
| `@make-pictures/cli` | Guided two-track CLI (`onboard`, `doctor`, `new`, `audio`, `cinema`, `qa`, `render`, `elements`) + 6 bundled AI director skills |
| `create-make-pictures` | Lightweight scaffolder for fresh Remotion 4 + React 19 projects |

</details>

---

<p align="center">
  MIT License • <a href="https://make.pictures">make.pictures</a> • <a href="./docs/MIGRATION-v3.md">Migration Guide</a> • <a href="https://buycoffee.to/makepictures">☕ Buy me a coffee</a>
</p>
