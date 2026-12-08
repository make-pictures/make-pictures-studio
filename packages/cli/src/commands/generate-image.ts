import fs from 'node:fs';
import path from 'node:path';
import type { StylePreset } from '@make-pictures/remotion/style/presets';
import {
  generateImageNB3,
  generateLayeredSvgNB3,
  type FetchLike,
} from '../cinema/gemini-client';
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  IMAGE_ASPECT_RATIOS,
  ImageAspectRatioSchema,
  ImageThinkingLevelSchema,
  MAX_IMAGE_REFS,
  type ImageAspectRatio,
  type ImageThinkingLevel,
  type KeyframeSize,
} from '../cinema/schemas';
import {
  NO_RASTER_TEXT_GUARD_CLAUSE,
  parseImageSizeFlag,
  resolveConfiguredGeminiApiKey,
} from '../utils/gemini-env';
import { resolveWorkspaceStylePreset } from './styles';
import { resolveWorkspaceContext } from './workspace-paths';

export { NO_RASTER_TEXT_GUARD_CLAUSE };

export const TRANSPARENT_CUTOUT_EDGE_CLAUSE =
  'Isolated subject on a transparent background with crisp silhouette edges, zero white outline, zero outer glow, and zero drop shadow.';

export interface GenerateImageCommandOptions {
  rootDir?: string;
  cwd?: string;
  dir?: string;
  prompt: string;
  style?: string;
  outPath: string;
  aspectRatio?: ImageAspectRatio | string;
  imageSize?: KeyframeSize | string;
  transparent?: boolean;
  svg?: boolean;
  previewOutPath?: string;
  refs?: string[];
  thinkingLevel?: ImageThinkingLevel | string;
  model?: string;
  timeoutSec?: number;
  writeMeta?: boolean;
  mock?: boolean;
  fetchImpl?: FetchLike;
}

export interface GenerateImageCommandResult {
  generated: boolean;
  outputPath?: string;
  previewOutPath?: string;
  finalPrompt: string;
  model: string;
  interactionId?: string;
  width?: number;
  height?: number;
  groupCount?: number;
  transparent: boolean;
  svg: boolean;
  mock: boolean;
}

function resolveImageStylePreset(
  studioDir: string,
  styleId?: string
): StylePreset | undefined {
  if (!styleId || !styleId.trim()) return undefined;
  return resolveWorkspaceStylePreset(studioDir, styleId, '--style');
}

function parseImageAspectRatio(raw?: string): ImageAspectRatio {
  if (!raw || !raw.trim()) return '1:1';
  const parsed = ImageAspectRatioSchema.safeParse(raw.trim());
  if (!parsed.success) {
    throw new Error(
      `Invalid --aspect value "${raw}". Expected one of: ${IMAGE_ASPECT_RATIOS.join(', ')}.`
    );
  }
  return parsed.data;
}

function parseThinkingLevel(raw?: string): ImageThinkingLevel {
  if (!raw || !raw.trim()) return 'medium';
  const normalized = raw.trim().toLowerCase();
  const parsed = ImageThinkingLevelSchema.safeParse(normalized);
  if (!parsed.success) {
    throw new Error(
      `Invalid --thinking value "${raw}". Expected one of: minimal, medium, high.`
    );
  }
  return parsed.data;
}

function resolveRefPaths(
  refs: string[] | undefined,
  rootDir: string,
  studioDir: string
): string[] {
  if (!refs || refs.length === 0) return [];
  const cleaned = refs.map((r) => r.trim()).filter(Boolean);
  if (cleaned.length > MAX_IMAGE_REFS) {
    throw new Error(
      `Too many --refs images (${cleaned.length} > ${MAX_IMAGE_REFS}). Nano Banana 3 supports up to ${MAX_IMAGE_REFS} reference images.`
    );
  }
  return cleaned.map((ref) => {
    if (path.isAbsolute(ref)) return ref;
    const fromRoot = path.resolve(rootDir, ref);
    if (fs.existsSync(fromRoot)) return fromRoot;
    const fromStudio = path.resolve(studioDir, ref);
    if (fs.existsSync(fromStudio)) return fromStudio;
    return fromRoot;
  });
}

export function buildStyledImagePrompt(
  prompt: string,
  style?: StylePreset,
  options?: { transparent?: boolean }
): string {
  const cleanSubject = prompt.trim().replace(/\s+/g, ' ');
  const transparentClause = options?.transparent
    ? ` ${TRANSPARENT_CUTOUT_EDGE_CLAUSE}`
    : '';

  if (!style) {
    return `${cleanSubject}.${transparentClause} ${NO_RASTER_TEXT_GUARD_CLAUSE}`;
  }

  const worldDescriptor =
    style.artWorld === 'editorial-gallery'
      ? `Editorial gallery illustration (${style.name}) on warm textured surface (${style.palette.bgCanvas}) with controlled accents (${style.palette.accentPrimary}, ${style.palette.accentSecondary}) and directional window light`
      : style.artWorld === 'illustrative'
        ? `Tactile illustrative craft (${style.name}) with soft diffused studio lighting, harmonious palette (${style.palette.bgCanvas}, ${style.palette.accentPrimary}, ${style.palette.accentSecondary})`
        : `Clean studio atelier render (${style.name}) with crisp softbox lighting, refined material surfaces (${style.palette.bgCanvas}, ${style.palette.bgSurface}), and subtle accents (${style.palette.accentPrimary})`;

  return `${worldDescriptor}. Subject: ${cleanSubject}.${transparentClause} ${NO_RASTER_TEXT_GUARD_CLAUSE}`;
}

