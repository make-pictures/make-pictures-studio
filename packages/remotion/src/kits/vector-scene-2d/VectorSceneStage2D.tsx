import React from 'react';
import { OpticalPaperStageBase } from '../../director/OpticalPaperStageBase';
import type { StageNode2D } from '../../camera/shotTypes';
import type { OpticalShot2D } from '../../optics';
import { formatFontFamilyCss } from '../../style';

export interface VectorSceneStage2DProps {
  shots?: ReadonlyArray<OpticalShot2D>;
  nodes?: Record<string, StageNode2D>;
  /** Optional construction plate code on background plane `z = -0.60` (omitted by default) */
  plateCode?: string;
  /** Render 3-ArtWorld `<ScenicBackdropLayers />` behind the optical stage (default `true`) */
  showScenicBackdrop?: boolean;
  /** Optional elevated callout layer rendered on plane `z = +0.42` */
  foregroundCallouts?: React.ReactNode;
  /** Render subtle corner registration bracket on `z = +0.72` outside 9:16 Safe Box (default `true`) */
  foregroundAccents?: boolean;
  /** Render base fill inside StageLightingRig (default `true`) */
  renderBaseFill?: boolean;
  seed?: number;
  children?: React.ReactNode;
}

const PLATE_DEFAULT_SHOT_SPEC = {
  rackY: 6,
  heroX: -5,
  heroZoom: 1.024,
  dollyRatio: 0.56,
  dollyX: 7,
  dollyY: -4,
  dollyZoom: 1.042,
  labelPrefix: 'Plate',
} as const;

/**
 * Multi-plane 2.5D Graphic Plate & Architectural Stage for `vector-scene-2d`.
 */
export const VectorSceneStage2D: React.FC<VectorSceneStage2DProps> = ({
  shots,
  nodes,
  plateCode,
  showScenicBackdrop = true,
  foregroundCallouts,
  foregroundAccents = true,
  renderBaseFill = true,
  seed = 2028,
  children,
}) => {
  const cleanPlateCode = plateCode?.trim() ? plateCode.trim() : undefined;

  return (
    <OpticalPaperStageBase
      shots={shots}
      nodes={nodes}
      showScenicBackdrop={showScenicBackdrop}
      foregroundCallouts={foregroundCallouts}
      foregroundAccents={foregroundAccents}
      renderBaseFill={renderBaseFill}
      seed={seed}
      seedNamespace="vector-plate"
      backgroundZ={-0.6}
      foregroundZ={0.72}
      defaultShotSpec={PLATE_DEFAULT_SHOT_SPEC}
      renderBackground={({ style, isVertical }) => {
        const monoFont = formatFontFamilyCss(style.typography.monoFont, 'mono');
        const guideColor = style.surface.isDark
          ? 'rgba(248, 250, 252, 0.16)'
          : `${style.palette.inkBorder}80`;
        const insetLeft = isVertical ? 40 : 72;
        const insetRight = isVertical ? 164 : 72;
        const insetTop = isVertical ? 204 : 56;
        const insetBottom = isVertical ? 510 : 56;

        return (
          <>
            <div
              style={{
                position: 'absolute',
                left: insetLeft,
                right: insetRight,
                top: insetTop,
                bottom: insetBottom,
                border: `1px solid ${guideColor}`,
                opacity: 0.36,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: '38.2%',
                  top: 0,
                  bottom: 0,
                  width: 1,
                  backgroundColor: guideColor,
                  opacity: 0.52,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: '50%',
                  height: 1,
                  backgroundColor: guideColor,
                  opacity: 0.45,
                }}
              />
            </div>

            {cleanPlateCode ? (
              <div
                style={{
                  position: 'absolute',
                  left: insetLeft + 10,
                  top: Math.max(18, insetTop - 26),
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  fontFamily: monoFont,
                  fontSize: 18,
                  letterSpacing: '0.12em',
                  color: style.palette.textSecondary,
                  opacity: 0.62,
                }}
              >
                <span>┼</span>
                <span>{cleanPlateCode}</span>
              </div>
            ) : null}
          </>
        );
      }}
      renderForegroundAccent={({ style, isVertical }) => (
        <div
          style={{
            position: 'absolute',
            left: isVertical ? 44 : 76,
            bottom: isVertical ? 126 : 24,
            width: 18,
            height: 12,
            borderLeft: `1.5px solid ${style.palette.accentPrimary}`,
            borderBottom: `1.5px solid ${style.palette.accentPrimary}`,
            opacity: 0.36,
          }}
        />
      )}
    >
      {children}
    </OpticalPaperStageBase>
  );
};
