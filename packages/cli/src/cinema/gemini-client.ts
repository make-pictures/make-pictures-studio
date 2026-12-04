import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEPRECATED_OMNI_TAG_RE,
  MAX_NB21_REFS,
  MAX_OMNI_IMAGES,
  type AspectRatio,
  type KeyframeSize,
  type VideoResolution,
} from './schemas';
import { getMetaPath, sha256File } from './cache';
import { NO_RASTER_TEXT_GUARD_CLAUSE } from '../commands/generate-image';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com';
export const NB21_INLINE_REF_LIMIT_BYTES = 12 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ACTIVE_INTERACTION_STATUSES = new Set([
  'in_progress',
  'pending',
  'queued',
  'running',
]);

export type FetchLike = typeof fetch;

export interface UploadedGeminiFile {
  name: string;
  uri: string;
  mimeType: string;
  state: string;
}

export interface GenerateKeyframeOptions {
  apiKey?: string;
  prompt: string;
  outPath: string;
  aspectRatio?: AspectRatio;
  imageSize?: KeyframeSize;
  model?: string;
  refs?: string[];
  previousInteractionId?: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  inlineRefLimitBytes?: number;
  pollIntervalMs?: number;
  timeoutSec?: number;
  mock?: boolean;
  mockLabel?: string;
  fetchImpl?: FetchLike;
}

export interface KeyframeResult {
  outPath: string;
  metaPath: string;
  interactionId: string;
  model: string;
  width: number;
  height: number;
  sha256: string;
  mock: boolean;
}

export interface GenerateVideoOptions {
  apiKey?: string;
  prompt: string;
  firstFrame: string;
  lastFrame?: string;
  extraRefs?: string[];
  outPath: string;
  aspectRatio?: AspectRatio;
  durationSec: number;
  resolution?: VideoResolution;
  model?: string;
  timeoutSec?: number;
  pollIntervalMs?: number;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

export interface OmniVideoResult {
  outPath: string;
  metaPath: string;
  interactionId: string;
  model: string;
  width: number;
  height: number;
  durationSec: number;
  hasAudio: boolean;
  sha256: string;
  mock: boolean;
}

interface ProbedMediaInfo {
  width: number;
  height: number;
  durationSec: number;
  hasAudio: boolean;
}

interface InteractionOutputItem {
  type?: string;
  mime_type?: string;
  mimeType?: string;
  data?: string;
  uri?: string;
  url?: string;
  image?: { data?: string; uri?: string; url?: string; mime_type?: string };
  video?: { data?: string; uri?: string; url?: string; mime_type?: string };
  inline_data?: { data?: string; mime_type?: string };
  inlineData?: { data?: string; mimeType?: string };
  file_data?: { file_uri?: string; mime_type?: string };
  fileData?: { fileUri?: string; mimeType?: string };
}

interface InteractionPayload {
  id?: string;
  name?: string;
  status?: string;
  outputs?: InteractionOutputItem[];
  error?: { message?: string; code?: number | string };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAspectDimensions(aspectRatio: AspectRatio): [number, number] {
  return aspectRatio === '9:16' ? [720, 1280] : [1280, 720];
}

function detectImageMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

function resolveApiKey(explicitKey?: string): string {
  const key = explicitKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
  if (!key) {
    throw new Error('GEMINI_API_KEY is required when mock mode is disabled.');
  }
  return key;
}

/**
 * Redacts API keys and sensitive query parameters from arbitrary error text.
 */
export function sanitizeSecretText(input: unknown, apiKey?: string): string {
  let text: string;
  if (input instanceof Error) {
    text = input.message;
  } else if (typeof input === 'string') {
    text = input;
  } else if (input === null || input === undefined) {
    text = '';
  } else {
    try {
      text = JSON.stringify(input);
    } catch {
      text = String(input);
    }
  }

  const explicitSecrets = [apiKey?.trim(), process.env.GEMINI_API_KEY?.trim()];
  for (const secret of explicitSecrets) {
    if (!secret) continue;
    if (secret === apiKey?.trim() || secret.length >= 8) {
      text = text.replace(new RegExp(escapeRegExp(secret), 'g'), '[REDACTED_KEY]');
    }
  }

  text = text.replace(/AIza[0-9A-Za-z_-]{25,}/g, '[REDACTED_KEY]');
  text = text.replace(/AQ\.[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]');
  text = text.replace(
    /([?&](?:key|api_key|access_token)=)[^&\s"'<>()]+/gi,
    '$1[REDACTED_KEY]'
  );

  return text;
}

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
    !hasLast || /\b(?:second|last|final|ending)\s+(?:image|frame)\b/i.test(clean);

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
 * Generates a deterministic solid-slate mock PNG frame using ffmpeg.
 */
export function generateMockPng(
  outPath: string,
  label: string,
  aspectRatio: AspectRatio
): void {
  const [width, height] = getAspectDimensions(aspectRatio);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=c=#141b28:s=${width}x${height}:d=1`,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-metadata',
      `comment=${label}`,
      outPath,
    ],
    { stdio: 'pipe' }
  );
}

/**
 * Generates a deterministic mock MP4 clip (with 440 Hz sine audio) using ffmpeg.
 */
export function generateMockMp4(
  outPath: string,
  durationSec: number,
  aspectRatio: AspectRatio
): void {
  const [width, height] = getAspectDimensions(aspectRatio);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=c=#141b28:s=${width}x${height}:r=24:d=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:sample_rate=44100:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { stdio: 'pipe' }
  );
}

function probeMediaInfo(filePath: string): ProbedMediaInfo {
  const stdout = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,width,height,duration:format=duration',
      '-of',
      'json',
      filePath,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      duration?: string;
    }>;
    format?: { duration?: string };
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const hasAudio = streams.some((s) => s.codec_type === 'audio');
  const rawDuration = parsed.format?.duration ?? videoStream?.duration ?? '0';
  const durationSec = Number(rawDuration);

