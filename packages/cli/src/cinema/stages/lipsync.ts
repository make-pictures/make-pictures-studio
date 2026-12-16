import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractExportedJson,
  loadCinemaProject,
  loadCinemaScene,
  parseOnlyFilter,
  resolveCinemaPaths,
} from './shared';
import type { AudioCueRef } from '../schemas';

export interface TwoPointLipSyncResult {
  startFrom: number;
  playbackRate: number;
  alignedStartSec: number;
  alignedEndSec: number;
  clampedToClipEnd: boolean;
  recommendLCutAtSec?: number;
}

const ELEVENLABS_INLINE_TAG_RE = /^\[[^\]]+\]$/;

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeTwoPointLipSyncLocal(input: {
  omniSpeechStartSec: number;
  omniSpeechEndSec: number;
  clipDurationSec: number;
  voFirstWordSec: number;
  voLastWordSec: number;
  shotDurationSec?: number;
  fps?: number;
  minRate?: number;
  maxRate?: number;
}): TwoPointLipSyncResult {
  const fps = Math.max(1, Math.round(input.fps ?? 60));
  const minRate = input.minRate ?? 0.84;
  const maxRate = input.maxRate ?? 1.15;
  const clipDuration = Math.max(0.1, input.clipDurationSec);
  const omniStart = clampNum(input.omniSpeechStartSec, 0, clipDuration);
  const omniEnd = clampNum(
    Math.max(omniStart + 0.05, input.omniSpeechEndSec),
    omniStart + 0.05,
    clipDuration
  );
  const voStart = Math.max(0, input.voFirstWordSec);
  const voEnd = Math.max(voStart + 0.05, input.voLastWordSec);
  const shotDuration = Math.max(voEnd, input.shotDurationSec ?? voEnd);

  let playbackRate = clampNum(
    (omniEnd - omniStart) / (voEnd - voStart),
    minRate,
    maxRate
  );
  let clampedToClipEnd = false;
  let startFrom = Math.max(
    0,
    Math.round(omniStart * fps - voStart * fps * playbackRate)
  );

  // Solve t_video(shotDuration) = omniStart + (shotDuration - voStart) * r <= safeClipLimit directly
  const maxVideoTimeAtShotEnd =
    (startFrom + shotDuration * fps * playbackRate) / fps;
  const safeClipLimit = Math.max(0.1, clipDuration - 0.04);
  if (maxVideoTimeAtShotEnd > safeClipLimit && shotDuration > 0) {
    const tailAfterFirstWord = Math.max(0.05, shotDuration - voStart);
    const maxSafeRate =
      omniStart > voStart * minRate
        ? (safeClipLimit - omniStart) / tailAfterFirstWord
        : safeClipLimit / shotDuration;
    if (maxSafeRate < playbackRate) {
      playbackRate = clampNum(maxSafeRate, minRate * 0.85, maxRate);
      startFrom = Math.max(
        0,
        Math.round(omniStart * fps - voStart * fps * playbackRate)
      );
      clampedToClipEnd = true;
    }
  }

  // Final hard invariant: startFrom + shotDuration * playbackRate * fps MUST NOT exceed safeClipLimit
  const maxAllowedStartFrom = Math.max(
    0,
    Math.floor((safeClipLimit - shotDuration * playbackRate) * fps)
  );
  if (startFrom > maxAllowedStartFrom) {
    startFrom = maxAllowedStartFrom;
    clampedToClipEnd = true;
  }

  playbackRate = Number(playbackRate.toFixed(4));
  const alignedStartSec = Number(
    ((startFrom + voStart * fps * playbackRate) / fps).toFixed(3)
  );
  const alignedEndSec = Number(
    ((startFrom + voEnd * fps * playbackRate) / fps).toFixed(3)
  );

  let recommendLCutAtSec: number | undefined;
  if (alignedEndSec > omniEnd + 0.35 && playbackRate > 0) {
    const localWhenOmniStops =
      (omniEnd * fps - startFrom) / (fps * playbackRate);
    if (localWhenOmniStops > voStart + 0.4 && localWhenOmniStops < voEnd) {
      recommendLCutAtSec = Number(
        Math.max(voStart + 0.25, localWhenOmniStops - 0.1).toFixed(2)
      );
    }
  }

  return {
    startFrom,
    playbackRate,
    alignedStartSec,
    alignedEndSec,
    clampedToClipEnd,
    ...(recommendLCutAtSec !== undefined ? { recommendLCutAtSec } : {}),
  };
}

