import fs from 'node:fs';
import path from 'node:path';
import {
  isCacheHit,
  readInteractionId,
  runPool,
  sha256File,
  sha256Object,
  writeCacheEntry,
} from '../cache';
import { generateKeyframeNB21 } from '../gemini-client';
import {
  buildStateInstructions,
  MAX_NB21_REFS,
  resolveStylePrompt,
  type CinemaShot,
  type SetBible,
} from '../schemas';
import { writeReviewHtml } from './review-html';
import {
  dedupePaths,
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

export interface CinemaKeyframesOptions {
  slug: string;
  scene?: string;
  cwd?: string;
  dir?: string;
  only?: string | string[];
  dryRun?: boolean;
  mock?: boolean;
  force?: boolean;
  concurrency?: number;
  apiKey?: string;
}

function buildKeyframePrompt(
  prompt: string,
  stateBlock: string,
  stylePrompt: string
): string {
  const parts = [prompt.trim()];
  if (stateBlock.trim()) {
    parts.push(`Location state:\n${stateBlock.trim()}`);
  }
  if (stylePrompt.trim()) {
    parts.push(`Style direction: ${stylePrompt.trim()}`);
  }
  return parts.join('\n\n');
}

function resolveShotStartRefs(params: {
  shot: CinemaShot;
  sceneCastIds: string[];
  sceneCastRefs: string[];
  castOutDir: string;
  setOutDir: string;
  refBaseDirs: string[];
  dryRun: boolean;
}): string[] {
  const {
    shot,
    sceneCastIds,
    sceneCastRefs,
    castOutDir,
    setOutDir,
    refBaseDirs,
    dryRun,
  } = params;

  const collected: string[] = [];

  for (const castId of sceneCastIds) {
    const castPng = path.join(castOutDir, `${castId}.png`);
    if (fs.existsSync(castPng) || dryRun) {
      collected.push(castPng);
    }
  }

  for (const ref of sceneCastRefs) {
    collected.push(resolveAssetRefPath(ref, refBaseDirs));
  }

  const anglePng = path.join(setOutDir, `angle_${shot.cameraAngle}.png`);
  if (fs.existsSync(anglePng) || dryRun) {
    collected.push(anglePng);
  }

  const masterWidePng = path.join(setOutDir, 'master_wide.png');
  if (fs.existsSync(masterWidePng) || dryRun) {
    collected.push(masterWidePng);
  }

  for (const ref of shot.extraRefs ?? []) {
    collected.push(resolveAssetRefPath(ref, refBaseDirs));
  }

  const deduped = dedupePaths(collected);
  if (deduped.length > MAX_NB21_REFS) {
    throw new Error(
      `Shot "${shot.shotId}" start keyframe exceeds max ${MAX_NB21_REFS} reference images (${deduped.length}).`
    );
  }
  return deduped;
}

export async function runCinemaKeyframesStage(
  opts: CinemaKeyframesOptions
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
  const { data: setBible } = loadSetBible(
    paths.productionDir,
    scene.locationSet,
    paths.workspace.rootDir
  );

  const dryRun = Boolean(opts.dryRun);
  const mock = Boolean(opts.mock);
  const force = Boolean(opts.force);
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const onlySet = parseOnlyFilter(opts.only);

  const aspectRatio = scene.aspectRatio ?? project.aspectRatio;
  const stylePrompt = resolveStylePrompt(
    paths.workspace.studioDir,
    setBible.styleId ?? project.styleId,
    setBible.stylePrompt ?? project.stylePrompt
  );

  const sceneOutDir = path.join(paths.scenesOutDir, scene.sceneId);
  const keyframesDir = path.join(sceneOutDir, 'keyframes');
  const setOutDir = path.join(paths.setsOutDir, setBible.locationId);
  const refBaseDirs = [
    paths.productionDir,
    paths.outDir,
    paths.workspace.studioDir,
    paths.workspace.rootDir,
  ];

  const selectedShots = scene.shots.filter((shot) => {
    if (!onlySet) return true;
    return (
      onlySet.has(shot.shotId) ||
      onlySet.has(`${shot.shotId}_start`) ||
      onlySet.has(`${shot.shotId}_end`)
    );
  });

  const shotRefsMap = new Map<string, string[]>();
  const items: StagePlanItem[] = [];

  // Phase 1: Start keyframes in parallel
  const startItems = await runPool(selectedShots, concurrency, async (shot) => {
    const startOutPath = path.join(keyframesDir, `${shot.shotId}_start.png`);
    const startRefs = resolveShotStartRefs({
      shot,
      sceneCastIds: scene.castIds ?? [],
      sceneCastRefs: scene.castRefs ?? [],
      castOutDir: paths.castOutDir,
      setOutDir,
      refBaseDirs,
      dryRun,
    });
    shotRefsMap.set(shot.shotId, startRefs);

    const stateBlock = buildStateInstructions(shot.locationState, setBible);
    const fullPrompt = buildKeyframePrompt(
      shot.startPrompt,
      stateBlock,
      stylePrompt
    );

    const cacheKey = sha256Object({
      stage: 'keyframe-start',
      sceneId: scene.sceneId,
      shotId: shot.shotId,
      model: project.keyframeModel,
      aspectRatio,
      imageSize: project.keyframeSize,
      prompt: fullPrompt,
      refs: hashRefFiles(startRefs),
      mock,
    });

    if (!force && isCacheHit(startOutPath, cacheKey)) {
      return {
        id: `${shot.shotId}_start`,
        label: `Keyframe start: ${shot.shotId}`,
        outPath: startOutPath,
        action: 'cached' as const,
        refs: startRefs,
        promptPreview: shot.startPrompt.slice(0, 120),
      };
    }

    if (!dryRun) {
      await generateKeyframeNB21({
        apiKey: opts.apiKey,
        prompt: fullPrompt,
        outPath: startOutPath,
        aspectRatio,
        imageSize: project.keyframeSize,
        model: project.keyframeModel,
        refs: startRefs,
        mock,
        mockLabel: `kf:${shot.shotId}:start`,
      });
      writeCacheEntry(startOutPath, cacheKey, {
        stage: 'keyframe-start',
        sceneId: scene.sceneId,
        shotId: shot.shotId,
      });
    }

    return {
      id: `${shot.shotId}_start`,
      label: `Keyframe start: ${shot.shotId}`,
      outPath: startOutPath,
      action: 'generate' as const,
      refs: startRefs,
      promptPreview: shot.startPrompt.slice(0, 120),
    };
  });

  items.push(...startItems);

  // Phase 2: End keyframes for `first_last` shots chained via start's interaction_id
  const firstLastShots = selectedShots.filter(
    (shot) =>
      shot.mode === 'first_last' &&
      Boolean(shot.endPrompt) &&
      (!onlySet || onlySet.has(shot.shotId) || onlySet.has(`${shot.shotId}_end`))
  );

  const endItems = await runPool(firstLastShots, concurrency, async (shot) => {
    const startOutPath = path.join(keyframesDir, `${shot.shotId}_start.png`);
    const endOutPath = path.join(keyframesDir, `${shot.shotId}_end.png`);

    const startRefs = shotRefsMap.get(shot.shotId) ?? [];
    const extraEndRefs = (shot.endRefs ?? []).map((ref) =>
      resolveAssetRefPath(ref, refBaseDirs)
    );
    const endRefs = dedupePaths([...startRefs, ...extraEndRefs]);
    if (endRefs.length > MAX_NB21_REFS) {
      throw new Error(
        `Shot "${shot.shotId}" end keyframe exceeds max ${MAX_NB21_REFS} reference images (${endRefs.length}).`
      );
    }

    const startInteractionId = dryRun
      ? undefined
      : readInteractionId(startOutPath);
    const startSha = dryRun ? 'dry-run' : sha256File(startOutPath);

    const endStateBlock = buildStateInstructions(
      shot.endLocationState ?? shot.locationState,
      setBible
    );
    const fullPrompt = buildKeyframePrompt(
      shot.endPrompt!,
      endStateBlock,
      stylePrompt
    );

    const cacheKey = sha256Object({
      stage: 'keyframe-end',
      sceneId: scene.sceneId,
      shotId: shot.shotId,
      model: project.keyframeModel,
      aspectRatio,
      imageSize: project.keyframeSize,
      prompt: fullPrompt,
      previousInteractionId: startInteractionId ?? 'pending',
      startSha,
      refs: hashRefFiles(endRefs),
      mock,
    });

    if (!force && isCacheHit(endOutPath, cacheKey)) {
      return {
        id: `${shot.shotId}_end`,
        label: `Keyframe end: ${shot.shotId}`,
        outPath: endOutPath,
        action: 'cached' as const,
        refs: endRefs,
        previousInteractionFrom: startOutPath,
        promptPreview: shot.endPrompt!.slice(0, 120),
      };
    }

    if (!dryRun) {
      await generateKeyframeNB21({
        apiKey: opts.apiKey,
        prompt: fullPrompt,
        outPath: endOutPath,
        aspectRatio,
        imageSize: project.keyframeSize,
        model: project.keyframeModel,
        refs: endRefs,
        previousInteractionId: startInteractionId,
        mock,
        mockLabel: `kf:${shot.shotId}:end`,
      });
      writeCacheEntry(endOutPath, cacheKey, {
        stage: 'keyframe-end',
        sceneId: scene.sceneId,
        shotId: shot.shotId,
        previousInteractionId: startInteractionId,
      });
    }

    return {
      id: `${shot.shotId}_end`,
      label: `Keyframe end: ${shot.shotId}`,
      outPath: endOutPath,
      action: 'generate' as const,
      refs: endRefs,
      previousInteractionFrom: startOutPath,
      promptPreview: shot.endPrompt!.slice(0, 120),
    };
  });

  items.push(...endItems);

  let reviewHtmlPath: string | undefined;
  if (!dryRun) {
    reviewHtmlPath = writeReviewHtml({
      scene,
      setBible,
      project,
      sceneOutDir,
    });
  }

  return summarizeStagePlan('keyframes', paths.slug, sceneOutDir, items, {
    dryRun,
    mock,
    reviewHtmlPath,
  });
}
