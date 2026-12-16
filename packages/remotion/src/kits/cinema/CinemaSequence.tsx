import React from 'react';
import { Series } from 'remotion';
import { CinemaShotPlate } from './CinemaShotPlate';
import type { CinemaManifest, CinemaManifestShot } from './types';

export interface CinemaSequenceProps {
  manifest: CinemaManifest;
  /** Default background color behind shot plates (overrides `manifest.bgColor` and style `bgCanvas`) */
  bgColor?: string;
  /** Default mute state for shots unless overridden per shot (default `false`) */
  muted?: boolean;
  /** Guard frame 0 of the first shot with a solid `bgColor` plate (default `true`) */
  cleanFirstFrame?: boolean;
  /** Default fade-in duration in frames when `shot.fadeInFrames` is omitted */
  defaultFadeInFrames?: number;
  /** Default fade-out duration in frames when `shot.fadeOutFrames` is omitted */
  defaultFadeOutFrames?: number;
  /** Optional per-shot overlay rendered above `<CinemaShotPlate />` */
  renderOverlay?: (shot: CinemaManifestShot, index: number) => React.ReactNode;
}

/**
 * Plays all shots in a `CinemaManifest` sequentially using Remotion `<Series>`,
 * enforcing Clean Frame 0 on the opening shot by default.
 */
export const CinemaSequence: React.FC<CinemaSequenceProps> = ({
  manifest,
  bgColor,
  muted = false,
  cleanFirstFrame = true,
  defaultFadeInFrames = 0,
  defaultFadeOutFrames = 0,
  renderOverlay,
}) => {
  return (
    <Series>
      {manifest.shots.map((shot, index) => {
        const durationInFrames = Math.max(1, Math.round(shot.durationInFrames));
        const plateCleanFirstFrame =
          shot.cleanFirstFrame ?? (index === 0 ? cleanFirstFrame : false);

        return (
          <Series.Sequence
            key={shot.shotId}
            durationInFrames={durationInFrames}
            name={shot.title ?? shot.shotId}
          >
            <CinemaShotPlate
              src={shot.src}
              durationInFrames={durationInFrames}
              bgColor={shot.bgColor ?? bgColor ?? manifest.bgColor}
              muted={shot.muted ?? muted}
              cleanFirstFrame={plateCleanFirstFrame}
              fadeInFrames={shot.fadeInFrames ?? defaultFadeInFrames}
              fadeOutFrames={shot.fadeOutFrames ?? defaultFadeOutFrames}
              lipSync={shot.lipSync}
            >
              {renderOverlay ? renderOverlay(shot, index) : null}
            </CinemaShotPlate>
          </Series.Sequence>
        );
      })}
    </Series>
  );
};
