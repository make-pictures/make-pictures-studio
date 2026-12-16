import {
  AspectRatioSchema,
  CinemaLangSchema,
  type AspectRatio,
  type CinemaLang,
} from './schemas';
import type { StabilizeMode } from './stabilizer';
import { runCinemaAudioStage } from './stages/audio';
import { runCinemaCastStage } from './stages/cast';
import { runCinemaExportRemotionStage } from './stages/export-remotion';
import { runCinemaInitStage } from './stages/init';
import { runCinemaKeyframesStage } from './stages/keyframes';
import { runCinemaLipSyncStage } from './stages/lipsync';
import { runCinemaRenderStage } from './stages/render';
import { runCinemaSetStage } from './stages/set';
import type { StagePlanResult } from './stages/shared';

function getStringFlag(
  flags: Record<string, string | boolean>,
  key: string
): string | undefined {
  const val = flags[key];
  return typeof val === 'string' && val.trim().length > 0
    ? val.trim()
    : undefined;
}

function parsePositiveIntFlag(
  flags: Record<string, string | boolean>,
  name: string
): number | undefined {
  const rawFlag = flags[name];
  if (rawFlag === undefined) return undefined;
  if (rawFlag === true || rawFlag === false) {
    throw new Error(`Invalid --${name} value.`);
  }
  const num = Number(rawFlag.trim());
  if (!Number.isFinite(num) || num < 1) {
    throw new Error(`Invalid --${name} value: "${rawFlag}". Expected >= 1.`);
  }
  return Math.round(num);
}

function parseAspectFlag(
  flags: Record<string, string | boolean>
): AspectRatio | undefined {
  const raw = getStringFlag(flags, 'aspect') ?? getStringFlag(flags, 'aspect-ratio');
  if (!raw) return undefined;
  const parsed = AspectRatioSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Invalid --aspect value "${raw}". Expected "16:9" or "9:16".`
    );
  }
  return parsed.data;
}

function parseLangFlag(
  flags: Record<string, string | boolean>
): CinemaLang | undefined {
  const raw = getStringFlag(flags, 'lang')?.toLowerCase();
  if (!raw) return undefined;
  const parsed = CinemaLangSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid --lang value "${raw}". Expected "pl" or "en".`);
  }
  return parsed.data;
}

function parseStabilizeModeFlag(
  flags: Record<string, string | boolean>
): StabilizeMode | undefined {
  const raw =
    getStringFlag(flags, 'stabilize') ??
    getStringFlag(flags, 'stabilize-mode');
  if (!raw) return undefined;
  if (raw !== 'auto' && raw !== 'opencv' && raw !== 'ffmpeg') {
    throw new Error(
      `Invalid --stabilize value "${raw}". Expected "auto", "opencv", or "ffmpeg".`
    );
  }
  return raw;
}

function requireSlug(
  positionals: string[],
  flags: Record<string, string | boolean>,
  usage: string
): string {
  const slug =
    positionals[0] ||
    getStringFlag(flags, 'slug') ||
    getStringFlag(flags, 'production');
  if (!slug) {
    throw new Error(`Missing <slug>. Usage: ${usage}`);
  }
  return slug;
}

