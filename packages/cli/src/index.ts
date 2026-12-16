import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type {
  MusicMoodPreset,
  MusicScoreSpec,
  SfxFallbackPreset,
} from '@make-pictures/remotion/types';
import {
  DimensionalSpaceSchema,
  type DimensionalSpace,
} from '@make-pictures/remotion/style/presets';
import {
  runAssetsCleanScanCommand,
  runAssetsDecomposeCommand,
  runAssetsMapsCommand,
  runAssetsSheetCommand,
} from './commands/assets';
import {
  runAudioCommand,
  runMusicShortcutCommand,
  runSfxShortcutCommand,
} from './commands/audio';
import { runCutoutCommand } from './commands/cutout';
import { runDoctorCommand } from './commands/doctor';
import { runElementsBuildCommand } from './commands/elements';
import { runGenerateImageCommand } from './commands/generate-image';
import { runInitCommand } from './commands/init';
import {
  defaultKitAndStyleForSpace,
  runNewProductionCommand,
  type ScaffoldKitId,
} from './commands/new-production';
import { runOnboardCommand } from './commands/onboard';
import { runQaContactSheetCommand } from './commands/qa-contact-sheet';
import { runRenderCommand } from './commands/render';
import { runStudioCommand } from './commands/studio';
import {
  runStyleNewCommand,
  runStylesListCommand,
} from './commands/styles';
import { runVoicesCommand } from './commands/voices';
import type { ProductionTrack } from './commands/workspace-paths';
import { runCinemaCommand } from './cinema';

interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const BOOLEAN_FLAGS = new Set([
  'mock',
  'force',
  'loop',
  'no-master',
  'setup',
  'help',
  'wait',
  'json',
  'human',
  'no-browser',
  'replace',
  'allow-fast-cuts',
  'gl-angle',
  'mine',
  'dry-run',
  'skip-audio',
  'use-stab',
  'transparent',
  'ai',
  'batch',
  'svg',
  'no-preserve-bg',
]);

const NEGATIVE_NUMBER_TOKEN_RE = /^-?\d+(\.\d+)?$/;

function parseCliArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') continue;

    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const val = token.slice(eqIdx + 1);
        flags[key] =
          val === 'true' ? true : val === 'false' ? false : val;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (
          !BOOLEAN_FLAGS.has(key) &&
          next !== undefined &&
          next.length > 0 &&
          (!next.startsWith('-') || NEGATIVE_NUMBER_TOKEN_RE.test(next))
        ) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === '-h') {
      flags.help = true;
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

function getStringFlag(
  flags: Record<string, string | boolean>,
  key: string
): string | undefined {
  const val = flags[key];
  return typeof val === 'string' && val.trim().length > 0
    ? val.trim()
    : undefined;
}

function parseSpaceFlag(
  flags: Record<string, string | boolean>
): DimensionalSpace | undefined {
  const raw = flags.space;
  if (raw === undefined || raw === false) {
    return undefined;
  }
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  const parsed = DimensionalSpaceSchema.safeParse(normalized);
  if (!parsed.success) {
    throw new Error(
      `Invalid --space value "${String(raw)}". Expected one of: 2d, 2.5d, 3d (e.g. --space=3d).`
    );
  }
  return parsed.data;
}

function loadEnvFiles(cwd?: string): void {
  const baseDir = path.resolve(cwd || process.cwd());
  dotenv.config({ path: path.join(baseDir, '.env.local') });
  dotenv.config({ path: path.join(baseDir, '.env') });
}

function parseTrackFlag(
  flags: Record<string, string | boolean>
): ProductionTrack | undefined {
  const raw = getStringFlag(flags, 'track')?.toLowerCase();
  if (raw === undefined) return undefined;
  if (raw !== 'motion' && raw !== 'cinema') {
    throw new Error(
      `Invalid --track value "${raw}". Expected "motion" or "cinema".`
    );
  }
  return raw;
}

function printHelp(): void {
  console.log(`
make.pictures — Two-Track Video Production CLI for Remotion (@make-pictures/cli)

Two Clear Production Tracks:
  Track 1 — Motion  Code-generated 2D/2.5D/3D + ElevenLabs (requires ELEVENLABS_API_KEY only)
  Track 2 — Cinema  Gemini Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs (+ optional 60 FPS Remotion overlays & 2K normal-map relighting; requires ELEVENLABS_API_KEY + GEMINI_API_KEY)

Usage:
  make-pictures <command> [options]

Global Workspace Options (optional make-pictures.json overrides defaults):
  --cwd=<path>      Project root directory (defaults to current directory)
  --dir=<subdir>    Remotion subdirectory inside an existing app (e.g. --dir=videos)
  --entry=<path>    Explicit Remotion registerRoot entry file (default: src/index.ts)

Setup & Preview (Both Tracks):
  onboard [init|connect|wait|check|status] [--track=motion|cinema] [--lang=pl|en] [--mode=standalone|saas] [--target=<dir>] [--dir=<subdir>] [--json|--human] [--no-browser]
      Guided onboarding: choose Motion or Cinema, sync AI skills, and connect API keys safely
  doctor [--setup] [--dir=<subdir>]
      Verify Node.js, FFmpeg, Track 1 (Motion) & Track 2 (Cinema) readiness, and Remotion
  init [--track=motion|cinema] [--dir=videos] [--space=2d|2.5d|3d] [--kit=vector-scene-2d] [--style=minimal-product] [--lang=en|pl] [--force]
      Add @make-pictures/remotion & tandem AI skills to an existing repo without touching src/Root.tsx
  studio [--port=3000] [--host=127.0.0.1] [--entry=<path>] [--dir=<subdir>]
      Launch native Remotion Studio (\`remotion studio <entryPoint>\`)

Track 1 — Motion (Code 2D/2.5D/3D + ElevenLabs):
  new <slug> [--space=2d|2.5d|3d] [--kit=...] [--style=minimal-product] [--voice=<voiceId>] [--lang=en|pl] [--dir=<subdir>]
      Scaffold src/videos/<slug>/ (audio.json, <CompId>.tsx, index.ts) and register <Composition> in src/Root.tsx
  styles [--space=2d|2.5d|3d] [--json] [--dir=<subdir>]
      List all 10 built-in Art Direction styles and custom styles/*.style.json
  style new <slug> [--from=minimal-product] [--force] [--dir=<subdir>]
      Create a reusable custom Art Direction preset in styles/<slug>.style.json
  cutout <source.pdf|photo.png> --out=<file.png> [--ai [--subject="..."] [--size=2K] [--mock]] [--dir=<subdir>]
      Extract lossless PDF /SMask or Exterior Border Flood-Fill cutout + dark checkerboard QA PNG (--ai uses Gemini)
  assets clean-scan <input> --out=<file.png> [--dir=<subdir>]
      Remove dark scanner borders from archival scans offline
  assets sheet <dir> [--out=<dir>/_qa-assets-contact-sheet.png] [--dir=<subdir>]
      Build dark-checkerboard QA contact-sheet PNG for visual inspection

Audio (ElevenLabs — Used by Both Tracks):
  audio [slug] [--manifest=<path>] [--mock] [--force] [--dir=<subdir>]
      Generate ElevenLabs eleven_v4 TTS / Text-to-Dialogue / Music / SFX + generated/audio-manifest.ts
  voices [--lang=pl|en|all] [--gender=female|male] [--query="..."] [--audition="..." --voice=<voiceId>]
      Discover language-native ElevenLabs voices or audition 1 short sentence
  music [prompt] [--production=<slug>] [--mood=ambient-tech] [--duration=16] [--mock] [--dir=<subdir>]
      Generate or refresh background score track
  sfx [prompt] [--production=<slug>] [--id=whoosh] [--preset=whoosh] [--mock] [--dir=<subdir>]
      Generate or refresh Foley / SFX asset

Track 2 — Cinema (Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs):
  cinema <init|cast|set|keyframes|render|lipsync|audio|export-remotion> <slug> [options]
      Declarative AI Cinema pipeline: Cast & 360° Set Bibles, 2K–8K Nano Banana 3 keyframes, Omni 1.2 video, Stabilizer v4, two-point lip-sync & mouth audit, -14 LUFS audio, and Remotion export
  image "<prompt>" --out=<file.png|file.svg> [--style=<styleId>] [--aspect=16:9|9:16|...] [--size=1K|2K|4K|8K] [--transparent|--svg] [--refs=a.png,b.png] [--mock]
      Generate style-anchored illustration, native RGBA cutout, or layered SVG via Gemini Nano Banana 3
  assets decompose <input> --out-dir=<dir> [--layers=4] [--size=2K] [--mock]
      Split an image into Layer 0 inpainted background + RGBA foreground layers via Nano Banana 3
  assets maps <input> --out-dir=<dir> [--types=depth,normals,instances] [--size=2K] [--mock]
      Generate pixel-aligned 2K depth, 3D surface normals, and instance maps for 60 FPS relighting

QA, Render & Elements (Both Tracks):
  qa <CompositionId> [--grid=auto|4x3] [--audio=<path>] [--out=out/qa-<id>.png] [--allow-fast-cuts] [--gl-angle]
      Run native Remotion selectComposition + Hard Director QA Gate + Contact-Sheet PNG
  render <CompositionId> [outPath] [--no-master] [--props=<jsonOrFile>] [--gl-angle]
      Render 60 FPS MP4 (auto --gl=angle for 3D) + master loudness to -14 LUFS
  elements build [--out=dist/elements] [--base-url=https://make.pictures/elements]
      Build Remotion Elements payloads (@remotion/studio-protocol) for all 7 flagship components
`);
}

function parseFiniteFlag(
  flags: Record<string, string | boolean>,
  name: string,
  opts?: { min?: number; max?: number }
): number | undefined {
  const rawFlag = flags[name];
  if (rawFlag === undefined) return undefined;
  if (rawFlag === true) {
    throw new Error(`Missing value for --${name}`);
  }
  if (rawFlag === false) {
    throw new Error(`Invalid --${name} value: "false"`);
  }
  const raw = rawFlag.trim();
  if (raw === '') {
    throw new Error(`Missing value for --${name}`);
  }
  const num = Number(raw);
  if (
    !Number.isFinite(num) ||
    (opts?.min !== undefined && num < opts.min) ||
    (opts?.max !== undefined && num > opts.max)
  ) {
    throw new Error(`Invalid --${name} value: "${raw}"`);
  }
  return num;
}

export async function runCli(argv = process.argv.slice(2)): Promise<void> {
  const { positionals, flags } = parseCliArgs(argv);
  const command = positionals[0];

  const cwd = getStringFlag(flags, 'cwd');
  const dir = getStringFlag(flags, 'dir');
  const entry = getStringFlag(flags, 'entry');

  if (command !== 'onboard') {
    loadEnvFiles(cwd);
  }

  if (!command || (flags.help && command !== 'cinema') || command === 'help') {
    printHelp();
    return;
  }

  switch (command) {
    case 'studio': {
      const port = parseFiniteFlag(flags, 'port', { min: 1, max: 65535 });
      await runStudioCommand({
        cwd,
        dir,
        entryPoint: entry,
        port,
        host: getStringFlag(flags, 'host'),
      });
      return;
    }

    case 'init': {
      const space = parseSpaceFlag(flags);
      const spaceDefaults = space
        ? defaultKitAndStyleForSpace(space)
        : undefined;
      const kit =
        (getStringFlag(flags, 'kit') as ScaffoldKitId | undefined) ??
        spaceDefaults?.kit;
      const style = getStringFlag(flags, 'style') ?? spaceDefaults?.styleId;
      const voice = getStringFlag(flags, 'voice');
      const langRaw = getStringFlag(flags, 'lang')?.toLowerCase();
      if (langRaw !== undefined && langRaw !== 'pl' && langRaw !== 'en') {
        throw new Error(
          `Invalid --lang value "${langRaw}". Expected "pl" or "en".`
        );
      }
      const lang = langRaw === 'pl' ? 'pl' : langRaw === 'en' ? 'en' : undefined;
      const track = parseTrackFlag(flags);
      await runInitCommand({
        cwd,
        dir,
        space,
        kit,
        style,
        voice,
        lang,
        track,
        force: Boolean(flags.force),
      });
      return;
    }

    case 'onboard': {
      const step = positionals[1] || getStringFlag(flags, 'step');
      const formatFlag = getStringFlag(flags, 'format')?.toLowerCase();
      const langFlag = getStringFlag(flags, 'lang')?.toLowerCase();
      if (langFlag !== undefined && langFlag !== 'pl' && langFlag !== 'en') {
        throw new Error(
          `Invalid --lang value "${langFlag}". Expected "pl" or "en".`
        );
      }
      const modeFlag = getStringFlag(flags, 'mode')?.toLowerCase();
      if (
        modeFlag !== undefined &&
        modeFlag !== 'saas' &&
        modeFlag !== 'standalone'
      ) {
        throw new Error(
          `Invalid --mode value "${modeFlag}". Expected "saas" or "standalone".`
        );
      }
      const track = parseTrackFlag(flags);
      const targetFlag = getStringFlag(flags, 'target');
      const extraArgs: string[] = [];
      if (flags.wait) extraArgs.push('--wait');
      if (flags['no-browser']) extraArgs.push('--no-browser');
      if (flags.replace) extraArgs.push('--replace');
      await runOnboardCommand({
        cwd,
        dir,
        step,
        lang: langFlag === 'pl' ? 'pl' : langFlag === 'en' ? 'en' : undefined,
        track,
        mode:
          modeFlag === 'saas'
            ? 'saas'
            : modeFlag === 'standalone'
              ? 'standalone'
              : undefined,
        target: targetFlag,
        extraArgs,
        json: Boolean(flags.json) || formatFlag === 'json',
        human:
          Boolean(flags.human) ||
          formatFlag === 'human' ||
          formatFlag === 'table',
      });
      return;
    }

    case 'doctor': {
      await runDoctorCommand({
        cwd,
        dir,
        setup: Boolean(flags.setup),
      });
      return;
    }

    case 'voices': {
      const limit = parseFiniteFlag(flags, 'limit', { min: 1 });
      await runVoicesCommand({
        cwd,
        dir,
        lang: getStringFlag(flags, 'lang'),
        gender: getStringFlag(flags, 'gender'),
        query: getStringFlag(flags, 'query') ?? getStringFlag(flags, 'q'),
        mine: Boolean(flags.mine),
        limit: limit !== undefined ? Math.round(limit) : undefined,
        json: Boolean(flags.json),
        audition: getStringFlag(flags, 'audition'),
        voice: getStringFlag(flags, 'voice'),
        model: getStringFlag(flags, 'model'),
        out: getStringFlag(flags, 'out'),
      });
      return;
    }

    case 'styles': {
      await runStylesListCommand({
        cwd,
        dir,
        json: Boolean(flags.json),
        space: parseSpaceFlag(flags),
      });
      return;
    }

    case 'style': {
      const subcommand = positionals[1]?.toLowerCase();
      if (!subcommand || subcommand === 'list') {
        await runStylesListCommand({
          cwd,
          dir,
          json: Boolean(flags.json),
          space: parseSpaceFlag(flags),
        });
        return;
      }
      if (subcommand === 'new') {
        const slug = positionals[2] || getStringFlag(flags, 'slug');
        if (!slug) {
          throw new Error(
            'Missing <slug>. Usage: make-pictures style new <slug> [--from=minimal-product]'
          );
        }
        await runStyleNewCommand({
          cwd,
          dir,
          slug,
          from: getStringFlag(flags, 'from'),
          force: Boolean(flags.force),
        });
        return;
      }
      throw new Error(
        `Unknown style subcommand "${positionals[1]}". Usage: make-pictures style new <slug> [--from=minimal-product]`
      );
    }

    case 'new': {
      const slug = positionals[1] || getStringFlag(flags, 'slug');
      if (!slug) {
        throw new Error(
          'Missing <slug>. Usage: make-pictures new <slug> [--space=2d|2.5d|3d] [--kit=vector-scene-2d] [--style=minimal-product] [--lang=pl|en]'
        );
      }
      const space = parseSpaceFlag(flags);
      const kit = getStringFlag(flags, 'kit') as ScaffoldKitId | undefined;
      const style = getStringFlag(flags, 'style');
      const voice = getStringFlag(flags, 'voice');
      const langRaw = getStringFlag(flags, 'lang')?.toLowerCase();
      if (langRaw !== undefined && langRaw !== 'pl' && langRaw !== 'en') {
        throw new Error(
          `Invalid --lang value "${langRaw}". Expected "pl" or "en".`
        );
      }
      const lang = langRaw === 'pl' ? 'pl' : langRaw === 'en' ? 'en' : undefined;
      await runNewProductionCommand({
        cwd,
        dir,
        slug,
        space,
        kit,
        style,
        voice,
        lang,
        force: Boolean(flags.force),
      });
      return;
    }

    case 'audio':
    case 'voiceover': {
      await runAudioCommand({
        cwd,
        dir,
        productionSlug:
          getStringFlag(flags, 'production') || positionals[1] || undefined,
        manifestPath: getStringFlag(flags, 'manifest'),
        mock: Boolean(flags.mock),
        force: Boolean(flags.force),
      });
      return;
    }

    case 'music': {
      const durationSeconds = parseFiniteFlag(flags, 'duration', { min: 1 });
      await runMusicShortcutCommand({
        cwd,
        dir,
        productionSlug: getStringFlag(flags, 'production'),
        id: getStringFlag(flags, 'id'),
        prompt: getStringFlag(flags, 'prompt') || positionals[1],
        moodPreset: getStringFlag(flags, 'mood') as MusicMoodPreset | undefined,
        mode: getStringFlag(flags, 'mode') as MusicScoreSpec['mode'] | undefined,
        durationSeconds,
        mock: Boolean(flags.mock),
        force: Boolean(flags.force),
      });
      return;
    }

    case 'sfx': {
      const durationSeconds = parseFiniteFlag(flags, 'duration', { min: 0.05 });
      await runSfxShortcutCommand({
        cwd,
        dir,
        productionSlug: getStringFlag(flags, 'production'),
        id: getStringFlag(flags, 'id'),
        prompt: getStringFlag(flags, 'prompt') || positionals[1],
        fallbackPreset: getStringFlag(flags, 'preset') as
          | SfxFallbackPreset
          | undefined,
        durationSeconds,
        loop: Boolean(flags.loop),
        mock: Boolean(flags.mock),
        force: Boolean(flags.force),
      });
      return;
    }

    case 'qa': {
      const compositionId =
        positionals[1] || getStringFlag(flags, 'composition');
      if (!compositionId) {
        throw new Error(
          'Missing <CompositionId>. Usage: make-pictures qa <CompositionId> [--grid=auto|4x3] [--audio=<path>] [--out=out/qa-id.png]'
        );
      }
      const durationOverride = parseFiniteFlag(flags, 'duration', { min: 1 });
      await runQaContactSheetCommand({
        cwd,
        dir,
        entryPoint: entry,
        compositionId,
        grid: getStringFlag(flags, 'grid'),
        outPath: getStringFlag(flags, 'out'),
        audioManifestPath: getStringFlag(flags, 'audio'),
        durationOverride,
        glAngle:
          flags['gl-angle'] === true || flags.gl === 'angle' ? true : undefined,
        allowFastCuts: Boolean(flags['allow-fast-cuts']),
      });
      return;
    }

    case 'render': {
      const compositionId =
        positionals[1] || getStringFlag(flags, 'composition');
      if (!compositionId) {
        throw new Error(
          'Missing <CompositionId>. Usage: make-pictures render <CompositionId> [outPath] [--no-master] [--gl-angle]'
        );
      }
      const outPath = positionals[2] || getStringFlag(flags, 'out');
      const timeoutMs = parseFiniteFlag(flags, 'timeout', { min: 1000 });
      const fpsOverride = parseFiniteFlag(flags, 'fps', { min: 1, max: 240 });
      await runRenderCommand({
        cwd,
        dir,
        entryPoint: entry,
        compositionId,
        outPath,
        fps: fpsOverride ? Math.round(fpsOverride) : undefined,
        noMaster: Boolean(flags['no-master']),
        propsArg: getStringFlag(flags, 'props'),
        glAngle:
          flags['gl-angle'] === true || flags.gl === 'angle' ? true : undefined,
        concurrency: getStringFlag(flags, 'concurrency'),
        timeoutMs,
      });
      return;
    }

    case 'elements': {
      const subcommand = positionals[1]?.toLowerCase();
      if (subcommand !== 'build') {
        throw new Error(
          `Unknown elements subcommand "${positionals[1] ?? ''}". Usage: make-pictures elements build [--out=dist/elements] [--base-url=https://make.pictures/elements]`
        );
      }
      const baseDir = path.resolve(cwd || process.cwd());
      const rawOut = getStringFlag(flags, 'out') || 'dist/elements';
      const outDir = path.isAbsolute(rawOut)
        ? rawOut
        : path.resolve(baseDir, rawOut);
      const slugsRaw = getStringFlag(flags, 'slugs');
      const slugs = slugsRaw
        ? slugsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      const result = await runElementsBuildCommand({
        outDir,
        baseUrl: getStringFlag(flags, 'base-url'),
        siteName: getStringFlag(flags, 'site-name'),
        slugs,
      });
      console.log(
        `✅ Built ${result.count} Remotion Elements → ${path.relative(baseDir, result.outDir) || result.outDir} (index: ${path.basename(result.indexFile)})`
      );
      return;
    }

    case 'image': {
      const prompt = positionals[1] || getStringFlag(flags, 'prompt');
      const outPath = getStringFlag(flags, 'out') || positionals[2];
      if (!prompt || !outPath) {
        throw new Error(
          'Usage: make-pictures image "<prompt>" --out=<path.png> [--style=<styleId>] [--aspect=1:1|16:9|9:16|...] [--size=1K|2K|4K|8K] [--transparent] [--refs=a.png,b.png] [--thinking=minimal|medium|high] [--model=gemini-nano-banana-3] [--mock]'
        );
      }
      const refsRaw = getStringFlag(flags, 'refs');
      const refs = refsRaw
        ? refsRaw
            .split(',')
            .map((r) => r.trim())
            .filter(Boolean)
        : undefined;
      await runGenerateImageCommand({
        cwd,
        dir,
        prompt,
        style: getStringFlag(flags, 'style'),
        outPath,
        aspectRatio:
          getStringFlag(flags, 'aspect') ?? getStringFlag(flags, 'aspect-ratio'),
        imageSize:
          getStringFlag(flags, 'size') ?? getStringFlag(flags, 'image-size'),
        transparent: Boolean(flags.transparent),
        svg: Boolean(flags.svg),
        previewOutPath: getStringFlag(flags, 'preview-out'),
        refs,
        thinkingLevel:
          getStringFlag(flags, 'thinking') ??
          getStringFlag(flags, 'thinking-level'),
        model: getStringFlag(flags, 'model'),
        mock: Boolean(flags.mock),
      });
      return;
    }

    case 'cutout': {
      const inputPath = positionals[1] || getStringFlag(flags, 'in');
      const outPath = getStringFlag(flags, 'out') || positionals[2];
      if (!inputPath || !outPath) {
        throw new Error(
          'Usage: make-pictures cutout <input.pdf|photo.png> --out=<path.png> [--ai [--subject="..."] [--size=2K] [--mock]] [--page=1] [--tolerance=18]'
        );
      }
      await runCutoutCommand({
        cwd,
        dir,
        inputPath,
        outPath,
        qaOutPath: getStringFlag(flags, 'qa-out'),
        page: parseFiniteFlag(flags, 'page', { min: 1 }),
        tolerance: parseFiniteFlag(flags, 'tolerance', { min: 0 }),
        softRamp: parseFiniteFlag(flags, 'soft-ramp', { min: 0 }),
        ai: Boolean(flags.ai),
        subject: getStringFlag(flags, 'subject'),
        imageSize:
          getStringFlag(flags, 'size') ?? getStringFlag(flags, 'image-size'),
        model: getStringFlag(flags, 'model'),
        mock: Boolean(flags.mock),
      });
      return;
    }

    case 'assets': {
      const subcommand = positionals[1]?.toLowerCase();
      if (subcommand === 'clean-scan') {
        const inputPath = positionals[2] || getStringFlag(flags, 'in');
        const outPath = getStringFlag(flags, 'out') || positionals[3];
        if (!inputPath || !outPath) {
          throw new Error(
            'Usage: make-pictures assets clean-scan <input> --out=<file.png> [--bleed-pct=2.0] [--corner-radius-pct=8.0] [--dark-threshold=75] [--fill-color=#RRGGBB]'
          );
        }
        runAssetsCleanScanCommand({
          cwd,
          dir,
          inputPath,
          outPath,
          bleedPct: parseFiniteFlag(flags, 'bleed-pct', { min: 0 }),
          cornerRadiusPct: parseFiniteFlag(flags, 'corner-radius-pct', {
            min: 0,
          }),
          darkThreshold: parseFiniteFlag(flags, 'dark-threshold', { min: 0 }),
          fillColor: getStringFlag(flags, 'fill-color'),
        });
        return;
      }
      if (subcommand === 'sheet') {
        const dirPath = positionals[2] || getStringFlag(flags, 'in');
        if (!dirPath) {
          throw new Error(
            'Usage: make-pictures assets sheet <dir> [--out=<dir>/_qa-assets-contact-sheet.png] [--cols=4] [--tile-width=420] [--tile-height=300]'
          );
        }
        runAssetsSheetCommand({
          cwd,
          dir,
          dirPath,
          outPath: getStringFlag(flags, 'out'),
          cols: parseFiniteFlag(flags, 'cols', { min: 1 }),
          tileWidth: parseFiniteFlag(flags, 'tile-width', {
            min: 64,
            max: 2048,
          }),
          tileHeight: parseFiniteFlag(flags, 'tile-height', {
            min: 64,
            max: 2048,
          }),
        });
        return;
      }
      if (subcommand === 'decompose') {
        const inputPath = positionals[2] || getStringFlag(flags, 'in');
        const outDir =
          getStringFlag(flags, 'out-dir') ||
          getStringFlag(flags, 'out') ||
          positionals[3];
        if (!inputPath || !outDir) {
          throw new Error(
            'Usage: make-pictures assets decompose <input> --out-dir=<dir> [--layers=4] [--prompt="..."] [--size=2K] [--no-preserve-bg] [--mock]'
          );
        }
        await runAssetsDecomposeCommand({
          cwd,
          dir,
          inputPath,
          outDir,
          layers: parseFiniteFlag(flags, 'layers', { min: 3, max: 6 }),
          prompt: getStringFlag(flags, 'prompt'),
          imageSize:
            getStringFlag(flags, 'size') ?? getStringFlag(flags, 'image-size'),
          model: getStringFlag(flags, 'model'),
          preserveOriginalBgOutsideFg: !Boolean(flags['no-preserve-bg']),
          mock: Boolean(flags.mock),
        });
        return;
      }
      if (subcommand === 'maps') {
        const inputPath = positionals[2] || getStringFlag(flags, 'in');
        const outDir =
          getStringFlag(flags, 'out-dir') ||
          getStringFlag(flags, 'out') ||
          positionals[3];
        if (!inputPath || !outDir) {
          throw new Error(
            'Usage: make-pictures assets maps <input> --out-dir=<dir> [--types=depth,normals,instances] [--size=2K] [--mock]'
          );
        }
        const typesRaw = getStringFlag(flags, 'types');
        const types = typesRaw
          ? typesRaw
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)
          : undefined;
        await runAssetsMapsCommand({
          cwd,
          dir,
          inputPath,
          outDir,
          types,
          imageSize:
            getStringFlag(flags, 'size') ?? getStringFlag(flags, 'image-size'),
          model: getStringFlag(flags, 'model'),
          mock: Boolean(flags.mock),
        });
        return;
      }
      throw new Error(
        `Unknown assets subcommand "${positionals[1] ?? ''}". Usage: make-pictures assets <clean-scan|sheet|decompose|maps> ...`
      );
    }

    case 'cinema': {
      await runCinemaCommand(positionals[1], positionals.slice(2), flags);
      return;
    }

    default:
      throw new Error(
        `Unknown command "${command}". Run \`make-pictures --help\` to see available commands.`
      );
  }
}

