<p align="center">
  <a href="https://make.pictures"><img src="./public/brand/make-pictures-logo.svg" alt="make.pictures — Warstwa produkcyjna, AI Cinema i Audio/QA dla Remotion + Agentów AI" width="480" /></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@make-pictures/remotion"><img src="https://img.shields.io/npm/v/@make-pictures/remotion?style=for-the-badge&labelColor=0F172A&color=2563EB&label=npm" alt="wersja npm" /></a>
  <img src="https://img.shields.io/badge/Remotion-4.0.545%2B_•_React_19-0096C7?style=for-the-badge&labelColor=0F172A" alt="Remotion 4 + React 19" />
  <img src="https://img.shields.io/badge/Audio-ElevenLabs_v4_•_-14_LUFS-7209B7?style=for-the-badge&labelColor=0F172A" alt="ElevenLabs v4 i -14 LUFS" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/Licencja-MIT-FF2A85?style=for-the-badge&labelColor=0F172A" alt="Licencja MIT" /></a>
</p>

<h3 align="center">Warstwa produkcyjna, AI Cinema Studio, zestawy wizualne 2D/2.5D/3D, audio ElevenLabs i bramka QA dla Remotion + Agentów AI.</h3>

<p align="center">
  <a href="https://make.pictures">🌐 make.pictures</a> •
  <a href="https://www.youtube.com/@makepicturespl">📺 YouTube (PL)</a> •
  <a href="https://www.youtube.com/@makepicturestv">📺 YouTube (EN)</a> •
  <a href="./docs/MIGRATION-v3.md">🔄 Przewodnik migracji v3</a> •
  <a href="./CHANGELOG.md">📋 Changelog</a> •
  <a href="./README.md">🇬🇧 English version</a>
</p>

---

> **Remotion jest silnikiem i studiem montażowym** (`npx remotion studio`, `remotion render`, `@remotion/player`).
> **`make.pictures` jest warstwą produkcyjną i reżyserskim harnessem dla agentów AI:** gotowe światy `2D / 2.5D / 3D`, 10 stylów kierownictwa artystycznego, deklaratywny pipeline **AI Cinema Studio** (Cast &amp; 360° Set Bible, klatki kluczowe NB2.1, wideo Omni 1.2, Stabilizator v4), audio ElevenLabs `eleven_v4` + mastering `-14 LUFS`, Remotion Elements i twarda bramka QA — przy **zerowym lock-in**.

## ⚡ Start jednym promptem

`1. Wklej w Antigravity, Claude Code, Cursor lub Codex` → `2. Wybierz przestrzeń i styl w StyleLab` → `3. Podglądaj i renderuj w natywnym Remotion Studio`

```text
Przygotuj dla mnie środowisko filmowe make.pictures: uruchom `npx -y @make-pictures/cli@latest onboard --lang=pl` i wykonaj wszystkie kroki aż do uruchomienia podglądu w Remotion Studio.
```

Działa w **trzech trybach**:
1. **Pusty katalog** → tworzy czysty projekt Remotion 4 + React 19 (`create-make-pictures`) z gotową kompozycją `StyleLab` w `src/Root.tsx`.
2. **Istniejący projekt Remotion** (`npx create-video@latest`) → uruchamia `npx make-pictures init` w miejscu, nie ruszając Twojego `src/Root.tsx`.
3. **Istniejąca aplikacja WWW / SaaS** (Next.js, Vite itp.) → inicjalizuje izolowany podkatalog `--dir=videos`.

---

## 🎥 Cinema Studio v4 + Natywne Remotion Studio (`60 FPS`)

<p align="center">
  <img src="./docs/showcase/cinema-clockmakers-lantern.jpg" alt="The Clockmaker's Lantern — showreel Cinema Studio v4: Cast & 360° Set Bible, wycinki optyczne, klatki kluczowe NB2.1, Omni 1.2, Stabilizator v4 i eksport hybrydowy 60 FPS do Remotion" width="840" />
  <br />
  <sub><strong>🎥 Cinema Studio v4 — <em>The Clockmaker's Lantern</em></strong> (<code>examples/clockmakers-lantern</code>) — Cast Bible, 360° Set Bible + deterministyczne wycinki optyczne, Shot-Reverse-Shot lip-sync (<code>eleven_v4</code>), transformacja <code>first_last</code>, Stabilizator v4 i hybrydowy eksport 60 FPS przez <code>@make-pictures/remotion/kits/cinema</code>.</sub>
