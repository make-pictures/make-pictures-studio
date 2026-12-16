import React from 'react';
import {
  OffthreadVideo,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { FillLayer } from '../../FillLayer';
import { useStudioStyle } from '../../style/StyleProvider';
import type { TwoPointLipSyncResult } from './lipSync';

export interface CinemaShotPlateProps {
  /** Video path relative to `public/` or an absolute/http(s)/data/blob URL */
  src: string;
  /** Shot duration in frames (falls back to `useVideoConfig().durationInFrames`) */
  durationInFrames?: number;
  /** Backdrop color behind the video plate (falls back to active style `bgCanvas`) */
  bgColor?: string;
  /** Mute embedded shot audio (default `false`) */
  muted?: boolean;
  /** Volume multiplier when unmuted (default `1`) */
  volume?: number;
  /** Guard frame 0 with a solid `bgColor` plate (default `false`; `CinemaSequence` defaults `true` on shot 0) */
  cleanFirstFrame?: boolean;
  /** Optional fade-in duration in frames (default `0`) */
  fadeInFrames?: number;
  /** Optional fade-out duration in frames (default `0`) */
  fadeOutFrames?: number;
  /** CSS `object-fit` for the video plate (default `'cover'`) */
  objectFit?: React.CSSProperties['objectFit'];
  /** Trim start of video in frames */
  startFrom?: number;
  /** Trim end of video in frames */
  endAt?: number;
  /** Playback rate multiplier (default `1`) */
  playbackRate?: number;
  /** Optional two-point lip-sync result (`computeTwoPointLipSync`) overriding `startFrom` & `playbackRate` */
  lipSync?: Pick<TwoPointLipSyncResult, 'startFrom' | 'playbackRate'>;
  /** Optional foreground overlays layered above the video plate */
  children?: React.ReactNode;
}

function resolveCinemaVideoSrc(src: string): string {
  const trimmed = src.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return staticFile(trimmed);
}

/**
 * Full-bleed cinema video plate backed by `<OffthreadVideo />`, with Clean Frame 0
 * protection, optional fade-in/out opacity ramps, and style-aware backdrop fallback.
 */
export const CinemaShotPlate: React.FC<CinemaShotPlateProps> = ({
  src,
  durationInFrames,
  bgColor,
  muted = false,
  volume = 1,
  cleanFirstFrame = false,
  fadeInFrames = 0,
  fadeOutFrames = 0,
  objectFit = 'cover',
  startFrom,
  endAt,
  playbackRate = 1,
  lipSync,
  children,
}) => {
  const resolvedStartFrom = lipSync?.startFrom ?? startFrom;
  const resolvedPlaybackRate = lipSync?.playbackRate ?? playbackRate;
  const frame = useCurrentFrame();
  const { durationInFrames: configDurationInFrames } = useVideoConfig();
  const studioStyle = useStudioStyle();

  const resolvedBgColor = bgColor ?? studioStyle?.palette?.bgCanvas ?? '#070B14';
  const effectiveDuration = Math.max(
    1,
    Math.round(durationInFrames ?? configDurationInFrames)
  );

  if (cleanFirstFrame && frame <= 0) {
    return <FillLayer style={{ backgroundColor: resolvedBgColor }} />;
  }

  const fadeStart = cleanFirstFrame ? 1 : 0;
  let opacity = 1;

  if (fadeInFrames > 0) {
    opacity *= interpolate(frame, [fadeStart, fadeStart + fadeInFrames], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
  }

  if (fadeOutFrames > 0 && effectiveDuration > 1) {
    const clampedFadeOut = Math.min(fadeOutFrames, effectiveDuration - 1);
    const outEnd = effectiveDuration - 1;
    const outStart = Math.max(0, outEnd - clampedFadeOut);
    opacity *= interpolate(frame, [outStart, outEnd], [1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
  }

  return (
    <FillLayer style={{ backgroundColor: resolvedBgColor }}>
      <OffthreadVideo
        src={resolveCinemaVideoSrc(src)}
        muted={muted}
        volume={muted ? 0 : volume}
        startFrom={resolvedStartFrom}
        endAt={endAt}
        playbackRate={resolvedPlaybackRate}
        style={{
          width: '100%',
          height: '100%',
          objectFit,
          opacity,
        }}
      />
      {children}
    </FillLayer>
  );
};