export * from './audio/audit-audio-tags';
export * from './audio/generate-music';
export * from './audio/generate-sfx';
export * from './audio/master-loudness';
export * from './audio/phonetics-lint';
export * from './commands/assets';
export * from './commands/audio';
export * from './commands/cutout';
export * from './commands/doctor';
export * from './commands/elements';
export * from './commands/generate-image';
export * from './commands/init';
export * from './commands/new-production';
export * from './commands/onboard';
export * from './commands/qa-contact-sheet';
export * from './commands/render';
export * from './commands/studio';
export * from './commands/styles';
export * from './commands/voices';
export * from './commands/workspace-paths';
export * from './director/audit-direction';
export * from './cinema';

function resolveSelfFilename(): string | null {
  if (typeof __filename === 'string') {
    return __filename;
  }
  if (typeof import.meta !== 'undefined' && import.meta.url) {
    return fileURLToPath(import.meta.url);
  }
  return null;
}

function safeRealpath(targetPath: string): string {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

const selfFile = resolveSelfFilename();
const selfBasename = selfFile ? path.basename(selfFile) : '';
const isBundledBinWrapper =
  selfBasename === 'bin.mjs' ||
  selfBasename === 'bin.cjs' ||
  selfBasename === 'bin.ts' ||
  selfBasename === 'bin.js';
const isDirectEntry =
  !isBundledBinWrapper &&
  Boolean(process.argv[1]) &&
  Boolean(selfFile) &&
  safeRealpath(process.argv[1]) === safeRealpath(selfFile!);

if (isDirectEntry) {
  runCli().catch((err) => {
    console.error(
      '❌ make-pictures error:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
