import React, { useMemo } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { FillLayer } from '../FillLayer';
import type { StageNode2D } from '../camera/shotTypes';
import {
  DepthPlane,
  OpticalStage2D,
  StageLightingRig,
  type OpticalShot2D,
} from '../optics';
import { useStudioStyle, type StylePreset } from '../style';
import { ScenicBackdropLayers } from './ScenicBackdropLayers';

export interface OpticalPaperStageBaseRenderContext {
  style: StylePreset;
  isVertical: boolean;
  width: number;
  height: number;
}

export interface OpticalPaperStageBaseProps {
  shots?: ReadonlyArray<OpticalShot2D>;
  nodes?: Record<string, StageNode2D>;
  showScenicBackdrop?: boolean;
  foregroundAccents?: boolean;
  foregroundCallouts?: React.ReactNode;
  renderBaseFill?: boolean;
  seed: number;
  seedNamespace: string;
  backgroundZ: number;
  foregroundZ: number;
  defaultShotSpec: {
    rackY: number;
    heroX: number;
    heroZoom: number;
    dollyRatio: number;
    dollyX: number;
    dollyY: number;
    dollyZoom: number;
    labelPrefix: string;
  };
  renderBackground: (ctx: OpticalPaperStageBaseRenderContext) => React.ReactNode;
  renderForegroundAccent?: (
    ctx: OpticalPaperStageBaseRenderContext
  ) => React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Shared 2.5D multi-plane optical stage shell used by `EditorialDeskStage`,
 * `VectorSceneStage2D`, and `DataStoryStage2D`. Enforces Clean Frame 0,
 * `<StageLightingRig>`, optional `<ScenicBackdropLayers>`, and 3-plane `<OpticalStage2D>`.
 */
export const OpticalPaperStageBase: React.FC<OpticalPaperStageBaseProps> = ({
  shots,
  nodes,
  showScenicBackdrop = true,
  foregroundAccents = true,
  foregroundCallouts,
  renderBaseFill = true,
  seed,
  seedNamespace,
  backgroundZ,
  foregroundZ,
  defaultShotSpec,
  renderBackground,
  renderForegroundAccent,
  children,
}) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const style = useStudioStyle();
  const isVertical = height > width;

  const defaultShots = useMemo<ReadonlyArray<OpticalShot2D>>(() => {
    const cx = width / 2;
    const cy = height / 2;
    return [
      {
        fromFrame: 0,
        x: cx,
        y: cy + defaultShotSpec.rackY,
        zoom: 1.0,
        focalZ: 0,
        transition: 'cut',
        label: `${defaultShotSpec.labelPrefix} Rack In`,
      },
      {
        fromFrame: 6,
        x: cx + defaultShotSpec.heroX,
        y: cy,
        zoom: defaultShotSpec.heroZoom,
        focalZ: 0,
        transition: 'glide',
        label: `${defaultShotSpec.labelPrefix} Hero Focus`,
      },
      {
        fromFrame: Math.max(
          24,
          Math.round(durationInFrames * defaultShotSpec.dollyRatio)
        ),
        x: cx + defaultShotSpec.dollyX,
        y: cy + defaultShotSpec.dollyY,
        zoom: defaultShotSpec.dollyZoom,
        focalZ: 0,
        transition: 'glide',
        label: `${defaultShotSpec.labelPrefix} Micro Dolly`,
      },
    ];
  }, [width, height, durationInFrames, defaultShotSpec]);

  // Clean Frame 0 invariant
  if (frame <= 0) {
    return renderBaseFill ? (
      <FillLayer
        style={{ backgroundColor: style.palette.bgCanvas, pointerEvents: 'none' }}
      />
    ) : null;
  }

  const renderCtx: OpticalPaperStageBaseRenderContext = {
    style,
    isVertical,
    width,
    height,
  };

  return (
    <FillLayer style={{ overflow: 'hidden', pointerEvents: 'none' }}>
      <StageLightingRig
        style={style}
        seed={`${seedNamespace}:${seed}`}
        renderBaseFill={renderBaseFill}
      />

      {showScenicBackdrop ? (
        <ScenicBackdropLayers style={style} seed={`${seedNamespace}:${seed}`} />
      ) : null}

      <OpticalStage2D
        nodes={nodes}
        shots={shots && shots.length > 0 ? shots : defaultShots}
        seed={seed}
        startFrame={1}
      >
        <DepthPlane z={backgroundZ} disableFocusBlur>
          <FillLayer style={{ pointerEvents: 'none' }}>
            {renderBackground(renderCtx)}
          </FillLayer>
        </DepthPlane>

        <DepthPlane z={0}>{children}</DepthPlane>

        {foregroundCallouts ? (
          <DepthPlane z={0.42}>{foregroundCallouts}</DepthPlane>
        ) : null}

        {foregroundAccents && renderForegroundAccent ? (
          <DepthPlane z={foregroundZ} disableFocusBlur>
            {renderForegroundAccent(renderCtx)}
          </DepthPlane>
        ) : null}
      </OpticalStage2D>
    </FillLayer>
  );
};
