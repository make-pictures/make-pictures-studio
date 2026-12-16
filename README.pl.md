<p align="center">
  <a href="https://make.pictures"><img src="./public/brand/make-pictures-logo.svg" alt="make.pictures — Twórz filmy 60 FPS z agentem AI i Remotion" width="460" /></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@make-pictures/remotion"><img src="https://img.shields.io/npm/v/@make-pictures/remotion?style=for-the-badge&labelColor=0F172A&color=2563EB&label=npm" alt="wersja npm" /></a>
  <img src="https://img.shields.io/badge/Remotion-4_•_React_19-0096C7?style=for-the-badge&labelColor=0F172A" alt="Remotion 4 i React 19" />
  <img src="https://img.shields.io/badge/Audio-ElevenLabs_v4_•_-14_LUFS-7209B7?style=for-the-badge&labelColor=0F172A" alt="ElevenLabs v4 i -14 LUFS" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/Licencja-MIT-FF2A85?style=for-the-badge&labelColor=0F172A" alt="Licencja MIT" /></a>
</p>

<h3 align="center">Twórz filmy 60 FPS ze swoim agentem AI i Remotion — prowadzony krok po kroku za rękę.</h3>

<p align="center">
  <a href="https://make.pictures">🌐 make.pictures</a> •
  <a href="https://www.youtube.com/@makepicturespl">📺 YouTube (PL)</a> •
  <a href="https://www.youtube.com/@makepicturestv">📺 YouTube (EN)</a> •
  <a href="./CHANGELOG.md">📋 Changelog</a> •
  <a href="./README.md">🇬🇧 English version</a>
</p>

---

## 🎯 Dwie jasne ścieżki tworzenia filmów

Wybierz ścieżkę dopasowaną do Twojego pomysłu — w dowolnym momencie możesz przełączyć się lub korzystać z obu:

| Ścieżka | Co stworzysz | Potrzebne klucze API (`.env.local`) |
| :--- | :--- | :--- |
| **1. Motion** *(Kod + Głos)* | Animowane explainery `2D / 2.5D / 3D`, prezentacje produktów, wykresy, diagramy i dialogi 3D generowane w 100% kodem + głos, muzyka i SFX z ElevenLabs | **Tylko ElevenLabs** *(lub `--mock` offline)* |
| **2. Cinema** *(Film AI + Głos)* | Historie z postaciami i wizualne explainery z **Gemini Nano Banana 3** (postacie, scenografie, mapy normalnych 2K) + **Gemini Omni 1.2** (wideo) + głos ElevenLabs + opcjonalne światło i nakładki `60 FPS` w Remotion | **ElevenLabs** + **Google AI Studio** (`GEMINI_API_KEY`) |

---

## ⚡ Zacznij w 3 prostych krokach

**1. Wklej ten jeden prompt** w Antigravity, Claude Code, Cursor lub Codex (w pustym folderze albo w istniejącym projekcie):

```text
Przygotuj dla mnie środowisko make.pictures: uruchom `npx -y @make-pictures/cli@latest onboard --lang=pl` i poprowadź mnie krok po kroku aż wszystko będzie gotowe.
```

