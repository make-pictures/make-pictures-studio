import type { TwoPointLipSyncResult } from './lipSync';

export interface CinemaManifestShot {
  shotId: string;
  title?: string;
  /** Path relative to Remotion `public/` (resolved via `staticFile`) or an absolute/http(s)/data URL */
  src: string;
  durationSec: number;
  durationInFrames: number;
  fadeInFrames?: number;
  fadeOutFrames?: number;
  bgColor?: string;
  muted?: boolean;
  cleanFirstFrame?: boolean;
  /** Optional two-point lip-sync timing emitted by `cinema lipsync` + `cinema export-remotion` */
  lipSync?: Pick<TwoPointLipSyncResult, 'startFrom' | 'playbackRate'>;
}

export interface CinemaManifest {
  slug: string;
  sceneId: string;
  fps: number;
  width: number;
  height: number;
  title?: string;
  bgColor?: string;
  shots: CinemaManifestShot[];
}

/**
 * Sums all shot frame durations across a `CinemaManifest`.
 */
export function computeCinemaTotalFrames(manifest: CinemaManifest): number {
  return manifest.shots.reduce((total, shot) => {
    const frames = Number.isFinite(shot.durationInFrames)
      ? Math.max(0, Math.round(shot.durationInFrames))
      : 0;
    return total + frames;
  }, 0);
}
