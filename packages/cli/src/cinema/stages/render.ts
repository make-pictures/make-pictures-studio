import fs from 'node:fs';
import path from 'node:path';
import {
  isCacheHit,
  runPool,
  sha256File,
  sha256Object,
  writeCacheEntry,
} from '../cache';
import { generateVideoOmni } from '../gemini-client';
import { MAX_OMNI_IMAGES, type CinemaShot, type SetBible } from '../schemas';
import { stabilizeShot, type StabilizeMode } from '../stabilizer';
import { runCinemaAudioStage } from './audio';
import { writeReviewHtml } from './review-html';
import {
  hashRefFiles,
  loadCinemaProject,
  loadCinemaScene,
  loadSetBible,
  parseOnlyFilter,
  resolveAssetRefPath,
  resolveCinemaPaths,
  summarizeStagePlan,
  type StagePlanItem,
  type StagePlanResult,
} from './shared';

export interface CinemaRenderOptions {
  slug: string;
  scene?: string;
  cwd?: string;
  dir?: string;
  only?: string | string[];
  dryRun?: boolean;
  mock?: boolean;
  force?: boolean;
  concurrency?: number;
  skipAudio?: boolean;
  stabilizeModeOverride?: StabilizeMode;
  apiKey?: string;
}

interface RenderJob {
  shot: CinemaShot;
  startPng: string;
  endPng?: string;
  extraImgs: string[];
  rawMp4: string;
  stabMp4: string;
}

/**
 * Runs the Cinema `render` stage: validates keyframes & Omni image cap (<= 6),
 * generates raw video clips via Gemini Omni (with SHA-256 cache), stabilizes each shot
 * via `stabilizeShot` (with SHA-256 cache v3), and runs the `audio` stage unless `skipAudio: true`.
 */
