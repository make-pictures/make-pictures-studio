import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  formatFontFamilyCss,
  formatHeadingText,
  TYPOGRAPHY_FLOOR_1080P,
  useStudioStyle,
} from '../../style';
import {
  ParallaxPlate25D,
  type ParallaxCameraMotion,
  type ParallaxPlateLayerSpec,
} from '../editorial-collage/ParallaxPlate25D';

export interface DepthLayeredTitlePlateProps {
  /** Layer 0 clean inpainted background PNG (from `npx make-pictures assets decompose`). */
  backgroundSrc: string;
  /** Primary foreground transparent RGBA PNG (Layer 1) composited IN FRONT of the title. */
  foregroundSrc: string;
  /** Optional additional foreground layers (Layers 2..N) rendered above `foregroundSrc`. */
  extraForegroundLayers?: ReadonlyArray<ParallaxPlateLayerSpec>;
  /** Chapter/film headline placed BETWEEN background and foreground (sentence case recommended for PL). */
  title: string;
  /** Optional concise supporting subtitle (>= 18 px enforced by `TYPOGRAPHY_FLOOR_1080P`). */
  subtitle?: string;
  /** Vertical anchor for the title block as a percentage of viewport height (default `34`). */
  titleTopPct?: number;
  /** Headline font size in px (clamped >= `TYPOGRAPHY_FLOOR_1080P.chapterTitlePx`, default `96`). */
  titleFontSize?: number;
  /** Subtitle font size in px (clamped >= `TYPOGRAPHY_FLOOR_1080P.bodyMinPx`, default `28`). */
  subtitleFontSize?: number;
  /** Optional title text color override (defaults to style foreground/white with crisp contrast). */
  titleColor?: string;
  /** Camera parallax motion parameters (defaults to subtle cinematic push-in). */
  motion?: ParallaxCameraMotion;
  /** Frame when entrance starts (default `2` for Clean Frame 0). */
  startFrame?: number;
  /** Total plate duration in frames. */
  durationInFrames?: number;
  /** Enforce Clean Frame 0 (`frame <= 0` returns `null`, default `true`). */
  cleanFirstFrame?: boolean;
}

/**
 * DepthLayeredTitlePlate — Hybrid AI Cinema / 2.5D title plate that sandwiches
 * deterministic 60 FPS Remotion typography (`>= 18 px`) between Nano Banana 3's
 * Layer 0 inpainted background and Layer 1..N transparent RGBA foreground subjects,
 * creating natural depth-occluded cinema titles without manual rotoscoping.
 *
 * Zero `three` imports.
 */
export const DepthLayeredTitlePlate: React.FC<DepthLayeredTitlePlateProps> = ({
  backgroundSrc,
  foregroundSrc,
  extraForegroundLayers = [],
  title,
  subtitle,
  titleTopPct = 34,
  titleFontSize = 96,
  subtitleFontSize = 28,
  titleColor,
  motion,
  startFrame = 2,
  durationInFrames,
  cleanFirstFrame = true,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const style = useStudioStyle();

  if (cleanFirstFrame && frame <= 0) {
    return null;
  }

  const effectiveStart = Math.max(cleanFirstFrame ? 2 : 0, startFrame);
  const titleSpring = spring({
    frame: Math.max(0, frame - effectiveStart),
    fps,
    config: { damping: 200, stiffness: 120, mass: 0.9 },
  });
  const titleY = interpolate(titleSpring, [0, 1], [28, 0]);
  const titleOpacity = interpolate(titleSpring, [0, 1], [0, 1]);

  const safeTitlePx = Math.max(
    TYPOGRAPHY_FLOOR_1080P.cardTitlePx,
    Math.round(titleFontSize)
  );
  const safeSubtitlePx = Math.max(
    TYPOGRAPHY_FLOOR_1080P.recommendedMinPx,
    Math.round(subtitleFontSize)
  );

  const layers: ParallaxPlateLayerSpec[] = [
    { src: backgroundSrc, depth: 0, role: 'background' },
    { src: foregroundSrc, depth: 0.72, role: 'foreground' },
    ...extraForegroundLayers,
  ];

  const resolvedTitleColor = titleColor ?? '#F8FAFC';

  return (
    <ParallaxPlate25D
      layers={layers}
      motion={
        motion ?? {
          panX: 36,
          panY: -10,
          dolly: 0.055,
          overscan: 0.08,
        }
      }
      startFrame={effectiveStart}
      durationInFrames={durationInFrames}
      cleanFirstFrame={cleanFirstFrame}
      betweenLayers={[
        {
          afterLayerIndex: 0,
          depth: 0.34,
          children: (
            <div
              data-depth-layered-title="true"
              style={{
                position: 'absolute',
                left: '6%',
                right: '6%',
                top: `${titleTopPct}%`,
                transform: `translate3d(0, ${titleY}px, 0)`,
                opacity: titleOpacity,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                boxSizing: 'border-box',
                gap: 14,
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  fontFamily: formatFontFamilyCss(style.typography.displayFont),
                  fontSize: safeTitlePx,
                  fontWeight: 700,
                  lineHeight: 1.04,
                  letterSpacing: '-0.02em',
                  color: resolvedTitleColor,
                  textShadow: '0 8px 36px rgba(0, 0, 0, 0.42)',
                }}
              >
                {formatHeadingText(title, style)}
              </div>
              {subtitle ? (
                <div
                  style={{
                    fontFamily: formatFontFamilyCss(style.typography.bodyFont),
                    fontSize: safeSubtitlePx,
                    fontWeight: 500,
                    lineHeight: 1.32,
                    color: resolvedTitleColor,
                    opacity: 0.92,
                    maxWidth: '72%',
                    textShadow: '0 4px 20px rgba(0, 0, 0, 0.38)',
                  }}
                >
                  {subtitle}
                </div>
              ) : null}
            </div>
          ),
        },
      ]}
    />
  );
};