function printCinemaHelp(): void {
  console.log(`
make-pictures cinema — AI Cinema Storyboard & Gemini Omni Production Pipeline

Usage:
  make-pictures cinema <subcommand> <slug> [options]

Subcommands:
  init <slug> [--title="..."] [--style=tactile-craft] [--aspect=16:9|9:16] [--lang=en|pl] [--force] [--dir=<subdir>]
      Scaffold src/videos/<slug>/{cinema.json,cast.json,sets/main.json,scenes/s01.json,audio.json}

  cast <slug> [--only=id1,id2] [--concurrency=4] [--batch] [--dry-run] [--mock] [--force] [--dir=<subdir>]
      Generate character Bible base sheets + views chained via previous_interaction_id (--batch uses Gemini Batch API -50% cost)

  set <slug> [--set=main] [--only=angle1] [--concurrency=4] [--batch] [--dry-run] [--mock] [--force] [--dir=<subdir>]
      Generate location master_wide (supports masterSize: "8K") + AI cameraAngles + deterministic optical crops (optional NB3 upscale)

  keyframes <slug> [--scene=s01] [--only=s01_01] [--concurrency=4] [--batch] [--dry-run] [--mock] [--force] [--dir=<subdir>]
      Generate start/end keyframes (<= 14 refs, skipSetTopology, startFromKeyframe, startMask/endMask hard-mask edits) and write review.html

  render <slug> [--scene=s01] [--only=s01_01] [--concurrency=3] [--stabilize=auto|opencv|ffmpeg] [--skip-audio] [--dry-run] [--mock] [--force] [--dir=<subdir>]
      Render Omni video shots (<= 6 images), stabilize (v4 with polygonal lock + occlusion protection), and run A2 audio mix + concat

  lipsync <slug> [--scene=s01] [--only=s01_01] [--points=8] [--dry-run] [--mock] [--dir=<subdir>]
      Measure Omni active speech spans (22% peak RMS), compute two-point startFrom + playbackRate alignment, scan silent words, and generate a visual mouth-audit contact sheet PNG

  audio <slug> [--scene=s01] [--only=s01_01] [--dry-run] [--mock] [--dir=<subdir>]
      Re-mix A2 voiceover/SFX/music (-14 LUFS), concat <sceneId>-master.mp4, verify DECODE_OK

  export-remotion <slug> [--scene=s01] [--use-stab] [--dry-run] [--dir=<subdir>]
      Copy shots + keyframes to public/cinema/<slug>/<sceneId>/ and write generated/cinema-manifest.ts
`);
}

function printStagePlanResult(result: StagePlanResult, asJson: boolean): void {
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const modeTag = result.dryRun
    ? ' [DRY-RUN]'
    : result.mock
      ? ' [MOCK]'
      : '';
  console.log(
    `✅ cinema ${result.stage} (${result.slug})${modeTag}: ${result.generated} generated, ${result.cached} cached, ${result.skipped} skipped → ${result.outDir}`
  );
  if (result.reviewHtmlPath) {
    console.log(`   Review board: ${result.reviewHtmlPath}`);
  }
}

/**
 * Dispatches `make-pictures cinema <subcommand> ...` commands.
 */