  return {
    width: Number(videoStream?.width ?? 0),
    height: Number(videoStream?.height ?? 0),
    durationSec: Number.isFinite(durationSec) ? durationSec : 0,
    hasAudio,
  };
}

function sanitizeMetaValue(value: unknown, apiKey?: string): unknown {
  if (typeof value === 'string') {
    return sanitizeSecretText(value, apiKey);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetaValue(item, apiKey));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>
    )) {
      if (entry === undefined) continue;
      out[key] = sanitizeMetaValue(entry, apiKey);
    }
    return out;
  }
  return value;
}

function writeMetaFile(
  artifactPath: string,
  payload: Record<string, unknown>,
  apiKey?: string
): string {
  const metaPath = getMetaPath(artifactPath);
  const sanitizedPayload = sanitizeMetaValue(payload, apiKey);
  fs.mkdirSync(path.dirname(metaPath), { recursive: true });
  fs.writeFileSync(
    metaPath,
    `${JSON.stringify(sanitizedPayload, null, 2)}\n`,
    'utf8'
  );
  return metaPath;
}

async function fetchJson<T>(
  url: string,
  init: RequestInit,
  apiKey: string,
  fetchImpl: FetchLike
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch (err) {
    throw new Error(`Gemini request failed: ${sanitizeSecretText(err, apiKey)}`);
  }

  const rawText = await response.text();
  let parsed: unknown = {};
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      if (response.ok) {
        throw new Error(
          `Gemini API returned invalid JSON (${response.status}): ${sanitizeSecretText(
            rawText.slice(0, 240),
            apiKey
          )}`
        );
      }
    }
  }

  if (!response.ok) {
    const errMessage =
      parsed &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      parsed.error &&
      typeof parsed.error === 'object' &&
      'message' in parsed.error &&
      typeof parsed.error.message === 'string'
        ? parsed.error.message
        : rawText.slice(0, 240) || response.statusText;
    throw new Error(
      `Gemini API error (${response.status}): ${sanitizeSecretText(errMessage, apiKey)}`
    );
  }

  return parsed as T;
}

async function downloadFromUri(
  uri: string,
  apiKey: string,
  fetchImpl: FetchLike
): Promise<Buffer> {
  const target = new URL(uri);
  const headers: Record<string, string> = {};
  if (target.hostname === 'generativelanguage.googleapis.com') {
    headers['x-goog-api-key'] = apiKey;
    if (!target.searchParams.has('alt')) {
      target.searchParams.set('alt', 'media');
    }
  }

  let response: Response;
  try {
    response = await fetchImpl(target.toString(), { method: 'GET', headers });
  } catch (err) {
    throw new Error(
      `Gemini media download failed: ${sanitizeSecretText(err, apiKey)}`
    );
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(
      `Gemini media download error (${response.status}): ${sanitizeSecretText(
        body.slice(0, 240) || response.statusText,
        apiKey
      )}`
    );
  }

  return Buffer.from(await response.arrayBuffer());
}

