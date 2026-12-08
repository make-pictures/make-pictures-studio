import React from 'react';
import { OpticalPaperStageBase } from '../../director/OpticalPaperStageBase';
import type { StageNode2D } from '../../camera/shotTypes';
import type { OpticalShot2D } from '../../optics';
import { formatFontFamilyCss } from '../../style';

export interface EditorialDeskStageProps {
  shots?: ReadonlyArray<OpticalShot2D>;
  nodes?: Record<string, StageNode2D>;
  /** Optional archival registration code on background sheet (`z = -0.65`); omitted by default */
  sheetCode?: string;
  /** Render 3-ArtWorld `<ScenicBackdropLayers />` behind the optical stage (default `true`) */
  showScenicBackdrop?: boolean;
  /** Render subtle out-of-focus foreground accents on plane `z = +0.75` outside Safe Box (default `true`) */
  foregroundAccents?: boolean;
  /** Render base fill inside StageLightingRig (default `true`) */
  renderBaseFill?: boolean;
  seed?: number;
  children?: React.ReactNode;
}

const DESK_DEFAULT_SHOT_SPEC = {
  rackY: 8,
  heroX: -6,
  heroZoom: 1.028,
  dollyRatio: 0.55,
  dollyX: 8,
  dollyY: -4,
  dollyZoom: 1.045,
  labelPrefix: 'Desk',
} as const;

/**
 * Multi-plane 2.5D Analog Editorial Desk / Gallery Stage.
 */
export const EditorialDeskStage: React.FC<EditorialDeskStageProps> = ({
  shots,
  nodes,
  sheetCode,
  showScenicBackdrop = true,
  foregroundAccents = true,
  renderBaseFill = true,
  seed = 2026,
  children,
}) => {
  const cleanSheetCode = sheetCode?.trim() ? sheetCode.trim() : undefined;

  return (
    <OpticalPaperStageBase
      shots={shots}
      nodes={nodes}
      showScenicBackdrop={showScenicBackdrop}
      foregroundAccents={foregroundAccents}
      renderBaseFill={renderBaseFill}
      seed={seed}
      seedNamespace="editorial-desk"
      backgroundZ={-0.65}
      foregroundZ={0.75}
      defaultShotSpec={DESK_DEFAULT_SHOT_SPEC}
      renderBackground={({ style, isVertical }) => {
        const monoFont = formatFontFamilyCss(style.typography.monoFont, 'mono');
        const markColor = style.surface.isDark
          ? 'rgba(248, 250, 252, 0.2)'
          : `${style.palette.inkBorder}88`;
        const insetX = isVertical ? 36 : 64;
        const insetTop = isVertical ? 196 : 48;
        const insetBottom = isVertical ? 496 : 48;

        return (
          <>
            <div
              style={{
                position: 'absolute',
                left: insetX,
                right: isVertical ? 148 : insetX,
                top: insetTop,
                bottom: insetBottom,
                border: `1px solid ${markColor}`,
                opacity: 0.42,
              }}
            />
            {cleanSheetCode ? (
              <div
                style={{
                  position: 'absolute',
                  left: insetX + 12,
                  top: Math.max(18, insetTop - 26),
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  fontFamily: monoFont,
                  fontSize: 18,
                  letterSpacing: '0.12em',
                  color: style.palette.textSecondary,
                  opacity: 0.62,
                }}
              >
                <span>+</span>
                <span>{cleanSheetCode}</span>
              </div>
            ) : null}
          </>
        );
      }}
      renderForegroundAccent={({ style, isVertical }) => (
        <div
          style={{
            position: 'absolute',
            left: isVertical ? 44 : 72,
            bottom: isVertical ? 120 : 22,
            display: 'flex',
            alignItems: 'flex-end',
            gap: 8,
            opacity: 0.34,
          }}
        >
          {Array.from({ length: 16 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                width: 1.5,
                height: idx % 5 === 0 ? 15 : 8,
                backgroundColor: style.palette.textSecondary,
              }}
            />
          ))}
        </div>
      )}
    >
      {children}
    </OpticalPaperStageBase>
  );
};
