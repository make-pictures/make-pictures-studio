import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AspectRatio,
  ImageAspectRatio,
  ImageBackground,
  KeyframeSize,
  VideoResolution,
} from './schemas';
import { getMetaPath, sha256File } from './cache';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com';
export const GEMINI_API_REVISION = '2026-05-20';
export const GEMINI_INTERACTIONS_TIMEOUT_MS = 300_000;
export const NB21_INLINE_REF_LIMIT_BYTES = 12 * 1024 * 1024;
export const PNG_MAGIC = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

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
  /** Target aspect ratio; omit with `preserveInputAspectRatio: true` to let NB3 match the input image. */
  aspectRatio?: ImageAspectRatio;
  /** When `true` and `aspectRatio` is omitted, omits `aspect_ratio` from `response_format` so NB3 preserves input proportions. */
  preserveInputAspectRatio?: boolean;
  imageSize?: KeyframeSize;
  background?: ImageBackground;
  mimeType?: 'image/png' | 'image/jpeg';
  model?: string;
  refs?: string[];
  previousInteractionId?: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  inlineRefLimitBytes?: number;
  pollIntervalMs?: number;
  timeoutSec?: number;
  writeMeta?: boolean;
  enforceNoTextGuard?: boolean;
  mock?: boolean;
  mockLabel?: string;
  fetchImpl?: FetchLike;
}

export type GenerateImageInteractionOptions = GenerateKeyframeOptions;

export interface KeyframeResult {
  outPath: string;
  metaPath?: string;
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

export interface ProbedMediaInfo {
  width: number;
  height: number;
  durationSec: number;
  hasAudio: boolean;
}

export interface InteractionOutputItem {
  type?: string;
  text?: string;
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

export interface InteractionStep {
  type?: string;
  content?: InteractionOutputItem[];
}

export interface InteractionPayload {
  id?: string;
  name?: string;
  status?: string;
  outputs?: InteractionOutputItem[];
  steps?: InteractionStep[];
  output_image?: InteractionOutputItem;
  output_video?: InteractionOutputItem;
  error?: { message?: string; code?: number | string };
}

export interface ExtractedMediaHit {
  base64?: string;
  uri?: string;
  text?: string;
  mimeType?: string;
}

const MOCK_ASPECT_DIMENSIONS: Record<ImageAspectRatio, [number, number]> = {
  '1:1': [1024, 1024],
  '1:4': [320, 1280],
  '1:8': [256, 2048],
  '2:3': [640, 960],
  '3:2': [960, 640],
  '3:4': [720, 960],
  '4:1': [1280, 320],
  '4:3': [960, 720],
  '4:5': [720, 900],
  '5:4': [900, 720],
  '8:1': [2048, 256],
  '9:16': [720, 1280],
  '16:9': [1280, 720],
  '21:9': [1494, 640],
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getAspectDimensions(
  aspectRatio: ImageAspectRatio
): [number, number] {
  return MOCK_ASPECT_DIMENSIONS[aspectRatio] ?? [1280, 720];
}

export function detectImageMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

export function resolveApiKey(explicitKey?: string): string {
  const key = explicitKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
  if (!key) {
    throw new Error('GEMINI_API_KEY is required when mock mode is disabled.');
  }
  return key;
}

/**
 * Returns true if `interactionId` can be chained via `previous_interaction_id`
 * in the Interactions API (filters out stateless Batch API synthetic IDs like `batch:...`).
 */
export function isChainableInteractionId(id?: string | null): id is string {
  const trimmed = id?.trim() ?? '';
  return trimmed.length > 0 && !trimmed.startsWith('batch:');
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
 * Generates a deterministic solid-slate (or transparent RGBA) mock PNG frame using ffmpeg.
 */
export function generateMockPng(
  outPath: string,
  label: string,
  aspectRatio: ImageAspectRatio,
  options?: { transparent?: boolean; width?: number; height?: number }
): void {
  const [fallbackW, fallbackH] = getAspectDimensions(aspectRatio);
  const width = options?.width && options.width > 0 ? options.width : fallbackW;
  const height =
    options?.height && options.height > 0 ? options.height : fallbackH;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const isTransparent = Boolean(options?.transparent);
  if (isTransparent) {
    const boxW = Math.max(16, Math.round(width * 0.5));
    const boxH = Math.max(16, Math.round(height * 0.5));
    const boxX = Math.floor((width - boxW) / 2);
    const boxY = Math.floor((height - boxH) / 2);
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=black@0.0:s=${width}x${height}:d=1,format=rgba`,
        '-f',
        'lavfi',
        '-i',
        `color=c=#38BDF8:s=${boxW}x${boxH}:d=1,format=rgba`,
        '-filter_complex',
        `[0:v][1:v]overlay=x=${boxX}:y=${boxY}:format=auto`,
        '-frames:v',
        '1',
        '-pix_fmt',
        'rgba',
        '-metadata',
        `comment=${label}`,
        outPath,
      ],
      { stdio: 'pipe' }
    );
    return;
  }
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

export function probeMediaInfo(filePath: string): ProbedMediaInfo {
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

export function writeMetaFile(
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

const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const secs = Number(headerVal.trim());
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(30_000, Math.round(secs * 1000));
  }
  const parsedDate = Date.parse(headerVal);
  if (Number.isFinite(parsedDate)) {
    const delta = parsedDate - Date.now();
    return delta > 0 ? Math.min(30_000, delta) : 0;
  }
  return null;
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit,
  apiKey: string,
  fetchImpl: FetchLike,
  timeoutMs = GEMINI_INTERACTIONS_TIMEOUT_MS,
  maxRetries?: number
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('x-goog-api-key')) {
    headers.set('x-goog-api-key', apiKey);
  }
  const method = (init.method ?? 'GET').toUpperCase();
  const retries = maxRetries ?? (method === 'GET' ? 3 : 2);

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const signal =
      init.signal ??
      (typeof AbortSignal !== 'undefined' &&
      typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(Math.max(1000, timeoutMs))
        : undefined);

    let response: Response;
    try {
      response = await fetchImpl(url, {
        ...init,
        headers,
        ...(signal ? { signal } : {}),
      });
    } catch (err) {
      if (attempt < retries && !init.signal?.aborted) {
        const backoffMs = Math.min(10_000, 600 * Math.pow(2, attempt));
        await sleep(backoffMs);
        continue;
      }
      throw new Error(
        `Gemini request failed: ${sanitizeSecretText(err, apiKey)}`
      );
    }

    if (!response.ok && RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < retries) {
      const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
      const backoffMs =
        retryAfter ?? Math.min(12_000, 800 * Math.pow(2, attempt));
      await sleep(backoffMs);
      continue;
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
        `Gemini API error (${response.status}): ${sanitizeSecretText(
          errMessage,
          apiKey
        )}`
      );
    }

