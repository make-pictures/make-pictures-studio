import fs from 'node:fs';
import path from 'node:path';
import {
  loadMakePicturesConfig,
  resolveWorkspaceContext,
  type MakePicturesConfig,
  type WorkspaceContext,
} from '../../commands/workspace-paths';
import { sha256File } from '../cache';
import {
  CastBibleSchema,
  CinemaProjectConfigSchema,
  CinemaSceneSchema,
  SetBibleSchema,
  type CastBible,
  type CinemaProjectConfig,
  type CinemaScene,
  type SetBible,
} from '../schemas';

export type CinemaStageName =
  | 'cast'
  | 'set'
  | 'keyframes'
  | 'render'
  | 'lipsync'
  | 'audio'
  | 'export-remotion';

export interface StagePlanItem {
  id: string;
  label: string;
  outPath: string;
  action: 'generate' | 'cached' | 'skip';
  refs?: string[];
  previousInteractionFrom?: string;
  promptPreview?: string;
}

export interface StagePlanResult {
  stage: CinemaStageName;
  slug: string;
  dryRun: boolean;
  mock: boolean;
  generated: number;
  cached: number;
  skipped: number;
  items: StagePlanItem[];
  outDir: string;
  reviewHtmlPath?: string;
}

export interface CinemaPaths {
  workspace: WorkspaceContext;
  config: MakePicturesConfig;
  slug: string;
  productionDir: string;
  outDir: string;
  cinemaJsonPath: string;
  castJsonPath: string;
  setsDir: string;
  scenesDir: string;
  audioJsonPath: string;
  castOutDir: string;
  setsOutDir: string;
  scenesOutDir: string;
}

export function assertValidCinemaSlug(slug: string): string {
  const clean = slug.trim();
  if (!clean || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(clean)) {
    throw new Error(
      `Invalid cinema production slug "${slug}". Use letters, numbers, hyphens, or underscores.`
    );
  }
  return clean;
}

export function resolveCinemaPaths(opts: {
  slug: string;
  cwd?: string;
  dir?: string;
}): CinemaPaths {
  const slug = assertValidCinemaSlug(opts.slug);
  const workspace = resolveWorkspaceContext({ cwd: opts.cwd, dir: opts.dir });
  const config = loadMakePicturesConfig(workspace.studioDir, workspace.rootDir);
  const productionDir = path.join(workspace.studioDir, config.videosDir, slug);
  const outDir = path.join(workspace.rootDir, 'out', 'cinema', slug);

  return {
    workspace,
    config,
    slug,
    productionDir,
    outDir,
    cinemaJsonPath: path.join(productionDir, 'cinema.json'),
    castJsonPath: path.join(productionDir, 'cast.json'),
    setsDir: path.join(productionDir, 'sets'),
    scenesDir: path.join(productionDir, 'scenes'),
    audioJsonPath: path.join(productionDir, 'audio.json'),
    castOutDir: path.join(outDir, 'cast'),
    setsOutDir: path.join(outDir, 'sets'),
    scenesOutDir: path.join(outDir, 'scenes'),
  };
}

function readJsonFile(filePath: string, label: string): unknown {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} not found: ${filePath}`);
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(
      `Invalid JSON in ${filePath}: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

export function loadCinemaProject(productionDir: string): CinemaProjectConfig {
  const filePath = path.join(productionDir, 'cinema.json');
  return CinemaProjectConfigSchema.parse(readJsonFile(filePath, 'cinema.json'));
}

export function loadCastBible(productionDir: string): CastBible {
  const filePath = path.join(productionDir, 'cast.json');
  return CastBibleSchema.parse(readJsonFile(filePath, 'cast.json'));
}

function listJsonFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => path.join(dirPath, entry.name))
    .sort((a, b) => a.localeCompare(b));
}

