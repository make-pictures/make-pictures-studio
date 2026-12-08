import fs from 'node:fs';
import path from 'node:path';
import {
  getMetaPath,
  isCacheHit,
  readInteractionId,
  runPool,
  sha256File,
  sha256Object,
  writeCacheEntry,
} from '../cache';
import {
  editImageWithMaskNB3,
  generateImagesBatchNB3,
  generateKeyframeNB21,
  isChainableInteractionId,
  type BatchImageRequestItem,
  type FetchLike,
} from '../gemini-client';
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
  batch?: boolean;
  concurrency?: number;
  apiKey?: string;
  fetchImpl?: FetchLike;
}

export function buildStartKeyframePrompt(params: {
  prompt: string;
  stateBlock: string;
  stylePrompt: string;
  topologyPrompt?: string;
}): string {
  const parts: string[] = [];
  if (params.stylePrompt.trim()) {
    parts.push(`Style direction: ${params.stylePrompt.trim()}`);
  }
  if (params.topologyPrompt?.trim()) {
    parts.push(
      `ROOM TOPOLOGY LOCK (MUST MATCH MASTER SET):\n${params.topologyPrompt.trim()}`
    );
  }
  if (params.stateBlock.trim()) {
    parts.push(`Location state:\n${params.stateBlock.trim()}`);
  }
  parts.push(params.prompt.trim());
  return parts.join('\n\n');
}

export function buildEndKeyframePrompt(params: {
  prompt: string;
  stateBlock: string;
  stylePrompt: string;
}): string {
  const parts = [
    'Keep the EXACT same camera angle, room architecture, furniture placement, and character outfits/faces from the starting frame.',
  ];
  if (params.stateBlock.trim()) {
    parts.push(`End location state:\n${params.stateBlock.trim()}`);
  }
  parts.push(params.prompt.trim());
  if (params.stylePrompt.trim()) {
    parts.push(`Style direction: ${params.stylePrompt.trim()}`);
  }
  return parts.join('\n\n');
}

