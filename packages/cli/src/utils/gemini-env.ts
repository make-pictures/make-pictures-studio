import path from 'node:path';
import dotenv from 'dotenv';
import { KeyframeSizeSchema, type KeyframeSize } from '../cinema/schemas';

export const NO_RASTER_TEXT_GUARD_CLAUSE =
  'Strictly no text, no letters, no typography, no signage, no numbers, no UI labels, no watermarks, clean blank surfaces.';

const GEMINI_KEY_PLACEHOLDERS = new Set([
  'your_gemini_api_key_here',
  'twoj_klucz_api_gemini',
]);

/**
 * Returns true when the given Gemini API key is unset or still a template placeholder.
 */
export function isMissingGeminiApiKey(apiKey?: string | null): boolean {
  const trimmed = apiKey?.trim() ?? '';
  return !trimmed || GEMINI_KEY_PLACEHOLDERS.has(trimmed);
}

/**
 * Loads `.env.local` / `.env` from `rootDir` and resolves an active (non-placeholder) `GEMINI_API_KEY`.
 */
export function resolveConfiguredGeminiApiKey(
  rootDir: string,
  explicitKey?: string
): string | undefined {
  dotenv.config({ path: path.join(rootDir, '.env.local') });
  dotenv.config({ path: path.join(rootDir, '.env') });
  const candidate = explicitKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
  return isMissingGeminiApiKey(candidate) ? undefined : candidate;
}

/**
 * Normalizes and validates a Nano Banana 3 `--size` CLI flag (`1K | 2K | 4K | 8K`).
 */
export function parseImageSizeFlag(
  raw?: string | null,
  defaultSize: KeyframeSize = '2K'
): KeyframeSize {
  if (!raw || !String(raw).trim()) return defaultSize;
  const normalized = String(raw).trim().toUpperCase();
  const parsed = KeyframeSizeSchema.safeParse(normalized);
  if (!parsed.success) {
    throw new Error(
      `Invalid --size value "${String(raw)}". Nano Banana 3 supports: 1K, 2K, 4K, 8K (0.5K is not supported).`
    );
  }
  return parsed.data;
}