</p>

<p align="center">
  <a href="https://make.pictures"><img src="./docs/showcase/showreel-preview.gif" alt="make.pictures Showreel 49 s — Jedna kartka, pięć światów: Tactile 3D, przepływ produktu 2D, wycinanki 2.5D, dialog Soft-Clay 3D i panorama redakcyjna" width="760" /></a>
  <br />
  <sub>▶ <strong>Showreel Motion Graphics 49 s — Jedna kartka, pięć światów</strong> — <strong>Tactile 3D • Przepływ produktu 2D • Wycinanki 2.5D • Dialog Soft-Clay 3D • Panorama redakcyjna</strong> (obejrzyj z głosem i muzyką na <a href="https://make.pictures">make.pictures</a>).</sub>
</p>

---

## 🎬 Co stworzysz w kilkanaście minut

| Premiera produktu i Live Sync (`product-frames`) | Choreografia systemów 2D (`motion-diagrams-2d`) |
| :---: | :---: |
| <img src="./docs/showcase/kit-product-promo-pl.png" alt="Prezentacja produktu z mapą dostawy na żywo i zsynchronizowanym podglądem mobilnym" width="440" /> | <img src="./docs/showcase/kit-architecture-2d-pl.png" alt="Animowana choreografia systemów 2D z przepływem po krzywych Béziera" width="440" /> |
| **Panorama redakcyjna i Pinned Media (`editorial-collage`)** | **Wizualizacja danych i wyścigi słupków (`data-storytelling`)** |
| <img src="./docs/showcase/kit-editorial-data-2d-pl.png" alt="Panorama redakcyjna i dokumentalna karta z precyzyjnie zakotwiczonymi adnotacjami" width="440" /> | <img src="./docs/showcase/kit-data-storytelling-2d-pl.png" alt="Animowany wyścig słupków i opowieść oparta na danych" width="440" /> |
| **Wycinanki i dioramy 2.5D (`paper-diorama-3d`)** | **Soft-Clay 3D i Text-to-Dialogue (`isometric-3d`)** |
| <img src="./docs/showcase/kit-paper-diorama-3d-pl.png" alt="Kosmiczna papierowa makieta 2.5D z rakietą i rozkładanym księżycem" width="440" /> | <img src="./docs/showcase/kit-isometric-dialogue-3d-pl.png" alt="Studio Soft-Clay 3D z ekspresyjnym wieloosobowym dialogiem Text-to-Dialogue" width="440" /> |

<sub>10 odizolowanych zestawów w `@make-pictures/remotion/kits/*` dla przestrzeni **`2D` / `2.5D` / `3D` / `AI Cinema`** (`editorial-collage`, `vector-scene-2d`, `motion-diagrams-2d`, `kinetic-typography`, `data-storytelling`, `product-frames`, `paper-diorama-3d`, `isometric-3d`, `tactile-3d`, `cinema`) — z opcjonalnymi zależnościami 3D, dzięki czemu projekty 2D i Cinema nie wymagają Three.js.</sub>

---

## 📺 Zobacz pełny film przykładowy

<p align="center">
  <a href="https://www.youtube.com/watch?v=4t-hVA3OxSY"><img src="./docs/showcase/thumbnail-pl-1280x720.png" alt="Obejrzyj pełny film przykładowy na YouTube" width="640" /></a>
  <br />
  <sub>▶ <a href="https://www.youtube.com/watch?v=4t-hVA3OxSY"><strong>Zobacz gotowy film 2:42 na YouTube</strong></a> — głos, muzyka, efekty dźwiękowe i każdy ruch kamery powstały w <code>make.pictures</code> + Remotion.</sub>
</p>

---

## 🛠️ Dla developerów — 6 sposobów użycia

