import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StabilizeConfig } from './schemas';

export type StabilizeMode = StabilizeConfig['mode'];
export type DeboilPreset = StabilizeConfig['deboil'];

export const DEBOIL_FILTER_PRESETS: Record<DeboilPreset, string> = {
  off: '',
  mild: 'atadenoise=0a=0.05:0b=0.11:1a=0.05:1b=0.11:2a=0.05:2b=0.11:s=9',
  medium: 'atadenoise=0a=0.06:0b=0.14:1a=0.06:1b=0.14:2a=0.06:2b=0.14:s=11',
};

export interface StabilizeShotOptions {
  inPath: string;
  outPath: string;
  auditJsonPath?: string;
  enabled?: boolean;
  mode?: StabilizeMode;
  deboil?: DeboilPreset;
  crf?: number;
  /** Optional override for unit testing uv detection without mutating PATH. */
  hasUv?: () => boolean;
}

export interface StabilizeAuditSummary {
  backend: 'opencv_v3' | 'ffmpeg_fallback' | 'bypass';
  version?: string;
  enabled?: boolean;
  deboil?: DeboilPreset;
  in?: string;
  out?: string;
  camera_mode?: string;
  residual_corner_jitter_mean_px?: number;
  residual_corner_jitter_max_px?: number;
  [key: string]: unknown;
}

function getModuleDir(): string {
  if (typeof __dirname === 'string') {
    return __dirname;
  }
  if (typeof import.meta !== 'undefined' && import.meta.url) {
    return path.dirname(fileURLToPath(import.meta.url));
  }
  return process.cwd();
}

export function hasUvBinary(): boolean {
  try {
    execFileSync('uv', ['--version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return true;
  } catch {
    return false;
  }
}

export function resolveStabilizerScriptPath(): string {
  const modDir = getModuleDir();
  const candidates = [
    path.resolve(modDir, '../assets/cinema/stabilize_cinema_shot.py'),
    path.resolve(modDir, '../../assets/cinema/stabilize_cinema_shot.py'),
    path.resolve(modDir, './stabilize_cinema_shot.py'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Could not locate stabilize_cinema_shot.py. Checked:\n${candidates
      .map((c) => `  - ${c}`)
      .join('\n')}`
  );
}

function defaultAuditPath(outPath: string): string {
  return `${outPath.replace(/\.mp4$/i, '')}.stab.json`;
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

export function stabilizeShot(
  opts: StabilizeShotOptions
): StabilizeAuditSummary {
  const inPath = path.resolve(opts.inPath);
  const outPath = path.resolve(opts.outPath);
  const auditJsonPath = path.resolve(
    opts.auditJsonPath ?? defaultAuditPath(outPath)
  );

  if (!fs.existsSync(inPath)) {
    throw new Error(`Input video not found for stabilization: ${inPath}`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  if (opts.enabled === false) {
    if (inPath !== outPath) {
      fs.copyFileSync(inPath, outPath);
    }
    const summary: StabilizeAuditSummary = {
      backend: 'bypass',
      enabled: false,
      version: 'v3',
      in: inPath,
      out: outPath,
    };
    writeJsonAtomic(auditJsonPath, summary);
    return summary;
  }

  const mode: StabilizeMode = opts.mode ?? 'auto';
  const deboil: DeboilPreset = opts.deboil ?? 'mild';
  const crf = opts.crf ?? 16;
  const uvAvailable = (opts.hasUv ?? hasUvBinary)();

  if (mode === 'opencv' && !uvAvailable) {
    throw new Error(
      'uv is required for stabilize.mode="opencv". Install uv (https://docs.astral.sh/uv/) or set mode="auto"'
    );
  }

  if ((mode === 'auto' && uvAvailable) || mode === 'opencv') {
    const scriptPath = resolveStabilizerScriptPath();
    fs.mkdirSync(path.dirname(auditJsonPath), { recursive: true });
    execFileSync(
      'uv',
      [
        'run',
        '--with',
        'numpy',
        '--with',
        'opencv-python-headless',
        'python3',
        scriptPath,
        '--in',
        inPath,
        '--out',
        outPath,
        '--deboil',
        deboil,
        '--crf',
        String(crf),
        '--audit-json',
        auditJsonPath,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }
    );

    if (fs.existsSync(auditJsonPath)) {
      return JSON.parse(
        fs.readFileSync(auditJsonPath, 'utf8')
      ) as StabilizeAuditSummary;
    }

    const fallbackSummary: StabilizeAuditSummary = {
      backend: 'opencv_v3',
      version: 'v3',
      deboil,
      in: inPath,
      out: outPath,
    };
    writeJsonAtomic(auditJsonPath, fallbackSummary);
    return fallbackSummary;
  }

  // FFmpeg fallback (atadenoise preset + BT.709 H.264 encode)
  const vf = DEBOIL_FILTER_PRESETS[deboil];
  const ffmpegArgs: string[] = ['-y', '-v', 'error', '-i', inPath];
  if (vf) {
    ffmpegArgs.push('-vf', vf);
  }
  ffmpegArgs.push(
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    String(crf),
    '-pix_fmt',
    'yuv420p',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_range',
    'tv',
    '-c:a',
    'copy',
    '-movflags',
    '+faststart',
    outPath
  );

  execFileSync('ffmpeg', ffmpegArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const summary: StabilizeAuditSummary = {
    backend: 'ffmpeg_fallback',
    deboil,
    version: 'v3',
    in: inPath,
    out: outPath,
  };
  writeJsonAtomic(auditJsonPath, summary);
  return summary;
}
