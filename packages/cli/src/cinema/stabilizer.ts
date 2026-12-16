import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFfmpegChecked } from '../utils/cli-helpers';
import type {
  StabilizeCameraMode,
  StabilizeConfig,
  StabilizeMcDeboil,
  StabilizePolygon,
  StabilizeRoi,
} from './schemas';

export type StabilizeMode = StabilizeConfig['mode'];
export type DeboilPreset = StabilizeConfig['deboil'];

export const DEBOIL_FILTER_PRESETS: Record<DeboilPreset, string> = {
  off: '',
  mild: 'atadenoise=0a=0.04:0b=0.09:1a=0.04:1b=0.09:2a=0.04:2b=0.09:s=7',
  medium: 'atadenoise=0a=0.06:0b=0.14:1a=0.06:1b=0.14:2a=0.06:2b=0.14:s=11',
};

export interface StabilizeShotOptions {
  inPath: string;
  outPath: string;
  auditJsonPath?: string;
  enabled?: boolean;
  mode?: StabilizeMode;
  cameraMode?: StabilizeCameraMode;
  bgFreeze?: number;
  mcDeboil?: StabilizeMcDeboil;
  deboil?: DeboilPreset;
  lockRois?: StabilizeRoi[];
  lockPolygons?: StabilizePolygon[];
  lockRoiSource?: string;
  sharedBg?: string;
  crf?: number;
  /** Optional override for unit testing uv detection without mutating PATH. */
  hasUv?: () => boolean;
}

export interface StabilizeAuditSummary {
  backend: 'opencv_v4' | 'opencv_v3' | 'ffmpeg_fallback' | 'bypass';
  version?: string;
  enabled?: boolean;
  deboil?: DeboilPreset;
  in?: string;
  out?: string;
  camera_mode?: string;
  bg_freeze?: number;
  mc_deboil?: StabilizeMcDeboil;
  mad_reduction_pct?: number;
  residual_adj_tx_std_px?: number;
  residual_corner_jitter_mean_px?: number;
  residual_corner_jitter_max_px?: number;
  moving_zone_ghost_p99?: number;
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
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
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
      version: 'v4',
      in: inPath,
      out: outPath,
    };
    writeJsonAtomic(auditJsonPath, summary);
    return summary;
  }

  const mode: StabilizeMode = opts.mode ?? 'auto';
  const cameraMode: StabilizeCameraMode = opts.cameraMode ?? 'auto';
  const bgFreeze = opts.bgFreeze ?? 1.0;
  const mcDeboil: StabilizeMcDeboil = opts.mcDeboil ?? 'on';
  const deboil: DeboilPreset = opts.deboil ?? 'mild';
  const lockRois = opts.lockRois ?? [];
  const lockPolygons = opts.lockPolygons ?? [];
  const lockRoiSource = opts.lockRoiSource
    ? path.resolve(opts.lockRoiSource)
    : undefined;
  const sharedBg = opts.sharedBg ? path.resolve(opts.sharedBg) : undefined;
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
    const pyArgs = [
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
      '--camera-mode',
      cameraMode,
      '--bg-freeze',
      String(bgFreeze),
      '--mc-deboil',
      mcDeboil,
      '--deboil',
      deboil,
      '--crf',
      String(crf),
      '--audit-json',
      auditJsonPath,
    ];
    for (const roi of lockRois) {
      pyArgs.push('--lock-roi', roi.join(','));
    }
    for (const polygon of lockPolygons) {
      pyArgs.push(
        '--lock-polygon',
        polygon.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(';')
      );
    }
    if (lockRoiSource) {
      if (!fs.existsSync(lockRoiSource)) {
        throw new Error(
          `Missing lockRoiSource image for stabilization: ${lockRoiSource}`
        );
      }
      pyArgs.push('--lock-roi-source', lockRoiSource);
    }
    if (sharedBg && fs.existsSync(sharedBg)) {
      pyArgs.push('--shared-bg', sharedBg);
    }

    execFileSync('uv', pyArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });

    if (fs.existsSync(auditJsonPath)) {
      return JSON.parse(
        fs.readFileSync(auditJsonPath, 'utf8')
      ) as StabilizeAuditSummary;
    }

    const fallbackSummary: StabilizeAuditSummary = {
      backend: 'opencv_v4',
      version: 'v4',
      camera_mode: cameraMode,
      bg_freeze: bgFreeze,
      mc_deboil: mcDeboil,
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

  execFfmpegChecked(ffmpegArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const summary: StabilizeAuditSummary = {
    backend: 'ffmpeg_fallback',
    deboil,
    version: 'v4',
    in: inPath,
    out: outPath,
  };
  writeJsonAtomic(auditJsonPath, summary);
  return summary;
}