export async function runCinemaCommand(
  subcommand: string | undefined,
  positionals: string[],
  flags: Record<string, string | boolean>
): Promise<void> {
  const normalizedSub = subcommand?.trim().toLowerCase();
  if (!normalizedSub || normalizedSub === 'help' || flags.help) {
    printCinemaHelp();
    return;
  }

  const cwd = getStringFlag(flags, 'cwd');
  const dir = getStringFlag(flags, 'dir');
  const asJson = Boolean(flags.json);
  const dryRun = Boolean(flags['dry-run']);
  const mock = Boolean(flags.mock);
  const force = Boolean(flags.force);
  const batch = Boolean(flags.batch);
  const only = getStringFlag(flags, 'only');
  const concurrency = parsePositiveIntFlag(flags, 'concurrency');

  switch (normalizedSub) {
    case 'init': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema init <slug> [--style=tactile-craft] [--aspect=16:9|9:16] [--lang=en|pl]'
      );
      const res = await runCinemaInitStage({
        slug,
        title: getStringFlag(flags, 'title'),
        style: getStringFlag(flags, 'style'),
        aspectRatio: parseAspectFlag(flags),
        lang: parseLangFlag(flags),
        cwd,
        dir,
        force,
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(
          `✅ cinema init (${slug}): scaffolded ${res.files.length} files in ${res.productionDir}`
        );
      }
      return;
    }

    case 'cast': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema cast <slug> [--only=...] [--dry-run] [--mock] [--force]'
      );
      const res = await runCinemaCastStage({
        slug,
        cwd,
        dir,
        only,
        dryRun,
        mock,
        force,
        batch,
        concurrency,
      });
      printStagePlanResult(res, asJson);
      return;
    }

    case 'set': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema set <slug> [--set=main] [--only=...] [--dry-run] [--mock] [--force]'
      );
      const res = await runCinemaSetStage({
        slug,
        set: getStringFlag(flags, 'set') || positionals[1],
        cwd,
        dir,
        only,
        dryRun,
        mock,
        force,
        batch,
        concurrency,
      });
      printStagePlanResult(res, asJson);
      return;
    }

    case 'keyframes': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema keyframes <slug> [--scene=s01] [--only=...] [--dry-run] [--mock] [--force]'
      );
      const res = await runCinemaKeyframesStage({
        slug,
        scene: getStringFlag(flags, 'scene') || positionals[1],
        cwd,
        dir,
        only,
        dryRun,
        mock,
        force,
        batch,
        concurrency,
      });
      printStagePlanResult(res, asJson);
      return;
    }

    case 'render': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema render <slug> [--scene=s01] [--only=...] [--skip-audio] [--dry-run] [--mock] [--force]'
      );
      const res = await runCinemaRenderStage({
        slug,
        scene: getStringFlag(flags, 'scene') || positionals[1],
        cwd,
        dir,
        only,
        dryRun,
        mock,
        force,
        concurrency,
        skipAudio: Boolean(flags['skip-audio']),
        stabilizeModeOverride: parseStabilizeModeFlag(flags),
      });
      printStagePlanResult(res, asJson);
      return;
    }

    case 'lipsync': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema lipsync <slug> [--scene=s01] [--only=...] [--points=8] [--dry-run] [--mock]'
      );
      const res = await runCinemaLipSyncStage({
        slug,
        scene: getStringFlag(flags, 'scene') || positionals[1],
        cwd,
        dir,
        only,
        points: parsePositiveIntFlag(flags, 'points'),
        dryRun,
        mock,
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        const modeTag = res.dryRun ? ' [DRY-RUN]' : res.mock ? ' [MOCK]' : '';
        console.log(
          `✅ cinema lipsync (${slug}/${res.sceneId})${modeTag}: ${res.dialogueShots} dialogue shot(s), ${res.totalSilentWords} silent word(s) → ${res.auditJsonPath}`
        );
        if (res.contactSheetPath) {
          console.log(`   Visual mouth audit PNG: ${res.contactSheetPath}`);
        }
      }
      return;
    }

    case 'audio': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema audio <slug> [--scene=s01] [--only=...] [--dry-run] [--mock]'
      );
      const res = await runCinemaAudioStage({
        slug,
        scene: getStringFlag(flags, 'scene') || positionals[1],
        cwd,
        dir,
        only,
        dryRun,
        mock,
      });
      printStagePlanResult(res, asJson);
      return;
    }

    case 'export-remotion': {
      const slug = requireSlug(
        positionals,
        flags,
        'make-pictures cinema export-remotion <slug> [--scene=s01] [--use-stab] [--dry-run]'
      );
      const res = await runCinemaExportRemotionStage({
        slug,
        scene: getStringFlag(flags, 'scene') || positionals[1],
        cwd,
        dir,
        useStab: Boolean(flags['use-stab']),
        dryRun,
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(
          `✅ cinema export-remotion (${slug}): ${res.totalFrames} frames → ${res.manifestPath} (assets: ${res.publicSceneDir})`
        );
      }
      return;
    }

    default:
      throw new Error(
        `Unknown cinema subcommand "${subcommand}". Valid subcommands: init, cast, set, keyframes, render, lipsync, audio, export-remotion. Run \`make-pictures cinema --help\` for usage.`
      );
  }
}

export * from './schemas';
export * from './stages/audio';
export * from './stages/cast';
export * from './stages/export-remotion';
export * from './stages/init';
export * from './stages/keyframes';
export * from './stages/lipsync';
export * from './stages/render';
export * from './stages/review-html';
export * from './stages/set';
export * from './stages/shared';
