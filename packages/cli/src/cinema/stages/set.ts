import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFfmpegChecked } from '../../utils/cli-helpers';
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
  upscaleImageNB3,
  type BatchImageRequestItem,
  type FetchLike,
} from '../gemini-client';
import {
  isCropCameraAngle,
  MAX_NB21_REFS,
  resolveStylePrompt,
  type NormalizedCropBox,
  type SetAiCameraAngle,
  type SetCropCameraAngle,
} from '../schemas';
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

function probeImageDimensions(imagePath: string): { width: number; height: number } {
  const raw = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=s=x:p=0',
      imagePath,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();

  const [wStr, hStr] = raw.split('x');
  const width = Number.parseInt(wStr ?? '', 10);
  const height = Number.parseInt(hStr ?? '', 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Could not probe image dimensions for ${imagePath}`);
  }
  return { width, height };
}

function renderOpticalCropAngle(params: {
  srcPath: string;
  outPath: string;
  crop: NormalizedCropBox;
  nativeCropOnly?: boolean;
}): void {
  const { srcPath, outPath, crop, nativeCropOnly } = params;
  const { width, height } = probeImageDimensions(srcPath);

  const cx = Math.max(0, Math.min(width - 2, Math.round(crop.x * width)));
  const cy = Math.max(0, Math.min(height - 2, Math.round(crop.y * height)));
  const cw = Math.max(2, Math.min(width - cx, Math.round(crop.w * width)));
  const ch = Math.max(2, Math.min(height - cy, Math.round(crop.h * height)));

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const vf = nativeCropOnly
    ? `crop=${cw}:${ch}:${cx}:${cy}`
    : `crop=${cw}:${ch}:${cx}:${cy},scale=${width}:${height}:flags=lanczos`;
  execFfmpegChecked(
    [
      '-y',
      '-v',
      'error',
      '-i',
      srcPath,
      '-vf',
      vf,
      '-frames:v',
      '1',
      outPath,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

function resolveCropSourcePath(params: {
  cropFrom: string;
  setOutDir: string;
  masterWidePath: string;
  knownAngleNames: Set<string>;
  refBaseDirs: string[];
}): string {
  const { cropFrom, setOutDir, masterWidePath, knownAngleNames, refBaseDirs } =
    params;
  const trimmed = cropFrom.trim();
  if (trimmed === 'master_wide' || trimmed === 'master') {
    return masterWidePath;
  }
  const normalizedName = trimmed.replace(/^angle_/, '').replace(/\.png$/i, '');
  if (knownAngleNames.has(normalizedName)) {
    return path.join(setOutDir, `angle_${normalizedName}.png`);
  }
  return resolveAssetRefPath(trimmed, refBaseDirs);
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
  const batch = Boolean(opts.batch);
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const onlySet = parseOnlyFilter(opts.only);
  const masterSize = setBible.masterSize ?? project.keyframeSize;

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
    imageSize: masterSize,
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
        if (batch) {
          await generateImagesBatchNB3({
            apiKey: opts.apiKey,
            model: project.keyframeModel,
            displayName: `cinema-set-master-${paths.slug}-${setBible.locationId}`,
            items: [
              {
                key: `set-master:${setBible.locationId}`,
                prompt: masterPrompt,
                outPath: masterWidePath,
                aspectRatio: project.aspectRatio,
                imageSize: masterSize,
                refs: baseRefs,
                mockLabel: `set:${setBible.locationId}:master_wide`,
              },
            ],
            mock,
            fetchImpl: opts.fetchImpl,
          });
        } else {
          await generateKeyframeNB21({
            apiKey: opts.apiKey,
            prompt: masterPrompt,
            outPath: masterWidePath,
            aspectRatio: project.aspectRatio,
            imageSize: masterSize,
            model: project.keyframeModel,
            refs: baseRefs,
            mock,
            mockLabel: `set:${setBible.locationId}:master_wide`,
            fetchImpl: opts.fetchImpl,
          });
        }
        writeCacheEntry(masterWidePath, masterCacheKey, {
          stage: 'set-master',
          locationId: setBible.locationId,
          imageSize: masterSize,
          ...(batch ? { batch: true } : {}),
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

  // Phase 2: AI-generated camera angles in parallel chained via master_wide's interaction_id
  const allAngleEntries = Object.entries(setBible.cameraAngles ?? {});
  const knownAngleNames = new Set(allAngleEntries.map(([name]) => name));

  const selectedCropAngles: Array<[string, SetCropCameraAngle]> = [];
  const requiredParentAngleNames = new Set<string>();
  for (const [angleName, angleSpec] of allAngleEntries) {
    if (!isCropCameraAngle(angleSpec)) continue;
    const isSelected =
      !onlySet || onlySet.has(angleName) || onlySet.has(`angle_${angleName}`);
    if (!isSelected) continue;
    selectedCropAngles.push([angleName, angleSpec]);
    const parentName = angleSpec.cropFrom
      .trim()
      .replace(/^angle_/, '')
      .replace(/\.png$/i, '');
    if (knownAngleNames.has(parentName)) {
      const parentOutPath = path.join(setOutDir, `angle_${parentName}.png`);
      if (!fs.existsSync(parentOutPath)) {
        requiredParentAngleNames.add(parentName);
      }
    }
  }

  const aiAngleEntries: Array<[string, SetAiCameraAngle]> = [];
  for (const [angleName, angleSpec] of allAngleEntries) {
    if (isCropCameraAngle(angleSpec)) continue;
    const isSelected =
      !onlySet ||
      onlySet.has(angleName) ||
      onlySet.has(`angle_${angleName}`) ||
      requiredParentAngleNames.has(angleName);
    if (isSelected) {
      aiAngleEntries.push([angleName, angleSpec]);
    }
  }

  const rawMasterId =
    dryRun || aiAngleEntries.length === 0
      ? undefined
      : readInteractionId(masterWidePath);
  const masterInteractionId = isChainableInteractionId(rawMasterId)
    ? rawMasterId
    : undefined;
  const masterSha =
    dryRun || aiAngleEntries.length === 0
      ? 'dry-run'
      : sha256File(masterWidePath);

  const anglePendingBatch: Array<{
    req: BatchImageRequestItem;
    cacheKey: string;
    angleName: string;
  }> = [];

  const angleItems = await runPool(
    aiAngleEntries,
    concurrency,
    async ([angleName, angleSpec]) => {
      const outPath = path.join(setOutDir, `angle_${angleName}.png`);
      const angleRefs = dedupePaths(
        (angleSpec.refs ?? []).map((ref) =>
          resolveAssetRefPath(ref, refBaseDirs)
        )
      );
      const needsVisualMasterRef =
        batch || (!dryRun && !masterInteractionId);
      const effectiveRefs = needsVisualMasterRef
        ? dedupePaths([masterWidePath, ...angleRefs])
        : angleRefs;
      if (effectiveRefs.length > MAX_NB21_REFS) {
        throw new Error(
          `Set angle "${setBible.locationId}/${angleName}" exceeds max ${MAX_NB21_REFS} reference images (${effectiveRefs.length}).`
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
        previousInteractionId: masterInteractionId ?? 'none',
        masterSha,
        refs: hashRefFiles(effectiveRefs),
        mock,
      });

      if (!force && isCacheHit(outPath, cacheKey)) {
        return {
          id: `angle_${angleName}`,
          label: `Set angle: ${setBible.locationId}/${angleName}`,
          outPath,
          action: 'cached' as const,
          refs: effectiveRefs,
          previousInteractionFrom: masterWidePath,
          promptPreview: angleSpec.prompt.slice(0, 120),
        };
      }

      if (!dryRun) {
        if (batch) {
          anglePendingBatch.push({
            angleName,
            cacheKey,
            req: {
              key: `set-angle:${setBible.locationId}:${angleName}`,
              prompt: fullPrompt,
              outPath,
              aspectRatio: project.aspectRatio,
              imageSize: project.keyframeSize,
              refs: effectiveRefs,
              mockLabel: `set:${setBible.locationId}:angle_${angleName}`,
            },
          });
        } else {
          await generateKeyframeNB21({
            apiKey: opts.apiKey,
            prompt: fullPrompt,
            outPath,
            aspectRatio: project.aspectRatio,
            imageSize: project.keyframeSize,
            model: project.keyframeModel,
            refs: effectiveRefs,
            previousInteractionId: masterInteractionId,
            mock,
            mockLabel: `set:${setBible.locationId}:angle_${angleName}`,
            fetchImpl: opts.fetchImpl,
          });
          writeCacheEntry(outPath, cacheKey, {
            stage: 'set-angle',
            locationId: setBible.locationId,
            angleName,
            previousInteractionId: masterInteractionId,
          });
        }
      }

      return {
        id: `angle_${angleName}`,
        label: `Set angle: ${setBible.locationId}/${angleName}`,
        outPath,
        action: 'generate' as const,
        refs: effectiveRefs,
        previousInteractionFrom: masterWidePath,
        promptPreview: angleSpec.prompt.slice(0, 120),
      };
    }
  );

  if (!dryRun && batch && anglePendingBatch.length > 0) {
    await generateImagesBatchNB3({
      apiKey: opts.apiKey,
      model: project.keyframeModel,
      displayName: `cinema-set-angles-${paths.slug}-${setBible.locationId}`,
      items: anglePendingBatch.map((a) => a.req),
      mock,
      fetchImpl: opts.fetchImpl,
    });
    for (const entry of anglePendingBatch) {
      writeCacheEntry(entry.req.outPath, entry.cacheKey, {
        stage: 'set-angle',
        locationId: setBible.locationId,
        angleName: entry.angleName,
        previousInteractionId: masterInteractionId,
        batch: true,
      });
    }
  }

  items.push(...angleItems);

  // Phase 3: Deterministic optical crop angles (zero drift; optional NB3 `upscale` detail recovery)
  for (const [angleName, cropSpec] of selectedCropAngles) {
    const outPath = path.join(setOutDir, `angle_${angleName}.png`);
    const srcPath = resolveCropSourcePath({
      cropFrom: cropSpec.cropFrom,
      setOutDir,
      masterWidePath,
      knownAngleNames,
      refBaseDirs,
    });

    if (!dryRun && !fs.existsSync(srcPath)) {
      throw new Error(
        `Missing cropFrom source for set angle "${setBible.locationId}/${angleName}": ${srcPath}`
      );
    }

    const srcSha = fs.existsSync(srcPath) ? sha256File(srcPath) : 'pending';
    const cropCacheKey = sha256Object({
      stage: cropSpec.upscale ? 'set-angle-crop-upscale' : 'set-angle-crop',
      locationId: setBible.locationId,
      angleName,
      cropFrom: cropSpec.cropFrom,
      crop: cropSpec.crop,
      ...(cropSpec.upscale
        ? { upscale: cropSpec.upscale, model: project.keyframeModel, mock }
        : {}),
      srcSha,
    });

    const promptPreview = cropSpec.upscale
      ? `Optical crop + NB3 upscale (${cropSpec.upscale}) from ${cropSpec.cropFrom} (${cropSpec.crop.x}, ${cropSpec.crop.y}, ${cropSpec.crop.w}×${cropSpec.crop.h})`
      : `Optical crop from ${cropSpec.cropFrom} (${cropSpec.crop.x}, ${cropSpec.crop.y}, ${cropSpec.crop.w}×${cropSpec.crop.h})`;

    if (!force && srcSha !== 'pending' && isCacheHit(outPath, cropCacheKey)) {
      items.push({
        id: `angle_${angleName}`,
        label: `Set optical crop: ${setBible.locationId}/${angleName}`,
        outPath,
        action: 'cached',
        refs: [srcPath],
        promptPreview,
      });
      continue;
    }

    if (!dryRun) {
      if (cropSpec.upscale) {
        const rawCropTmp = path.join(
          os.tmpdir(),
          `mp-cinema-crop-${process.pid}-${crypto.randomBytes(4).toString('hex')}.png`
        );
        try {
          renderOpticalCropAngle({
            srcPath,
            outPath: rawCropTmp,
            crop: cropSpec.crop,
            nativeCropOnly: true,
          });
          await upscaleImageNB3({
            apiKey: opts.apiKey,
            inputPath: rawCropTmp,
            outPath,
            targetSize: cropSpec.upscale,
            model: project.keyframeModel,
            mock,
            fetchImpl: opts.fetchImpl,
          });
        } finally {
          fs.rmSync(rawCropTmp, { force: true });
        }
      } else {
        renderOpticalCropAngle({
          srcPath,
          outPath,
          crop: cropSpec.crop,
        });
      }
      writeCacheEntry(outPath, cropCacheKey, {
        stage: cropSpec.upscale ? 'set-angle-crop-upscale' : 'set-angle-crop',
        locationId: setBible.locationId,
        angleName,
        cropFrom: cropSpec.cropFrom,
        crop: cropSpec.crop,
        ...(cropSpec.upscale ? { upscale: cropSpec.upscale } : {}),
      });
    }

    items.push({
      id: `angle_${angleName}`,
      label: `Set optical crop: ${setBible.locationId}/${angleName}`,
      outPath,
      action: 'generate',
      refs: [srcPath],
      promptPreview,
    });
  }

  return summarizeStagePlan('set', paths.slug, setOutDir, items, {
    dryRun,
    mock,
  });
}