function countSilentWordsLocal(params: {
  words: ReadonlyArray<{ word?: string; start: number; end: number }>;
  startFrom: number;
  playbackRate: number;
  omniSpeechStartSec: number;
  omniSpeechEndSec: number;
  fps?: number;
  toleranceSec?: number;
}): { silentWordCount: number; silentWords: string[] } {
  const fps = params.fps ?? 60;
  const tol = params.toleranceSec ?? 0.18;
  const silentWords: string[] = [];
  for (const w of params.words) {
    const midLocalSec = (w.start + w.end) * 0.5;
    const videoSec =
      (params.startFrom + midLocalSec * fps * params.playbackRate) / fps;
    if (
      videoSec < params.omniSpeechStartSec - tol ||
      videoSec > params.omniSpeechEndSec + tol
    ) {
      silentWords.push(w.word ?? `${w.start.toFixed(2)}s`);
    }
  }
  return { silentWordCount: silentWords.length, silentWords };
}

export interface LipSyncStageOptions {
  slug: string;
  scene?: string;
  only?: string;
  cwd?: string;
  dir?: string;
  /** Number of visual mouth-audit sample points per dialogue shot (default `8`, e.g. 12%..95%) */
  points?: number;
  /** Peak RMS fraction threshold for active speech detection (default `0.22`) */
  rmsThresholdFraction?: number;
  dryRun?: boolean;
  mock?: boolean;
}

export interface ShotLipSyncAuditEntry {
  shotId: string;
  videoPath: string;
  clipDurationSec: number;
  hasAudioSpeech: boolean;
  omniSpeechStartSec: number;
  omniSpeechEndSec: number;
  hasVoiceover: boolean;
  voClipIds?: string[];
  voFirstWordSec?: number;
  voLastWordSec?: number;
  lipSync?: TwoPointLipSyncResult;
  silentWordCount: number;
  silentWords: string[];
  warning?: string;
}

export interface LipSyncStageResult {
  stage: 'lipsync';
  slug: string;
  sceneId: string;
  dryRun: boolean;
  mock: boolean;
  shotsAudited: number;
  dialogueShots: number;
  totalSilentWords: number;
  auditJsonPath: string;
  contactSheetPath?: string;
  shots: ShotLipSyncAuditEntry[];
}

interface VoiceoverWordEntry {
  word: string;
  start: number;
  end: number;
}

interface VoiceoverManifestEntry {
  sceneId?: string;
  text?: string;
  audioFile?: string;
  durationInSeconds?: number;
  words?: VoiceoverWordEntry[];
}

/**
 * Measures the active speech span (`[speechStartSec, speechEndSec]`) from mono 16-bit PCM samples
 * using a sliding window RMS envelope thresholded at `thresholdFraction` (default `22%`) of peak RMS.
 * Returns `hasSpeech: false` (`0..0`) when the audio track is silent so mute clips are never misreported as active speech.
 */
