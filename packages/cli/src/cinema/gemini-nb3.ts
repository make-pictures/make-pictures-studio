import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  MAX_IMAGE_REFS,
  type DensePerceptionMapType,
  type ImageAspectRatio,
  type ImageBackground,
  type ImageThinkingLevel,
  type KeyframeSize,
  type UpscaleTargetSize,
} from './schemas';
import { sha256File } from './cache';
import { NO_RASTER_TEXT_GUARD_CLAUSE } from '../utils/gemini-env';
import {
  decodeBitmapToRgbaViaFfmpeg,
  writeRgbaPngViaFfmpeg,
} from '../utils/cli-helpers';
import {
  GEMINI_API_BASE,
  GEMINI_API_REVISION,
  PNG_MAGIC,
  detectImageMimeType,
  downloadFromUri,
  encodeImageInputParts,
  fetchJson,
  finalizeImageResult,
  findAllMediaOutputs,
  findMediaOutput,
  generateMockPng,
  getAspectDimensions,
  probeMediaInfo,
  resolveApiKey,
  resolveMediaBytes,
  sanitizeSecretText,
  sleep,
  submitAndPollInteraction,
  uploadFileToGemini,
  writePngNormalized,
  type FetchLike,
  type KeyframeResult,
  type UploadedGeminiFile,
} from './gemini-transport';
import { generateImageNB3 } from './gemini-client';

