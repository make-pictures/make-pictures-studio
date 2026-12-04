import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface CacheEntry {
  cache_key: string;
  updated_at?: string;
  [key: string]: unknown;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => (item === undefined ? 'null' : canonicalJson(item)))
      .join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort((a, b) => a.localeCompare(b));
  const parts: string[] = [];
  for (const key of keys) {
    const v = record[key];
    if (v === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
  }
  return `{${parts.join(',')}}`;
}

/** Computes the lowercase hex SHA-256 digest of a file on disk. */
export function sha256File(filePath: string): string {
  const bytes = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/** Computes a deterministic SHA-256 digest of any JSON-serializable value. */
export function sha256Object(obj: unknown): string {
  return crypto
    .createHash('sha256')
    .update(canonicalJson(obj), 'utf8')
    .digest('hex');
}

export function getCachePath(artifactPath: string): string {
  return `${artifactPath}.cache.json`;
}

export function isCacheHit(artifactPath: string, expectedKey: string): boolean {
  const cachePath = getCachePath(artifactPath);
  if (!fs.existsSync(artifactPath) || !fs.existsSync(cachePath)) {
    return false;
  }
  try {
    const stat = fs.statSync(artifactPath);
    if (!stat.isFile() || stat.size === 0) {
      return false;
    }
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object') return false;
    return (raw as { cache_key?: unknown }).cache_key === expectedKey;
  } catch {
    return false;
  }
}

export function writeCacheEntry(
  artifactPath: string,
  cacheKey: string,
  extra?: Record<string, unknown>
): void {
  const cachePath = getCachePath(artifactPath);
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  const payload: CacheEntry = {
    ...(extra ?? {}),
    cache_key: cacheKey,
    updated_at: new Date().toISOString(),
  };
  fs.writeFileSync(cachePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

export function getMetaPath(artifactPath: string): string {
  const parsed = path.parse(artifactPath);
  return path.join(parsed.dir, `${parsed.name}.meta.json`);
}

export function readInteractionId(artifactPath: string): string {
  const metaPath = getMetaPath(artifactPath);
  if (!fs.existsSync(metaPath)) {
    throw new Error(`Missing metadata file: ${metaPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as unknown;
  const interactionId =
    raw && typeof raw === 'object'
      ? (raw as { interaction_id?: unknown }).interaction_id
      : undefined;
  if (typeof interactionId !== 'string' || !interactionId.trim()) {
    throw new Error(`Missing interaction_id in ${metaPath}`);
  }
  return interactionId.trim();
}

/**
 * Runs an async worker over `items` with bounded `concurrency`,
 * preserving input order in the returned array.
 */
export async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(
    1,
    Math.min(Math.floor(concurrency) || 1, items.length)
  );
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}