export function detectSpeechSpanFromPcm16(
  pcmBuffer: Buffer,
  sampleRate = 16000,
  thresholdFraction = 0.22
): {
  hasSpeech: boolean;
  speechStartSec: number;
  speechEndSec: number;
  durationSec: number;
  peakRms: number;
} {
  const totalSamples = Math.floor(pcmBuffer.length / 2);
  const durationSec = totalSamples / Math.max(1, sampleRate);
  if (totalSamples < 160) {
    return {
      hasSpeech: false,
      speechStartSec: 0,
      speechEndSec: 0,
      durationSec: Number(durationSec.toFixed(3)),
      peakRms: 0,
    };
  }

  const hopSamples = Math.max(1, Math.round(sampleRate * 0.02)); // 20 ms hop
  const winSamples = Math.max(hopSamples, Math.round(sampleRate * 0.04)); // 40 ms window
  const rmsValues: number[] = [];
  let peakRms = 0;

  for (let offset = 0; offset + winSamples <= totalSamples; offset += hopSamples) {
    let sumSq = 0;
    for (let i = 0; i < winSamples; i++) {
      const sample = pcmBuffer.readInt16LE((offset + i) * 2) / 32768;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / winSamples);
    rmsValues.push(rms);
    if (rms > peakRms) peakRms = rms;
  }

  if (peakRms < 0.004 || rmsValues.length === 0) {
    return {
      hasSpeech: false,
      speechStartSec: 0,
      speechEndSec: 0,
      durationSec: Number(durationSec.toFixed(3)),
      peakRms: Number(peakRms.toFixed(5)),
    };
  }

  const threshold = peakRms * thresholdFraction;
  let firstActiveIdx = -1;
  let lastActiveIdx = -1;
  for (let i = 0; i < rmsValues.length; i++) {
    if (rmsValues[i] >= threshold) {
      if (firstActiveIdx === -1) firstActiveIdx = i;
      lastActiveIdx = i;
    }
  }

  if (firstActiveIdx === -1 || lastActiveIdx === -1) {
    return {
      hasSpeech: false,
      speechStartSec: 0,
      speechEndSec: 0,
      durationSec: Number(durationSec.toFixed(3)),
      peakRms: Number(peakRms.toFixed(5)),
    };
  }

  const hopSec = hopSamples / sampleRate;
  const winSec = winSamples / sampleRate;
  const speechStartSec = Math.max(0, firstActiveIdx * hopSec);
  const speechEndSec = Math.min(durationSec, lastActiveIdx * hopSec + winSec);

  return {
    hasSpeech: true,
    speechStartSec: Number(speechStartSec.toFixed(3)),
    speechEndSec: Number(speechEndSec.toFixed(3)),
    durationSec: Number(durationSec.toFixed(3)),
    peakRms: Number(peakRms.toFixed(5)),
  };
}

function probeVideoDurationSec(videoPath: string): number {
  try {
    const out = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        videoPath,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    const parsed = Number(out);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function measureOmniAudioSpan(
  videoPath: string,
  thresholdFraction: number
): {
  hasSpeech: boolean;
  speechStartSec: number;
  speechEndSec: number;
  durationSec: number;
} {
  const probedDuration = probeVideoDurationSec(videoPath);
  try {
    const pcm = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        videoPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        's16le',
        '-',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }
    );
    const span = detectSpeechSpanFromPcm16(pcm, 16000, thresholdFraction);
    return {
      hasSpeech: span.hasSpeech,
      speechStartSec: span.speechStartSec,
      speechEndSec: span.speechEndSec,
      durationSec: probedDuration > 0 ? probedDuration : span.durationSec,
    };
  } catch {
    return {
      hasSpeech: false,
      speechStartSec: 0,
      speechEndSec: 0,
      durationSec: probedDuration,
    };
  }
}

function readVoiceoverManifest(
  productionDir: string
): Record<string, VoiceoverManifestEntry> | null {
  const manifestPath = path.join(
    productionDir,
    'generated',
    'audio-manifest.ts'
  );
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const source = fs.readFileSync(manifestPath, 'utf8');
    return extractExportedJson<Record<string, VoiceoverManifestEntry>>(
      source,
      'VOICEOVER_MANIFEST'
    );
  } catch {
    return null;
  }
}

function findVoiceoverEntry(
  manifest: Record<string, VoiceoverManifestEntry> | null,
  cue: AudioCueRef
): VoiceoverManifestEntry | null {
  if (!manifest) return null;
  if (cue.clipId) {
    const clean = cue.clipId.trim().replace(/\.mp3$/i, '');
    if (manifest[clean]) return manifest[clean];
    for (const entry of Object.values(manifest)) {
      if (
        entry.sceneId === clean ||
        entry.audioFile?.toLowerCase().endsWith(`/${clean.toLowerCase()}.mp3`) ||
        entry.audioFile?.toLowerCase() === `${clean.toLowerCase()}.mp3`
      ) {
        return entry;
      }
    }
  }
  if (cue.path) {
    const base = path.basename(cue.path).replace(/\.mp3$/i, '');
    if (manifest[base]) return manifest[base];
    for (const entry of Object.values(manifest)) {
      if (
        entry.sceneId === base ||
        entry.audioFile?.toLowerCase().endsWith(`/${base.toLowerCase()}.mp3`)
      ) {
        return entry;
      }
    }
  }
  return null;
}

function isSpokenWordToken(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  if (ELEVENLABS_INLINE_TAG_RE.test(trimmed)) return false;
  return true;
}