/**
 * Generates a style-anchored raster asset via Gemini Nano Banana 3 (`gemini-nano-banana-3`)
 * Interactions API (`v1beta`, `Api-Revision: 2026-05-20`), supporting native alpha transparency
 * (`--transparent`), `1K`/`2K`/`4K`/`8K` output, 14 aspect ratios, and up to 14 reference images.
 */
export async function runGenerateImageCommand(
  options: GenerateImageCommandOptions
): Promise<GenerateImageCommandResult> {
  const { rootDir, studioDir } = resolveWorkspaceContext({
    cwd: options.cwd ?? options.rootDir,
    dir: options.dir,
  });

  const resolvedStyle = resolveImageStylePreset(studioDir, options.style);
  const svg = Boolean(options.svg) || path.extname(options.outPath).toLowerCase() === '.svg';
  const transparent = !svg && Boolean(options.transparent);
  const finalPrompt = buildStyledImagePrompt(options.prompt, resolvedStyle, {
    transparent,
  });

  const model = options.model?.trim() || DEFAULT_GEMINI_IMAGE_MODEL;
  if (model.startsWith('imagen-')) {
    throw new Error(
      `Legacy Imagen model "${model}" has been shut down in the Gemini API. Use "${DEFAULT_GEMINI_IMAGE_MODEL}" (default) or "gemini-3.1-flash-lite-image" instead.`
    );
  }

  const aspectRatio = parseImageAspectRatio(options.aspectRatio);
  const imageSize = parseImageSizeFlag(options.imageSize, '2K');
  const thinkingLevel = parseThinkingLevel(options.thinkingLevel);
  const resolvedRefs = resolveRefPaths(options.refs, rootDir, studioDir);
  if (svg && resolvedRefs.length > 0) {
    throw new Error(
      'Layered SVG generation (--svg) does not support --refs input images; describe the desired vector composition in the prompt instead.'
    );
  }
  const mock = Boolean(options.mock);

  const apiKey = resolveConfiguredGeminiApiKey(rootDir);
  if (!apiKey && !mock) {
    console.log(
      'ℹ️  GEMINI_API_KEY is not configured in .env.local — skipping remote image generation.'
    );
    console.log(
      `   To generate illustrations, layered SVGs (--svg), or native RGBA assets (--transparent) via Gemini Nano Banana 3 (${DEFAULT_GEMINI_IMAGE_MODEL}, Paid Tier):`
    );
    console.log('   1. Add GEMINI_API_KEY=... to .env.local');
    console.log(
      `   2. Re-run: npx make-pictures image "${options.prompt}" --out=${options.outPath}${
        svg ? ' --svg' : transparent ? ' --transparent' : ''
      }`
    );
    console.log(
      '   (Tip: pass --mock to generate a deterministic offline placeholder without an API key.)'
    );
    return {
      generated: false,
      finalPrompt,
      model,
      transparent,
      svg,
      mock: false,
    };
  }

  const resolvedOut = path.resolve(rootDir, options.outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

  if (svg) {
    const resolvedPreview = options.previewOutPath
      ? path.resolve(rootDir, options.previewOutPath)
      : undefined;
    console.log(
      `🎨 Generating layered SVG with ${model} (${aspectRatio}, ${imageSize}, thinking=${thinkingLevel}${
        resolvedStyle ? `, style=${resolvedStyle.id}` : ''
      }${mock ? ', mock' : ''}) → ${path.relative(rootDir, resolvedOut)}…`
    );
    const svgRes = await generateLayeredSvgNB3({
      apiKey: mock ? undefined : apiKey,
      prompt: finalPrompt,
      outPath: resolvedOut,
      previewOutPath: resolvedPreview,
      aspectRatio,
      imageSize,
      model,
      thinkingLevel,
      timeoutSec: options.timeoutSec ?? 300,
      mock,
      fetchImpl: options.fetchImpl,
    });
    console.log(
      `✅ Saved layered SVG (${svgRes.groupCount} <g> groups): ${path.relative(rootDir, resolvedOut)}`
    );
    return {
      generated: true,
      outputPath: resolvedOut,
      ...(svgRes.previewOutPath ? { previewOutPath: svgRes.previewOutPath } : {}),
      finalPrompt,
      model: svgRes.model,
      interactionId: svgRes.interactionId,
      groupCount: svgRes.groupCount,
      transparent: false,
      svg: true,
      mock: svgRes.mock,
    };
  }

  console.log(
    `🎨 Generating ${transparent ? 'transparent RGBA ' : ''}image with ${model} (${aspectRatio}, ${imageSize}, thinking=${thinkingLevel}${
      resolvedStyle ? `, style=${resolvedStyle.id}` : ''
    }${resolvedRefs.length > 0 ? `, refs=${resolvedRefs.length}` : ''}${
      mock ? ', mock' : ''
    }) → ${path.relative(rootDir, resolvedOut)}…`
  );

  const result = await generateImageNB3({
    apiKey: mock ? undefined : apiKey,
    prompt: finalPrompt,
    outPath: resolvedOut,
    aspectRatio,
    imageSize,
    background: transparent ? 'transparent' : undefined,
    mimeType: transparent ? 'image/png' : undefined,
    model,
    refs: resolvedRefs,
    thinkingLevel,
    timeoutSec: options.timeoutSec ?? 300,
    writeMeta: Boolean(options.writeMeta),
    enforceNoTextGuard: true,
    mock,
    mockLabel: path.basename(resolvedOut, path.extname(resolvedOut)),
    fetchImpl: options.fetchImpl,
  });

  console.log(
    `✅ Saved generated image (${result.width}x${result.height}): ${path.relative(rootDir, resolvedOut)}`
  );

  return {
    generated: true,
    outputPath: resolvedOut,
    finalPrompt,
    model: result.model,
    interactionId: result.interactionId,
    width: result.width,
    height: result.height,
    transparent,
    svg: false,
    mock: result.mock,
  };
}
