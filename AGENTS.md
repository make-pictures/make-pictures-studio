# AGENTS.md — Reguły Studia make.pictures (Dwie Ścieżki Produkcji dla Remotion 4)

**make.pictures** to reżyserska warstwa produkcyjna, audio ElevenLabs `eleven_v4` (`-14 LUFS`) i bramka QA dla projektów **Remotion 4 + React 19**, zbudowana wokół **dwóch jasnych ścieżek produkcji** (bez trzeciej, mylącej ścieżki „Hybrid”):

| Ścieżka | Co tworzy | Wymagane klucze (`.env.local`) |
| :--- | :--- | :--- |
| **Ścieżka 1 — Motion** | Grafika `2D / 2.5D / 3D` generowana kodem w Remotion + głos, dialog, muzyka i SFX z ElevenLabs | Tylko **`ELEVENLABS_API_KEY`** *(lub `--mock` offline)* |
| **Ścieżka 2 — Cinema** | Postacie, ujęcia i mapy normalnych z **Gemini Nano Banana 3** + wideo z **Gemini Omni 1.2** + głos z ElevenLabs + opcjonalne światło i nakładki `60 FPS` w Remotion | **`ELEVENLABS_API_KEY`** + **`GEMINI_API_KEY`** *(Google AI Studio)* |

> **Tandem z `remotion-dev/skills`:** Podstawy API Remotion (`<Composition>`, `spring()`, `interpolate()`, `<Img>`, `<OffthreadVideo>`, `npx remotion studio`, `remotion render`) bierz z oficjalnych **`remotion-dev/skills`** (`npx remotion skills add`). Reguły produkcji, reżyserii, stylów, audio, kitów i Cinema ładuj progresywnie z **6 kanonicznych skilli** w `skills/`.

## 1. Prowadzenie za rękę, Onboarding i Natywne `npx remotion studio`
1. **Onboarding dwuścieżkowy:** Uruchom `npx -y @make-pictures/cli@latest onboard --lang=pl` (opcjonalnie `--track=motion|cinema`) — pyta o wybór ścieżki, zapisuje `track` w `make-pictures.json`, instaluje `remotion-dev/skills` + 6 skilli `make.pictures`, sprawdza `ffmpeg` i prowadzi przez bezpieczne podpięcie kluczy w `.env.local` (nigdy nie proś o klucze na czacie ani nie wypisuj `.env.local`; `npx make-pictures doctor` pokazuje gotowość obu ścieżek).
2. **Zawsze prowadź użytkownika za rękę:** Na każdym etapie komunikuj krótko *gdzie jesteśmy*, *co właśnie zrobiliśmy* i *co zatwierdzamy*. Nigdy nie wydawaj kredytów API (ElevenLabs / Gemini) bez jawnej akceptacji użytkownika na odpowiedniej bramce. Użytkownikowi na Ścieżce 1 (**Motion**) nie proponuj komend wymagających `GEMINI_API_KEY`, dopóki sam nie wybierze Ścieżki 2 (**Cinema**).
3. **Zero lock-in i natywne `npx remotion studio`:** Kompozycje rejestruj bezpośrednio jako `<Composition schema={...} defaultProps={...} />` w `src/Root.tsx` (z `StyleLab` z `@make-pictures/remotion/style-lab`) i podglądaj w **`npx remotion studio`** (lub `npx make-pictures studio`).