export interface SegmentObjectNB3Options {
  apiKey?: string;
  inputPath: string;
  outPath: string;
  subject?: string;
  imageSize?: KeyframeSize;
  model?: string;
  thinkingLevel?: ImageThinkingLevel;
  timeoutSec?: number;
  pollIntervalMs?: number;
  writeMeta?: boolean;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

/**
 * Isolates a foreground subject from an existing image onto a native RGBA transparent PNG
 * using Nano Banana 3 Object Segmentation (`background: "transparent"`).
 * Omits `aspect_ratio` so NB3 preserves the input image's exact aspect ratio.
 */
export async function segmentObjectNB3(
  opts: SegmentObjectNB3Options
): Promise<KeyframeResult> {
  if (!fs.existsSync(opts.inputPath)) {
    throw new Error(
      `Segmentation input image does not exist: ${opts.inputPath}`
    );
  }
  const cleanSubject = opts.subject?.trim();
  const prompt = cleanSubject
    ? `Segment and isolate ONLY "${cleanSubject}" from the reference image onto a completely transparent background. Preserve exact original silhouette, lighting, colors, textures, and fine edges (hair, fur, glass, foliage). Keep original subject framing with zero white outline, zero outer glow, zero drop shadow, and zero residual background.`
    : 'Segment and isolate the primary foreground subject from the reference image onto a completely transparent background. Preserve exact original silhouette, lighting, colors, textures, and fine edges (hair, fur, glass, foliage). Keep original subject framing with zero white outline, zero outer glow, zero drop shadow, and zero residual background.';

  if (opts.mock) {
    const srcInfo = probeMediaInfo(opts.inputPath);
    generateMockPng(
      opts.outPath,
      `seg:${path.basename(opts.outPath, path.extname(opts.outPath))}`,
      '1:1',
      {
        transparent: true,
        width: srcInfo.width || 1024,
        height: srcInfo.height || 1024,
      }
    );
    return finalizeImageResult({
      outPath: opts.outPath,
      interactionId: `mock-nb3-seg-${sha256File(opts.outPath).slice(0, 12)}`,
      model: opts.model || DEFAULT_GEMINI_IMAGE_MODEL,
      mock: true,
      writeMeta: Boolean(opts.writeMeta),
      metaFields: {
        background: 'transparent',
        mime_type: 'image/png',
        image_size: opts.imageSize ?? '2K',
        refs: [opts.inputPath],
      },
      apiKey: opts.apiKey,
    });
  }

  return generateImageNB3({
    apiKey: opts.apiKey,
    prompt,
    outPath: opts.outPath,
    refs: [opts.inputPath],
    preserveInputAspectRatio: true,
    imageSize: opts.imageSize ?? '2K',
    background: 'transparent',
    mimeType: 'image/png',
    model: opts.model || DEFAULT_GEMINI_IMAGE_MODEL,
    thinkingLevel: opts.thinkingLevel ?? 'high',
    timeoutSec: opts.timeoutSec ?? 300,
    pollIntervalMs: opts.pollIntervalMs,
    writeMeta: Boolean(opts.writeMeta),
    enforceNoTextGuard: false,
    mock: false,
    fetchImpl: opts.fetchImpl,
  });
}

export interface UpscaleImageNB3Options {
  apiKey?: string;
  inputPath?: string;
  previousInteractionId?: string;
  outPath: string;
  targetSize?: UpscaleTargetSize;
  model?: string;
  autoTwoStep8K?: boolean;
  inlineRefLimitBytes?: number;
  pollIntervalMs?: number;
  timeoutSec?: number;
  writeMeta?: boolean;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

const UPSCALE_LONG_SIDE_PX: Record<UpscaleTargetSize, number> = {
  '2K': 2048,
  '4K': 4096,
  '8K': 8192,
};

function assertValidUpscaleInputDimensions(
  width: number,
  height: number,
  inputPath: string
): void {
  if (width < 16 || height < 16 || width > 16384 || height > 16384) {
    throw new Error(
      `Upscale input "${inputPath}" has unsupported dimensions ${width}x${height} (each side must be between 16 and 16384 px).`
    );
  }
  if (width * height > 8192 * 8192) {
    throw new Error(
      `Upscale input "${inputPath}" (${width}x${height}) exceeds max 8192x8192 pixel budget.`
    );
  }
  const ratio = Math.max(width / height, height / width);
  if (ratio > 8.01) {
    throw new Error(
      `Upscale input "${inputPath}" has unsupported aspect ratio ${ratio.toFixed(2)}:1 (must be <= 8:1).`
    );
  }
}

function isAtLeast2KUpscaleTier(width: number, height: number): boolean {
  const patches = Math.ceil(width / 32) * Math.ceil(height / 32);
  return patches > 2048 || Math.max(width, height) >= 2048;
}

/**
 * Direct upsampling via Nano Banana 3 (`generation_config.image_config.task: "upscale"`).
 * Strictly omits text input and `aspect_ratio` per NB3 API constraints, and automatically
 * performs a two-step `1K -> 2K -> 8K` chain when upscaling a `1K`-tier input to `8K`.
 */
export async function upscaleImageNB3(
  opts: UpscaleImageNB3Options
): Promise<KeyframeResult> {
  if (!opts.inputPath && !opts.previousInteractionId) {
    throw new Error(
      'upscaleImageNB3 requires either inputPath or previousInteractionId.'
    );
  }
  const targetSize: UpscaleTargetSize = opts.targetSize ?? '2K';
  const model = opts.model || DEFAULT_GEMINI_IMAGE_MODEL;
  const shouldWriteMeta = opts.writeMeta !== false;

  let effectiveInputPath = opts.inputPath;
  let effectivePrevId = opts.previousInteractionId;
  let temp2KPath: string | undefined;

  if (effectiveInputPath) {
    if (!fs.existsSync(effectiveInputPath)) {
      throw new Error(
        `Upscale input image does not exist: ${effectiveInputPath}`
      );
    }
    const inputInfo = probeMediaInfo(effectiveInputPath);
    assertValidUpscaleInputDimensions(
      inputInfo.width,
      inputInfo.height,
      effectiveInputPath
    );

    if (
      targetSize === '8K' &&
      !isAtLeast2KUpscaleTier(inputInfo.width, inputInfo.height)
    ) {
      if (opts.autoTwoStep8K === false) {
        throw new Error(
          `Nano Banana 3 8K upsampling requires at least a 2K-tier input (got ${inputInfo.width}x${inputInfo.height}). Upscale to 2K first or leave autoTwoStep8K enabled.`
        );
      }
      temp2KPath = path.join(
        os.tmpdir(),
        `mp-nb3-upscale-2k-${process.pid}-${crypto.randomBytes(4).toString('hex')}.png`
      );
      await upscaleImageNB3({
        ...opts,
        inputPath: effectiveInputPath,
        previousInteractionId: undefined,
        outPath: temp2KPath,
        targetSize: '2K',
        writeMeta: false,
      });
      effectiveInputPath = temp2KPath;
      effectivePrevId = undefined;
    }
  }

  try {
    if (opts.mock) {
      fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
      if (effectiveInputPath) {
        const inputInfo = probeMediaInfo(effectiveInputPath);
        const targetLong = UPSCALE_LONG_SIDE_PX[targetSize];
        const scale = Math.max(
          1,
          targetLong / Math.max(inputInfo.width, inputInfo.height)
        );
        const outW = Math.max(2, Math.round((inputInfo.width * scale) / 2) * 2);
        const outH = Math.max(
          2,
          Math.round((inputInfo.height * scale) / 2) * 2
        );
        execFileSync(
          'ffmpeg',
          [
            '-y',
            '-v',
            'error',
            '-i',
            effectiveInputPath,
            '-vf',
            `scale=${outW}:${outH}:flags=lanczos`,
            '-frames:v',
            '1',
            '-pix_fmt',
            'rgba',
            opts.outPath,
          ],
          { stdio: 'pipe' }
        );
      } else {
        generateMockPng(opts.outPath, `upscale:${targetSize}`, '16:9');
      }
      return finalizeImageResult({
        outPath: opts.outPath,
        interactionId: `mock-nb3-upscale-${sha256File(opts.outPath).slice(0, 12)}`,
        model,
        mock: true,
        writeMeta: shouldWriteMeta,
        metaFields: {
          previous_interaction_id: effectivePrevId,
          task: 'upscale',
          image_size: targetSize,
          input: opts.inputPath,
        },
        apiKey: opts.apiKey,
      });
    }

    const apiKey = resolveApiKey(opts.apiKey);
    const fetchImpl = opts.fetchImpl ?? fetch;

    const inputParts = effectiveInputPath
      ? await encodeImageInputParts({
          files: [{ filePath: effectiveInputPath }],
          apiKey,
          fetchImpl,
          inlineRefLimitBytes: opts.inlineRefLimitBytes,
          pollIntervalMs: opts.pollIntervalMs,
        })
      : [];

    const requestBody: Record<string, unknown> = {
      model,
      ...(inputParts.length > 0 ? { input: inputParts } : {}),
      ...(effectivePrevId ? { previous_interaction_id: effectivePrevId } : {}),
      generation_config: {
        image_config: {
          task: 'upscale',
        },
      },
      response_format: {
        type: 'image',
        image_size: targetSize,
        mime_type: 'image/png',
      },
    };

    const { completed, interactionId } = await submitAndPollInteraction({
      requestBody,
      apiKey,
      fetchImpl,
      pollIntervalMs: opts.pollIntervalMs,
      timeoutSec: opts.timeoutSec,
      label: `upscale (${model})`,
    });

    const imageBytes = await resolveMediaBytes(
      findMediaOutput(completed, 'image'),
      apiKey,
      fetchImpl
    );
    if (!imageBytes) {
      throw new Error(
        `Gemini upscale interaction ${interactionId} (${model}) did not return image outputs.`
      );
    }

    writePngNormalized(imageBytes, opts.outPath);
    return finalizeImageResult({
      outPath: opts.outPath,
      interactionId,
      model,
      mock: false,
      writeMeta: shouldWriteMeta,
      metaFields: {
        previous_interaction_id: effectivePrevId,
        task: 'upscale',
        image_size: targetSize,
        input: opts.inputPath,
      },
      apiKey: opts.apiKey,
    });
  } finally {
    if (temp2KPath) {
      fs.rmSync(temp2KPath, { force: true });
    }
  }
}

export interface EditImageWithMaskNB3Options {
  apiKey?: string;
  baseImagePath: string;
  maskPath: string;
  prompt: string;
  outPath: string;
  extraRefs?: string[];
  imageSize?: KeyframeSize;
  model?: string;
  thinkingLevel?: ImageThinkingLevel;
  inlineRefLimitBytes?: number;
  pollIntervalMs?: number;
  timeoutSec?: number;
  writeMeta?: boolean;
  enforceNoTextGuard?: boolean;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

/**
 * Validates hard-mask invariants enforced by Nano Banana 3:
 * - mask must be a valid PNG file (JPEG masks return 400 INVALID_ARGUMENT)
 * - mask dimensions must match base_image dimensions exactly
 * - mask must contain at least one editable white pixel (> 127)
 * - base_image must be >= 512x512 and <= 8:1 aspect ratio
 */
export function validateHardMaskInputs(
  baseImagePath: string,
  maskPath: string
): { width: number; height: number; editablePixelCount: number } {
  if (!fs.existsSync(baseImagePath)) {
    throw new Error(`Hard-mask base image does not exist: ${baseImagePath}`);
  }
  if (!fs.existsSync(maskPath)) {
    throw new Error(`Hard-mask PNG file does not exist: ${maskPath}`);
  }
  const maskBytes = fs.readFileSync(maskPath);
  if (maskBytes.length < 8 || !maskBytes.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error(
      `Hard-mask file "${maskPath}" must be a PNG image (image/png). JPEG masks are rejected by Nano Banana 3.`
    );
  }

  const baseInfo = probeMediaInfo(baseImagePath);
  const maskDecoded = decodeBitmapToRgbaViaFfmpeg(maskPath);
  if (
    baseInfo.width !== maskDecoded.width ||
    baseInfo.height !== maskDecoded.height
  ) {
    throw new Error(
      `Hard-mask dimensions (${maskDecoded.width}x${maskDecoded.height}) must exactly match base_image dimensions (${baseInfo.width}x${baseInfo.height}).`
    );
  }
  if (baseInfo.width < 512 || baseInfo.height < 512) {
    throw new Error(
      `Hard-mask base_image (${baseInfo.width}x${baseInfo.height}) must be at least 512x512.`
    );
  }
  const ratio = Math.max(
    baseInfo.width / baseInfo.height,
    baseInfo.height / baseInfo.width
  );
  if (ratio > 8.01) {
    throw new Error(
      `Hard-mask base_image aspect ratio (${ratio.toFixed(2)}:1) exceeds Nano Banana 3 max 8:1.`
    );
  }

  let editablePixelCount = 0;
  const { rgba } = maskDecoded;
  for (let i = 0; i < rgba.length; i += 4) {
    const luma =
      0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
    if (luma > 127) {
      editablePixelCount += 1;
    }
  }
  if (editablePixelCount === 0) {
    throw new Error(
      `Hard-mask PNG "${maskPath}" contains zero editable white pixels (> 127). Paint white over the region to edit and keep preserved pixels black (<= 127).`
    );
  }

  return {
    width: baseInfo.width,
    height: baseInfo.height,
    editablePixelCount,
  };
}

/**
 * Hard mask-based image editing via Nano Banana 3 (`reference_type: "base_image"` + `"mask"`).
 * Strictly preserves every unmasked black pixel (`<= 127`) while regenerating white (`> 127`) regions.
 */
export async function editImageWithMaskNB3(
  opts: EditImageWithMaskNB3Options
): Promise<KeyframeResult> {
  const cleanPrompt = opts.prompt.trim();
  if (!cleanPrompt) {
    throw new Error('Hard-mask edit prompt must not be empty.');
  }

  const extraRefs = opts.extraRefs ?? [];
  if (extraRefs.length + 2 > MAX_IMAGE_REFS) {
    throw new Error(
      `Too many reference images (${extraRefs.length + 2} > ${MAX_IMAGE_REFS}) including base_image and mask.`
    );
  }

  const maskValidation = validateHardMaskInputs(
    opts.baseImagePath,
    opts.maskPath
  );

  const enforceNoText = opts.enforceNoTextGuard !== false;
  const finalPrompt =
    !enforceNoText || cleanPrompt.includes(NO_RASTER_TEXT_GUARD_CLAUSE)
      ? cleanPrompt
      : `${cleanPrompt} ${NO_RASTER_TEXT_GUARD_CLAUSE}`;

  const imageSize: KeyframeSize = opts.imageSize ?? '2K';
  const model = opts.model || DEFAULT_GEMINI_IMAGE_MODEL;
  const thinkingLevel: ImageThinkingLevel = opts.thinkingLevel ?? 'medium';
  const shouldWriteMeta = opts.writeMeta !== false;

  if (opts.mock) {
    fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
    fs.copyFileSync(opts.baseImagePath, opts.outPath);
    return finalizeImageResult({
      outPath: opts.outPath,
      interactionId: `mock-nb3-mask-${sha256File(opts.outPath).slice(0, 12)}`,
      model,
      mock: true,
      writeMeta: shouldWriteMeta,
      metaFields: {
        edit_mode: 'hard_mask',
        image_size: imageSize,
        base_image: opts.baseImagePath,
        mask_path: opts.maskPath,
        editable_pixels: maskValidation.editablePixelCount,
        refs: extraRefs,
      },
      apiKey: opts.apiKey,
    });
  }

  const apiKey = resolveApiKey(opts.apiKey);
  const fetchImpl = opts.fetchImpl ?? fetch;

  const imageParts = await encodeImageInputParts({
    files: [
      {
        filePath: opts.baseImagePath,
        annotations: [
          { type: 'image_metadata', reference_type: 'base_image' },
        ],
      },
      {
        filePath: opts.maskPath,
        forcedMime: 'image/png',
        annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
      },
      ...extraRefs.map((filePath) => ({ filePath })),
    ],
    apiKey,
    fetchImpl,
    inlineRefLimitBytes: opts.inlineRefLimitBytes,
    pollIntervalMs: opts.pollIntervalMs,
  });

  const requestBody: Record<string, unknown> = {
    model,
    input: [...imageParts, { type: 'text', text: finalPrompt }],
    response_modalities: ['text', 'image'],
    response_format: {
      type: 'image',
      mime_type: 'image/png',
      image_size: imageSize,
    },
    generation_config: {
      thinking_level: thinkingLevel,
    },
  };

  const { completed, interactionId } = await submitAndPollInteraction({
    requestBody,
    apiKey,
    fetchImpl,
    pollIntervalMs: opts.pollIntervalMs,
    timeoutSec: opts.timeoutSec,
    label: `hard-mask (${model})`,
  });

  const imageBytes = await resolveMediaBytes(
    findMediaOutput(completed, 'image'),
    apiKey,
    fetchImpl
  );
  if (!imageBytes) {
    throw new Error(
      `Gemini hard-mask interaction ${interactionId} (${model}) did not return image outputs.`
    );
  }

  writePngNormalized(imageBytes, opts.outPath);
  return finalizeImageResult({
    outPath: opts.outPath,
    interactionId,
    model,
    mock: false,
    writeMeta: shouldWriteMeta,
    metaFields: {
      edit_mode: 'hard_mask',
      image_size: imageSize,
      base_image: opts.baseImagePath,
      mask_path: opts.maskPath,
      editable_pixels: maskValidation.editablePixelCount,
      refs: extraRefs,
    },
    apiKey: opts.apiKey,
  });
}

export interface BatchImageRequestItem {
  key: string;
  prompt: string;
  outPath: string;
  aspectRatio?: ImageAspectRatio;
  imageSize?: KeyframeSize;
  background?: ImageBackground;
  refs?: string[];
  thinkingLevel?: ImageThinkingLevel;
  writeMeta?: boolean;
  enforceNoTextGuard?: boolean;
  mockLabel?: string;
}

export interface GenerateImagesBatchNB3Options {
  apiKey?: string;
  model?: string;
  displayName?: string;
  items: BatchImageRequestItem[];
  inlinePayloadLimitBytes?: number;
  pollIntervalMs?: number;
  timeoutSec?: number;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

export const GEMINI_BATCH_INLINE_LIMIT_BYTES = 16 * 1024 * 1024;
const ACTIVE_BATCH_STATES = new Set([
  'BATCH_STATE_UNSPECIFIED',
  'BATCH_STATE_PENDING',
  'BATCH_STATE_RUNNING',
  'JOB_STATE_UNSPECIFIED',
  'JOB_STATE_QUEUED',
  'JOB_STATE_PENDING',
  'JOB_STATE_RUNNING',
]);
const FAILED_BATCH_STATES = new Set([
  'BATCH_STATE_FAILED',
  'BATCH_STATE_CANCELLED',
  'BATCH_STATE_EXPIRED',
  'JOB_STATE_FAILED',
  'JOB_STATE_CANCELLED',
  'JOB_STATE_EXPIRED',
]);

interface BatchGenerateContentResponseItem {
  key?: string;
  metadata?: { key?: string };
  response?: {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { data?: string; mimeType?: string };
          inline_data?: { data?: string; mime_type?: string };
        }>;
      };
    }>;
  };
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: { data?: string; mimeType?: string };
        inline_data?: { data?: string; mime_type?: string };
      }>;
    };
  }>;
  error?: { message?: string };
}

