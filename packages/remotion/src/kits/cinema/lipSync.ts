export interface TwoPointLipSyncInput {
  /** Start of active mouth/speech activity inside the Omni clip (seconds, e.g. 22% peak RMS) */
  omniSpeechStartSec: number;
  /** End of active mouth/speech activity inside the Omni clip (seconds, e.g. 22% peak RMS) */
  omniSpeechEndSec: number;
  /** Total duration of the Omni clip in seconds */
  clipDurationSec: number;
  /** Start of the first spoken ElevenLabs word relative to the shot start (seconds) */
  voFirstWordSec: number;
  /** End of the last spoken ElevenLabs word relative to the shot start (seconds) */
  voLastWordSec: number;
  /** Total local duration of the shot on the Remotion timeline (seconds) */
  shotDurationSec?: number;
  /** Composition FPS (default `60`) */
  fps?: number;
  /** Minimum playbackRate clamp (default `0.84`) */
  minRate?: number;
  /** Maximum playbackRate clamp (default `1.15`) */
  maxRate?: number;
}

export interface TwoPointLipSyncResult {
  /** Remotion `<OffthreadVideo startFrom={...} />` integer frame offset (at composition `fps`) */
  startFrom: number;
  /** Remotion `<OffthreadVideo playbackRate={...} />` speed multiplier */
  playbackRate: number;
  /** Source Omni video timestamp (seconds) aligned to `voFirstWordSec` */
  alignedStartSec: number;
  /** Source Omni video timestamp (seconds) aligned to `voLastWordSec` */
  alignedEndSec: number;
  /** Whether `playbackRate` had to be lowered so the clip does not freeze before the shot ends */
  clampedToClipEnd: boolean;
  /**
   * When the voiceover continues significantly past the Omni clip's active speech window,
   * recommends cutting (L-cut) to a macro/visualization at this local shot timestamp (seconds).
   */
  recommendLCutAtSec?: number;
}

export interface WordSpanLike {
  word?: string;
  start: number;
  end: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Evaluates the exact source video timestamp (in seconds) that Remotion `<OffthreadVideo>`
 * renders at local shot frame `localFrame`:
 *   `t_video(L) = (startFrom + L * playbackRate) / fps`
 */
export function evaluateLipSyncVideoTimeSec(params: {
  startFrom: number;
  playbackRate: number;
  localFrame: number;
  fps?: number;
}): number {
  const fps = params.fps ?? 60;
  return (params.startFrom + params.localFrame * params.playbackRate) / fps;
}

/**
 * Computes two-point lip-sync alignment (`startFrom` + `playbackRate`) for Remotion `<OffthreadVideo>`
 * so character lips open on the exact first syllable AND close on the exact final syllable of
 * ElevenLabs `eleven_v4` speech, while safely clamping to clip bounds so the video never freezes.
 */
export function computeTwoPointLipSync(
  input: TwoPointLipSyncInput
): TwoPointLipSyncResult {
  const fps = Math.max(1, Math.round(input.fps ?? 60));
  const minRate = input.minRate ?? 0.84;
  const maxRate = input.maxRate ?? 1.15;

  const clipDuration = Math.max(0.1, input.clipDurationSec);
  const omniStart = clamp(input.omniSpeechStartSec, 0, clipDuration);
  const omniEnd = clamp(
    Math.max(omniStart + 0.05, input.omniSpeechEndSec),
    omniStart + 0.05,
    clipDuration
  );

  const voStart = Math.max(0, input.voFirstWordSec);
  const voEnd = Math.max(voStart + 0.05, input.voLastWordSec);
  const shotDuration = Math.max(voEnd, input.shotDurationSec ?? voEnd);

  const omniSpan = omniEnd - omniStart;
  const voSpan = voEnd - voStart;

  let playbackRate = clamp(omniSpan / voSpan, minRate, maxRate);
  let clampedToClipEnd = false;

  const localFirstWordFrame = voStart * fps;
  let startFrom = Math.max(
    0,
    Math.round(omniStart * fps - localFirstWordFrame * playbackRate)
  );

  // Prevent hitting EOF freeze before `shotDuration` completes.
  // Solve t_video(shotDuration) = omniStart + (shotDuration - voStart) * r <= safeClipLimit directly.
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
      playbackRate = clamp(maxSafeRate, minRate * 0.85, maxRate);
      startFrom = Math.max(
        0,
        Math.round(omniStart * fps - localFirstWordFrame * playbackRate)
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
    evaluateLipSyncVideoTimeSec({
      startFrom,
      playbackRate,
      localFrame: voStart * fps,
      fps,
    }).toFixed(3)
  );
  const alignedEndSec = Number(
    evaluateLipSyncVideoTimeSec({
      startFrom,
      playbackRate,
      localFrame: voEnd * fps,
      fps,
    }).toFixed(3)
  );

  // If the aligned VO end extends > 0.35 s past the Omni clip's active speech window,
  // recommend an L-cut to a macro/visual before the actor's mouth closes prematurely.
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

/**
 * Counts how many spoken words fall completely outside the Omni clip's active speech span
 * `[omniSpeechStartSec - toleranceSec, omniSpeechEndSec + toleranceSec]`.
 */
export function countSilentWordsOutsideSpan(params: {
  words: ReadonlyArray<WordSpanLike>;
  voOffsetSec?: number;
  startFrom: number;
  playbackRate: number;
  omniSpeechStartSec: number;
  omniSpeechEndSec: number;
  fps?: number;
  toleranceSec?: number;
}): { silentWordCount: number; silentWords: string[] } {
  const fps = params.fps ?? 60;
  const voOffset = params.voOffsetSec ?? 0;
  const tol = params.toleranceSec ?? 0.18;
  const silentWords: string[] = [];

  for (const w of params.words) {
    const midLocalSec = voOffset + (w.start + w.end) * 0.5;
    const videoSec = evaluateLipSyncVideoTimeSec({
      startFrom: params.startFrom,
      playbackRate: params.playbackRate,
      localFrame: midLocalSec * fps,
      fps,
    });
    if (
      videoSec < params.omniSpeechStartSec - tol ||
      videoSec > params.omniSpeechEndSec + tol
    ) {
      silentWords.push(w.word ?? `${w.start.toFixed(2)}s`);
    }
  }

  return {
    silentWordCount: silentWords.length,
    silentWords,
  };
}