function resolveStartFromKeyframePath(
  ref: string,
  keyframesDir: string,
  refBaseDirs: string[]
): string {
  const trimmed = ref.trim();
  const hasSeparator = trimmed.includes('/') || trimmed.includes('\\');
  if (!hasSeparator) {
    const fileName = trimmed.endsWith('.png') ? trimmed : `${trimmed}.png`;
    return path.join(keyframesDir, fileName);
  }
  return resolveAssetRefPath(trimmed, [keyframesDir, ...refBaseDirs]);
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

  const masterWidePng = path.join(setOutDir, 'master_wide.png');

  if (shot.skipSetTopology) {
    const extraResolved = (shot.extraRefs ?? []).map((ref) =>
      resolveAssetRefPath(ref, refBaseDirs)
    );
    const collected =
      extraResolved.length > 0
        ? extraResolved
        : fs.existsSync(masterWidePng) || dryRun
          ? [masterWidePng]
          : [];
    const deduped = dedupePaths(collected);
    if (deduped.length > MAX_NB21_REFS) {
      throw new Error(
        `Shot "${shot.shotId}" start keyframe exceeds max ${MAX_NB21_REFS} reference images (${deduped.length}).`
      );
    }
    return deduped;
  }

  const collected: string[] = [];

  const anglePng = path.join(setOutDir, `angle_${shot.cameraAngle}.png`);
  if (fs.existsSync(anglePng) || dryRun) {
    collected.push(anglePng);
  }

  if (fs.existsSync(masterWidePng) || dryRun) {
    collected.push(masterWidePng);
  }

  for (const castId of sceneCastIds) {
    const castPng = path.join(castOutDir, `${castId}.png`);
    if (fs.existsSync(castPng) || dryRun) {
      collected.push(castPng);
    }
  }

  for (const ref of sceneCastRefs) {
    collected.push(resolveAssetRefPath(ref, refBaseDirs));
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
  const batch = Boolean(opts.batch);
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

  const independentShots = selectedShots.filter(
    (shot) => !shot.startFromKeyframe
  );
  const chainedShots = selectedShots.filter((shot) =>
    Boolean(shot.startFromKeyframe)
  );

  const items: StagePlanItem[] = [];

  const endPendingBatch: Array<{
    req: BatchImageRequestItem;
    cacheKey: string;
    shotId: string;
    previousInteractionId?: string;
  }> = [];

  const runEndKeyframeForShot = async (
    shot: CinemaShot,
    allowBatchQueue = false
  ): Promise<StagePlanItem | null> => {
    if (
      shot.mode !== 'first_last' ||
      !shot.endPrompt ||
      (onlySet &&
        !onlySet.has(shot.shotId) &&
        !onlySet.has(`${shot.shotId}_end`))
    ) {
      return null;
    }

    const startOutPath = path.join(keyframesDir, `${shot.shotId}_start.png`);
    const endOutPath = path.join(keyframesDir, `${shot.shotId}_end.png`);

    let startInteractionId: string | undefined;
    if (!dryRun) {
      try {
        const rawId = readInteractionId(startOutPath);
        startInteractionId = isChainableInteractionId(rawId)
          ? rawId
          : undefined;
      } catch {
        startInteractionId = undefined;
      }
    }
    const startSha =
      !dryRun && fs.existsSync(startOutPath)
        ? sha256File(startOutPath)
        : 'dry-run';

    const extraEndRefs = (shot.endRefs ?? []).map((ref) =>
      resolveAssetRefPath(ref, refBaseDirs)
    );

    const endStateBlock = buildStateInstructions(
      shot.endLocationState ?? shot.locationState,
      setBible
    );
    const fullPrompt = buildEndKeyframePrompt({
      prompt: shot.endPrompt,
      stateBlock: endStateBlock,
      stylePrompt,
    });

    // Hard Mask-Based Editing branch when `shot.endMask` is specified
    if (shot.endMask) {
      const maskPath = resolveAssetRefPath(shot.endMask, refBaseDirs);
      if (!dryRun && !fs.existsSync(maskPath)) {
        throw new Error(
          `Missing endMask PNG for shot "${shot.shotId}": ${maskPath}`
        );
      }
      const maskSha =
        !dryRun && fs.existsSync(maskPath) ? sha256File(maskPath) : 'dry-run';
      const maskedRefs = dedupePaths([startOutPath, maskPath, ...extraEndRefs]);
      const maskCacheKey = sha256Object({
        stage: 'keyframe-end-mask-v1',
        sceneId: scene.sceneId,
        shotId: shot.shotId,
        model: project.keyframeModel,
        aspectRatio,
        imageSize: project.keyframeSize,
        prompt: fullPrompt,
        startSha,
        maskSha,
        refs: hashRefFiles(extraEndRefs),
        mock,
      });

      if (!force && isCacheHit(endOutPath, maskCacheKey)) {
        return {
          id: `${shot.shotId}_end`,
          label: `Keyframe end (hard-mask): ${shot.shotId}`,
          outPath: endOutPath,
          action: 'cached' as const,
          refs: maskedRefs,
          previousInteractionFrom: startOutPath,
          promptPreview: shot.endPrompt.slice(0, 120),
        };
      }

      if (!dryRun) {
        await editImageWithMaskNB3({
          apiKey: opts.apiKey,
          baseImagePath: startOutPath,
          maskPath,
          prompt: fullPrompt,
          outPath: endOutPath,
          extraRefs: extraEndRefs,
          imageSize: project.keyframeSize,
          model: project.keyframeModel,
          mock,
          fetchImpl: opts.fetchImpl,
        });
        writeCacheEntry(endOutPath, maskCacheKey, {
          stage: 'keyframe-end-mask-v1',
          sceneId: scene.sceneId,
          shotId: shot.shotId,
          maskPath,
        });
      }

      return {
        id: `${shot.shotId}_end`,
        label: `Keyframe end (hard-mask): ${shot.shotId}`,
        outPath: endOutPath,
        action: 'generate' as const,
        refs: maskedRefs,
        previousInteractionFrom: startOutPath,
        promptPreview: shot.endPrompt.slice(0, 120),
      };
    }

    // Send ONLY shot.endRefs alongside previousInteractionId so prior-state startRefs
    // do not pollute state transitions (e.g. warm_timber -> sapphire_crystal).
    // Fall back to [startOutPath, ...extraEndRefs] when no interaction_id is available at runtime or in stateless --batch mode.
    const useBatchForEnd = batch && allowBatchQueue;
    const needsStartFallbackRef =
      (!dryRun && !startInteractionId) || useBatchForEnd;
    const endRefs = dedupePaths(
      needsStartFallbackRef ? [startOutPath, ...extraEndRefs] : extraEndRefs
    );
    if (endRefs.length > MAX_NB21_REFS) {
      throw new Error(
        `Shot "${shot.shotId}" end keyframe exceeds max ${MAX_NB21_REFS} reference images (${endRefs.length}).`
      );
    }

    const cacheKey = sha256Object({
      stage: 'keyframe-end-v2',
      sceneId: scene.sceneId,
      shotId: shot.shotId,
      model: project.keyframeModel,
      aspectRatio,
      imageSize: project.keyframeSize,
      prompt: fullPrompt,
      previousInteractionId: startInteractionId ?? 'none',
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
        promptPreview: shot.endPrompt.slice(0, 120),
      };
    }

    if (!dryRun) {
      if (useBatchForEnd) {
        endPendingBatch.push({
          shotId: shot.shotId,
          cacheKey,
          previousInteractionId: startInteractionId,
          req: {
            key: `kf-end:${scene.sceneId}:${shot.shotId}`,
            prompt: fullPrompt,
            outPath: endOutPath,
            aspectRatio,
            imageSize: project.keyframeSize,
            refs: endRefs,
            mockLabel: `kf:${shot.shotId}:end`,
          },
        });
      } else {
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
          fetchImpl: opts.fetchImpl,
        });
        writeCacheEntry(endOutPath, cacheKey, {
          stage: 'keyframe-end-v2',
          sceneId: scene.sceneId,
          shotId: shot.shotId,
          previousInteractionId: startInteractionId,
        });
      }
    }

    return {
      id: `${shot.shotId}_end`,
      label: `Keyframe end: ${shot.shotId}`,
      outPath: endOutPath,
      action: 'generate' as const,
      refs: endRefs,
      previousInteractionFrom: startOutPath,
      promptPreview: shot.endPrompt.slice(0, 120),
    };
  };

  // Phase 1: Independent start keyframes in parallel (or unified Batch API job when --batch)
  const startPendingBatch: Array<{
    req: BatchImageRequestItem;
    cacheKey: string;
    shotId: string;
  }> = [];

  const startItems = await runPool(independentShots, concurrency, async (shot) => {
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

    const stateBlock = buildStateInstructions(shot.locationState, setBible);
    const fullPrompt = buildStartKeyframePrompt({
      prompt: shot.startPrompt ?? '',
      stateBlock,
      stylePrompt,
      topologyPrompt: shot.skipSetTopology ? undefined : setBible.topologyPrompt,
    });

    const cacheKey = sha256Object({
      stage: 'keyframe-start-v2',
      sceneId: scene.sceneId,
      shotId: shot.shotId,
      model: project.keyframeModel,
      aspectRatio,
      imageSize: project.keyframeSize,
      skipSetTopology: Boolean(shot.skipSetTopology),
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
        promptPreview: (shot.startPrompt ?? '').slice(0, 120),
      };
    }

    if (!dryRun) {
      if (batch) {
        startPendingBatch.push({
          shotId: shot.shotId,
          cacheKey,
          req: {
            key: `kf-start:${scene.sceneId}:${shot.shotId}`,
            prompt: fullPrompt,
            outPath: startOutPath,
            aspectRatio,
            imageSize: project.keyframeSize,
            refs: startRefs,
            mockLabel: `kf:${shot.shotId}:start`,
          },
        });
      } else {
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
          fetchImpl: opts.fetchImpl,
        });
        writeCacheEntry(startOutPath, cacheKey, {
          stage: 'keyframe-start-v2',
          sceneId: scene.sceneId,
          shotId: shot.shotId,
        });
      }
    }

    return {
      id: `${shot.shotId}_start`,
      label: `Keyframe start: ${shot.shotId}`,
      outPath: startOutPath,
      action: 'generate' as const,
      refs: startRefs,
      promptPreview: (shot.startPrompt ?? '').slice(0, 120),
    };
  });

  if (!dryRun && batch && startPendingBatch.length > 0) {
    await generateImagesBatchNB3({
      apiKey: opts.apiKey,
      model: project.keyframeModel,
      displayName: `cinema-kf-starts-${paths.slug}-${scene.sceneId}`,
      items: startPendingBatch.map((s) => s.req),
      mock,
      fetchImpl: opts.fetchImpl,
    });
    for (const entry of startPendingBatch) {
      writeCacheEntry(entry.req.outPath, entry.cacheKey, {
        stage: 'keyframe-start-v2',
        sceneId: scene.sceneId,
        shotId: entry.shotId,
        batch: true,
      });
    }
  }

  items.push(...startItems);

  // Phase 2: Independent `first_last` end keyframes in parallel (or Batch API for non-masked ends)
  const independentEnds = await runPool(
    independentShots,
    concurrency,
    (shot) => runEndKeyframeForShot(shot, true)
  );
  if (!dryRun && batch && endPendingBatch.length > 0) {
    await generateImagesBatchNB3({
      apiKey: opts.apiKey,
      model: project.keyframeModel,
      displayName: `cinema-kf-ends-${paths.slug}-${scene.sceneId}`,
      items: endPendingBatch.map((e) => e.req),
      mock,
      fetchImpl: opts.fetchImpl,
    });
    for (const entry of endPendingBatch) {
      writeCacheEntry(entry.req.outPath, entry.cacheKey, {
        stage: 'keyframe-end-v2',
        sceneId: scene.sceneId,
        shotId: entry.shotId,
        previousInteractionId: entry.previousInteractionId,
        batch: true,
      });
    }
  }
  for (const endItem of independentEnds) {
    if (endItem) items.push(endItem);
  }

  // Phase 3: Shots anchored via `startFromKeyframe` resolved sequentially in shot order
  // (supports returning to an earlier shot's end frame, or Hard Mask-Based Editing via `startMask`)
  for (const shot of chainedShots) {
    const startOutPath = path.join(keyframesDir, `${shot.shotId}_start.png`);
    const sourcePath = resolveStartFromKeyframePath(
      shot.startFromKeyframe!,
      keyframesDir,
      refBaseDirs
    );

    if (!dryRun && !fs.existsSync(sourcePath)) {
      throw new Error(
        `Missing startFromKeyframe source for shot "${shot.shotId}": ${sourcePath}`
      );
    }

    const sourceSha = fs.existsSync(sourcePath)
      ? sha256File(sourcePath)
      : 'pending';

    if (shot.startMask) {
      const maskPath = resolveAssetRefPath(shot.startMask, refBaseDirs);
      if (!dryRun && !fs.existsSync(maskPath)) {
        throw new Error(
          `Missing startMask PNG for shot "${shot.shotId}": ${maskPath}`
        );
      }
      const maskSha =
        !dryRun && fs.existsSync(maskPath) ? sha256File(maskPath) : 'dry-run';
      const extraRefs = dedupePaths(
        (shot.extraRefs ?? []).map((ref) => resolveAssetRefPath(ref, refBaseDirs))
      );
      const stateBlock = buildStateInstructions(shot.locationState, setBible);
      const fullPrompt = buildStartKeyframePrompt({
        prompt: shot.startPrompt ?? '',
        stateBlock,
        stylePrompt,
        topologyPrompt: undefined,
      });
      const maskCacheKey = sha256Object({
        stage: 'keyframe-start-mask-v1',
        sceneId: scene.sceneId,
        shotId: shot.shotId,
        model: project.keyframeModel,
        aspectRatio,
        imageSize: project.keyframeSize,
        prompt: fullPrompt,
        sourceSha,
        maskSha,
        refs: hashRefFiles(extraRefs),
        mock,
      });
      const maskedRefs = dedupePaths([sourcePath, maskPath, ...extraRefs]);

      if (!force && sourceSha !== 'pending' && isCacheHit(startOutPath, maskCacheKey)) {
        items.push({
          id: `${shot.shotId}_start`,
          label: `Keyframe start (hard-mask): ${shot.shotId}`,
          outPath: startOutPath,
          action: 'cached',
          refs: maskedRefs,
          promptPreview: (shot.startPrompt ?? '').slice(0, 120),
        });
      } else {
        if (!dryRun) {
          await editImageWithMaskNB3({
            apiKey: opts.apiKey,
            baseImagePath: sourcePath,
            maskPath,
            prompt: fullPrompt,
            outPath: startOutPath,
            extraRefs,
            imageSize: project.keyframeSize,
            model: project.keyframeModel,
            mock,
            fetchImpl: opts.fetchImpl,
          });
          writeCacheEntry(startOutPath, maskCacheKey, {
            stage: 'keyframe-start-mask-v1',
            sceneId: scene.sceneId,
            shotId: shot.shotId,
            startFromKeyframe: shot.startFromKeyframe,
            maskPath,
          });
        }
        items.push({
          id: `${shot.shotId}_start`,
          label: `Keyframe start (hard-mask): ${shot.shotId}`,
          outPath: startOutPath,
          action: 'generate',
          refs: maskedRefs,
          promptPreview: (shot.startPrompt ?? '').slice(0, 120),
        });
      }
    } else {
      const copyKey = sha256Object({
        stage: 'keyframe-start-copy',
        sceneId: scene.sceneId,
        shotId: shot.shotId,
        sourcePath: path.basename(sourcePath),
        sourceSha,
      });

      if (!force && sourceSha !== 'pending' && isCacheHit(startOutPath, copyKey)) {
        items.push({
          id: `${shot.shotId}_start`,
          label: `Keyframe start (anchored): ${shot.shotId}`,
          outPath: startOutPath,
          action: 'cached',
          refs: [sourcePath],
          promptPreview: `Copied from ${shot.startFromKeyframe}`,
        });
      } else {
        if (!dryRun) {
          fs.mkdirSync(path.dirname(startOutPath), { recursive: true });
          fs.copyFileSync(sourcePath, startOutPath);
          const srcMetaPath = getMetaPath(sourcePath);
          if (fs.existsSync(srcMetaPath)) {
            fs.copyFileSync(srcMetaPath, getMetaPath(startOutPath));
          }
          writeCacheEntry(startOutPath, copyKey, {
            stage: 'keyframe-start-copy',
            sceneId: scene.sceneId,
            shotId: shot.shotId,
            startFromKeyframe: shot.startFromKeyframe,
          });
        }
        items.push({
          id: `${shot.shotId}_start`,
          label: `Keyframe start (anchored): ${shot.shotId}`,
          outPath: startOutPath,
          action: 'generate',
          refs: [sourcePath],
          promptPreview: `Copied from ${shot.startFromKeyframe}`,
        });
      }
    }

    const endItem = await runEndKeyframeForShot(shot, false);
    if (endItem) items.push(endItem);
  }

  let reviewHtmlPath: string | undefined;
  if (!dryRun) {
    reviewHtmlPath = writeReviewHtml({
      scene,
      setBible,
      project,
      sceneOutDir,
      productionDir: paths.productionDir,
    });
  }

  return summarizeStagePlan('keyframes', paths.slug, sceneOutDir, items, {
    dryRun,
    mock,
    reviewHtmlPath,
  });
}