interface BatchJobPayload {
  name?: string;
  state?: string;
  done?: boolean;
  metadata?: {
    state?: string;
    name?: string;
  };
  dest?: {
    inlinedResponses?:
      | BatchGenerateContentResponseItem[]
      | {
          responses?: BatchGenerateContentResponseItem[];
          inlinedResponses?: BatchGenerateContentResponseItem[];
        };
    responsesFile?: string;
    fileName?: string;
  };
  response?: {
    inlinedResponses?:
      | BatchGenerateContentResponseItem[]
      | {
          responses?: BatchGenerateContentResponseItem[];
          inlinedResponses?: BatchGenerateContentResponseItem[];
        };
    responsesFile?: string;
    fileName?: string;
  };
  error?: { message?: string };
}

function extractInlineImageFromBatchItem(
  entry: BatchGenerateContentResponseItem
): string | undefined {
  const candidates = entry.response?.candidates ?? entry.candidates ?? [];
  for (const cand of candidates) {
    for (const part of cand.content?.parts ?? []) {
      const data = part.inlineData?.data ?? part.inline_data?.data;
      if (data) return data;
    }
  }
  return undefined;
}

function normalizeInlinedResponses(
  raw:
    | BatchGenerateContentResponseItem[]
    | {
        responses?: BatchGenerateContentResponseItem[];
        inlinedResponses?: BatchGenerateContentResponseItem[];
      }
    | undefined
): BatchGenerateContentResponseItem[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  return raw.inlinedResponses ?? raw.responses ?? [];
}

