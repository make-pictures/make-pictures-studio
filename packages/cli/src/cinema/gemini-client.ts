import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  DEPRECATED_OMNI_TAG_RE,
  MAX_IMAGE_REFS,
  MAX_NB21_REFS,
  MAX_OMNI_IMAGES,
  type AspectRatio,
  type ImageAspectRatio,
  type KeyframeSize,
  type VideoResolution,
} from './schemas';
import { sha256File } from './cache';
import { NO_RASTER_TEXT_GUARD_CLAUSE } from '../utils/gemini-env';
import {
  detectImageMimeType,
  encodeImageInputParts,
  finalizeImageResult,
  findMediaOutput,
  generateMockMp4,
  generateMockPng,
  isChainableInteractionId,
  probeMediaInfo,
  resolveApiKey,
  resolveMediaBytes,
  submitAndPollInteraction,
  uploadFileToGemini,
  writeMetaFile,
  writePngNormalized,
  type GenerateKeyframeOptions,
  type GenerateVideoOptions,
  type KeyframeResult,
  type OmniVideoResult,
  type UploadedGeminiFile,
} from './gemini-transport';

/**
 * Ensures Omni video prompts bind ordered input images with natural-language frame descriptions.
 */
export function ensureNaturalFrameBinding(
  prompt: string,
  hasLast: boolean,
  extraCount: number
): string {
  const clean = prompt.trim();
  const hasFirstBinding = /\b(?:first|starting|initial)\s+(?:image|frame)\b/i.test(
    clean
  );
  const hasLastBinding =
    !hasLast ||
    /\b(?:second|last|final|ending)\s+(?:image|frame)\b/i.test(clean);

  if (hasFirstBinding && hasLastBinding) {
    return clean;
  }

  const extraClause =
    extraCount > 0
      ? `${hasLast ? ', and' : ' and'} the remaining ${
          extraCount === 1 ? 'image' : 'images'
        } as visual reference for subject and scene consistency`
      : '';

  const binding = hasLast
    ? `Use the first image as the starting frame, the second image as the final frame${extraClause}.`
    : `Use the first image as the starting frame${extraClause}.`;

  if (!clean) return binding;
  const separator = /[.!?]$/.test(clean) ? ' ' : '. ';
  return `${clean}${separator}${binding}`;
}

/**
 * Generates an image/keyframe PNG via Gemini Nano Banana 3 (`gemini-nano-banana-3`)
 * Interactions API (`v1beta`, `Api-Revision: 2026-05-20`) or deterministic offline mock.
 */