export function resolveSetBiblePath(
  productionDir: string,
  setRef?: string,
  rootDir?: string
): string {
  const setsDir = path.join(productionDir, 'sets');
  const trimmed = setRef?.trim();
  if (!trimmed) {
    const mainCandidate = path.join(setsDir, 'main.json');
    if (fs.existsSync(mainCandidate)) return mainCandidate;
    const allSets = listJsonFiles(setsDir);
    if (allSets.length > 0) return allSets[0];
    throw new Error(`No set Bible JSON found in ${setsDir}`);
  }

  const candidates = [
    path.isAbsolute(trimmed) ? trimmed : '',
    path.resolve(productionDir, trimmed),
    trimmed.endsWith('.json') ? '' : path.resolve(productionDir, `${trimmed}.json`),
    path.join(setsDir, trimmed.endsWith('.json') ? trimmed : `${trimmed}.json`),
    rootDir ? path.resolve(rootDir, trimmed) : '',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Set Bible "${trimmed}" not found. Checked:\n${candidates
      .map((c) => `  - ${c}`)
      .join('\n')}`
  );
}

export function loadSetBible(
  productionDir: string,
  setRef?: string,
  rootDir?: string
): { path: string; data: SetBible } {
  const filePath = resolveSetBiblePath(productionDir, setRef, rootDir);
  return {
    path: filePath,
    data: SetBibleSchema.parse(readJsonFile(filePath, 'Set Bible')),
  };
}

export function resolveScenePath(
  productionDir: string,
  sceneRef?: string,
  rootDir?: string
): string {
  const scenesDir = path.join(productionDir, 'scenes');
  const trimmed = sceneRef?.trim();
  if (!trimmed) {
    const s01Candidate = path.join(scenesDir, 's01.json');
    if (fs.existsSync(s01Candidate)) return s01Candidate;
    const allScenes = listJsonFiles(scenesDir);
    if (allScenes.length > 0) return allScenes[0];
    throw new Error(`No scene manifest JSON found in ${scenesDir}`);
  }

  const lower = trimmed.toLowerCase();
  const candidates = [
    path.isAbsolute(trimmed) ? trimmed : '',
    path.resolve(productionDir, trimmed),
    trimmed.endsWith('.json') ? '' : path.resolve(productionDir, `${trimmed}.json`),
    path.join(scenesDir, trimmed.endsWith('.json') ? trimmed : `${trimmed}.json`),
    lower !== trimmed
      ? path.join(scenesDir, lower.endsWith('.json') ? lower : `${lower}.json`)
      : '',
    rootDir ? path.resolve(rootDir, trimmed) : '',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Scene manifest "${trimmed}" not found. Checked:\n${candidates
      .map((c) => `  - ${c}`)
      .join('\n')}`
  );
}

export function loadCinemaScene(
  productionDir: string,
  sceneRef?: string,
  rootDir?: string
): { path: string; data: CinemaScene } {
  const filePath = resolveScenePath(productionDir, sceneRef, rootDir);
  return {
    path: filePath,
    data: CinemaSceneSchema.parse(readJsonFile(filePath, 'Scene manifest')),
  };
}

export function resolveAssetRefPath(ref: string, baseDirs: string[]): string {
  const trimmed = ref.trim();
  if (path.isAbsolute(trimmed)) {
    return trimmed;
  }
  for (const dir of baseDirs) {
    const candidate = path.resolve(dir, trimmed);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return path.resolve(baseDirs[0] ?? process.cwd(), trimmed);
}

export function dedupePaths(paths: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of paths) {
    const normalized = path.resolve(p);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

export function parseOnlyFilter(only?: string | string[]): Set<string> | null {
  if (!only) return null;
  const rawList = Array.isArray(only) ? only : [only];
  const tokens = rawList
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter(Boolean);
  return tokens.length > 0 ? new Set(tokens) : null;
}

export function hashRefFiles(
  refPaths: readonly string[]
): Array<{ path: string; sha256: string }> {
  return refPaths.map((refPath) => ({
    path: path.basename(refPath),
    sha256: fs.existsSync(refPath) ? sha256File(refPath) : 'missing',
  }));
}

export function extractExportedJson<T>(
  source: string,
  exportName: string
): T | null {
  const re = new RegExp(
    `export\\s+const\\s+${exportName}(?:\\s*:[^=]+)?\\s*=\\s*`
  );
  const match = re.exec(source);
  if (!match) return null;

  let i = match.index + match[0].length;
  while (i < source.length && /\s/.test(source[i])) i += 1;
  if (source.startsWith('null', i)) return null;

  const open = source[i];
  if (open !== '{' && open !== '[') return null;
  const close = open === '{' ? '}' : ']';

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let j = i; j < source.length; j += 1) {
    const ch = source[j];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === open) {
      depth += 1;
    } else if (ch === close) {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(i, j + 1)) as T;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function summarizeStagePlan(
  stage: CinemaStageName,
  slug: string,
  outDir: string,
  items: StagePlanItem[],
  opts: { dryRun: boolean; mock: boolean; reviewHtmlPath?: string }
): StagePlanResult {
  let generated = 0;
  let cached = 0;
  let skipped = 0;
  for (const item of items) {
    if (item.action === 'generate') generated += 1;
    else if (item.action === 'cached') cached += 1;
    else skipped += 1;
  }
  return {
    stage,
    slug,
    dryRun: opts.dryRun,
    mock: opts.mock,
    generated: opts.dryRun ? 0 : generated,
    cached,
    skipped,
    items,
    outDir,
    reviewHtmlPath: opts.reviewHtmlPath,
  };
}