/**
 * Submits multiple Nano Banana 3 image generation jobs in a single Gemini Batch API
 * (`:batchGenerateContent`, 50% cost discount), automatically using inline requests
 * below 16 MB or Files API JSONL upload above 16 MB, and polls until completion.
 */
export async function generateImagesBatchNB3(
  opts: GenerateImagesBatchNB3Options
): Promise<Map<string, KeyframeResult>> {
  const results = new Map<string, KeyframeResult>();
  if (opts.items.length === 0) return results;

  const model = opts.model || DEFAULT_GEMINI_IMAGE_MODEL;

  for (const item of opts.items) {
    const refs = item.refs ?? [];
    if (refs.length > MAX_IMAGE_REFS) {
      throw new Error(
        `Batch item "${item.key}" exceeds max ${MAX_IMAGE_REFS} reference images (${refs.length}).`
      );
    }
    if (!item.prompt.trim()) {
      throw new Error(`Batch item "${item.key}" prompt must not be empty.`);
    }
  }

  if (opts.mock) {
    for (const item of opts.items) {
      const aspectRatio: ImageAspectRatio = item.aspectRatio ?? '16:9';
      const imageSize: KeyframeSize = item.imageSize ?? '2K';
      generateMockPng(
        item.outPath,
        item.mockLabel ?? item.key,
        aspectRatio,
        { transparent: item.background === 'transparent' }
      );
      const res = finalizeImageResult({
        outPath: item.outPath,
        interactionId: `batch:mock:${item.key}`,
        model,
        mock: true,
        writeMeta: item.writeMeta !== false,
        metaFields: {
          batch_mode: true,
          batch_key: item.key,
          aspect_ratio: aspectRatio,
          image_size: imageSize,
          ...(item.background ? { background: item.background } : {}),
          refs: item.refs ?? [],
        },
        apiKey: opts.apiKey,
      });
      results.set(item.key, res);
    }
    return results;
  }

  const apiKey = resolveApiKey(opts.apiKey);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const pollIntervalMs = opts.pollIntervalMs ?? 5000;
  const timeoutSec = opts.timeoutSec ?? 3600;
  const inlineLimitBytes =
    opts.inlinePayloadLimitBytes ?? GEMINI_BATCH_INLINE_LIMIT_BYTES;

  const builtRequests: Array<{
    key: string;
    request: Record<string, unknown>;
  }> = [];

  let estimatedBytes = 0;
  for (const item of opts.items) {
    estimatedBytes += Buffer.byteLength(item.prompt, 'utf8');
    for (const refPath of item.refs ?? []) {
      if (!fs.existsSync(refPath)) {
        throw new Error(`Reference image does not exist: ${refPath}`);
      }
      estimatedBytes += Math.ceil((fs.statSync(refPath).size * 4) / 3);
    }
  }
  const useFileBatch = estimatedBytes > inlineLimitBytes;
  const uploadedRefCache = new Map<string, UploadedGeminiFile>();

  for (const item of opts.items) {
    const cleanPrompt = item.prompt.trim();
    const enforceNoText = item.enforceNoTextGuard !== false;
    const finalPrompt =
      !enforceNoText || cleanPrompt.includes(NO_RASTER_TEXT_GUARD_CLAUSE)
        ? cleanPrompt
        : `${cleanPrompt} ${NO_RASTER_TEXT_GUARD_CLAUSE}`;

    const parts: Array<Record<string, unknown>> = [{ text: finalPrompt }];
    for (const refPath of item.refs ?? []) {
      const mimeType = detectImageMimeType(refPath);
      if (useFileBatch) {
        let uploaded = uploadedRefCache.get(refPath);
        if (!uploaded) {
          uploaded = await uploadFileToGemini(apiKey, refPath, mimeType, {
            fetchImpl,
            pollIntervalMs: Math.min(pollIntervalMs, 2000),
          });
          uploadedRefCache.set(refPath, uploaded);
        }
        parts.push({
          fileData: {
            fileUri: uploaded.uri,
            mimeType: uploaded.mimeType,
          },
        });
      } else {
        parts.push({
          inlineData: {
            mimeType,
            data: fs.readFileSync(refPath).toString('base64'),
          },
        });
      }
    }

    const imageConfig: Record<string, unknown> = {
      aspectRatio: item.aspectRatio ?? '16:9',
      imageSize: item.imageSize ?? '2K',
    };
    if (item.background) {
      imageConfig.background = item.background;
      if (item.background === 'transparent') {
        imageConfig.mimeType = 'image/png';
      }
    }

    const thinkingLevel = (item.thinkingLevel ?? 'high').toUpperCase();
    builtRequests.push({
      key: item.key,
      request: {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          thinkingConfig: { thinkingLevel },
          imageConfig,
        },
      },
    });
  }

  let inputConfig: Record<string, unknown>;
  let tmpJsonlPath: string | undefined;
  try {
    if (useFileBatch) {
      tmpJsonlPath = path.join(
        os.tmpdir(),
        `mp-nb3-batch-${process.pid}-${crypto.randomBytes(4).toString('hex')}.jsonl`
      );
      const jsonlBody = `${builtRequests
        .map((r) => JSON.stringify({ key: r.key, request: r.request }))
        .join('\n')}\n`;
      fs.writeFileSync(tmpJsonlPath, jsonlBody, 'utf8');
      const uploadedJsonl = await uploadFileToGemini(
        apiKey,
        tmpJsonlPath,
        'application/jsonl',
        { fetchImpl, pollIntervalMs: Math.min(pollIntervalMs, 2000) }
      );
      inputConfig = { fileName: uploadedJsonl.name };
    } else {
      inputConfig = {
        requests: {
          requests: builtRequests.map((r) => ({
            request: r.request,
            metadata: { key: r.key },
          })),
        },
      };
    }

    const submitUrl = `${GEMINI_API_BASE}/v1beta/models/${encodeURIComponent(
      model
    )}:batchGenerateContent`;
    let batchState = await fetchJson<BatchJobPayload>(
      submitUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Api-Revision': GEMINI_API_REVISION,
        },
        body: JSON.stringify({
          batch: {
            displayName:
              opts.displayName ?? `make-pictures-nb3-batch-${Date.now()}`,
            inputConfig,
          },
        }),
      },
      apiKey,
      fetchImpl
    );

    const batchName = batchState.name || batchState.metadata?.name || '';
    const deadline = Date.now() + timeoutSec * 1000;
    const getJobState = (job: BatchJobPayload): string =>
      job.state || job.metadata?.state || '';

    while (
      !batchState.done &&
      (ACTIVE_BATCH_STATES.has(getJobState(batchState)) ||
        (!getJobState(batchState) && !batchState.response && !batchState.dest))
    ) {
      if (!batchName) {
        throw new Error('Gemini Batch API response is missing batch job name.');
      }
      if (Date.now() > deadline) {
        throw new Error(
          `Gemini batch job ${batchName} timed out after ${timeoutSec}s.`
        );
      }
      await sleep(pollIntervalMs);
      const pollUrl = `${GEMINI_API_BASE}/v1beta/${batchName.replace(/^\/+/, '')}`;
      batchState = await fetchJson<BatchJobPayload>(
        pollUrl,
        {
          method: 'GET',
          headers: { 'Api-Revision': GEMINI_API_REVISION },
        },
        apiKey,
        fetchImpl
      );
    }

    const finalState = getJobState(batchState);
    if (FAILED_BATCH_STATES.has(finalState) || batchState.error?.message) {
      throw new Error(
        `Gemini batch job ${batchName || 'unknown'} failed (${finalState || 'error'}): ${sanitizeSecretText(
          batchState.error?.message || finalState,
          apiKey
        )}`
      );
    }

    let responseEntries = normalizeInlinedResponses(
      batchState.response?.inlinedResponses ?? batchState.dest?.inlinedResponses
    );

    const responsesFile =
      batchState.response?.responsesFile ??
      batchState.response?.fileName ??
      batchState.dest?.responsesFile ??
      batchState.dest?.fileName;

    if (responseEntries.length === 0 && responsesFile) {
      const normalizedFile = responsesFile.replace(/^\/+/, '');
      const downloadUrl = `${GEMINI_API_BASE}/download/v1beta/${normalizedFile}:download?alt=media`;
      const rawJsonl = (
        await downloadFromUri(downloadUrl, apiKey, fetchImpl)
      ).toString('utf8');
      responseEntries = rawJsonl
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line) as BatchGenerateContentResponseItem);
    }

    if (responseEntries.length === 0) {
      throw new Error(
        `Gemini batch job ${batchName || 'unknown'} completed with zero responses.`
      );
    }

    const hasAnyExplicitKey = responseEntries.some((entry) =>
      Boolean(entry.key ?? entry.metadata?.key)
    );
    const byKey = new Map<string, BatchGenerateContentResponseItem>();
    responseEntries.forEach((entry, idx) => {
      const explicitKey = entry.key ?? entry.metadata?.key;
      const key = explicitKey ?? (!hasAnyExplicitKey ? opts.items[idx]?.key : undefined);
      if (key) byKey.set(key, entry);
    });

    for (let idx = 0; idx < opts.items.length; idx += 1) {
      const item = opts.items[idx]!;
      const entry = hasAnyExplicitKey
        ? byKey.get(item.key)
        : byKey.get(item.key) ?? responseEntries[idx];
      if (!entry) {
        throw new Error(
          `Gemini batch job ${batchName} did not return a response for item "${item.key}".`
        );
      }
      if (entry.error?.message) {
        throw new Error(
          `Gemini batch item "${item.key}" failed: ${sanitizeSecretText(
            entry.error.message,
            apiKey
          )}`
        );
      }
      const b64 = extractInlineImageFromBatchItem(entry);
      if (!b64) {
        throw new Error(
          `Gemini batch item "${item.key}" did not include image data.`
        );
      }
      writePngNormalized(Buffer.from(b64, 'base64'), item.outPath);
      const interactionId = `batch:${batchName || 'inline'}:${item.key}`;
      const res = finalizeImageResult({
        outPath: item.outPath,
        interactionId,
        model,
        mock: false,
        writeMeta: item.writeMeta !== false,
        metaFields: {
          batch_mode: true,
          batch_name: batchName || 'inline',
          batch_key: item.key,
          aspect_ratio: item.aspectRatio ?? '16:9',
          image_size: item.imageSize ?? '2K',
          ...(item.background ? { background: item.background } : {}),
          refs: item.refs ?? [],
        },
        apiKey: opts.apiKey,
      });
      results.set(item.key, res);
    }

    return results;
  } finally {
    if (tmpJsonlPath) {
      fs.rmSync(tmpJsonlPath, { force: true });
    }
  }
}