export async function generateKeyframeNB21(
  opts: GenerateKeyframeOptions
): Promise<KeyframeResult> {
  const refs = opts.refs ?? [];
  if (refs.length > MAX_IMAGE_REFS) {
    throw new Error(
      `Too many reference images (${refs.length} > ${MAX_NB21_REFS}) for Gemini image generation.`
    );
  }

  const cleanPrompt = opts.prompt.trim();
  if (!cleanPrompt) {
    throw new Error('Keyframe prompt must not be empty.');
  }

  const background = opts.background;
  if (background === 'transparent' && opts.mimeType === 'image/jpeg') {
    throw new Error(
      'Transparent background requires mimeType "image/png" (image/jpeg does not support alpha transparency).'
    );
  }
  const resolvedMimeType =
    opts.mimeType ?? (background === 'transparent' ? 'image/png' : undefined);

  const enforceNoText = opts.enforceNoTextGuard !== false;
  const finalPrompt =
    !enforceNoText || cleanPrompt.includes(NO_RASTER_TEXT_GUARD_CLAUSE)
      ? cleanPrompt
      : `${cleanPrompt} ${NO_RASTER_TEXT_GUARD_CLAUSE}`;

  const preserveAspect = Boolean(opts.preserveInputAspectRatio && !opts.aspectRatio);
  const aspectRatio: ImageAspectRatio | undefined = preserveAspect
    ? undefined
    : (opts.aspectRatio ?? '16:9');
  const imageSize: KeyframeSize = opts.imageSize ?? '2K';
  const model = opts.model || DEFAULT_GEMINI_IMAGE_MODEL;
  const thinkingLevel = opts.thinkingLevel ?? 'high';
  const shouldWriteMeta = opts.writeMeta !== false;
  const chainablePrevId = isChainableInteractionId(opts.previousInteractionId)
    ? opts.previousInteractionId
    : undefined;

  if (opts.mock) {
    const label =
      opts.mockLabel ?? path.basename(opts.outPath, path.extname(opts.outPath));
    generateMockPng(opts.outPath, label, aspectRatio ?? '16:9', {
      transparent: background === 'transparent',
    });
    return finalizeImageResult({
      outPath: opts.outPath,
      interactionId: `mock-nb3-${sha256File(opts.outPath).slice(0, 12)}`,
      model,
      mock: true,
      writeMeta: shouldWriteMeta,
      metaFields: {
        previous_interaction_id: opts.previousInteractionId,
        ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
        image_size: imageSize,
        ...(background ? { background } : {}),
        ...(resolvedMimeType ? { mime_type: resolvedMimeType } : {}),
        refs,
      },
      apiKey: opts.apiKey,
    });
  }

  const apiKey = resolveApiKey(opts.apiKey);
  const fetchImpl = opts.fetchImpl ?? fetch;

  const refParts = await encodeImageInputParts({
    files: refs.map((filePath) => ({ filePath })),
    apiKey,
    fetchImpl,
    inlineRefLimitBytes: opts.inlineRefLimitBytes,
    pollIntervalMs: opts.pollIntervalMs,
  });

  const input =
    refParts.length === 0
      ? finalPrompt
      : [{ type: 'text', text: finalPrompt }, ...refParts];

  const responseFormat: Record<string, unknown> = {
    type: 'image',
    ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
    image_size: imageSize,
    ...(background ? { background } : {}),
    ...(resolvedMimeType ? { mime_type: resolvedMimeType } : {}),
  };

  const requestBody: Record<string, unknown> = {
    model,
    input,
    generation_config: {
      thinking_level: thinkingLevel,
    },
    response_format: responseFormat,
    ...(chainablePrevId ? { previous_interaction_id: chainablePrevId } : {}),
  };

  const { completed, interactionId } = await submitAndPollInteraction({
    requestBody,
    apiKey,
    fetchImpl,
    pollIntervalMs: opts.pollIntervalMs,
    timeoutSec: opts.timeoutSec,
    label: `image (${model})`,
  });

  const imageBytes = await resolveMediaBytes(
    findMediaOutput(completed, 'image'),
    apiKey,
    fetchImpl
  );
  if (!imageBytes) {
    throw new Error(
      `Gemini image interaction ${interactionId} (${model}) did not return image outputs.`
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
      previous_interaction_id: chainablePrevId,
      ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
      image_size: imageSize,
      ...(background ? { background } : {}),
      ...(resolvedMimeType ? { mime_type: resolvedMimeType } : {}),
      refs,
    },
    apiKey: opts.apiKey,
  });
}

/**
 * Canonical Nano Banana 3 image generation helper (alias of `generateKeyframeNB21`).
 */
export const generateImageNB3 = generateKeyframeNB21;

/**
 * Generates an MP4 video clip via Gemini Omni (`gemini-omni-1.2-flash`) or mock generator.
 */