function buildVisualMouthAuditContactSheet(params: {
  shots: Array<{
    shotId: string;
    videoPath: string;
    sampleTimesSec: number[];
  }>;
  outPngPath: string;
}): boolean {
  if (params.shots.length === 0) return false;
  const tmpDir = `${params.outPngPath}.${process.pid}.tmp-frames`;
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  const tileW = 320;
  const tileH = 180;

  try {
    const targetCols = Math.max(
      1,
      ...params.shots.map((s) => s.sampleTimesSec.length)
    );
    const rowFiles: string[] = [];

    for (let sIdx = 0; sIdx < params.shots.length; sIdx++) {
      const shot = params.shots[sIdx];
      if (!fs.existsSync(shot.videoPath)) continue;
      const frameFiles: string[] = [];

      for (let pIdx = 0; pIdx < targetCols; pIdx++) {
        const ts = Math.max(
          0,
          shot.sampleTimesSec[Math.min(pIdx, shot.sampleTimesSec.length - 1)] ?? 0
        );
        const tileOut = path.join(tmpDir, `s${sIdx}_p${pIdx}.png`);
        try {
          execFileSync(
            'ffmpeg',
            [
              '-y',
              '-v',
              'error',
              '-ss',
              ts.toFixed(3),
              '-i',
              shot.videoPath,
              '-frames:v',
              '1',
              '-vf',
              `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x0F172A`,
              tileOut,
            ],
            { stdio: ['ignore', 'ignore', 'ignore'] }
          );
        } catch {
          // Synthesize a dark placeholder tile so hstack/vstack widths never mismatch
          try {
            execFileSync(
              'ffmpeg',
              [
                '-y',
                '-v',
                'error',
                '-f',
                'lavfi',
                '-i',
                `color=c=0x0F172A:s=${tileW}x${tileH}:d=0.04`,
                '-frames:v',
                '1',
                tileOut,
              ],
              { stdio: ['ignore', 'ignore', 'ignore'] }
            );
          } catch {
            // Ignore placeholder synthesis failure
          }
        }
        if (fs.existsSync(tileOut)) {
          frameFiles.push(tileOut);
        }
      }

      if (frameFiles.length === targetCols) {
        const rowOut = path.join(tmpDir, `row_${sIdx}.png`);
        if (frameFiles.length === 1) {
          fs.copyFileSync(frameFiles[0], rowOut);
        } else {
          const inputs = frameFiles.flatMap((f) => ['-i', f]);
          execFileSync(
            'ffmpeg',
            [
              '-y',
              '-v',
              'error',
              ...inputs,
              '-filter_complex',
              `hstack=inputs=${frameFiles.length}`,
              rowOut,
            ],
            { stdio: ['ignore', 'ignore', 'ignore'] }
          );
        }
        if (fs.existsSync(rowOut)) {
          rowFiles.push(rowOut);
        }
      }
    }

    if (rowFiles.length === 0) return false;
    fs.mkdirSync(path.dirname(params.outPngPath), { recursive: true });
    if (rowFiles.length === 1) {
      fs.copyFileSync(rowFiles[0], params.outPngPath);
      return true;
    }

    const inputs = rowFiles.flatMap((f) => ['-i', f]);
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        ...inputs,
        '-filter_complex',
        `vstack=inputs=${rowFiles.length}`,
        params.outPngPath,
      ],
      { stdio: ['ignore', 'ignore', 'ignore'] }
    );
    return fs.existsSync(params.outPngPath);
  } catch {
    return false;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Runs two-point lip-sync analysis (`startFrom` + `playbackRate`), silent-word scanning across
 * all voiceover cues (stripping `[audio_tags]`), and dense 4/8-point (`12%..95%`) visual
 * mouth-audit contact-sheet generation for all dialogue shots in a Cinema scene.
 */
export async function runCinemaLipSyncStage(
  opts: LipSyncStageOptions
): Promise<LipSyncStageResult> {
  const paths = resolveCinemaPaths({
    slug: opts.slug,
    cwd: opts.cwd,
    dir: opts.dir,
  });
  loadCinemaProject(paths.productionDir);
  const { data: scene } = loadCinemaScene(
    paths.productionDir,
    opts.scene,
    paths.workspace.rootDir
  );

  const dryRun = Boolean(opts.dryRun);
  const mock = Boolean(opts.mock);
  const points = Math.max(2, Math.min(12, Math.round(opts.points ?? 8)));
  const thresholdFraction = opts.rmsThresholdFraction ?? 0.22;
  const fps = paths.config.fps || 60;

  const sceneOutDir = path.join(paths.scenesOutDir, scene.sceneId);
  const shotsDir = path.join(sceneOutDir, 'shots');
  const auditJsonPath = path.join(sceneOutDir, 'lipsync-audit.json');
  const contactSheetPath = path.join(
    sceneOutDir,
    `mouth-audit-${scene.sceneId}.png`
  );

  const voManifest = readVoiceoverManifest(paths.productionDir);
  const onlySet = parseOnlyFilter(opts.only);
  const selectedShots = onlySet
    ? scene.shots.filter((s) => onlySet.has(s.shotId))
    : scene.shots;
  const auditEntries: ShotLipSyncAuditEntry[] = [];
  const visualSheetJobs: Array<{
    shotId: string;
    videoPath: string;
    sampleTimesSec: number[];
  }> = [];

  for (const shot of selectedShots) {
    const rawMp4 = path.join(shotsDir, `${shot.shotId}_raw.mp4`);
    const stabMp4 = path.join(shotsDir, `${shot.shotId}_stab.mp4`);
    const finalMp4 = path.join(shotsDir, `${shot.shotId}_final.mp4`);

    // NEVER measure Omni actor scratch audio on `_final.mp4` (contains dubbed ElevenLabs VO + music)
    const videoForAudio = fs.existsSync(rawMp4)
      ? rawMp4
      : fs.existsSync(stabMp4)
        ? stabMp4
        : '';
    const videoForVisual = fs.existsSync(stabMp4)
      ? stabMp4
      : fs.existsSync(finalMp4)
        ? finalMp4
        : rawMp4;

    const span =
      dryRun || mock
        ? {
            hasSpeech: true,
            speechStartSec: 0.25,
            speechEndSec: Math.max(0.5, shot.durationSec - 0.35),
            durationSec: shot.durationSec,
          }
        : videoForAudio
          ? measureOmniAudioSpan(videoForAudio, thresholdFraction)
          : {
              hasSpeech: false,
              speechStartSec: 0,
              speechEndSec: 0,
              durationSec: probeVideoDurationSec(videoForVisual) || shot.durationSec,
            };

    const voCues = shot.audioA2?.voiceovers ?? [];
    if (voCues.length === 0) {
      auditEntries.push({
        shotId: shot.shotId,
        videoPath: videoForVisual,
        clipDurationSec: Number((span.durationSec || shot.durationSec).toFixed(3)),
        hasAudioSpeech: span.hasSpeech,
        omniSpeechStartSec: span.speechStartSec,
        omniSpeechEndSec: span.speechEndSec,
        hasVoiceover: false,
        silentWordCount: 0,
        silentWords: [],
      });
      continue;
    }

    // Aggregate spoken words across ALL voiceover cues in this shot, stripping [audio_tags]
    const aggregatedWords: Array<{ word: string; start: number; end: number }> = [];
    const voClipIds: string[] = [];
    let fallbackStart = Number.POSITIVE_INFINITY;
    let fallbackEnd = 0;

    for (const cue of voCues) {
      const voEntry = findVoiceoverEntry(voManifest, cue);
      const offset = cue.offsetSec ?? 0;
      const label = cue.clipId ?? cue.path;
      if (label) voClipIds.push(label);

      const entryWords = (voEntry?.words ?? []).filter((w) =>
        isSpokenWordToken(w.word)
      );
      if (entryWords.length > 0) {
        for (const w of entryWords) {
          aggregatedWords.push({
            word: w.word,
            start: offset + w.start,
            end: offset + w.end,
          });
        }
      } else {
        fallbackStart = Math.min(fallbackStart, offset);
        fallbackEnd = Math.max(
          fallbackEnd,
          offset +
            (voEntry?.durationInSeconds ??
              Math.max(0.5, shot.durationSec - offset))
        );
      }
    }

    aggregatedWords.sort((a, b) => a.start - b.start);
    const voFirstWordSec =
      aggregatedWords.length > 0
        ? aggregatedWords[0].start
        : Number.isFinite(fallbackStart)
          ? fallbackStart
          : 0;
    const voLastWordSec =
      aggregatedWords.length > 0
        ? aggregatedWords[aggregatedWords.length - 1].end
        : Math.max(voFirstWordSec + 0.5, fallbackEnd);

    const effectiveClipDuration = span.durationSec || shot.durationSec;

    if (!span.hasSpeech) {
      auditEntries.push({
        shotId: shot.shotId,
        videoPath: videoForVisual,
        clipDurationSec: Number(effectiveClipDuration.toFixed(3)),
        hasAudioSpeech: false,
        omniSpeechStartSec: 0,
        omniSpeechEndSec: 0,
        hasVoiceover: true,
        voClipIds,
        voFirstWordSec: Number(voFirstWordSec.toFixed(3)),
        voLastWordSec: Number(voLastWordSec.toFixed(3)),
        silentWordCount: aggregatedWords.length,
        silentWords: aggregatedWords.map((w) => w.word),
        warning:
          'No active Omni scratch audio speech detected on raw/stab clip (silent or audio-stripped clip); re-render with scratch audio or verify mouth movement visually.',
      });
      continue;
    }

    const lipSync = computeTwoPointLipSyncLocal({
      omniSpeechStartSec: span.speechStartSec,
      omniSpeechEndSec: span.speechEndSec,
      clipDurationSec: effectiveClipDuration,
      voFirstWordSec,
      voLastWordSec,
      shotDurationSec: Math.max(shot.durationSec, voLastWordSec + 0.15),
      fps,
    });

    const { silentWordCount, silentWords } =
      aggregatedWords.length > 0
        ? countSilentWordsLocal({
            words: aggregatedWords,
            startFrom: lipSync.startFrom,
            playbackRate: lipSync.playbackRate,
            omniSpeechStartSec: span.speechStartSec,
            omniSpeechEndSec: span.speechEndSec,
            fps,
          })
        : { silentWordCount: 0, silentWords: [] };

    const sampleFracs: number[] = [];
    for (let i = 0; i < points; i++) {
      sampleFracs.push(0.12 + (i / (points - 1)) * (0.95 - 0.12));
    }
    const voSpan = Math.max(0.2, voLastWordSec - voFirstWordSec);
    const sampleTimesSec = sampleFracs.map((f) => {
      const localSec = voFirstWordSec + f * voSpan;
      return Math.max(
        0,
        Math.min(
          Math.max(0.1, effectiveClipDuration - 0.05),
          (lipSync.startFrom + localSec * fps * lipSync.playbackRate) / fps
        )
      );
    });

    if (!dryRun && !mock && fs.existsSync(videoForVisual)) {
      visualSheetJobs.push({
        shotId: shot.shotId,
        videoPath: videoForVisual,
        sampleTimesSec,
      });
    }

    auditEntries.push({
      shotId: shot.shotId,
      videoPath: videoForVisual,
      clipDurationSec: Number(effectiveClipDuration.toFixed(3)),
      hasAudioSpeech: true,
      omniSpeechStartSec: span.speechStartSec,
      omniSpeechEndSec: span.speechEndSec,
      hasVoiceover: true,
      voClipIds,
      voFirstWordSec: Number(voFirstWordSec.toFixed(3)),
      voLastWordSec: Number(voLastWordSec.toFixed(3)),
      lipSync,
      silentWordCount,
      silentWords,
    });
  }

  let wroteSheet = false;
  if (!dryRun && !mock && visualSheetJobs.length > 0) {
    wroteSheet = buildVisualMouthAuditContactSheet({
      shots: visualSheetJobs,
      outPngPath: contactSheetPath,
    });
  }

  const dialogueShots = auditEntries.filter((e) => e.hasVoiceover).length;
  const totalSilentWords = auditEntries.reduce(
    (sum, e) => sum + e.silentWordCount,
    0
  );

  const result: LipSyncStageResult = {
    stage: 'lipsync',
    slug: paths.slug,
    sceneId: scene.sceneId,
    dryRun,
    mock,
    shotsAudited: auditEntries.length,
    dialogueShots,
    totalSilentWords,
    auditJsonPath,
    ...(wroteSheet ? { contactSheetPath } : {}),
    shots: auditEntries,
  };

  if (!dryRun) {
    fs.mkdirSync(sceneOutDir, { recursive: true });
    fs.writeFileSync(
      auditJsonPath,
      `${JSON.stringify(result, null, 2)}\n`,
      'utf8'
    );
  }

  return result;
}