export interface DecomposedLayerEntry {
  index: number;
  role: 'background' | 'midground' | 'foreground';
  file: string;
  absPath: string;
  depth: number;
  width: number;
  height: number;
  hasAlpha: boolean;
}

export interface DecomposeImageLayersNB3Options {
  apiKey?: string;
  inputPath: string;
  outDir: string;
  layerCount?: number;
  prompt?: string;
  imageSize?: KeyframeSize;
  model?: string;
  thinkingLevel?: ImageThinkingLevel;
  preserveOriginalBgOutsideFg?: boolean;
  bgBlendDilationPx?: number;
  inlineRefLimitBytes?: number;
  pollIntervalMs?: number;
  timeoutSec?: number;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

export interface DecomposeImageLayersNB3Result {
  outDir: string;
  manifestPath: string;
  interactionId: string;
  model: string;
  width: number;
  height: number;
  layers: DecomposedLayerEntry[];
  preservedOriginalBg: boolean;
  mock: boolean;
}

/**
 * Blends original background pixels back into Layer 0 everywhere outside a dilated
 * union alpha mask of foreground layers (1..N), preventing subtle background drift
 * as recommended in the Nano Banana 3 Layer Decomposition specification.
 */
export function blendOriginalBackgroundOutsideForeground(
  originalRgba: Uint8ClampedArray,
  layer0Rgba: Uint8ClampedArray,
  foregroundRgbas: Uint8ClampedArray[],
  width: number,
  height: number,
  dilationPx = 6
): Uint8ClampedArray {
  const total = width * height;
  const fgMask = new Uint8Array(total);
  for (const fg of foregroundRgbas) {
    if (fg.length < total * 4) continue;
    for (let i = 0; i < total; i += 1) {
      if (fg[i * 4 + 3]! > 12) {
        fgMask[i] = 1;
      }
    }
  }

  const r = Math.max(0, Math.min(32, Math.round(dilationPx)));
  const horiz = new Uint8Array(total);
  if (r === 0) {
    horiz.set(fgMask);
  } else {
    for (let y = 0; y < height; y += 1) {
      const rowOff = y * width;
      let count = 0;
      for (let x = 0; x < Math.min(width, r + 1); x += 1) {
        count += fgMask[rowOff + x]!;
      }
      for (let x = 0; x < width; x += 1) {
        if (count > 0) horiz[rowOff + x] = 1;
        const removeX = x - r;
        const addX = x + r + 1;
        if (removeX >= 0) count -= fgMask[rowOff + removeX]!;
        if (addX < width) count += fgMask[rowOff + addX]!;
      }
    }
  }

  const dilated = new Uint8Array(total);
  if (r === 0) {
    dilated.set(horiz);
  } else {
    for (let x = 0; x < width; x += 1) {
      let count = 0;
      for (let y = 0; y < Math.min(height, r + 1); y += 1) {
        count += horiz[y * width + x]!;
      }
      for (let y = 0; y < height; y += 1) {
        if (count > 0) dilated[y * width + x] = 1;
        const removeY = y - r;
        const addY = y + r + 1;
        if (removeY >= 0) count -= horiz[removeY * width + x]!;
        if (addY < height) count += horiz[addY * width + x]!;
      }
    }
  }

  const out = new Uint8ClampedArray(layer0Rgba.length);
  for (let i = 0; i < total; i += 1) {
    const idx = i * 4;
    if (dilated[i]) {
      out[idx] = layer0Rgba[idx]!;
      out[idx + 1] = layer0Rgba[idx + 1]!;
      out[idx + 2] = layer0Rgba[idx + 2]!;
      out[idx + 3] = 255;
    } else {
      out[idx] = originalRgba[idx]!;
      out[idx + 1] = originalRgba[idx + 1]!;
      out[idx + 2] = originalRgba[idx + 2]!;
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Splits a flat image into 3–6 full-canvas PNG layers (Layer 0 = inpainted background,
 * Layers 1..N = transparent RGBA foreground elements at original position/scale)
 * using Nano Banana 3 Layer Decomposition (`background: "auto"`, `mime_type: "image/png"`).
 */
export async function decomposeImageLayersNB3(
  opts: DecomposeImageLayersNB3Options
): Promise<DecomposeImageLayersNB3Result> {
  if (!fs.existsSync(opts.inputPath)) {
    throw new Error(`Decompose input image does not exist: ${opts.inputPath}`);
  }
  const layerCount = Math.max(3, Math.min(6, Math.round(opts.layerCount ?? 4)));
  const model = opts.model || DEFAULT_GEMINI_IMAGE_MODEL;
  const imageSize: KeyframeSize = opts.imageSize ?? '2K';
  const thinkingLevel: ImageThinkingLevel = opts.thinkingLevel ?? 'high';
  const preserveBg = opts.preserveOriginalBgOutsideFg !== false;

  fs.mkdirSync(opts.outDir, { recursive: true });
  const srcInfo = probeMediaInfo(opts.inputPath);

  const assignLayerRole = (
    idx: number,
    total: number
  ): 'background' | 'midground' | 'foreground' => {
    if (idx === 0) return 'background';
    if (idx === total - 1) return 'foreground';
    return 'midground';
  };

  if (opts.mock) {
    const w = srcInfo.width || 1280;
    const h = srcInfo.height || 720;
    const mockCount = Math.min(layerCount, 4);
    const layers: DecomposedLayerEntry[] = [];

    for (let i = 0; i < mockCount; i += 1) {
      const fileName = i === 0 ? 'layer_0_bg.png' : `layer_${i}.png`;
      const absPath = path.join(opts.outDir, fileName);
      if (i === 0) {
        execFileSync(
          'ffmpeg',
          [
            '-y',
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            `color=c=#1E293B:s=${w}x${h}:d=1`,
            '-frames:v',
            '1',
            '-pix_fmt',
            'rgb24',
            absPath,
          ],
          { stdio: 'pipe' }
        );
      } else {
        const bw = Math.max(16, Math.round(w * (0.45 - i * 0.08)));
        const bh = Math.max(16, Math.round(h * (0.48 - i * 0.06)));
        const bx = Math.max(0, Math.round(w * (0.18 + i * 0.14)));
        const by = Math.max(0, Math.round(h * (0.22 + i * 0.08)));
        const colors = ['#38BDF8', '#F59E0B', '#EC4899', '#10B981'];
        const color = colors[(i - 1) % colors.length]!;
        execFileSync(
          'ffmpeg',
          [
            '-y',
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            `color=c=black@0.0:s=${w}x${h}:d=1,format=rgba`,
            '-f',
            'lavfi',
            '-i',
            `color=c=${color}:s=${bw}x${bh}:d=1,format=rgba`,
            '-filter_complex',
            `[0:v][1:v]overlay=x=${bx}:y=${by}:format=auto`,
            '-frames:v',
            '1',
            '-pix_fmt',
            'rgba',
            absPath,
          ],
          { stdio: 'pipe' }
        );
      }
      const depth =
        mockCount > 1 ? Number((i / (mockCount - 1)).toFixed(3)) : 0;
      layers.push({
        index: i,
        role: assignLayerRole(i, mockCount),
        file: fileName,
        absPath,
        depth,
        width: w,
        height: h,
        hasAlpha: i > 0,
      });
    }

    const interactionId = `mock-nb3-decompose-${sha256File(opts.inputPath).slice(0, 12)}`;
    const manifestPath = path.join(opts.outDir, 'layers.json');
    fs.writeFileSync(
      manifestPath,
      `${JSON.stringify(
        {
          source: path.basename(opts.inputPath),
          model,
          interactionId,
          width: w,
          height: h,
          preservedOriginalBg: false,
          mock: true,
          layers: layers.map(({ absPath: _a, ...rest }) => rest),
        },
        null,
        2
      )}\n`,
      'utf8'
    );

    return {
      outDir: opts.outDir,
      manifestPath,
      interactionId,
      model,
      width: w,
      height: h,
      layers,
      preservedOriginalBg: false,
      mock: true,
    };
  }

  const apiKey = resolveApiKey(opts.apiKey);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const [imgPart] = await encodeImageInputParts({
    files: [{ filePath: opts.inputPath }],
    apiKey,
    fetchImpl,
    inlineRefLimitBytes: opts.inlineRefLimitBytes,
    pollIntervalMs: opts.pollIntervalMs,
  });

  const customGuidance = opts.prompt?.trim() ? ` ${opts.prompt.trim()}` : '';
  const decomposePrompt =
    `Decompose this image into ${layerCount} separate full-canvas raster PNG layers ordered back-to-front. ` +
    `Layer 0 must be the complete clean inpainted background with all foreground subjects removed. ` +
    `Layers 1 through ${layerCount - 1} must each isolate distinct midground/foreground subjects or props onto transparent RGBA backgrounds at their exact original canvas position and scale.${customGuidance}`;

  // NB3 spec: do NOT force background="transparent" (which would make Layer 0 transparent too);
  // use background="auto" + mime_type="image/png".
  const requestBody: Record<string, unknown> = {
    model,
    input: [{ type: 'text', text: decomposePrompt }, imgPart!],
    generation_config: {
      thinking_level: thinkingLevel,
    },
    response_format: {
      type: 'image',
      background: 'auto',
      mime_type: 'image/png',
      image_size: imageSize,
    },
  };

  const { completed, interactionId } = await submitAndPollInteraction({
    requestBody,
    apiKey,
    fetchImpl,
    pollIntervalMs: opts.pollIntervalMs,
    timeoutSec: opts.timeoutSec,
    label: `layer decomposition (${model})`,
  });

  const mediaItems = findAllMediaOutputs(completed, 'image');
  if (mediaItems.length < 2) {
    throw new Error(
      `Gemini layer decomposition interaction ${interactionId} returned ${mediaItems.length} image(s) (expected >= 2 layers).`
    );
  }

  const layers: DecomposedLayerEntry[] = [];
  for (let i = 0; i < mediaItems.length; i += 1) {
    const bytes = await resolveMediaBytes(mediaItems[i]!, apiKey, fetchImpl);
    if (!bytes) {
      if (i === 0) {
        throw new Error(
          `Gemini layer decomposition interaction ${interactionId} failed to resolve background Layer 0 bytes.`
        );
      }
      continue;
    }

    const fileName = i === 0 ? 'layer_0_bg.png' : `layer_${i}.png`;
    const absPath = path.join(opts.outDir, fileName);
    writePngNormalized(bytes, absPath);
    const probed = probeMediaInfo(absPath);
    const depth =
      mediaItems.length > 1
        ? Number((i / (mediaItems.length - 1)).toFixed(3))
        : 0;
    layers.push({
      index: i,
      role: assignLayerRole(i, mediaItems.length),
      file: fileName,
      absPath,
      depth,
      width: probed.width,
      height: probed.height,
      hasAlpha: i > 0,
    });
  }

  if (layers.length < 2) {
    throw new Error(
      `Gemini layer decomposition interaction ${interactionId} decoded only ${layers.length} layer(s) (expected >= 2).`
    );
  }

  let preservedOriginalBg = false;
  if (preserveBg && layers.length >= 2) {
    const bgLayer = layers[0]!;
    if (bgLayer.width === srcInfo.width && bgLayer.height === srcInfo.height) {
      const origDecoded = decodeBitmapToRgbaViaFfmpeg(opts.inputPath);
      const bgDecoded = decodeBitmapToRgbaViaFfmpeg(bgLayer.absPath);
      const fgRgbas: Uint8ClampedArray[] = [];
      for (let i = 1; i < layers.length; i += 1) {
        const fg = decodeBitmapToRgbaViaFfmpeg(layers[i]!.absPath);
        if (fg.width === bgLayer.width && fg.height === bgLayer.height) {
          fgRgbas.push(fg.rgba);
        }
      }
      if (fgRgbas.length > 0) {
        const blended = blendOriginalBackgroundOutsideForeground(
          origDecoded.rgba,
          bgDecoded.rgba,
          fgRgbas,
          bgLayer.width,
          bgLayer.height,
          opts.bgBlendDilationPx ?? 6
        );
        writeRgbaPngViaFfmpeg(
          bgLayer.absPath,
          blended,
          bgLayer.width,
          bgLayer.height
        );
        preservedOriginalBg = true;
      }
    }
  }

  const primaryW = layers[0]?.width ?? srcInfo.width;
  const primaryH = layers[0]?.height ?? srcInfo.height;
  const manifestPath = path.join(opts.outDir, 'layers.json');
  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        source: path.basename(opts.inputPath),
        model,
        interactionId,
        width: primaryW,
        height: primaryH,
        preservedOriginalBg,
        mock: false,
        layers: layers.map(({ absPath: _a, ...rest }) => rest),
      },
      null,
      2
    )}\n`,
    'utf8'
  );

  return {
    outDir: opts.outDir,
    manifestPath,
    interactionId,
    model,
    width: primaryW,
    height: primaryH,
    layers,
    preservedOriginalBg,
    mock: false,
  };
}

export interface GenerateLayeredSvgNB3Options {
  apiKey?: string;
  prompt: string;
  outPath: string;
  previewOutPath?: string;
  aspectRatio?: ImageAspectRatio;
  imageSize?: KeyframeSize;
  model?: string;
  thinkingLevel?: ImageThinkingLevel;
  pollIntervalMs?: number;
  timeoutSec?: number;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

export interface GenerateLayeredSvgNB3Result {
  outPath: string;
  previewOutPath?: string;
  interactionId: string;
  model: string;
  groupCount: number;
  sha256: string;
  mock: boolean;
}

function extractSvgMarkup(raw: string): string | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:svg|xml)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const svgStart = candidate.search(/<(?:svg|\?xml)\b/i);
  const svgEnd = candidate.toLowerCase().lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd === -1 || svgEnd <= svgStart) {
    return null;
  }
  return candidate.slice(svgStart, svgEnd + 6);
}

/**
 * Generates an editable layered SVG (`image/svg+xml` with `<g>` groups) and optional PNG preview
 * using Nano Banana 3 Layered SVG Generation (`generation_config.image_config.task: "svg_layering"`).
 * Strictly single-turn (no `previous_interaction_id`, no tools) per NB3 spec.
 */
export async function generateLayeredSvgNB3(
  opts: GenerateLayeredSvgNB3Options
): Promise<GenerateLayeredSvgNB3Result> {
  const cleanPrompt = opts.prompt.trim();
  if (!cleanPrompt) {
    throw new Error('SVG prompt must not be empty.');
  }
  const aspectRatio: ImageAspectRatio = opts.aspectRatio ?? '16:9';
  const imageSize: KeyframeSize = opts.imageSize ?? '2K';
  const model = opts.model || DEFAULT_GEMINI_IMAGE_MODEL;
  const thinkingLevel: ImageThinkingLevel = opts.thinkingLevel ?? 'medium';

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });

  if (opts.mock) {
    const [w, h] = getAspectDimensions(aspectRatio);
    const mockSvg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n` +
      `  <g id="layer-bg"><rect width="${w}" height="${h}" fill="#F6F3EC" /></g>\n` +
      `  <g id="layer-mid"><circle cx="${Math.round(w * 0.5)}" cy="${Math.round(h * 0.5)}" r="${Math.round(Math.min(w, h) * 0.28)}" fill="#C83E2B" opacity="0.18" /></g>\n` +
      `  <g id="layer-fg"><rect x="${Math.round(w * 0.34)}" y="${Math.round(h * 0.3)}" width="${Math.round(w * 0.32)}" height="${Math.round(h * 0.4)}" rx="24" fill="#1E293B" /></g>\n` +
      `</svg>\n`;
    fs.writeFileSync(opts.outPath, mockSvg, 'utf8');
    if (opts.previewOutPath) {
      generateMockPng(opts.previewOutPath, 'svg-preview', aspectRatio);
    }
    const sha256 = sha256File(opts.outPath);
    return {
      outPath: opts.outPath,
      ...(opts.previewOutPath ? { previewOutPath: opts.previewOutPath } : {}),
      interactionId: `mock-nb3-svg-${sha256.slice(0, 12)}`,
      model,
      groupCount: 3,
      sha256,
      mock: true,
    };
  }

