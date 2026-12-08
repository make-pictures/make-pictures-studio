import React from 'react';
import { OpticalPaperStageBase } from '../../director/OpticalPaperStageBase';
import type { StageNode2D } from '../../camera/shotTypes';
import type { OpticalShot2D } from '../../optics';
import { formatFontFamilyCss } from '../../style';

export interface DataStoryStage2DProps {
  shots?: ReadonlyArray<OpticalShot2D>;
  nodes?: Record<string, StageNode2D>;
  /** Optional dataset / scale code on `z = -0.58` cartography sheet (omitted by default) */
  datasetCode?: string;
  /** Render 3-ArtWorld `<ScenicBackdropLayers />` behind the optical stage (default `true`) */
  showScenicBackdrop?: boolean;
  /** Render subtle vernier edge ticks on `z = +0.68` outside 9:16 Safe Box (default `true`) */
  foregroundAccents?: boolean;
  /** Render base fill inside StageLightingRig (default `true`) */
  renderBaseFill?: boolean;
  seed?: number;
  children?: React.ReactNode;
}

const DATA_DEFAULT_SHOT_SPEC = {
  rackY: 6,
  heroX: -4,
  heroZoom: 1.022,
  dollyRatio: 0.58,
  dollyX: 6,
  dollyY: -3,
  dollyZoom: 1.038,
  labelPrefix: 'Data Sheet',
} as const;

/**
 * Multi-plane 2.5D Editorial Data Cartography & Instrument Stage for `data-storytelling`.
 */
export const DataStoryStage2D: React.FC<DataStoryStage2DProps> = ({
  shots,
  nodes,
  datasetCode,
  showScenicBackdrop = true,
  foregroundAccents = true,
  renderBaseFill = true,
  seed = 2029,
  children,
}) => {
  const cleanDatasetCode = datasetCode?.trim() ? datasetCode.trim() : undefined;

  return (
    <OpticalPaperStageBase
      shots={shots}
      nodes={nodes}
      showScenicBackdrop={showScenicBackdrop}
      foregroundAccents={foregroundAccents}
      renderBaseFill={renderBaseFill}
      seed={seed}
      seedNamespace="data-stage"
      backgroundZ={-0.58}
      foregroundZ={0.68}
      defaultShotSpec={DATA_DEFAULT_SHOT_SPEC}
      renderBackground={({ style, isVertical }) => {
        const monoFont = formatFontFamilyCss(style.typography.monoFont, 'mono');
        const ruleColor = style.surface.isDark
          ? 'rgba(248, 250, 252, 0.14)'
          : `${style.palette.inkBorder}80`;
        const insetLeft = isVertical ? 40 : 80;
        const insetRight = isVertical ? 168 : 80;
        const insetTop = isVertical ? 206 : 54;
        const insetBottom = isVertical ? 512 : 54;

        const cornerMarks: ReadonlyArray<React.CSSProperties> = [
          { left: insetLeft - 5, top: insetTop - 8 },
          { right: insetRight - 5, top: insetTop - 8 },
          { left: insetLeft - 5, bottom: insetBottom - 8 },
          { right: insetRight - 5, bottom: insetBottom - 8 },
        ];

        return (
          <>
            <div
              style={{
                position: 'absolute',
                left: insetLeft,
                right: insetRight,
                top: insetTop,
                bottom: insetBottom,
                borderTop: `1px solid ${ruleColor}`,
                borderBottom: `1px solid ${ruleColor}`,
                opacity: 0.4,
                display: 'flex',
                justifyContent: 'space-between',
              }}
            >
              {[0, 25, 50, 75, 100].map((pct) => (
                <div
                  key={pct}
                  style={{
                    width: 1,
                    height: '100%',
                    backgroundColor: ruleColor,
                    opacity: pct === 0 || pct === 100 ? 0.8 : 0.4,
                  }}
                />
              ))}
            </div>

            {cornerMarks.map((pos, idx) => (
              <span
                key={idx}
                style={{
                  position: 'absolute',
                  ...pos,
                  fontFamily: monoFont,
                  fontSize: 18,
                  lineHeight: 1,
                  color: style.palette.textSecondary,
                  opacity: 0.42,
                }}
              >
                +
              </span>
            ))}

            {cleanDatasetCode ? (
              <div
                style={{
                  position: 'absolute',
                  left: insetLeft + 8,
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
                <span>∑</span>
                <span>{cleanDatasetCode}</span>
              </div>
            ) : null}
          </>
        );
      }}
      renderForegroundAccent={({ style, isVertical }) => (
        <div
          style={{
            position: 'absolute',
            left: isVertical ? 44 : 84,
            bottom: isVertical ? 124 : 22,
            display: 'flex',
            alignItems: 'flex-end',
            gap: 7,
            opacity: 0.34,
          }}
        >
          {Array.from({ length: 13 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                width: 1.5,
                height: idx % 4 === 0 ? 15 : 8,
                backgroundColor:
                  idx === 0
                    ? style.palette.accentPrimary
                    : style.palette.textSecondary,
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