export async function generateVideoOmni(
  opts: GenerateVideoOptions
): Promise<OmniVideoResult> {
  const extraRefs = opts.extraRefs ?? [];
  const orderedImages = [
    opts.firstFrame,
    ...(opts.lastFrame ? [opts.lastFrame] : []),
    ...extraRefs,
  ];
  if (orderedImages.length > MAX_OMNI_IMAGES) {
    throw new Error(
      `Too many images (${orderedImages.length} > ${MAX_OMNI_IMAGES}) for Gemini Omni video generation.`
    );
  }

  const maxDuration = opts.lastFrame ? 10 : 15;
  if (
    !Number.isFinite(opts.durationSec) ||
    opts.durationSec < 3 ||
    opts.durationSec > maxDuration
  ) {
    throw new Error(
      `Invalid Omni durationSec=${opts.durationSec}; expected between 3 and ${maxDuration} seconds${
        opts.lastFrame ? ' when lastFrame is provided' : ''
      }.`
    );
  }

  if (DEPRECATED_OMNI_TAG_RE.test(opts.prompt)) {
    throw new Error(
      'Prompt must not contain deprecated Omni tags (<FIRST_FRAME>, <LAST_FRAME>, <IMAGE_REF_*>, <VIDEO_REF_*>); use natural language frame descriptions instead.'
    );
  }
  if (!opts.prompt.trim()) {
    throw new Error('Video motion prompt must not be empty.');
  }

  const aspectRatio: AspectRatio = opts.aspectRatio ?? '16:9';
  const resolution: VideoResolution = opts.resolution ?? '1080p';
  const model = opts.model || 'gemini-omni-1.2-flash';
  const timeoutSec = opts.timeoutSec ?? 900;
  const pollIntervalMs = opts.pollIntervalMs ?? 5000;
  const boundPrompt = ensureNaturalFrameBinding(
    opts.prompt,
    Boolean(opts.lastFrame),
    extraRefs.length
  );

  if (opts.mock) {
    generateMockMp4(opts.outPath, opts.durationSec, aspectRatio);
    const probed = probeMediaInfo(opts.outPath);
    const sha256 = sha256File(opts.outPath);
    const interactionId = `mock-omni-${sha256.slice(0, 12)}`;
    const metaPath = writeMetaFile(
      opts.outPath,
      {
        interaction_id: interactionId,
        model,
        aspect_ratio: aspectRatio,
        duration_sec: opts.durationSec,
        probed_duration_sec: probed.durationSec,
        resolution,
        width: probed.width,
        height: probed.height,
        has_audio: probed.hasAudio,
        sha256,
        images: orderedImages,
        mock: true,
        created_at: new Date().toISOString(),
      },
      opts.apiKey
    );
    return {
      outPath: opts.outPath,
      metaPath,
      interactionId,
      model,
      width: probed.width,
      height: probed.height,
      durationSec: probed.durationSec || opts.durationSec,
      hasAudio: probed.hasAudio,
      sha256,
      mock: true,
    };
  }

  const apiKey = resolveApiKey(opts.apiKey);
  const fetchImpl = opts.fetchImpl ?? fetch;

  const uploadedFiles: UploadedGeminiFile[] = [];
  for (const imgPath of orderedImages) {
    const uploaded = await uploadFileToGemini(
      apiKey,
      imgPath,
      detectImageMimeType(imgPath),
      { fetchImpl, pollIntervalMs: Math.min(pollIntervalMs, 2000) }
    );
    uploadedFiles.push(uploaded);
  }

  const input = [
    { type: 'text', text: boundPrompt },
    ...uploadedFiles.map((file) => ({
      type: 'image',
      uri: file.uri,
      mime_type: file.mimeType,
    })),
  ];

  const requestBody = {
    model,
    input,
    response_format: {
      type: 'video',
      delivery: 'uri',
      aspect_ratio: aspectRatio,
      duration: `${opts.durationSec}s`,
      resolution,
    },
  };

  const { completed, interactionId } = await submitAndPollInteraction({
    requestBody,
    apiKey,
    fetchImpl,
    pollIntervalMs,
    timeoutSec,
    label: `Omni (${model})`,
  });

  const videoBytes = await resolveMediaBytes(
    findMediaOutput(completed, 'video'),
    apiKey,
    fetchImpl
  );
  if (!videoBytes) {
    throw new Error(
      `Gemini Omni interaction ${interactionId} did not return video outputs.`
    );
  }

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(opts.outPath, videoBytes);

  const probed = probeMediaInfo(opts.outPath);
  const sha256 = sha256File(opts.outPath);
  const metaPath = writeMetaFile(
    opts.outPath,
    {
      interaction_id: interactionId,
      model,
      aspect_ratio: aspectRatio,
      duration_sec: opts.durationSec,
      probed_duration_sec: probed.durationSec,
      resolution,
      width: probed.width,
      height: probed.height,
      has_audio: probed.hasAudio,
      sha256,
      images: orderedImages,
      mock: false,
      created_at: new Date().toISOString(),
    },
    opts.apiKey
  );

  return {
    outPath: opts.outPath,
    metaPath,
    interactionId,
    model,
    width: probed.width,
    height: probed.height,
    durationSec: probed.durationSec || opts.durationSec,
    hasAudio: probed.hasAudio,
    sha256,
    mock: false,
  };
}

export * from './gemini-transport';
export * from './gemini-nb3';
