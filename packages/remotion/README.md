<p align="center">
  <a href="https://make.pictures"><img src="https://make.pictures/brand/make-pictures-logo.svg" alt="make.pictures — 60 FPS Runtime for Remotion" width="400" /></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@make-pictures/remotion"><img src="https://img.shields.io/npm/v/@make-pictures/remotion?style=for-the-badge&labelColor=0F172A&color=2563EB&label=%40make-pictures%2Fremotion" alt="@make-pictures/remotion on npm" /></a>
  <img src="https://img.shields.io/badge/Remotion-4.x_•_React_18%2F19-0096C7?style=for-the-badge&labelColor=0F172A" alt="Remotion 4 and React 18/19" />
  <img src="https://img.shields.io/badge/Zero_Node_Deps-sideEffects%3A_false-7209B7?style=for-the-badge&labelColor=0F172A" alt="Tree-shakeable ESM/CJS" />
</p>

# `@make-pictures/remotion`

The `60 FPS` React/TypeScript visual runtime for **make.pictures** — built for **Remotion 4** (`npx remotion studio`, `remotion render`, and `@remotion/player`).

Zero Node.js runtime dependencies, `sideEffects: false`, and isolated subpath exports so **2D Motion** and **Cinema** projects never have to install Three.js.

## Install

```bash
npm install @make-pictures/remotion remotion @remotion/media-utils react react-dom zod
```

Optional 3D peer dependencies (only needed for `paper-diorama-3d`, `isometric-3d`, and `tactile-3d`):

```bash
npm install three @react-three/fiber @react-three/drei @remotion/three
```

## What's Inside (Two Tracks)

| Subpath | Track | Highlights |
| :--- | :---: | :--- |
| `@make-pictures/remotion` | Both | Zero-`three` root barrel: styles, audio, director, optics, kinematics, 2D camera, utils & types |
| `@make-pictures/remotion/style` & `/style-lab` | Both | `<StyleProvider />`, 10 built-in styles, `TYPOGRAPHY_FLOOR_1080P`, interactive `<StyleLabComposition />` |
| `@make-pictures/remotion/audio` & `/audio/voices` | Both | `<VoiceoverTrack />`, `<SmartMusicBed />`, `<SoundCue />`, curated native PL/EN voice catalog (`eleven_v4`) |
| `@make-pictures/remotion/director` | Both | `<ContinuousSceneFlow />`, `<SceneSubViewDissolve />`, `<ClippedSurfaceChrome />`, `computeSceneTimingFromVoiceover` |
| `@make-pictures/remotion/kits/<2d-kit>` | Motion | `editorial-collage`, `vector-scene-2d`, `motion-diagrams-2d`, `kinetic-typography`, `data-storytelling`, `product-frames` *(zero `three`)* |
| `@make-pictures/remotion/kits/<3d-kit>` | Motion | `paper-diorama-3d`, `isometric-3d`, `tactile-3d` + `/camera` (2D & 3D rigs, incl. `DirectorCamera3D`) & `/kinematics` (`disneyEase`, `auditSceneCollisions3D`) |
| `@make-pictures/remotion/kits/cinema` | Cinema | `<CinemaSequence />`, `<CinemaShotPlate />`, `<DepthLayeredTitlePlate />`, `<NormalLitPlate />` (WebGL2 2K normal-map relighting), `<LightDustDissipation />`, `computeTwoPointLipSync` *(zero `three`)* |
| `@make-pictures/remotion/elements` | Both | 7 standalone Remotion Elements (`@remotion/studio-protocol`) |

## Links

- Full guide & examples: [github.com/make-pictures/make-pictures-studio](https://github.com/make-pictures/make-pictures-studio)
- Website: [make.pictures](https://make.pictures)
- License: MIT
