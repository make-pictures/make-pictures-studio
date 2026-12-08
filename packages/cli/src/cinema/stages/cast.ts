import path from 'node:path';
import {
  isCacheHit,
  readInteractionId,
  runPool,
  sha256File,
  sha256Object,
  writeCacheEntry,
} from '../cache';
import {
  generateImagesBatchNB3,
  generateKeyframeNB21,
  isChainableInteractionId,
  type BatchImageRequestItem,
  type FetchLike,
} from '../gemini-client';
import { MAX_NB21_REFS, resolveStylePrompt } from '../schemas';
import {
  dedupePaths,
  hashRefFiles,
  loadCastBible,
  loadCinemaProject,
  parseOnlyFilter,
  resolveAssetRefPath,
  resolveCinemaPaths,
  summarizeStagePlan,
  type StagePlanItem,
  type StagePlanResult,
} from './shared';

export interface CinemaCastOptions {
  slug: string;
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

function combinePrompt(stylePrompt: string, bodyPrompt: string): string {
  const cleanBody = bodyPrompt.trim();
  const cleanStyle = stylePrompt.trim();
  if (!cleanStyle) return cleanBody;
  return `${cleanBody}\n\nStyle direction: ${cleanStyle}`;
}

export async function runCinemaCastStage(
  opts: CinemaCastOptions
): Promise<StagePlanResult> {
  const paths = resolveCinemaPaths({
    slug: opts.slug,
    cwd: opts.cwd,
    dir: opts.dir,
  });
  const project = loadCinemaProject(paths.productionDir);
  const castBible = loadCastBible(paths.productionDir);
  const dryRun = Boolean(opts.dryRun);
  const mock = Boolean(opts.mock);
  const force = Boolean(opts.force);
  const batch = Boolean(opts.batch);
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const onlySet = parseOnlyFilter(opts.only);

  const stylePrompt = resolveStylePrompt(
    paths.workspace.studioDir,
    castBible.styleId ?? project.styleId,
    castBible.stylePrompt ?? project.stylePrompt
  );

  const refBaseDirs = [
    paths.productionDir,
    paths.outDir,
    paths.workspace.studioDir,
    paths.workspace.rootDir,
  ];

  const items: StagePlanItem[] = [];

  // Phase 1: Base character sheets in parallel
  const baseCharacters = castBible.characters.filter((char) => {
    if (!onlySet) return true;
    if (onlySet.has(char.id)) return true;
    // Also include base if a specific view of this character is requested and base is missing
    const viewRequested = Object.keys(char.views ?? {}).some(
      (viewName) =>
        onlySet.has(`${char.id}:${viewName}`) ||
        onlySet.has(`${char.id}_${viewName}`)
    );
    return viewRequested;
  });

  const basePendingBatch: Array<{
    req: BatchImageRequestItem;
    cacheKey: string;
    charId: string;
  }> = [];

  const baseItems = await runPool(baseCharacters, concurrency, async (char) => {
    const outPath = path.join(paths.castOutDir, `${char.id}.png`);
    const resolvedRefs = dedupePaths(
      (char.baseRefs ?? []).map((ref) => resolveAssetRefPath(ref, refBaseDirs))
    );
    if (resolvedRefs.length > MAX_NB21_REFS) {
      throw new Error(
        `Character "${char.id}" exceeds max ${MAX_NB21_REFS} reference images (${resolvedRefs.length}).`
      );
    }

    const isTransparent = Boolean(char.transparent ?? castBible.transparent);
    const fullPrompt = combinePrompt(stylePrompt, char.prompt);
    const cacheKey = sha256Object({
      stage: 'cast-base',
      characterId: char.id,
      model: project.keyframeModel,
      aspectRatio: project.aspectRatio,
      imageSize: project.keyframeSize,
      ...(isTransparent ? { transparent: true } : {}),
      prompt: fullPrompt,
      refs: hashRefFiles(resolvedRefs),
      mock,
    });

    if (!force && isCacheHit(outPath, cacheKey)) {
      return {
        id: char.id,
        label: `Cast base: ${char.name} (${char.id})`,
        outPath,
        action: 'cached' as const,
        refs: resolvedRefs,
        promptPreview: char.prompt.slice(0, 120),
      };
    }

    if (!dryRun) {
      if (batch) {
        basePendingBatch.push({
          charId: char.id,
          cacheKey,
          req: {
            key: `cast-base:${char.id}`,
            prompt: fullPrompt,
            outPath,
            aspectRatio: project.aspectRatio,
            imageSize: project.keyframeSize,
            background: isTransparent ? 'transparent' : undefined,
            refs: resolvedRefs,
            mockLabel: `cast:${char.id}`,
          },
        });
      } else {
        await generateKeyframeNB21({
          apiKey: opts.apiKey,
          prompt: fullPrompt,
          outPath,
          aspectRatio: project.aspectRatio,
          imageSize: project.keyframeSize,
          background: isTransparent ? 'transparent' : undefined,
          model: project.keyframeModel,
          refs: resolvedRefs,
          mock,
          mockLabel: `cast:${char.id}`,
          fetchImpl: opts.fetchImpl,
        });
        writeCacheEntry(outPath, cacheKey, {
          stage: 'cast-base',
          characterId: char.id,
        });
      }
    }

    return {
      id: char.id,
      label: `Cast base: ${char.name} (${char.id})`,
      outPath,
      action: 'generate' as const,
      refs: resolvedRefs,
      promptPreview: char.prompt.slice(0, 120),
    };
  });

  if (!dryRun && batch && basePendingBatch.length > 0) {
    await generateImagesBatchNB3({
      apiKey: opts.apiKey,
      model: project.keyframeModel,
      displayName: `cinema-cast-base-${paths.slug}`,
      items: basePendingBatch.map((b) => b.req),
      mock,
      fetchImpl: opts.fetchImpl,
    });
    for (const entry of basePendingBatch) {
      writeCacheEntry(entry.req.outPath, entry.cacheKey, {
        stage: 'cast-base',
        characterId: entry.charId,
        batch: true,
      });
    }
  }

  items.push(...baseItems);

  // Phase 2: Character views chained via previous_interaction_id
  interface ViewTask {
    charId: string;
    charName: string;
    viewName: string;
    prompt: string;
    refs: string[];
    baseOutPath: string;
    transparent: boolean;
  }

  const viewTasks: ViewTask[] = [];
  for (const char of baseCharacters) {
    const baseOutPath = path.join(paths.castOutDir, `${char.id}.png`);
    const isTransparent = Boolean(char.transparent ?? castBible.transparent);
    for (const [viewName, viewSpec] of Object.entries(char.views ?? {})) {
      if (
        onlySet &&
        !onlySet.has(char.id) &&
        !onlySet.has(`${char.id}:${viewName}`) &&
        !onlySet.has(`${char.id}_${viewName}`)
      ) {
        continue;
      }
      const resolvedRefs = dedupePaths(
        (viewSpec.refs ?? []).map((ref) => resolveAssetRefPath(ref, refBaseDirs))
      );
      if (resolvedRefs.length > MAX_NB21_REFS) {
        throw new Error(
          `Character view "${char.id}_${viewName}" exceeds max ${MAX_NB21_REFS} reference images (${resolvedRefs.length}).`
        );
      }
      viewTasks.push({
        charId: char.id,
        charName: char.name,
        viewName,
        prompt: viewSpec.prompt,
        refs: resolvedRefs,
        baseOutPath,
        transparent: isTransparent,
      });
    }
  }

  const viewPendingBatch: Array<{
    req: BatchImageRequestItem;
    cacheKey: string;
    task: ViewTask;
    previousInteractionId?: string;
  }> = [];

  const viewItems = await runPool(viewTasks, concurrency, async (task) => {
    const outPath = path.join(
      paths.castOutDir,
      `${task.charId}_${task.viewName}.png`
    );
    const fullPrompt = combinePrompt(stylePrompt, task.prompt);
    const rawPrevId = dryRun ? undefined : readInteractionId(task.baseOutPath);
    const previousInteractionId = isChainableInteractionId(rawPrevId)
      ? rawPrevId
      : undefined;
    const baseSha = dryRun ? 'dry-run' : sha256File(task.baseOutPath);
    const needsVisualParentRef = batch || (!dryRun && !previousInteractionId);
    const effectiveRefs = needsVisualParentRef
      ? dedupePaths([task.baseOutPath, ...task.refs])
      : task.refs;
    if (effectiveRefs.length > MAX_NB21_REFS) {
      throw new Error(
        `Character view "${task.charId}_${task.viewName}" exceeds max ${MAX_NB21_REFS} reference images (${effectiveRefs.length}).`
      );
    }

    const cacheKey = sha256Object({
      stage: 'cast-view',
      characterId: task.charId,
      viewName: task.viewName,
      model: project.keyframeModel,
      aspectRatio: project.aspectRatio,
      imageSize: project.keyframeSize,
      ...(task.transparent ? { transparent: true } : {}),
      prompt: fullPrompt,
      previousInteractionId: previousInteractionId ?? 'none',
      baseSha,
      refs: hashRefFiles(effectiveRefs),
      mock,
    });

    if (!force && isCacheHit(outPath, cacheKey)) {
      return {
        id: `${task.charId}_${task.viewName}`,
        label: `Cast view: ${task.charName} (${task.viewName})`,
        outPath,
        action: 'cached' as const,
        refs: effectiveRefs,
        previousInteractionFrom: task.baseOutPath,
        promptPreview: task.prompt.slice(0, 120),
      };
    }

    if (!dryRun) {
      if (batch) {
        viewPendingBatch.push({
          task,
          cacheKey,
          previousInteractionId,
          req: {
            key: `cast-view:${task.charId}:${task.viewName}`,
            prompt: fullPrompt,
            outPath,
            aspectRatio: project.aspectRatio,
            imageSize: project.keyframeSize,
            background: task.transparent ? 'transparent' : undefined,
            refs: effectiveRefs,
            mockLabel: `cast:${task.charId}_${task.viewName}`,
          },
        });
      } else {
        await generateKeyframeNB21({
          apiKey: opts.apiKey,
          prompt: fullPrompt,
          outPath,
          aspectRatio: project.aspectRatio,
          imageSize: project.keyframeSize,
          background: task.transparent ? 'transparent' : undefined,
          model: project.keyframeModel,
          refs: effectiveRefs,
          previousInteractionId,
          mock,
          mockLabel: `cast:${task.charId}_${task.viewName}`,
          fetchImpl: opts.fetchImpl,
        });
        writeCacheEntry(outPath, cacheKey, {
          stage: 'cast-view',
          characterId: task.charId,
          viewName: task.viewName,
          previousInteractionId,
        });
      }
    }

    return {
      id: `${task.charId}_${task.viewName}`,
      label: `Cast view: ${task.charName} (${task.viewName})`,
      outPath,
      action: 'generate' as const,
      refs: effectiveRefs,
      previousInteractionFrom: task.baseOutPath,
      promptPreview: task.prompt.slice(0, 120),
    };
  });

  if (!dryRun && batch && viewPendingBatch.length > 0) {
    await generateImagesBatchNB3({
      apiKey: opts.apiKey,
      model: project.keyframeModel,
      displayName: `cinema-cast-views-${paths.slug}`,
      items: viewPendingBatch.map((v) => v.req),
      mock,
      fetchImpl: opts.fetchImpl,
    });
    for (const entry of viewPendingBatch) {
      writeCacheEntry(entry.req.outPath, entry.cacheKey, {
        stage: 'cast-view',
        characterId: entry.task.charId,
        viewName: entry.task.viewName,
        previousInteractionId: entry.previousInteractionId,
        batch: true,
      });
    }
  }

  items.push(...viewItems);

  return summarizeStagePlan('cast', paths.slug, paths.castOutDir, items, {
    dryRun,
    mock,
  });
}
