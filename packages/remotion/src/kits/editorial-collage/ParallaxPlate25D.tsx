import React from 'react';
import { Img, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { FillLayer } from '../../FillLayer';
import { useOpticalStage } from '../../optics';

export interface ParallaxPlateLayerSpec {
  /** Image URL (e.g. `staticFile('images/demo/layers/layer_0_bg.png')`) */
  src: string;
  /**
   * Normalized depth in `[0, 1]` (`0` = background / Layer 0, `1` = closest foreground).
   * Matches the `depth` field emitted by `npx make-pictures assets decompose` (`layers.json`).
   */
  depth: number;
  /** Optional semantic layer role */
  role?: 'background' | 'midground' | 'foreground';
  /** Optional extra scale multiplier (default `1`) */
  scale?: number;
  /** Optional depth-of-field blur in pixels (default `0`) */
  blurPx?: number;
  /** Optional layer opacity (default `1`) */
  opacity?: number;
}

export interface ParallaxBetweenLayerSlot {
  /** Render this overlay immediately after the given layer index (e.g. `0` = behind Layer 1 foreground, in front of Layer 0 background). */
  afterLayerIndex: number;
  /** Normalized parallax depth for the inserted slot (defaults to midpoint between adjacent layers). */
  depth?: number;
  children: React.ReactNode;
}

export interface ParallaxCameraMotion {
  /** Horizontal travel in pixels at `depth = 1` over the plate duration (default `48`) */
  panX?: number;
  /** Vertical travel in pixels at `depth = 1` over the plate duration (default `-14`) */
  panY?: number;
  /** Total dolly zoom delta over the plate duration (default `0.06`, i.e. 6% push-in) */
  dolly?: number;
  /** Subtle camera roll in degrees (default `0`) */
  tiltDeg?: number;
  /** Extra base overscan scale so parallax panning never exposes canvas edges (default `0.08`) */
  overscan?: number;
  /** How strongly depth amplifies motion relative to Layer 0 (default `0.35` base + `0.65 * depth`) */
  backgroundMobility?: number;
}

export interface ComputedParallaxLayerTransform {
  translateX: number;
  translateY: number;
  scale: number;
  rotateDeg: number;
}

export interface ParallaxPlate25DProps {
  /** Ordered back-to-front PNG layers (Layer 0 background -> Layers 1..N RGBA foreground). */
  layers: ReadonlyArray<ParallaxPlateLayerSpec>;
  /** Optional Remotion overlays inserted between specific layers (e.g. depth-layered typography). */
  betweenLayers?: ReadonlyArray<ParallaxBetweenLayerSlot>;
  /** Smooth 60 FPS parallax camera motion parameters. */
  motion?: ParallaxCameraMotion;
  /** Frame when motion begins (default `2` to preserve Clean Frame 0). */
  startFrame?: number;
  /** Duration in frames over which motion progresses (defaults to composition `durationInFrames`). */
  durationInFrames?: number;
  /** Smooth fade-in frames from `startFrame` (default `12`). */
  fadeInFrames?: number;
  /** Enforce Clean Frame 0 (`frame <= 0` renders `null`, default `true`). */
  cleanFirstFrame?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeInOutSine(t: number): number {
  const u = clamp(t, 0, 1);
  return -(Math.cos(Math.PI * u) - 1) / 2;
}

/**
 * Pure deterministic 60 FPS multi-plane parallax transform solver.
 * Layer 0 (`depth = 0`) moves slowest; foreground (`depth = 1`) moves fastest and dollies deeper.
 */
export function computeParallaxLayerTransform(
  layerDepth: number,
  progress: number,
  motion: ParallaxCameraMotion = {},
  opticalOffset?: { dx: number; dy: number }
): ComputedParallaxLayerTransform {
  const depth = clamp(layerDepth, 0, 1);
  const eased = easeInOutSine(progress);
  const centered = (eased - 0.5) * 2; // -1 .. +1

  const panX = motion.panX ?? 48;
  const panY = motion.panY ?? -14;
  const dolly = motion.dolly ?? 0.06;
  const tiltDeg = motion.tiltDeg ?? 0;
  const overscan = Math.max(0, motion.overscan ?? 0.08);
  const bgMobility = clamp(motion.backgroundMobility ?? 0.28, 0, 1);

  const depthFactor = bgMobility + (1 - bgMobility) * depth;
  const optX = opticalOffset ? opticalOffset.dx * depthFactor : 0;
  const optY = opticalOffset ? opticalOffset.dy * depthFactor : 0;

  const translateX = Number((centered * panX * depthFactor + optX).toFixed(3));
  const translateY = Number((centered * panY * depthFactor + optY).toFixed(3));
  const scale = Number(
    (1 + overscan + eased * dolly * (0.45 + 0.85 * depth)).toFixed(5)
  );
  const rotateDeg = Number(
    (centered * tiltDeg * (0.4 + 0.6 * depth)).toFixed(4)
  );

  return { translateX, translateY, scale, rotateDeg };
}

/**
 * ParallaxPlate25D — Turns any decomposed 3–6 layer RGBA stack (from
 * `npx make-pictures assets decompose`, powered by Nano Banana 3 Layer Decomposition)
 * into a deterministic 60 FPS multi-plane 2.5D parallax scene with optional
 * between-layer slots for depth-layered typography or graphics.
 *
 * Zero `three` imports; strictly preserves the Clean Frame 0 invariant.
 */
export const ParallaxPlate25D: React.FC<ParallaxPlate25DProps> = ({
  layers,
  betweenLayers = [],
  motion,
  startFrame = 2,
  durationInFrames,
  fadeInFrames = 12,
  cleanFirstFrame = true,
  className,
  style,
}) => {
  const frame = useCurrentFrame();
  const video = useVideoConfig();
  const opticalStage = useOpticalStage();

  if (cleanFirstFrame && frame <= 0) {
    return null;
  }

  const effectiveStart = Math.max(cleanFirstFrame ? 1 : 0, startFrame);
  const effectiveDuration = Math.max(
    1,
    durationInFrames ?? Math.max(1, video.durationInFrames - effectiveStart)
  );
  const progress = clamp((frame - effectiveStart) / effectiveDuration, 0, 1);

  const plateOpacity =
    fadeInFrames > 0
      ? interpolate(
          frame,
          [effectiveStart, effectiveStart + fadeInFrames],
          [0, 1],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
        )
      : 1;

  const opticalOffset = opticalStage
    ? {
        dx:
          ((opticalStage.camera.x - opticalStage.stageWidth / 2) /
            Math.max(1, opticalStage.stageWidth)) *
          -44,
        dy:
          ((opticalStage.camera.y - opticalStage.stageHeight / 2) /
            Math.max(1, opticalStage.stageHeight)) *
          -24,
      }
    : undefined;

  return (
    <FillLayer
      className={className}
      data-parallax-plate-25d="true"
      style={{
        overflow: 'hidden',
        opacity: plateOpacity,
        ...style,
      }}
    >
      {layers.map((layer, idx) => {
        const tf = computeParallaxLayerTransform(
          layer.depth,
          progress,
          motion,
          opticalOffset
        );
        const finalScale = tf.scale * (layer.scale ?? 1);
        const matchingSlots = betweenLayers.filter(
          (slot) => slot.afterLayerIndex === idx
        );

        return (
          <React.Fragment key={`parallax-layer-${idx}-${layer.src}`}>
            <FillLayer
              data-parallax-layer={idx}
              data-parallax-role={layer.role ?? (idx === 0 ? 'background' : 'foreground')}
              style={{
                pointerEvents: 'none',
                opacity: layer.opacity ?? 1,
                transform: `translate3d(${tf.translateX}px, ${tf.translateY}px, 0) scale(${finalScale}) rotate(${tf.rotateDeg}deg)`,
                transformOrigin: '50% 50%',
                filter:
                  layer.blurPx && layer.blurPx > 0
                    ? `blur(${layer.blurPx}px)`
                    : undefined,
                willChange: 'transform',
              }}
            >
              <Img
                src={layer.src}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            </FillLayer>
            {matchingSlots.map((slot, slotIdx) => {
              const nextLayer = layers[idx + 1];
              const slotDepth =
                slot.depth ??
                (nextLayer
                  ? (layer.depth + nextLayer.depth) * 0.5
                  : clamp(layer.depth + 0.1, 0, 1));
              const slotTf = computeParallaxLayerTransform(
                slotDepth,
                progress,
                motion,
                opticalOffset
              );
              return (
                <FillLayer
                  key={`parallax-slot-${idx}-${slotIdx}`}
                  data-parallax-slot-after={idx}
                  style={{
                    transform: `translate3d(${slotTf.translateX}px, ${slotTf.translateY}px, 0) scale(${slotTf.scale})`,
                    transformOrigin: '50% 50%',
                  }}
                >
                  {slot.children}
                </FillLayer>
              );
            })}
          </React.Fragment>
        );
      })}
    </FillLayer>
  );
};