/**
 * Uploads a local media file to the Gemini Files API via multipart upload and polls until ACTIVE.
 */
export async function uploadFileToGemini(
  apiKey: string,
  filePath: string,
  mimeType: string,
  options?: {
    fetchImpl?: FetchLike;
    pollIntervalMs?: number;
    timeoutSec?: number;
  }
): Promise<UploadedGeminiFile> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Input file does not exist: ${filePath}`);
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const pollIntervalMs = options?.pollIntervalMs ?? 1000;
  const timeoutMs = (options?.timeoutSec ?? 120) * 1000;
  const boundary = `mp-cinema-${crypto.randomBytes(12).toString('hex')}`;
  const fileBytes = fs.readFileSync(filePath);

  const metadataPart = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify({
        file: {
          display_name: path.basename(filePath),
          mime_type: mimeType,
        },
      })}\r\n`,
    'utf8'
  );
  const mediaHeader = Buffer.from(
    `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  );
  const closingBoundary = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const body = Buffer.concat([
    metadataPart,
    mediaHeader,
    fileBytes,
    closingBoundary,
  ]);

  const uploadUrl = `${GEMINI_API_BASE}/upload/v1beta/files?uploadType=multipart&key=${encodeURIComponent(
    apiKey
  )}`;
  const uploadedRaw = await fetchJson<{ file?: UploadedGeminiFile } & Partial<UploadedGeminiFile>>(
    uploadUrl,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    apiKey,
    fetchImpl
  );

  let current = uploadedRaw.file ?? (uploadedRaw as UploadedGeminiFile);
  if (!current?.name) {
    throw new Error('Gemini Files API upload response did not include file.name.');
  }

  const deadline = Date.now() + timeoutMs;
  while (current.state === 'PROCESSING') {
    if (Date.now() > deadline) {
      throw new Error(
        `Gemini file processing timed out for ${sanitizeSecretText(current.name, apiKey)}`
      );
    }
    await sleep(pollIntervalMs);
    const pollUrl = `${GEMINI_API_BASE}/v1beta/${current.name.replace(
      /^\/+/,
      ''
    )}?key=${encodeURIComponent(apiKey)}`;
    const pollRaw = await fetchJson<{ file?: UploadedGeminiFile } & Partial<UploadedGeminiFile>>(
      pollUrl,
      { method: 'GET' },
      apiKey,
      fetchImpl
    );
    current = pollRaw.file ?? (pollRaw as UploadedGeminiFile);
  }

  if (current.state === 'FAILED') {
    throw new Error(
      `Gemini file processing failed for ${sanitizeSecretText(current.name, apiKey)}`
    );
  }

  return {
    name: current.name,
    uri:
      current.uri ||
      `${GEMINI_API_BASE}/v1beta/${current.name.replace(/^\/+/, '')}`,
    mimeType: current.mimeType || mimeType,
    state: current.state || 'ACTIVE',
  };
}

async function pollInteraction(
  interaction: InteractionPayload,
  apiKey: string,
  fetchImpl: FetchLike,
  pollIntervalMs: number,
  timeoutSec: number
): Promise<InteractionPayload> {
  let current = interaction;
  const interactionId = current.id || current.name?.split('/').pop() || '';
  const deadline = Date.now() + timeoutSec * 1000;

  while (current.status && ACTIVE_INTERACTION_STATUSES.has(current.status)) {
    if (!interactionId) {
      throw new Error('Gemini interaction response is missing interaction id.');
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Gemini interaction ${interactionId} timed out after ${timeoutSec}s.`
      );
    }
    await sleep(pollIntervalMs);
    const pollUrl = `${GEMINI_API_BASE}/v1beta/interactions/${encodeURIComponent(
      interactionId
    )}?key=${encodeURIComponent(apiKey)}`;
    current = await fetchJson<InteractionPayload>(
      pollUrl,
      { method: 'GET' },
      apiKey,
      fetchImpl
    );
  }

  if (current.status === 'failed' || current.status === 'cancelled') {
    const detail = current.error?.message || current.status;
    throw new Error(
      `Gemini interaction ${interactionId || 'unknown'} ${current.status}: ${sanitizeSecretText(
        detail,
        apiKey
      )}`
    );
  }

  return current;
}