    return parsed as T;
  }

  throw new Error('Gemini request failed after exhausting retries.');
}

export async function downloadFromUri(
  uri: string,
  apiKey: string,
  fetchImpl: FetchLike
): Promise<Buffer> {
  const normalizedUri = /^https?:\/\//i.test(uri.trim())
    ? uri.trim()
    : `${GEMINI_API_BASE}/v1beta/${uri.trim().replace(/^\/+/, '')}`;
  const target = new URL(normalizedUri);
  const headers: Record<string, string> = {};
  if (target.hostname === 'generativelanguage.googleapis.com') {
    headers['x-goog-api-key'] = apiKey;
    if (!target.searchParams.has('alt')) {
      target.searchParams.set('alt', 'media');
    }
  }

  const maxRetries = 3;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let response: Response;
    try {
      const signal =
        typeof AbortSignal !== 'undefined' &&
        typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(GEMINI_INTERACTIONS_TIMEOUT_MS)
          : undefined;
      response = await fetchImpl(target.toString(), {
        method: 'GET',
        headers,
        ...(signal ? { signal } : {}),
      });
    } catch (err) {
      if (attempt < maxRetries) {
        await sleep(Math.min(8_000, 600 * Math.pow(2, attempt)));
        continue;
      }
      throw new Error(
        `Gemini media download failed: ${sanitizeSecretText(err, apiKey)}`
      );
    }

    if (!response.ok && RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < maxRetries) {
      const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
      await sleep(retryAfter ?? Math.min(10_000, 800 * Math.pow(2, attempt)));
      continue;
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

  throw new Error('Gemini media download failed after exhausting retries.');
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

  const uploadUrl = `${GEMINI_API_BASE}/upload/v1beta/files?uploadType=multipart`;
  const uploadedRaw = await fetchJson<
    { file?: UploadedGeminiFile } & Partial<UploadedGeminiFile>
  >(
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
    throw new Error(
      'Gemini Files API upload response did not include file.name.'
    );
  }

  const deadline = Date.now() + timeoutMs;
  while (current.state === 'PROCESSING') {
    if (Date.now() > deadline) {
      throw new Error(
        `Gemini file processing timed out for ${sanitizeSecretText(
          current.name,
          apiKey
        )}`
      );
    }
    await sleep(pollIntervalMs);
    const pollUrl = `${GEMINI_API_BASE}/v1beta/${current.name.replace(
      /^\/+/,
      ''
    )}`;
    const pollRaw = await fetchJson<
      { file?: UploadedGeminiFile } & Partial<UploadedGeminiFile>
    >(pollUrl, { method: 'GET' }, apiKey, fetchImpl);
    current = pollRaw.file ?? (pollRaw as UploadedGeminiFile);
  }

  if (current.state === 'FAILED') {
    throw new Error(
      `Gemini file processing failed for ${sanitizeSecretText(
        current.name,
        apiKey
      )}`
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

export async function pollInteraction(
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
    )}`;
    const remainingMs = Math.max(1000, deadline - Date.now());
    current = await fetchJson<InteractionPayload>(
      pollUrl,
      {
        method: 'GET',
        headers: { 'Api-Revision': GEMINI_API_REVISION },
      },
      apiKey,
      fetchImpl,
      Math.min(GEMINI_INTERACTIONS_TIMEOUT_MS, remainingMs)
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

/**
 * Posts a request body to `/v1beta/interactions` (with `Api-Revision`) and polls until completion.
 */
export async function submitAndPollInteraction(params: {
  requestBody: Record<string, unknown>;
  apiKey: string;
  fetchImpl: FetchLike;
  pollIntervalMs?: number;
  timeoutSec?: number;
  label: string;
}): Promise<{ completed: InteractionPayload; interactionId: string }> {
  const timeoutSec = params.timeoutSec ?? 300;
  const requestTimeoutMs = Math.min(
    GEMINI_INTERACTIONS_TIMEOUT_MS,
    Math.max(1000, timeoutSec * 1000)
  );
  const endpoint = `${GEMINI_API_BASE}/v1beta/interactions`;
  const initialInteraction = await fetchJson<InteractionPayload>(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Api-Revision': GEMINI_API_REVISION,
      },
      body: JSON.stringify(params.requestBody),
    },
    params.apiKey,
    params.fetchImpl,
    requestTimeoutMs
  );

  const completed = await pollInteraction(
    initialInteraction,
    params.apiKey,
    params.fetchImpl,
    params.pollIntervalMs ?? 2000,
    timeoutSec
  );
  const interactionId = completed.id || completed.name?.split('/').pop() || '';
  if (!interactionId) {
    throw new Error(
      `Gemini ${params.label} response did not include an interaction id.`
    );
  }
  return { completed, interactionId };
}

/**
 * Encodes local image files as inline base64 parts or Files API URIs depending on aggregate byte size.
 */
export async function encodeImageInputParts(params: {
  files: Array<{
    filePath: string;
    forcedMime?: string;
    annotations?: Array<Record<string, unknown>>;
  }>;
  apiKey: string;
  fetchImpl: FetchLike;
  inlineRefLimitBytes?: number;
  pollIntervalMs?: number;
}): Promise<Array<Record<string, unknown>>> {
  if (params.files.length === 0) return [];

  let totalBytes = 0;
  for (const item of params.files) {
    if (!fs.existsSync(item.filePath)) {
      throw new Error(`Reference image does not exist: ${item.filePath}`);
    }
    totalBytes += fs.statSync(item.filePath).size;
  }

  const inlineLimitBytes =
    params.inlineRefLimitBytes ?? NB21_INLINE_REF_LIMIT_BYTES;
  const useFilesApi = totalBytes > inlineLimitBytes;
  const parts: Array<Record<string, unknown>> = [];

  for (const item of params.files) {
    const mimeType = item.forcedMime ?? detectImageMimeType(item.filePath);
    const part: Record<string, unknown> = useFilesApi
      ? {
          type: 'image',
          uri: (
            await uploadFileToGemini(params.apiKey, item.filePath, mimeType, {
              fetchImpl: params.fetchImpl,
              pollIntervalMs: Math.min(params.pollIntervalMs ?? 2000, 2000),
            })
          ).uri,
          mime_type: mimeType,
        }
      : {
          type: 'image',
          mime_type: mimeType,
          data: fs.readFileSync(item.filePath).toString('base64'),
        };
    if (item.annotations && item.annotations.length > 0) {
      part.annotations = item.annotations;
    }
    parts.push(part);
  }

  return parts;
}

function collectMediaOutputsFromItems(
  items: InteractionOutputItem[] | undefined,
  kind: 'image' | 'video' | 'svg'
): ExtractedMediaHit[] {
  const hits: ExtractedMediaHit[] = [];
  for (const item of items ?? []) {
    const mime =
      item.mime_type ||
      item.mimeType ||
      (kind !== 'svg' ? item[kind]?.mime_type : undefined) ||
      item.inline_data?.mime_type ||
      item.inlineData?.mimeType ||
      item.file_data?.mime_type ||
      item.fileData?.mimeType ||
      '';

    if (kind === 'svg') {
      const isSvgMime = mime.toLowerCase().includes('image/svg+xml');
      const rawText = item.text ?? '';
      const hasInlineSvgMarkup =
        typeof rawText === 'string' && /<svg[\s>]/i.test(rawText);
      const base64 =
        item.data || item.inline_data?.data || item.inlineData?.data;
      const uri =
        item.uri ||
        item.url ||
        item.file_data?.file_uri ||
        item.fileData?.fileUri;
      if (isSvgMime && (base64 || uri || rawText)) {
        hits.push({ base64, uri, text: rawText || undefined, mimeType: mime });
      } else if (hasInlineSvgMarkup) {
        hits.push({ text: rawText, mimeType: 'image/svg+xml' });
      }
      continue;
    }

    // Never treat image/svg+xml as a raster image
    if (kind === 'image' && mime.toLowerCase().includes('image/svg+xml')) {
      continue;
    }

    const matchesKind =
      item.type === kind ||
      mime.startsWith(`${kind}/`) ||
      Boolean(item[kind]) ||
      (kind === 'image' &&
        Boolean(item.inline_data || item.inlineData) &&
        (!mime || mime.startsWith('image/')));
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
      hits.push({ base64, uri, mimeType: mime || undefined });
    }
  }
  return hits;
}

export function findMediaOutput(
  payload: InteractionPayload,
  kind: 'image' | 'video'
): { base64?: string; uri?: string } {
  const direct = kind === 'image' ? payload.output_image : payload.output_video;
  if (direct) {
    const hit = collectMediaOutputsFromItems([direct], kind)[0];
    if (hit?.base64 || hit?.uri) return { base64: hit.base64, uri: hit.uri };
  }

  const fromOutputs = collectMediaOutputsFromItems(payload.outputs, kind)[0];
  if (fromOutputs?.base64 || fromOutputs?.uri) {
    return { base64: fromOutputs.base64, uri: fromOutputs.uri };
  }

  // Live Gemini Interactions API v1beta returns generated media inside trailing
  // `steps` entries with `type: "model_output"` and `content: [{ type, data/uri, mime_type }]`.
  const steps = payload.steps ?? [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.type && step.type !== 'model_output') continue;
    const content = step?.content ? [...step.content].reverse() : [];
    const hit = collectMediaOutputsFromItems(content, kind)[0];
    if (hit?.base64 || hit?.uri) return { base64: hit.base64, uri: hit.uri };
  }

  return {};
}

export function findAllMediaOutputs(
  payload: InteractionPayload,
  kind: 'image' | 'video' | 'svg'
): ExtractedMediaHit[] {
  const fromOutputs = collectMediaOutputsFromItems(payload.outputs, kind);
  if (fromOutputs.length > 0) return fromOutputs;

  const fromSteps: ExtractedMediaHit[] = [];
  for (const step of payload.steps ?? []) {
    if (step?.type && step.type !== 'model_output') continue;
    fromSteps.push(...collectMediaOutputsFromItems(step?.content, kind));
  }
  if (fromSteps.length > 0) return fromSteps;

  if (kind === 'image' && payload.output_image) {
    return collectMediaOutputsFromItems([payload.output_image], 'image');
  }
  if (kind === 'video' && payload.output_video) {
    return collectMediaOutputsFromItems([payload.output_video], 'video');
  }
  return [];
}

export async function resolveMediaBytes(
  hit: { base64?: string; uri?: string },
  apiKey: string,
  fetchImpl: FetchLike
): Promise<Buffer | null> {
  if (hit.base64) return Buffer.from(hit.base64, 'base64');
  if (hit.uri) return downloadFromUri(hit.uri, apiKey, fetchImpl);
  return null;
}

export function writePngNormalized(bytes: Buffer, outPath: string): void {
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
      ['-y', '-v', 'error', '-i', tmpPath, '-pix_fmt', 'rgba', outPath],
      { stdio: 'pipe' }
    );
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

export function finalizeImageResult(params: {
  outPath: string;
  interactionId: string;
  model: string;
  mock: boolean;
  writeMeta: boolean;
  metaFields: Record<string, unknown>;
  apiKey?: string;
}): KeyframeResult {
  const probed = probeMediaInfo(params.outPath);
  const sha256 = sha256File(params.outPath);
  const metaPath = params.writeMeta
    ? writeMetaFile(
        params.outPath,
        {
          interaction_id: params.interactionId,
          model: params.model,
          width: probed.width,
          height: probed.height,
          sha256,
          mock: params.mock,
          created_at: new Date().toISOString(),
          ...params.metaFields,
        },
        params.apiKey
      )
    : undefined;
  return {
    outPath: params.outPath,
    ...(metaPath ? { metaPath } : {}),
    interactionId: params.interactionId,
    model: params.model,
    width: probed.width,
    height: probed.height,
    sha256,
    mock: params.mock,
  };
}