  const apiKey = resolveApiKey(opts.apiKey);
  const fetchImpl = opts.fetchImpl ?? fetch;

  const requestBody: Record<string, unknown> = {
    model,
    input: cleanPrompt,
    response_modalities: ['text', 'image'],
    generation_config: {
      image_config: {
        task: 'svg_layering',
      },
      thinking_level: thinkingLevel,
    },
    response_format: {
      type: 'image',
      aspect_ratio: aspectRatio,
      image_size: imageSize,
    },
  };

  const { completed, interactionId } = await submitAndPollInteraction({
    requestBody,
    apiKey,
    fetchImpl,
    pollIntervalMs: opts.pollIntervalMs,
    timeoutSec: opts.timeoutSec,
    label: `layered SVG (${model})`,
  });

  const svgHits = findAllMediaOutputs(completed, 'svg');
  let svgMarkup: string | null = null;
  for (const hit of svgHits) {
    if (hit.base64) {
      svgMarkup = extractSvgMarkup(
        Buffer.from(hit.base64, 'base64').toString('utf8')
      );
    } else if (hit.uri) {
      const downloaded = await downloadFromUri(hit.uri, apiKey, fetchImpl);
      svgMarkup = extractSvgMarkup(downloaded.toString('utf8'));
    } else if (hit.text) {
      svgMarkup = extractSvgMarkup(hit.text);
    }
    if (svgMarkup) break;
  }