function findMediaOutput(
  outputs: InteractionOutputItem[] | undefined,
  kind: 'image' | 'video'
): { base64?: string; uri?: string } {
  for (const item of outputs ?? []) {
    const mime =
      item.mime_type ||
      item.mimeType ||
      item[kind]?.mime_type ||
      item.inline_data?.mime_type ||
      item.inlineData?.mimeType ||
      item.file_data?.mime_type ||
      item.fileData?.mimeType ||
      '';
    const matchesKind =
      item.type === kind ||
      mime.startsWith(`${kind}/`) ||
      Boolean(item[kind]) ||
      (kind === 'image' && Boolean(item.inline_data || item.inlineData));
    if (!matchesKind) continue;

    const base64 =
      item.data ||
      item[kind]?.data ||
      item.inline_data?.data ||
      item.inlineData?.data;
    const uri =
      item.uri ||
      item.url ||
      item[kind]?.uri ||
      item[kind]?.url ||
      item.file_data?.file_uri ||
      item.fileData?.fileUri;

    if (base64 || uri) {
      return { base64, uri };
    }
  }
  return {};
}

function writePngNormalized(bytes: Buffer, outPath: string): void {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    fs.writeFileSync(outPath, bytes);
    return;
  }

  const tmpPath = `${outPath}.tmp.${process.pid}.${crypto
    .randomBytes(4)
    .toString('hex')}`;
  fs.writeFileSync(tmpPath, bytes);
  try {
    execFileSync(
      'ffmpeg',
      ['-y', '-v', 'error', '-i', tmpPath, '-pix_fmt', 'rgb24', outPath],
      { stdio: 'pipe' }
    );
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

/**
 * Generates a keyframe PNG via Nano Banana 2.1 (`gemini-nano-banana-2.1`) or mock generator.
 */
export async function generateKeyframeNB21(
  opts: GenerateKeyframeOptions
): Promise<KeyframeResult> {
  const refs = opts.refs ?? [];
  if (refs.length > MAX_NB21_REFS) {
    throw new Error(
      `Too many reference images (${refs.length} > ${MAX_NB21_REFS}) for NB2.1 keyframe generation.`
    );
  }

  const cleanPrompt = opts.prompt.trim();
  if (!cleanPrompt) {
    throw new Error('Keyframe prompt must not be empty.');
  }
  const finalPrompt = cleanPrompt.includes(NO_RASTER_TEXT_GUARD_CLAUSE)
    ? cleanPrompt
    : `${cleanPrompt} ${NO_RASTER_TEXT_GUARD_CLAUSE}`;

  const aspectRatio: AspectRatio = opts.aspectRatio ?? '16:9';
  const imageSize: KeyframeSize = opts.imageSize ?? '2K';
  const model = opts.model || 'gemini-nano-banana-2.1';
  const thinkingLevel = opts.thinkingLevel ?? 'high';

  if (opts.mock) {
    const label =
      opts.mockLabel ?? path.basename(opts.outPath, path.extname(opts.outPath));
    generateMockPng(opts.outPath, label, aspectRatio);
    const probed = probeMediaInfo(opts.outPath);
    const sha256 = sha256File(opts.outPath);
    const interactionId = `mock-nb21-${sha256.slice(0, 12)}`;
    const metaPath = writeMetaFile(
      opts.outPath,
      {
        interaction_id: interactionId,
        previous_interaction_id: opts.previousInteractionId,
        model,
        aspect_ratio: aspectRatio,
        image_size: imageSize,
        width: probed.width,
        height: probed.height,
        sha256,
        refs,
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
      sha256,
      mock: true,
    };
  }

  const apiKey = resolveApiKey(opts.apiKey);
  const fetchImpl = opts.fetchImpl ?? fetch;

  let totalRefBytes = 0;
  for (const refPath of refs) {
    if (!fs.existsSync(refPath)) {
      throw new Error(`Reference image does not exist: ${refPath}`);
    }
    totalRefBytes += fs.statSync(refPath).size;
  }

  const inlineLimitBytes =
    opts.inlineRefLimitBytes ?? NB21_INLINE_REF_LIMIT_BYTES;
  const useFilesApi = totalRefBytes > inlineLimitBytes;

  const refParts: Array<Record<string, unknown>> = [];
  if (useFilesApi) {
    for (const refPath of refs) {
      const uploaded = await uploadFileToGemini(
        apiKey,
        refPath,
        detectImageMimeType(refPath),
        {
          fetchImpl,
          pollIntervalMs: Math.min(opts.pollIntervalMs ?? 2000, 2000),
        }
      );
      refParts.push({
        type: 'image',
        uri: uploaded.uri,
        mime_type: uploaded.mimeType,
      });
    }
  } else {
    for (const refPath of refs) {
      refParts.push({
        type: 'image',
        mime_type: detectImageMimeType(refPath),
        data: fs.readFileSync(refPath).toString('base64'),
      });
    }
  }

  const input =
    refParts.length === 0
      ? finalPrompt
      : [{ type: 'text', text: finalPrompt }, ...refParts];

  const requestBody: Record<string, unknown> = {
    model,
    input,
    generation_config: {
      thinking_level: thinkingLevel,
    },
    response_format: {
      type: 'image',
      aspect_ratio: aspectRatio,
      image_size: imageSize,
    },
  };
  if (opts.previousInteractionId) {
    requestBody.previous_interaction_id = opts.previousInteractionId;
  }

  const endpoint = `${GEMINI_API_BASE}/v1beta/interactions?key=${encodeURIComponent(
    apiKey
  )}`;
  const initialInteraction = await fetchJson<InteractionPayload>(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    },
    apiKey,
    fetchImpl
  );

  const completed = await pollInteraction(
    initialInteraction,
    apiKey,
    fetchImpl,
    opts.pollIntervalMs ?? 2000,
    opts.timeoutSec ?? 300
  );
  const interactionId = completed.id || completed.name?.split('/').pop() || '';
  if (!interactionId) {
    throw new Error('Gemini NB2.1 response did not include an interaction id.');
  }

  const media = findMediaOutput(completed.outputs, 'image');
  let imageBytes: Buffer;
  if (media.base64) {
    imageBytes = Buffer.from(media.base64, 'base64');
  } else if (media.uri) {
    imageBytes = await downloadFromUri(media.uri, apiKey, fetchImpl);
  } else {
    throw new Error(
      `Gemini NB2.1 interaction ${interactionId} did not return image outputs.`
    );
  }

  writePngNormalized(imageBytes, opts.outPath);
  const probed = probeMediaInfo(opts.outPath);
  const sha256 = sha256File(opts.outPath);
  const metaPath = writeMetaFile(
    opts.outPath,
    {
      interaction_id: interactionId,
      previous_interaction_id: opts.previousInteractionId,
      model,
      aspect_ratio: aspectRatio,
      image_size: imageSize,
      width: probed.width,
      height: probed.height,
      sha256,
      refs,
      mock: false,
      created_at: new Date().toISOString(),
    },
    apiKey
  );

  return {
    outPath: opts.outPath,
    metaPath,
    interactionId,
    model,
    width: probed.width,
    height: probed.height,
    sha256,
    mock: false,
  };
}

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

  const endpoint = `${GEMINI_API_BASE}/v1beta/interactions?key=${encodeURIComponent(
    apiKey
  )}`;
  const initialInteraction = await fetchJson<InteractionPayload>(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    },
    apiKey,
    fetchImpl
  );

  const completed = await pollInteraction(
    initialInteraction,
    apiKey,
    fetchImpl,
    pollIntervalMs,
    timeoutSec
  );
  const interactionId = completed.id || completed.name?.split('/').pop() || '';
  if (!interactionId) {
    throw new Error('Gemini Omni response did not include an interaction id.');
  }

  const media = findMediaOutput(completed.outputs, 'video');
  let videoBytes: Buffer;
  if (media.uri) {
    videoBytes = await downloadFromUri(media.uri, apiKey, fetchImpl);
  } else if (media.base64) {
    videoBytes = Buffer.from(media.base64, 'base64');
  } else {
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
    apiKey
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