export async function runCinemaRenderStage(
  opts: CinemaRenderOptions
): Promise<StagePlanResult> {
  const paths = resolveCinemaPaths({
    slug: opts.slug,
    cwd: opts.cwd,
    dir: opts.dir,
  });
  const project = loadCinemaProject(paths.productionDir);
  const { data: scene } = loadCinemaScene(
    paths.productionDir,
    opts.scene,
    paths.workspace.rootDir
  );

  let setBible: SetBible | undefined;
  try {
    setBible = loadSetBible(
      paths.productionDir,
      scene.locationSet,
      paths.workspace.rootDir
    ).data;
  } catch {
    setBible = undefined;
  }

  const dryRun = Boolean(opts.dryRun);
  const mock = Boolean(opts.mock);
  const force = Boolean(opts.force);
  const concurrency = Math.max(1, opts.concurrency ?? 3);
  const onlySet = parseOnlyFilter(opts.only);

  const aspectRatio = scene.aspectRatio ?? project.aspectRatio;
  const sceneOutDir = path.join(paths.scenesOutDir, scene.sceneId);
  const keyframesDir = path.join(sceneOutDir, 'keyframes');
  const shotsDir = path.join(sceneOutDir, 'shots');
  const refBaseDirs = [
    paths.productionDir,
    paths.outDir,
    paths.workspace.studioDir,
    paths.workspace.rootDir,
  ];

  const selectedShots = scene.shots.filter(
    (shot) => !onlySet || onlySet.has(shot.shotId)
  );

  const jobs: RenderJob[] = selectedShots.map((shot) => {
    const startPng = path.join(keyframesDir, `${shot.shotId}_start.png`);
    const endPng =
      shot.mode === 'first_last'
        ? path.join(keyframesDir, `${shot.shotId}_end.png`)
        : undefined;
    const extraImgs = (shot.omniRefs ?? []).map((ref) =>
      resolveAssetRefPath(ref, refBaseDirs)
    );
    const imgCount = 1 + (endPng ? 1 : 0) + extraImgs.length;
    if (imgCount > MAX_OMNI_IMAGES) {
      throw new Error(
        `Shot "${shot.shotId}" exceeds max ${MAX_OMNI_IMAGES} Omni images (${imgCount}).`
      );
    }

    if (!dryRun) {
      if (!fs.existsSync(startPng)) {
        throw new Error(
          `Missing start keyframe for shot "${shot.shotId}": ${startPng} (run keyframes stage first).`
        );
      }
      if (endPng && !fs.existsSync(endPng)) {
        throw new Error(
          `Missing end keyframe for shot "${shot.shotId}": ${endPng} (run keyframes stage first).`
        );
      }
      for (const extraImg of extraImgs) {
        if (!fs.existsSync(extraImg)) {
          throw new Error(
            `Missing Omni reference image for shot "${shot.shotId}": ${extraImg}`
          );
        }
      }
    }

    return {
      shot,
      startPng,
      endPng,
      extraImgs,
      rawMp4: path.join(shotsDir, `${shot.shotId}_raw.mp4`),
      stabMp4: path.join(shotsDir, `${shot.shotId}_stab.mp4`),
    };
  });

  const jobItemPairs = await runPool(jobs, concurrency, async (job) => {
    const { shot, startPng, endPng, extraImgs, rawMp4, stabMp4 } = job;
    const startSha = fs.existsSync(startPng) ? sha256File(startPng) : 'missing';
    const endSha = endPng
      ? fs.existsSync(endPng)
        ? sha256File(endPng)
        : 'missing'
      : null;

    const omniKey = sha256Object({
      stage: 'omni',
      sceneId: scene.sceneId,
      shotId: shot.shotId,
      model: project.videoModel,
      resolution: project.videoResolution,
      aspectRatio,
      mode: shot.mode,
      durationSec: shot.durationSec,
      prompt: shot.motionPrompt,
      startSha,
      endSha,
      extraRefs: hashRefFiles(extraImgs),
      mock,
    });

    const omniCached = !force && isCacheHit(rawMp4, omniKey);
    if (!omniCached && !dryRun) {
      await generateVideoOmni({
        apiKey: opts.apiKey,
        prompt: shot.motionPrompt,
        firstFrame: startPng,
        lastFrame: endPng,
        extraRefs: extraImgs,
        outPath: rawMp4,
        aspectRatio,
        durationSec: shot.durationSec,
        resolution: project.videoResolution,
        model: project.videoModel,
        mock,
      });
      writeCacheEntry(rawMp4, omniKey, {
        stage: 'omni',
        sceneId: scene.sceneId,
        shotId: shot.shotId,
      });
    }

    const rawItem: StagePlanItem = {
      id: `${shot.shotId}_raw`,
      label: `Omni render: ${shot.shotId}`,
      outPath: rawMp4,
      action: omniCached ? 'cached' : 'generate',
      refs: [startPng, ...(endPng ? [endPng] : []), ...extraImgs],
      promptPreview: shot.motionPrompt.slice(0, 120),
    };

    const stabEnabled = shot.stabilize?.enabled ?? true;
    const stabMode: StabilizeMode =
      opts.stabilizeModeOverride ?? shot.stabilize?.mode ?? 'auto';
    const stabDeboil = stabEnabled
      ? (shot.stabilize?.deboil ?? 'mild')
      : 'off';

    const rawSha =
      fs.existsSync(rawMp4) && (!dryRun || omniCached)
        ? sha256File(rawMp4)
        : 'pending';

    const stabKey = sha256Object({
      stage: 'stab',
      v: 3,
      rawSha,
      enabled: stabEnabled,
      mode: stabMode,
      deboil: stabDeboil,
    });

    const stabCached =
      !force && rawSha !== 'pending' && isCacheHit(stabMp4, stabKey);
    if (!stabCached && !dryRun) {
      stabilizeShot({
        inPath: rawMp4,
        outPath: stabMp4,
        enabled: stabEnabled,
        mode: stabMode,
        deboil: stabDeboil,
      });
      writeCacheEntry(stabMp4, stabKey, {
        stage: 'stab',
        v: 3,
        sceneId: scene.sceneId,
        shotId: shot.shotId,
        enabled: stabEnabled,
        mode: stabMode,
        deboil: stabDeboil,
      });
    }

    const stabItem: StagePlanItem = {
      id: `${shot.shotId}_stab`,
      label: `Stabilize: ${shot.shotId}`,
      outPath: stabMp4,
      action: stabCached ? 'cached' : 'generate',
    };

    return [rawItem, stabItem];
  });

  const items = jobItemPairs.flat();

  let reviewHtmlPath: string | undefined;
  if (!dryRun) {
    if (!opts.skipAudio) {
      const audioResult = await runCinemaAudioStage({
        slug: opts.slug,
        scene: opts.scene,
        cwd: opts.cwd,
        dir: opts.dir,
        only: opts.only,
        dryRun: false,
        mock,
      });
      reviewHtmlPath = audioResult.reviewHtmlPath;
    } else {
      reviewHtmlPath = writeReviewHtml({
        scene,
        setBible,
        project,
        sceneOutDir,
      });
    }
  }

  return summarizeStagePlan('render', paths.slug, sceneOutDir, items, {
    dryRun,
    mock,
    reviewHtmlPath,
  });
}
