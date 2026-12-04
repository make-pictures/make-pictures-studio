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
import { MAX_NB21_REFS, resolveStylePrompt } from '../schemas';
import {
  dedupePaths,
  hashRefFiles,
  loadCinemaProject,
  loadSetBible,
  parseOnlyFilter,
  resolveAssetRefPath,
  resolveCinemaPaths,
  summarizeStagePlan,
  type StagePlanItem,
  type StagePlanResult,
} from './shared';

export interface CinemaSetOptions {
  slug: string;
  set?: string;
  cwd?: string;
  dir?: string;
  only?: string | string[];
  dryRun?: boolean;
  mock?: boolean;
  force?: boolean;
  concurrency?: number;
  apiKey?: string;
}

function combinePrompt(stylePrompt: string, bodyPrompt: string): string {
  const cleanBody = bodyPrompt.trim();
  const cleanStyle = stylePrompt.trim();
  if (!cleanStyle) return cleanBody;
  return `${cleanBody}\n\nStyle direction: ${cleanStyle}`;
}

export async function runCinemaSetStage(
  opts: CinemaSetOptions
): Promise<StagePlanResult> {
  const paths = resolveCinemaPaths({
    slug: opts.slug,
    cwd: opts.cwd,
    dir: opts.dir,
  });
  const project = loadCinemaProject(paths.productionDir);
  const { data: setBible } = loadSetBible(
    paths.productionDir,
    opts.set,
    paths.workspace.rootDir
  );

  const dryRun = Boolean(opts.dryRun);
  const mock = Boolean(opts.mock);
  const force = Boolean(opts.force);
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const onlySet = parseOnlyFilter(opts.only);

  const stylePrompt = resolveStylePrompt(
    paths.workspace.studioDir,
    setBible.styleId ?? project.styleId,
    setBible.stylePrompt ?? project.stylePrompt
  );

  const refBaseDirs = [
    paths.productionDir,
    paths.outDir,
    paths.workspace.studioDir,
    paths.workspace.rootDir,
  ];

  const setOutDir = path.join(paths.setsOutDir, setBible.locationId);
  const masterWidePath = path.join(setOutDir, 'master_wide.png');
  const items: StagePlanItem[] = [];

  // Phase 1: Master Wide establishing shot
  const baseRefs = dedupePaths(
    (setBible.baseRefs ?? []).map((ref) => resolveAssetRefPath(ref, refBaseDirs))
  );
  if (baseRefs.length > MAX_NB21_REFS) {
    throw new Error(
      `Set "${setBible.locationId}" baseRefs exceeds max ${MAX_NB21_REFS} reference images (${baseRefs.length}).`
    );
  }

  const masterPrompt = combinePrompt(stylePrompt, setBible.topologyPrompt);
  const masterCacheKey = sha256Object({
    stage: 'set-master',
    locationId: setBible.locationId,
    model: project.keyframeModel,
    aspectRatio: project.aspectRatio,
    imageSize: project.keyframeSize,
    prompt: masterPrompt,
    refs: hashRefFiles(baseRefs),
    mock,
  });

  const shouldBuildMaster =
    !onlySet ||
    onlySet.has('master_wide') ||
    onlySet.has('master') ||
    !fs.existsSync(masterWidePath);

  if (shouldBuildMaster) {
    if (!force && isCacheHit(masterWidePath, masterCacheKey)) {
      items.push({
        id: 'master_wide',
        label: `Set master_wide: ${setBible.locationId}`,
        outPath: masterWidePath,
        action: 'cached',
        refs: baseRefs,
        promptPreview: setBible.topologyPrompt.slice(0, 120),
      });
    } else {
      if (!dryRun) {
        await generateKeyframeNB21({
          apiKey: opts.apiKey,
          prompt: masterPrompt,
          outPath: masterWidePath,
          aspectRatio: project.aspectRatio,
          imageSize: project.keyframeSize,
          model: project.keyframeModel,
          refs: baseRefs,
          mock,
          mockLabel: `set:${setBible.locationId}:master_wide`,
        });
        writeCacheEntry(masterWidePath, masterCacheKey, {
          stage: 'set-master',
          locationId: setBible.locationId,
        });
      }
      items.push({
        id: 'master_wide',
        label: `Set master_wide: ${setBible.locationId}`,
        outPath: masterWidePath,
        action: 'generate',
        refs: baseRefs,
        promptPreview: setBible.topologyPrompt.slice(0, 120),
      });
    }
  }

  // Phase 2: Camera angles in parallel chained via master_wide's interaction_id
  const masterInteractionId = dryRun
    ? undefined
    : readInteractionId(masterWidePath);
  const masterSha = dryRun ? 'dry-run' : sha256File(masterWidePath);

  const angleEntries = Object.entries(setBible.cameraAngles ?? {}).filter(
    ([angleName]) => {
      if (!onlySet) return true;
      return onlySet.has(angleName) || onlySet.has(`angle_${angleName}`);
    }
  );

  const angleItems = await runPool(
    angleEntries,
    concurrency,
    async ([angleName, angleSpec]) => {
      const outPath = path.join(setOutDir, `angle_${angleName}.png`);
      const angleRefs = dedupePaths(
        (angleSpec.refs ?? []).map((ref) =>
          resolveAssetRefPath(ref, refBaseDirs)
        )
      );
      if (angleRefs.length > MAX_NB21_REFS) {
        throw new Error(
          `Set angle "${setBible.locationId}/${angleName}" exceeds max ${MAX_NB21_REFS} reference images (${angleRefs.length}).`
        );
      }

      const fullPrompt = combinePrompt(
        stylePrompt,
        `${angleSpec.prompt.trim()}\n\nMaintain exact architectural continuity with the established location.`
      );

      const cacheKey = sha256Object({
        stage: 'set-angle',
        locationId: setBible.locationId,
        angleName,
        model: project.keyframeModel,
        aspectRatio: project.aspectRatio,
        imageSize: project.keyframeSize,
        prompt: fullPrompt,
        previousInteractionId: masterInteractionId ?? 'pending',
        masterSha,
        refs: hashRefFiles(angleRefs),
        mock,
      });

      if (!force && isCacheHit(outPath, cacheKey)) {
        return {
          id: `angle_${angleName}`,
          label: `Set angle: ${setBible.locationId}/${angleName}`,
          outPath,
          action: 'cached' as const,
          refs: angleRefs,
          previousInteractionFrom: masterWidePath,
          promptPreview: angleSpec.prompt.slice(0, 120),
        };
      }

      if (!dryRun) {
        await generateKeyframeNB21({
          apiKey: opts.apiKey,
          prompt: fullPrompt,
          outPath,
          aspectRatio: project.aspectRatio,
          imageSize: project.keyframeSize,
          model: project.keyframeModel,
          refs: angleRefs,
          previousInteractionId: masterInteractionId,
          mock,
          mockLabel: `set:${setBible.locationId}:angle_${angleName}`,
        });
        writeCacheEntry(outPath, cacheKey, {
          stage: 'set-angle',
          locationId: setBible.locationId,
          angleName,
          previousInteractionId: masterInteractionId,
        });
      }

      return {
        id: `angle_${angleName}`,
        label: `Set angle: ${setBible.locationId}/${angleName}`,
        outPath,
        action: 'generate' as const,
        refs: angleRefs,
        previousInteractionFrom: masterWidePath,
        promptPreview: angleSpec.prompt.slice(0, 120),
      };
    }
  );

  items.push(...angleItems);

  return summarizeStagePlan('set', paths.slug, setOutDir, items, {
    dryRun,
    mock,
  });
}