  if (!svgMarkup) {
    throw new Error(
      `Gemini layered SVG interaction ${interactionId} (${model}) did not return valid image/svg+xml markup.`
    );
  }

  fs.writeFileSync(opts.outPath, `${svgMarkup.trim()}\n`, 'utf8');

  let savedPreview: string | undefined;
  if (opts.previewOutPath) {
    const previewBytes = await resolveMediaBytes(
      findMediaOutput(completed, 'image'),
      apiKey,
      fetchImpl
    );
    if (previewBytes) {
      writePngNormalized(previewBytes, opts.previewOutPath);
      savedPreview = opts.previewOutPath;
    }
  }

  const groupMatches = svgMarkup.match(/<g\b/gi);
  const sha256 = sha256File(opts.outPath);

  return {
    outPath: opts.outPath,
    ...(savedPreview ? { previewOutPath: savedPreview } : {}),
    interactionId,
    model,
    groupCount: groupMatches ? groupMatches.length : 0,
    sha256,
    mock: false,
  };
}

export interface GenerateDensePerceptionMapNB3Options {
  apiKey?: string;
  inputPath: string;
  outPath: string;
  mapType: DensePerceptionMapType;
  imageSize?: KeyframeSize;
  model?: string;
  thinkingLevel?: ImageThinkingLevel;
  pollIntervalMs?: number;
  timeoutSec?: number;
  writeMeta?: boolean;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

const DENSE_PERCEPTION_PROMPTS: Record<DensePerceptionMapType, string> = {
  normals:
    'Generate a pixel-aligned OpenGL camera-space 3D surface normal map for this exact input image. Encode unit normals (+x right, +y up, +z toward the camera) directly as lossless RGB where R=(1+nx)/2*255, G=(1+ny)/2*255, B=(1+nz)/2*255. Maintain exact 1:1 pixel alignment with zero cropping, zero text, and zero borders.',
  depth:
    'Generate a pixel-aligned monocular metric depth map for this exact input image. Encode physical depth smoothly from near (0m, darkest) to far (infinity, brightest) with crisp object boundaries and exact 1:1 pixel alignment, zero cropping, zero text, and zero borders.',
  instances:
    'Generate a pixel-aligned dense instance segmentation map for this exact input image. Paint every distinct foreground object instance in a unique solid flat color on a pure black (#000000) background with exact 1:1 pixel alignment, zero cropping, zero text, and zero borders.',
};

/**
 * Generates pixel-aligned dense visual perception maps (`depth`, `normals`, or `instances`)
 * as lossless `image/png` via Nano Banana 3 Promptable Dense Visual Perception.
 * Omits `aspect_ratio` so NB3 preserves exact 1:1 pixel aspect alignment with `inputPath`.
 */
export async function generateDensePerceptionMapNB3(
  opts: GenerateDensePerceptionMapNB3Options
): Promise<KeyframeResult> {
  if (!fs.existsSync(opts.inputPath)) {
    throw new Error(
      `Dense perception input image does not exist: ${opts.inputPath}`
    );
  }
  const model = opts.model || DEFAULT_GEMINI_IMAGE_MODEL;
  const imageSize: KeyframeSize = opts.imageSize ?? '2K';
  const srcInfo = probeMediaInfo(opts.inputPath);

  if (opts.mock) {
    const w = srcInfo.width || 1024;
    const h = srcInfo.height || 1024;
    fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
    const fillHex =
      opts.mapType === 'normals'
        ? '#8080FF'
        : opts.mapType === 'depth'
          ? '#7F7F7F'
          : '#000000';
    const vfArgs =
      opts.mapType === 'instances'
        ? [
            '-vf',
            `drawbox=x=${Math.round(w * 0.25)}:y=${Math.round(h * 0.25)}:w=${Math.round(w * 0.5)}:h=${Math.round(h * 0.5)}:color=#FF2A6D:t=fill`,
          ]
        : [];
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=${fillHex}:s=${w}x${h}:d=1`,
        ...vfArgs,
        '-frames:v',
        '1',
        '-pix_fmt',
        'rgb24',
        opts.outPath,
      ],
      { stdio: 'pipe' }
    );
    return finalizeImageResult({
      outPath: opts.outPath,
      interactionId: `mock-nb3-map-${opts.mapType}-${sha256File(opts.outPath).slice(0, 12)}`,
      model,
      mock: true,
      writeMeta: Boolean(opts.writeMeta),
      metaFields: { map_type: opts.mapType, input: opts.inputPath },
      apiKey: opts.apiKey,
    });
  }

  return generateImageNB3({
    apiKey: opts.apiKey,
    prompt: DENSE_PERCEPTION_PROMPTS[opts.mapType],
    outPath: opts.outPath,
    refs: [opts.inputPath],
    preserveInputAspectRatio: true,
    imageSize,
    background: 'opaque',
    mimeType: 'image/png',
    model,
    thinkingLevel: opts.thinkingLevel ?? 'high',
    timeoutSec: opts.timeoutSec ?? 300,
    pollIntervalMs: opts.pollIntervalMs,
    writeMeta: Boolean(opts.writeMeta),
    enforceNoTextGuard: false,
    mock: false,
    fetchImpl: opts.fetchImpl,
  });
}