**2. Wybierz ścieżkę i podepnij klucz(e):**
- Agent zapyta, czy zaczynasz od **Motion**, czy od **Cinema** (zapisze wybór w `make-pictures.json`).
- Zainstaluje Remotion + skille reżyserskie i bezpiecznie przeprowadzi Cię przez zapis klucza **ElevenLabs** (a dla **Cinema** dodatkowo klucza **Google AI Studio** z [aistudio.google.com/apikey](https://aistudio.google.com/apikey)) do `.env.local` — bez wklejania sekretów na czacie.

**3. Opisz swój pomysł — agent prowadzi Cię przez wyraźne bramki akceptacji:**
- **Ścieżka 1 (Motion):** Wybierasz styl na żywo w `StyleLab` (`npx remotion studio`) → zatwierdzasz scenariusz → generujesz i odsłuchujesz głos ElevenLabs → powstają sceny `60 FPS` → sprawdzasz stykówkę QA → renderujesz gotowe MP4 (`-14 LUFS`).
- **Ścieżka 2 (Cinema):** Zatwierdzasz scenariusz → wybierasz kierunek z **3 propozycji stylu** (Nano Banana 3) → akceptujesz postacie, 3-kamerowe studio `35°` i klatki kluczowe zanim wydasz kredyty na wideo → odsłuchujesz głos ElevenLabs → generujesz Omni 1.2 + Stabilizator v4 + wizualny audyt ust lip-sync → opcjonalnie dodajesz światło na mapach normalnych i nakładki `60 FPS` → renderujesz gotowe MP4 (`-14 LUFS`).

---

## 🎬 Dwa przykłady — po jednym na każdą ścieżkę

Oba obejrzysz na żywo w natywnym **`npx remotion studio`** obok interaktywnego **`StyleLab`**:

| Ścieżka 1 — Motion (`examples/isometric-dialogue`) | Ścieżka 2 — Cinema (`examples/clockmakers-lantern`) |
| :---: | :---: |
| <img src="./docs/showcase/kit-isometric-dialogue-3d-pl.png" alt="Przykład Ścieżki 1 Motion — Isometric Dialogue 3D generowany w 100% kodem z dialogiem ElevenLabs" width="440" /> | <img src="./docs/showcase/cinema-clockmakers-lantern.jpg" alt="Przykład Ścieżki 2 Cinema — The Clockmaker's Lantern stworzony w Nano Banana 3, Gemini Omni 1.2, Stabilizator v4 i ElevenLabs" width="440" /> |
| **100% grafika z kodu + ElevenLabs.** Zero zewnętrznych obrazów PNG, zero wymogu klucza Gemini. Dialog wielu głosów Text-to-Dialogue, muzyka, SFX i audyt kolizji 3D. | **Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs.** Cast & 360° Set Bible, wycinki optyczne, Stabilizator v4, dwupunktowy lip-sync, miks `-14 LUFS` i eksport `60 FPS` do Remotion. |

<p align="center">
  <a href="https://www.youtube.com/watch?v=4t-hVA3OxSY"><img src="./docs/showcase/thumbnail-pl-1280x720.png" alt="Obejrzyj pełny film przykładowy na YouTube" width="580" /></a>
  <br />
  <sub>▶ <a href="https://www.youtube.com/watch?v=4t-hVA3OxSY"><strong>Zobacz gotowy film 2:42 na YouTube</strong></a> — głos, muzyka, efekty dźwiękowe i każdy ruch kamery powstały w <code>make.pictures</code> + Remotion.</sub>
</p>

---

<details>
<summary><strong>🛠️ Dla developerów: ręczna instalacja, istniejące projekty i ściąga CLI</strong></summary>

<br />

### Ręczna instalacja (zero lock-in)
```bash
# Świeży projekt Remotion 4 + React 19
npx create-make-pictures@latest moje-filmy --lang=pl && cd moje-filmy && npm run onboard

# Dodatek do istniejącego projektu Remotion (nie rusza src/Root.tsx)
npm i @make-pictures/remotion && npm i -D @make-pictures/cli
npx make-pictures init --lang=pl

# Wewnątrz istniejącej aplikacji Next.js / Vite / SaaS
npx make-pictures init --dir=videos --lang=pl

# Sprawdzenie gotowości Ścieżki 1 (Motion) i Ścieżki 2 (Cinema)
npx make-pictures doctor
```

### Najważniejsze komendy CLI

| Komenda | Ścieżka | Działanie |
| :--- | :---: | :--- |
| `npx make-pictures onboard [--track=motion\|cinema]` | Obie | Prowadzony start, wybór ścieżki, instalacja skilli (`remotion-dev/skills` + 6 skilli) i klucze `.env.local` |
| `npx make-pictures doctor` | Obie | Weryfikuje Node.js, FFmpeg, Remotion oraz status gotowości Motion i Cinema |
| `npx remotion studio` *(lub `npx make-pictures studio`)* | Obie | Podgląd na żywo `60 FPS` i interaktywny `StyleLab` |
| `npx make-pictures new <slug> --space=2d\|2.5d\|3d` | Motion | Tworzy `src/videos/<slug>/` i rejestruje `<Composition>` w `src/Root.tsx` |
| `npx make-pictures styles` / `style new <slug>` | Motion | Lista 10 wbudowanych stylów i tworzenie własnych `styles/<slug>.style.json` |
| `npx make-pictures cutout` / `assets clean-scan\|sheet` | Motion | Wycinanie RGBA offline, czyszczenie skanów archiwalnych i stykówki QA |
| `npx make-pictures audio [slug] [--mock]` | Obie | ElevenLabs `eleven_v4` TTS, Text-to-Dialogue, muzyka AI, SFX i znaczniki słów |
| `npx make-pictures cinema init\|cast\|set\|keyframes` | Cinema | Cast & 360° Set Bible, klatki kluczowe Nano Banana 3 (`1K–8K`) i `review.html` |
| `npx make-pictures cinema render\|lipsync\|audio` | Cinema | Wideo Gemini Omni 1.2, Stabilizator v4 (poligonalne locki z ochroną dłoni), dwupunktowy lip-sync i 8-punktowy audyt ust, miks `-14 LUFS` |
| `npx make-pictures cinema export-remotion <slug>` | Cinema | Eksport do Remotion: `<CinemaSequence />`, `<NormalLitPlate />` (relighting mapą normalnych 2K) i `<LightDustDissipation />` |
| `npx make-pictures image` / `assets decompose\|maps` | Cinema | Grafiki Nano Banana 3, natywne RGBA, rozkład na warstwy i mapy głębokości/normalnych 2K |
| `npx make-pictures qa <CompositionId>` | Obie | Twarda bramka QA i stykówka klatek kontrolnych (`out/qa-<Id>.png`) |
| `npx make-pictures render <CompositionId>` | Obie | Render `60 FPS` MP4 z masteringiem `-14 LUFS` |
| `npx make-pictures elements build` | Obie | Eksport 7 komponentów Remotion Elements (`@remotion/studio-protocol`) |

### Pakiety npm

| Pakiet | Rola |
| :--- | :--- |
| `@make-pictures/remotion` | Runtime React `60 FPS`: 10 kitów (w tym bez-`three` `kits/cinema` z `<NormalLitPlate />` i `computeTwoPointLipSync`), 10 stylów, `StyleLab`, `ContinuousSceneFlow`, `SmartMusicBed`, kinematyka Disneya i audyt kolizji 3D SAT |
| `@make-pictures/cli` | Dwuścieżkowe CLI (`onboard`, `doctor`, `new`, `audio`, `cinema`, `qa`, `render`, `elements`) + 6 wbudowanych skilli reżyserskich |
| `create-make-pictures` | Lekki generator czystych projektów Remotion 4 + React 19 |

</details>

---

<p align="center">
  Licencja MIT • <a href="https://make.pictures">make.pictures</a> • <a href="./docs/MIGRATION-v3.md">Przewodnik migracji</a> • <a href="https://buycoffee.to/makepictures">☕ Postaw mi kawę</a>
</p>