## 2. Standardy Redakcyjne, Pedagogiczne i Bramka Naukowa (Obie Ścieżki)
- **Szacunek dla widza i naturalny język:** Zakaz protekcjonalnych chwytów (*„każdy fortepian kłamie”*), zakaz komunikatów *„załóż słuchawki”* (obniżają retencję), zakaz sztywnych przenośni (*„nie obrażaj pięciolinii”*, *„zostawić za drzwiami”*) i zakaz flexing-u specyfikacją (`"60 FPS"`, `"-14 LUFS"`, `"GPU"`, SKU) w copy.
- **Zrozumiałość dla laika (*Show, Don't Tell*):** W formacie Short (`60–100 s`) tłumacz **jedno zjawisko głęboko i wizualnie** zamiast dwóch pobieżnie. Nie zaczynaj filmu gwałtownie od surowego pokazu dźwięku bez ciepłego wprowadzenia (*„posłuchaj tych dźwięków”*). Jeśli mówisz „posłuchaj różnicy”, spraw, by kontrast był natychmiast słyszalny i pokazany krok po kroku.
- **Obowiązkowa recenzja naukowa i anatomiczna:** Przed płatnym audio/wideo i przed finalnym renderem sprawdź ścisłość matematyczną, fizyczną i anatomiczną każdego kadru i zdania.

## 3. Ścieżka 1 — Motion (`@make-pictures/remotion`, Kod + ElevenLabs)
- **Bramka Art Direction (`DimensionalSpace × 10 stylów`):** Dopasuj temat na matrycy `2d | 2.5d | 3d` × `10 BUILT_IN_STYLES` (lub `styles/*.style.json`). Zakaz ślepego wyboru `paper-diorama-3d` i siatek kafelków `3×2`. Root `.`, `./kinematics`, `./kits/cinema` i wszystkie kity 2D mają zero importów `three`.
- **Czysta klatka `0`, determinizm i płynny montaż (`>= 4.5 s` / `270f`):** `f=0` to jednolite `bgCanvas` (wariancja `0.00`), wejścia od `frame - 2`, `createSeededRandom(seed)` (zakaz `Math.random()`), `<Img>` z `'remotion'`, `<ContinuousSceneFlow crossDissolveFrames={54} />`, `computeSceneTimingFromVoiceover` (`~42f` przed, `90–102f` po, `132–150f` finał), maks. `2` pod-widoki (`<SceneSubViewDissolve />`), typografia `>= 18 px` (`TYPOGRAPHY_FLOOR_1080P`, *Sentence case*, `height: 'auto'`, `>= 60%` na wizualizację).
- **3D i higiena zasobów offline:** W 3D używaj `disneyEase`, `auditSceneCollisions3D` (15-osiowy SAT 0 kolizji), `DirectorCamera3D` i `SyncStudioIbl3D`. Zewnętrzne obrazy/PDF-y użytkownika wycinaj offline przez `cutout` (`/SMask` / flood-fill — zakaz globalnego progowania `rgb > 245`) i `assets clean-scan` + `SOURCES.md`.

## 4. Ścieżka 2 — Cinema (Nano Banana 3 + Omni 1.2 + ElevenLabs)
- **Bramka Stylu (3 propozycje):** Przed generowaniem postaci, scenografii i wideo przedstaw **3 różne stylizowane propozycje 2K** z `gemini-nano-banana-3` (bez doliny niesamowitości, czyste kadry) i uzyskaj akceptację użytkownika. **Zero `fal.ai`**.
- **Blueprinty 1:1, 3-kamerowe studio `35°` i Mapy Normalnych 2K:** Dla dokładnej geometrii/anatomii rysuj najpierw blueprint PIL 1:1 (`thinking_level: "high"`), przy poprawkach strefowych używaj masek/feather-compositingu (`0.00 px` dryfu), buduj prawdziwe **3 kamery (`Wide ↔ 35° MCU A ↔ 35° MCU B`)** (zakaz osiowych skoków `1.00× ↔ 1.13×` i zakaz cross-dissolve'ów między dwoma ujęciami tej samej kamery!), a dla dynamicznego światła 60 FPS generuj mapy normalnych `assets maps --types=normals --size=2K`.
- **Omni 1.2 (`SPEAKER LOCK`), Stabilizator v4 i Dwupunktowy Lip-Sync:** Krótkie, żywe ujęcia (`4–7 s`, `<= 6` img, bez `<FIRST_FRAME>`, z zablokowanymi ustami słuchacza). Stabilizator v4 (`lockPolygons` z ochroną zasłaniania dłoni/postaci, czyste `24p` — **zakaz `ffmpeg minterpolate`**!). Mierz aktywną mowę (`22%` RMS), używaj `computeTwoPointLipSync` i obowiązkowo uruchamiaj **`npx make-pictures cinema lipsync <slug> --points=8`** (inspekcja stykówki ust + L-cut przed każdym cichym ogonem).
- **Wykończenie `60 FPS` (`@make-pictures/remotion/kits/cinema`):** `<NormalLitPlate />` (WebGL2 mipmapy, `zoom = 1.0`, ciągłe współrzędne bez `Math.floor()`), `<LightDustDissipation />` (`2.4 s` rozpływania pyłu bez gwałtownych cięć), `createBorderlessScrimStyle()`, zero nachodzenia efektów na twarze i natychmiastowe zatrzymanie znaczników po końcu dźwięku.

## 5. Audio `eleven_v4` i Obowiązkowe Bramki Jakości
- **Natywne głosy i fonetyka:** Dla `lang: 'pl'` wyłącznie natywne polskie głosy (`Luiza`, `Asia`, `Arleta`, `Rafał` — kropki `.` zamiast `!`), model `eleven_v4` (`speed: 0.98–1.00`, tagi `[curious]`, `[warmly]`, `[thoughtfully]`, `[surprised]`, `[calmly]`), `dialogueInputs`, **głoskowce** (`"api"`, `"ram"`) vs **literowce z dywizami** (`"u-es-be"`, `"es-ku-el"`). Podczas solowych pokazów dźwiękowych utrzymuj **bezwzględny brak nakładania mowy** i tło muzyczne `0.00` (płynne wygaszenie `1.2 s`, `0.3 s` oddechu przed, `2.4 s` po).
- **Bramki końcowe:** Odsłuch `.mp3` → `auditSceneCollisions3D` (3D) / `cinema lipsync` (Cinema) → `npx make-pictures qa <CompositionId>` (`out/qa-<Id>.png`, `9:16` Golden Safe Box `x ∈ [40, 910], y ∈ [220, 1380]`) → recenzja naukowa/anatomiczna → `npm run typecheck` → `npx make-pictures render <CompositionId>` (`-14 LUFS`) → odsłuch finalnego `.mp4`.

## 6. Routing 6 Kanonicznych Skilli (`skills/<skill>/SKILL.md`)
| Zadanie | Skill |
| :--- | :--- |
| Router 2 ścieżek (`Motion` vs `Cinema`), prowadzenie za rękę, `audio.json`, pacing, `qa`, `render` | `make-pictures-director` |
| Matryca stylów `Motion` (kod + offline `cutout`/`clean-scan`) vs narzędzia `Cinema` (`image`, `assets maps`) | `art-direction-and-styles` |
| ElevenLabs `eleven_v4`/`v3`, `dialogueInputs`, natywne głosy, fonetyka, cisza na pokazach, `-14 LUFS` | `sound-and-music-design` |
| Ścieżka 1 (`Motion`): wszystkie kity 2D, optyka i kamera 2D | `kits-2d` |
| Ścieżka 1 (`Motion`): kity 2.5D/3D, kinematyka Disneya, kamera 3D i audyt SAT 0 kolizji | `kits-3d-and-kinematics` |
| Ścieżka 2 (`Cinema`): 3 propozycje stylu, blueprinty 1:1, 3 kamery 35°, NB3 + Omni 1.2, Stabilizator v4 (`lockPolygons`), `cinema lipsync`, `<NormalLitPlate />` | `cinema-storyboard-omni` |
