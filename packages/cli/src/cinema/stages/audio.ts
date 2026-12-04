import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AudioCueRef,
  CinemaShot,
  SceneMusic,
  SetBible,
} from '../schemas';
import { writeReviewHtml } from './review-html';
import {
  loadCinemaProject,
  loadCinemaScene,
  loadSetBible,
  parseOnlyFilter,
  resolveCinemaPaths,
  summarizeStagePlan,
  type StagePlanItem,
  type StagePlanResult,
} from './shared';

export interface CinemaAudioOptions {
  slug: string;
  scene?: string;
  cwd?: string;
  dir?: string;
  only?: string | string[];
  dryRun?: boolean;
  mock?: boolean;
}

export type AudioCueKind = 'voiceover' | 'sfx' | 'music';

export interface MixShotAudioA2Params {
  shot: CinemaShot;
  stabMp4: string;
  finalMp4: string;
  sceneMusic?: SceneMusic;
  shotStartInScene: number;
  isLastShot?: boolean;
  studioDir: string;
  publicDir: string;
  slug: string;
  productionDir?: string;
}

interface LoudnormStats {
  input_i?: string;
  input_tp?: string;
  input_lra?: string;
  input_thresh?: string;
  target_offset?: string;
}

/**
 * Probes media duration in seconds via `ffprobe`.
 */
export function probeDurationSec(filePath: string): number {
  const stdout = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=nw=1:nk=1',
      filePath,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();

  const dur = Number.parseFloat(stdout);
  if (!Number.isFinite(dur) || dur <= 0) {
    throw new Error(`Could not determine duration for media file: ${filePath}`);
  }
  return dur;
}

/**
 * Checks whether a media file contains at least one audio stream.
 */
export function hasAudioStream(filePath: string): boolean {
  const stdout = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'a',
      '-show_entries',
      'stream=codec_type',
      '-of',
      'csv=p=0',
      filePath,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();

  return stdout.length > 0;
}

const KIND_TO_AUDIO_SUBDIR: Record<AudioCueKind, string> = {
  voiceover: 'voiceovers',
  sfx: 'sfx',
  music: 'music',
};

function getSubdirSearchOrder(kind?: AudioCueKind): string[] {
  const all = ['voiceovers', 'sfx', 'music'];
  if (!kind) return all;
  const primary = KIND_TO_AUDIO_SUBDIR[kind];
  return [primary, ...all.filter((dir) => dir !== primary)];
}