```bash
# 1. Świeży projekt Remotion 4 + React 19
npx create-make-pictures@latest moje-filmy --lang=pl && cd moje-filmy && npx remotion studio

# 2. Dodatek do DOWOLNEGO istniejącego projektu Remotion (zero lock-in, nie nadpisuje src/Root.tsx)
npm i @make-pictures/remotion && npm i -D @make-pictures/cli
npx make-pictures init --lang=pl

# 3. Wewnątrz istniejącej aplikacji Next.js / Vite / SaaS
npx make-pictures init --dir=videos --lang=pl

# 4. Deklaratywny pipeline AI Cinema (Cast & 360° Set Bible -> NB2.1 -> Omni 1.2 -> Stabilizator v4 -> Remotion)
npx make-pictures cinema init moj-film --lang=pl
npx make-pictures cinema cast moj-film && npx make-pictures cinema set moj-film
npx make-pictures cinema keyframes moj-film --scene=s01 && npx make-pictures cinema render moj-film --scene=s01
npx make-pictures cinema export-remotion moj-film --scene=s01

# 5. Instalacja tandemowych skilli agenta AI (oficjalne API Remotion + 6 skilli produkcyjnych make.pictures)
npx remotion skills add
npx skills add make-pictures/make-pictures-studio

# 6. Eksport samodzielnych komponentów Remotion Elements (@remotion/studio-protocol)
npx make-pictures elements build --out=dist/elements
```

<details>
<summary><strong>📦 Pakiety npm i ściąga komend CLI</strong></summary>

<br />

| Pakiet | Rola |
| :--- | :--- |
| `@make-pictures/remotion` | Jedyna biblioteka runtime `60 FPS`: 10 kitów wizualnych (w tym `kits/cinema`), 10 stylów `StylePreset`, `ContinuousSceneFlow`, kamery Shot DSL, kinematyka Disneya + 15-osiowy audyt kolizji 3D SAT, `SmartMusicBed`, `SoundCue`, `<StyleLabComposition />` i 7 Remotion Elements (`sideEffects: false`, zero `three` w root i kitach 2D) |
| `@make-pictures/cli` | Uniwersalne CLI dla Remotion i AI Cinema: `onboard`, `init`, `new`, `audio` (`eleven_v4` TTS / Text-to-Dialogue / Music / SFX), `voices`, `image`, `cutout`, `assets`, `cinema` (Cast/Set/Keyframes/Render/Stabilizator v4/A2/eksport Remotion), natywne `qa` (`selectComposition`), `render` `-14 LUFS`, `elements build` oraz 6 spakowanych skilli `SKILL.md` |
| `create-make-pictures` | Ultracienki scaffolder świeżych projektów Remotion 4 + React 19 z natywnym `StyleLab` |

| Komenda | Działanie |
| :--- | :--- |
| `npx make-pictures onboard` | 3-trybowy onboarding + tandem skilli + opcjonalne podpięcie ElevenLabs (`.env.local`) |
| `npx make-pictures init` | Dodanie toolkitu do istniejącego projektu Remotion (lub `--dir=videos` w aplikacji SaaS) |
| `npx make-pictures studio` | Uruchomienie natywnego **`npx remotion studio`** |
| `npx make-pictures new <slug>` | Szkielet `src/videos/<slug>/` (`audio.json` + komponent) i rejestracja `<Composition>` w `src/Root.tsx` |
| `npx make-pictures styles` | Lista 10 wbudowanych i własnych stylów `styles/*.style.json` (`style new <slug>` tworzy nowy) |
| `npx make-pictures audio [slug]` | Generowanie lektora `eleven_v4` z czasami słów, dialogów Text-to-Dialogue, muzyki i SFX (`--mock` offline) |
| `npx make-pictures cinema <etap> <slug>` | Deklaratywne AI Cinema (`init`, `cast`, `set`, `keyframes`, `render`, `audio`, `export-remotion`) ze Stabilizatorem v4 i `review.html` |
| `npx make-pictures qa <Id>` | Natywna bramka QA (`selectComposition`) i styk klatek kontrolnych PNG (`out/qa-<Id>.png`) z ramkami `9:16` |
| `npx make-pictures render <Id>` | Eksport MP4 `60 FPS` (automatyczne `--gl=angle` dla 3D) zmasterowanego do `-14 LUFS` |
| `npx make-pictures elements build` | Budowanie payloadów `@remotion/studio-protocol` dla 7 flagowych komponentów Remotion Elements |

</details>

---

<p align="center">
  Licencja MIT • <a href="https://make.pictures">make.pictures</a> • <a href="./docs/MIGRATION-v3.md">Migracja v2 → v3</a> • <a href="https://buycoffee.to/makepictures">☕ Postaw mi kawę</a>
</p>
