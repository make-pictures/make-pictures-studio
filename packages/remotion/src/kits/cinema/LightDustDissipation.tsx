import React, { useMemo } from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { createSeededRandom } from '../../utils/prng';

export interface LightDustDissipationProps {
  /** Frame when the visualization begins dissolving into drifting luminous dust */
  startFrame: number;
  /** Dissipation duration in frames (default `144` = `2.4 s` @ 60 FPS) */
  durationFrames?: number;
  /** Primary particle color (default `'#F5C451'` warm gold) */
  color?: string;
  /** Optional secondary accent color mixed into ~35% of particles */
  secondaryColor?: string;
  /** Deterministic PRNG seed (default `'cinema-dust-v1'`) */
  seed?: string;
  /** Number of floating dust motes (default `42`) */
  particleCount?: number;
  /** Normalized horizontal origin `[0, 1]` (default `0.5`) */
  originX?: number;
  /** Normalized vertical origin `[0, 1]` (default `0.55`) */
  originY?: number;
  /** Normalized horizontal emission spread `[0, 1]` (default `0.45`) */
  spreadX?: number;
  /** Normalized vertical emission spread `[0, 1]` (default `0.25`) */
  spreadY?: number;
  /** Overall opacity multiplier (default `0.85`) */
  opacity?: number;
}

interface DustMote {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  radius: number;
  delayFrac: number;
  useSecondary: boolean;
}

/**
 * Deterministic `2.3–2.5 s` organic dust dissipation overlay (`createSeededRandom`).
 * Use at the end of acoustic/scientific light visualizations so waves and glows dissolve
 * naturally into drifting air motes instead of cutting off abruptly.
 */
export const LightDustDissipation: React.FC<LightDustDissipationProps> = ({
  startFrame,
  durationFrames = 144,
  color = '#F5C451',
  secondaryColor,
  seed = 'cinema-dust-v1',
  particleCount = 42,
  originX = 0.5,
  originY = 0.55,
  spreadX = 0.45,
  spreadY = 0.25,
  opacity = 0.85,
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  const motes = useMemo<DustMote[]>(() => {
    const rng = createSeededRandom(seed);
    const list: DustMote[] = [];
    for (let i = 0; i < particleCount; i++) {
      list.push({
        x0: originX + (rng() - 0.5) * spreadX,
        y0: originY + (rng() - 0.5) * spreadY,
        vx: (rng() - 0.5) * 0.055,
        vy: -(0.04 + rng() * 0.11),
        swayAmp: 0.008 + rng() * 0.018,
        swayFreq: 1.8 + rng() * 2.4,
        phase: rng() * Math.PI * 2,
        radius: 1.8 + rng() * 3.8,
        delayFrac: rng() * 0.22,
        // Always consume rng() so toggling secondaryColor never shifts particle trajectories
        useSecondary: rng() < 0.35 && Boolean(secondaryColor),
      });
    }
    return list;
  }, [seed, particleCount, originX, originY, spreadX, spreadY, secondaryColor]);

  const elapsed = frame - startFrame;
  if (elapsed < 0 || elapsed > durationFrames) {
    return null;
  }

  const globalProgress = elapsed / Math.max(1, durationFrames);

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        overflow: 'visible',
      }}
    >
      {motes.map((m, idx) => {
        const localP = interpolate(
          globalProgress,
          [m.delayFrac, 1],
          [0, 1],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
        );
        if (localP <= 0 || localP >= 1) return null;

        const eased = 1 - Math.pow(1 - localP, 2.2);
        const px =
          (m.x0 +
            m.vx * eased +
            Math.sin(localP * Math.PI * m.swayFreq + m.phase) * m.swayAmp) *
          width;
        const py = (m.y0 + m.vy * eased) * height;
        const fadeIn = interpolate(localP, [0, 0.14], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        const fadeOut = interpolate(localP, [0.42, 1], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        const alpha = fadeIn * fadeOut * opacity;
        const moteColor = m.useSecondary && secondaryColor ? secondaryColor : color;

        return (
          <g key={idx} opacity={alpha}>
            <circle cx={px} cy={py} r={m.radius * 2.6} fill={moteColor} opacity={0.22} />
            <circle cx={px} cy={py} r={m.radius} fill={moteColor} opacity={0.92} />
          </g>
        );
      })}
    </svg>
  );
};

export interface BorderlessScrimOptions {
  /** Base dark scrim RGB triplet (default `'7, 11, 20'`) */
  rgb?: string;
  /** Peak center opacity (default `0.64`) */
  peakOpacity?: number;
  /** Ellipse horizontal radius % — kept `<= 46%` so alpha reaches 0 well inside bounds */
  radiusXPercent?: number;
  /** Ellipse vertical radius % — kept `<= 36%` so alpha reaches 0 well inside bounds */
  radiusYPercent?: number;
}

function normalizeScrimRgbTriplet(input: string): string {
  const trimmed = input.trim();
  if (trimmed.startsWith('#')) {
    const clean = trimmed.slice(1);
    if (clean.length === 3) {
      const r = parseInt(clean[0] + clean[0], 16);
      const g = parseInt(clean[1] + clean[1], 16);
      const b = parseInt(clean[2] + clean[2], 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return `${r}, ${g}, ${b}`;
      }
    } else if (clean.length >= 6) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return `${r}, ${g}, ${b}`;
      }
    }
  }
  return trimmed;
}

/**
 * Generates a borderless radial typography scrim CSS style whose alpha reaches `0` at `76%`
 * radius (strictly inside its container bounds) so no rectangular box edge ever shows behind
 * floating serif titles or labels on dark cinema frames.
 */
export function createBorderlessScrimStyle(
  options: BorderlessScrimOptions = {}
): React.CSSProperties {
  const rgb = normalizeScrimRgbTriplet(options.rgb ?? '7, 11, 20');
  const peak = Math.max(0, Math.min(0.95, options.peakOpacity ?? 0.64));
  const rx = Math.min(46, Math.max(20, options.radiusXPercent ?? 46));
  const ry = Math.min(36, Math.max(16, options.radiusYPercent ?? 36));
  const mid = Number((peak * 0.55).toFixed(3));

  return {
    background: `radial-gradient(ellipse ${rx}% ${ry}% at 50% 50%, rgba(${rgb}, ${peak}) 0%, rgba(${rgb}, ${mid}) 42%, rgba(${rgb}, 0) 76%)`,
    pointerEvents: 'none',
  };
}