function extractExportedJson<T>(source: string, exportName: string): T | null {
  const re = new RegExp(`export\\s+const\\s+${exportName}(?:\\s*:[^=]+)?\\s*=\\s*`);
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

function lookupClipInAudioManifest(
  productionDir: string,
  publicDir: string,
  cleanId: string,
  kind?: AudioCueKind
): string | null {
  const manifestPath = path.join(productionDir, 'generated', 'audio-manifest.ts');
  if (!fs.existsSync(manifestPath)) return null;

  let source: string;
  try {
    source = fs.readFileSync(manifestPath, 'utf8');
  } catch {
    return null;
  }

  const checkVoiceovers = (): string | null => {
    const voMap = extractExportedJson<Record<string, { audioFile?: string }>>(
      source,
      'VOICEOVER_MANIFEST'
    );
    const audioFile = voMap?.[cleanId]?.audioFile?.trim();
    return audioFile ? path.resolve(publicDir, audioFile.replace(/^\/+/, '')) : null;
  };

  const checkSfx = (): string | null => {
    const sfxMap = extractExportedJson<Record<string, { audioFile?: string }>>(
      source,
      'SFX_MANIFEST'
    );
    const audioFile = sfxMap?.[cleanId]?.audioFile?.trim();
    return audioFile ? path.resolve(publicDir, audioFile.replace(/^\/+/, '')) : null;
  };

  const checkMusic = (): string | null => {
    const musicEntry = extractExportedJson<{ id?: string; audioFile?: string }>(
      source,
      'MUSIC_MANIFEST'
    );
    if (!musicEntry?.audioFile?.trim()) return null;
    const entryId = musicEntry.id?.trim().replace(/\.mp3$/i, '');
    if (entryId === cleanId) {
      return path.resolve(publicDir, musicEntry.audioFile.trim().replace(/^\/+/, ''));
    }
    return null;
  };

  const checks =
    kind === 'sfx'
      ? [checkSfx, checkVoiceovers, checkMusic]
      : kind === 'music'
        ? [checkMusic, checkVoiceovers, checkSfx]
        : [checkVoiceovers, checkSfx, checkMusic];

  for (const check of checks) {
    const candidate = check();
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Resolves an audio cue reference (`path` relative to `studioDir`, or `clipId` via
 * flat `<publicDir>/audio/<slug>/<clipId>.mp3`, `<productionDir>/generated/audio-manifest.ts`,
 * or `<publicDir>/audio/<slug>/{voiceovers,sfx,music}/<clipId>.mp3`).
 */
export function resolveAudioCuePath(
  cue: AudioCueRef | SceneMusic | Pick<AudioCueRef, 'path' | 'clipId'>,
  studioDir: string,
  publicDir: string,
  slug: string,
  productionDir?: string,
  kind?: AudioCueKind
): string {
  const rawPath = cue.path?.trim();
  if (rawPath) {
    return path.isAbsolute(rawPath) ? rawPath : path.resolve(studioDir, rawPath);
  }

  const rawClipId = cue.clipId?.trim();
  if (rawClipId) {
    const cleanId = rawClipId.replace(/\.mp3$/i, '');
    const audioSlugDir = path.resolve(publicDir, 'audio', slug);

    // 1. Flat path: public/audio/<slug>/<cleanId>.mp3
    const flatPath = path.join(audioSlugDir, `${cleanId}.mp3`);
    if (fs.existsSync(flatPath)) {
      return flatPath;
    }

    // 2. Lookup in <productionDir>/generated/audio-manifest.ts
    if (productionDir) {
      const fromManifest = lookupClipInAudioManifest(
        productionDir,
        publicDir,
        cleanId,
        kind
      );
      if (fromManifest) {
        return fromManifest;
      }
    }

    // 3. Subdirectory fallback: public/audio/<slug>/{voiceovers,sfx,music}/<cleanId>.mp3
    for (const subdir of getSubdirSearchOrder(kind)) {
      const subPath = path.join(audioSlugDir, subdir, `${cleanId}.mp3`);
      if (fs.existsSync(subPath)) {
        return subPath;
      }
    }

    // 4. None exist yet: return expected path for a clear missing-file error
    if (kind) {
      return path.join(audioSlugDir, KIND_TO_AUDIO_SUBDIR[kind], `${cleanId}.mp3`);
    }
    return flatPath;
  }

  throw new Error('Audio cue must specify either "path" or "clipId".');
}

function parseLoudnormStats(stderrText: string): LoudnormStats | null {
  const matches = stderrText.match(/\{[^{}]*\}/g);
  if (!matches || matches.length === 0) return null;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(matches[i]) as unknown;
      if (
        parsed &&
        typeof parsed === 'object' &&
        'input_i' in parsed &&
        'input_tp' in parsed
      ) {
        return parsed as LoudnormStats;
      }
    } catch {
      // keep scanning earlier JSON blocks
    }
  }
  return null;
}

function buildLoudnormFilter(stats: LoudnormStats | null): string {
  const limiter = 'alimiter=limit=0.85:attack=1:release=40:level=disabled';
  if (!stats) {
    return `loudnorm=I=-14.0:TP=-2.2:LRA=11,${limiter}`;
  }

  const inputI = stats.input_i?.trim();
  const inputTp = stats.input_tp?.trim();
  const inputLra = stats.input_lra?.trim();
  const inputThresh = stats.input_thresh?.trim();
  const targetOffset = stats.target_offset?.trim();

  const isSilence =
    !inputI ||
    inputI === '-inf' ||
    !Number.isFinite(Number(inputI)) ||
    !Number.isFinite(Number(inputTp)) ||
    !Number.isFinite(Number(inputLra)) ||
    !Number.isFinite(Number(inputThresh)) ||
    !Number.isFinite(Number(targetOffset));

  if (isSilence) {
    return limiter;
  }

  return (
    `loudnorm=I=-14.0:TP=-2.2:LRA=11:measured_I=${inputI}:measured_TP=${inputTp}:` +
    `measured_LRA=${inputLra}:measured_thresh=${inputThresh}:offset=${targetOffset}:linear=true,` +
    limiter
  );
}

/**
 * Mixes A2 audio layers (voiceovers, SFX, continuous ducked scene music, optional Omni foley)
 * onto a stabilized shot, applies 2-pass `-14 LUFS` linear loudnorm + limiter and optional
 * BT.709 video fades, and outputs AAC 192k 48kHz stereo MP4.
 */
export function mixShotAudioA2(params: MixShotAudioA2Params): void {
  const {
    shot,
    stabMp4,
    finalMp4,
    sceneMusic,
    shotStartInScene,
    isLastShot,
    studioDir,
    publicDir,
    slug,
    productionDir,
  } = params;

  const dur = probeDurationSec(stabMp4);
  const videoHasAudio = hasAudioStream(stabMp4);
  const a2 = shot.audioA2;
  const vos = a2?.voiceovers ?? [];
  const sfxList = a2?.sfx ?? [];
  const keepFoley = a2?.keepOmniFoley;

  const inputs: string[] = ['-i', stabMp4];
  const filterParts: string[] = [];
  const mixLabels: string[] = [];
  let idx = 1;

  for (const vo of vos) {
    const vp = resolveAudioCuePath(
      vo,
      studioDir,
      publicDir,
      slug,
      productionDir,
      'voiceover'
    );
    if (!fs.existsSync(vp)) {
      throw new Error(`Missing voiceover audio for shot "${shot.shotId}": ${vp}`);
    }
    inputs.push('-i', vp);
    const delayMs = Math.round((vo.offsetSec ?? 0) * 1000);
    const gain = vo.gain ?? 1.0;
    const lbl = `vo${idx}`;
    filterParts.push(
      `[${idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${gain},` +
        `adelay=${delayMs}|${delayMs},apad=whole_dur=${dur.toFixed(3)}[${lbl}]`
    );
    mixLabels.push(`[${lbl}]`);
    idx += 1;
  }

  for (const sfx of sfxList) {
    const sp = resolveAudioCuePath(
      sfx,
      studioDir,
      publicDir,
      slug,
      productionDir,
      'sfx'
    );
    if (!fs.existsSync(sp)) {
      throw new Error(`Missing SFX audio for shot "${shot.shotId}": ${sp}`);
    }
    inputs.push('-i', sp);
    const delayMs = Math.round((sfx.offsetSec ?? 0) * 1000);
    const gain = sfx.gain ?? 1.0;
    const lbl = `sfx${idx}`;
    filterParts.push(
      `[${idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${gain},` +
        `adelay=${delayMs}|${delayMs},apad=whole_dur=${dur.toFixed(3)}[${lbl}]`
    );
    mixLabels.push(`[${lbl}]`);
    idx += 1;
  }

  if (sceneMusic && (a2?.useSceneMusic ?? true)) {
    const mp = resolveAudioCuePath(
      sceneMusic,
      studioDir,
      publicDir,
      slug,
      productionDir,
      'music'
    );
    if (!fs.existsSync(mp)) {
      throw new Error(`Missing scene music file: ${mp}`);
    }
    inputs.push('-i', mp);
    const mStart = shotStartInScene;
    const mEnd = mStart + dur;
    const baseVol =
      a2?.musicVolume ??
      (vos.length > 0 ? sceneMusic.duckedVolume : sceneMusic.baseVolume);
    const fadeInDur =
      shotStartInScene === 0 && sceneMusic.fadeInSec > 0
        ? sceneMusic.fadeInSec
        : 0;
    const fadeOutDur =
      a2?.musicFadeOutSec ??
      (isLastShot && sceneMusic.fadeOutSec > 0 ? sceneMusic.fadeOutSec : 0);
    const fadeInClause =
      fadeInDur > 0 ? `,afade=t=in:st=0:d=${fadeInDur.toFixed(2)}` : '';
    const fadeOutClause =
      fadeOutDur > 0
        ? `,afade=t=out:st=${Math.max(0, dur - fadeOutDur).toFixed(
            2
          )}:d=${fadeOutDur.toFixed(2)}`
        : '';
    const lbl = `mus${idx}`;
    filterParts.push(
      `[${idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
        `atrim=${mStart.toFixed(3)}:${mEnd.toFixed(3)},asetpts=PTS-STARTPTS${fadeInClause}${fadeOutClause},` +
        `volume=${baseVol},apad=whole_dur=${dur.toFixed(3)}[${lbl}]`
    );
    mixLabels.push(`[${lbl}]`);
    idx += 1;
  }

  if (keepFoley && videoHasAudio) {
    const fStart =
      typeof keepFoley === 'object' ? (keepFoley.startSec ?? 0) : 0;
    const fEnd =
      typeof keepFoley === 'object' ? (keepFoley.endSec ?? dur) : dur;
    const fGain =
      typeof keepFoley === 'object' ? (keepFoley.gain ?? 1.0) : 1.0;
    const delayMs = Math.round(fStart * 1000);
    const lbl = 'foley';
    filterParts.push(
      `[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
        `atrim=${fStart.toFixed(3)}:${fEnd.toFixed(3)},asetpts=PTS-STARTPTS,` +
        `afade=t=in:st=0:d=0.15,volume=${fGain},adelay=${delayMs}|${delayMs},` +
        `apad=whole_dur=${dur.toFixed(3)}[${lbl}]`
    );
    mixLabels.push(`[${lbl}]`);
  }

  if (mixLabels.length === 0) {
    if (videoHasAudio) {
      filterParts.push(
        '[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,anull[aout]'
      );
    } else {
      filterParts.push(
        `anullsrc=r=48000:cl=stereo,atrim=0:${dur.toFixed(3)}[aout]`
      );
    }
  } else {
    filterParts.push(
      `${mixLabels.join('')}amix=inputs=${
        mixLabels.length
      }:duration=longest:dropout_transition=0:normalize=0,atrim=0:${dur.toFixed(
        3
      )}[aout]`
    );
  }

  fs.mkdirSync(path.dirname(finalMp4), { recursive: true });

  const tmpWav = path.join(
    os.tmpdir(),
    `mp-cinema-a2-${process.pid}-${crypto.randomBytes(6).toString('hex')}.wav`
  );

  try {
    // Render intermediate 24-bit WAV mix
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        ...inputs,
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '[aout]',
        '-c:a',
        'pcm_s24le',
        tmpWav,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    // Pass 1: measure loudnorm stats
    const pass1 = spawnSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-i',
        tmpWav,
        '-af',
        'loudnorm=I=-14.0:TP=-2.2:LRA=11:print_format=json',
        '-f',
        'null',
        '-',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    if (pass1.status !== 0) {
      throw new Error(
        `FFmpeg loudnorm pass 1 failed for shot "${shot.shotId}": ${pass1.stderr}`
      );
    }

    const stats = parseLoudnormStats(pass1.stderr || '');
    const lnFilter = buildLoudnormFilter(stats);

    const vfParts: string[] = [];
    const fadeIn = shot.videoFadeInSec ?? 0;
    const fadeOut = shot.videoFadeOutSec ?? 0;
    const fadeColor = shot.videoFadeColor ?? '#070B14';
    if (fadeIn > 0) {
      vfParts.push(`fade=t=in:st=0:d=${fadeIn.toFixed(2)}:color=${fadeColor}`);
    }
    if (fadeOut > 0) {
      vfParts.push(
        `fade=t=out:st=${Math.max(0, dur - fadeOut).toFixed(
          2
        )}:d=${fadeOut.toFixed(2)}:color=${fadeColor}`
      );
    }

    const videoArgs: string[] =
      vfParts.length > 0
        ? [
            '-vf',
            vfParts.join(','),
            '-c:v',
            'libx264',
            '-preset',
            'medium',
            '-crf',
            '16',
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
          ]
        : ['-c:v', 'copy'];

    // Pass 2: linear loudnorm + limiter + mux onto stabilized video
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-i',
        stabMp4,
        '-i',
        tmpWav,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        ...videoArgs,
        '-af',
        lnFilter,
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-shortest',
        '-movflags',
        '+faststart',
        finalMp4,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
  } finally {
    fs.rmSync(tmpWav, { force: true });
  }
}

function escapeConcatPath(filePath: string): string {
  return filePath.replace(/'/g, "'\\''");
}

function concatMasterAndVerifyDecode(
  shotFiles: readonly string[],
  masterMp4: string
): void {
  fs.mkdirSync(path.dirname(masterMp4), { recursive: true });
  const concatListPath = path.join(
    os.tmpdir(),
    `mp-cinema-concat-${process.pid}-${crypto.randomBytes(6).toString('hex')}.txt`
  );
  const content =
    shotFiles.map((filePath) => `file '${escapeConcatPath(filePath)}'`).join('\n') +
    '\n';
  fs.writeFileSync(concatListPath, content, 'utf8');

  try {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatListPath,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        masterMp4,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const decodeCheck = spawnSync(
      'ffmpeg',
      ['-v', 'error', '-i', masterMp4, '-f', 'null', '-'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    if (decodeCheck.status !== 0 || (decodeCheck.stderr && decodeCheck.stderr.trim())) {
      throw new Error(
        `DECODE_OK verification failed for ${masterMp4}: ${
          decodeCheck.stderr?.trim() || `exit code ${decodeCheck.status}`
        }`
      );
    }
  } finally {
    fs.rmSync(concatListPath, { force: true });
  }
}

/**
 * Runs the Cinema `audio` stage: A2 audio mix + 2-pass `-14 LUFS` normalization per shot,
 * lossless concat into `<sceneId>-master.mp4`, `DECODE_OK` verification, and `review.html` update.
 */
export async function runCinemaAudioStage(
  opts: CinemaAudioOptions
): Promise<StagePlanResult> {
  const paths = resolveCinemaPaths({
    slug: opts.slug,
    cwd: opts.cwd,
    dir: opts.dir,
  });
  const project = loadCinemaProject(paths.productionDir);
  const { data: scene } = loadCinemaScene(
    paths.productionDir,
    opts.scene,
    paths.workspace.rootDir
  );

  let setBible: SetBible | undefined;
  try {
    setBible = loadSetBible(
      paths.productionDir,
      scene.locationSet,
      paths.workspace.rootDir
    ).data;
  } catch {
    setBible = undefined;
  }

  const dryRun = Boolean(opts.dryRun);
  const mock = Boolean(opts.mock);
  const onlySet = parseOnlyFilter(opts.only);

  const sceneOutDir = path.join(paths.scenesOutDir, scene.sceneId);
  const shotsDir = path.join(sceneOutDir, 'shots');
  const publicDir = path.resolve(
    paths.workspace.studioDir,
    paths.config.publicDir
  );

  const shotFiles: string[] = [];
  const items: StagePlanItem[] = [];
  let offsetAcc = 0;

  for (let i = 0; i < scene.shots.length; i += 1) {
    const shot = scene.shots[i];
    const isLastShot = i === scene.shots.length - 1;
    const stabMp4 = path.join(shotsDir, `${shot.shotId}_stab.mp4`);
    const finalMp4 = path.join(shotsDir, `${shot.shotId}_final.mp4`);
    shotFiles.push(finalMp4);

    const shouldRun = !onlySet || onlySet.has(shot.shotId);
    if (!shouldRun) {
      items.push({
        id: `${shot.shotId}_final`,
        label: `Audio A2: ${shot.shotId}`,
        outPath: finalMp4,
        action: 'skip',
      });
      offsetAcc += shot.durationSec;
      continue;
    }

    if (!dryRun) {
      if (!fs.existsSync(stabMp4)) {
        throw new Error(
          `Missing stabilized video for shot "${shot.shotId}": ${stabMp4} (run render stage first).`
        );
      }
      mixShotAudioA2({
        shot,
        stabMp4,
        finalMp4,
        sceneMusic: scene.music,
        shotStartInScene: offsetAcc,
        isLastShot,
        studioDir: paths.workspace.studioDir,
        publicDir,
        slug: paths.slug,
        productionDir: paths.productionDir,
      });
    }

    items.push({
      id: `${shot.shotId}_final`,
      label: `Audio A2: ${shot.shotId}`,
      outPath: finalMp4,
      action: 'generate',
    });

    offsetAcc += shot.durationSec;
  }

  const masterMp4 = path.join(sceneOutDir, `${scene.sceneId}-master.mp4`);
  let reviewHtmlPath: string | undefined;

  if (!dryRun) {
    if (shotFiles.length > 0 && shotFiles.every((p) => fs.existsSync(p))) {
      concatMasterAndVerifyDecode(shotFiles, masterMp4);
    }
    reviewHtmlPath = writeReviewHtml({
      scene,
      setBible,
      project,
      sceneOutDir,
    });
  }

  return summarizeStagePlan('audio', paths.slug, sceneOutDir, items, {
    dryRun,
    mock,
    reviewHtmlPath,
  });
}
