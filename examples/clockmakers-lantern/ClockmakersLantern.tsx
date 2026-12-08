import React from 'react';
import {
  AbsoluteFill,
  interpolate,
  Series,
  useCurrentFrame,
} from 'remotion';
import { z } from 'zod';
import {
  CinemaSequence,
  type CinemaManifestShot,
} from '@make-pictures/remotion/kits/cinema';
import {
  CINEMA_MANIFEST,
  CINEMA_TOTAL_FRAMES,
} from './generated/cinema-manifest';

export const CLOCKMAKERS_LANTERN_FPS = 60;
export const CLOCKMAKERS_LANTERN_WIDTH = 1920;
export const CLOCKMAKERS_LANTERN_HEIGHT = 1080;
export const CLOCKMAKERS_LANTERN_END_CARD_FRAMES = 240; // 4.0s closing card
export const CLOCKMAKERS_LANTERN_DURATION_FRAMES =
  CINEMA_TOTAL_FRAMES + CLOCKMAKERS_LANTERN_END_CARD_FRAMES;

const BG_MIDNIGHT = '#070B14';

export const clockmakersLanternSchema = z.object({
  title: z.string().default("The Clockmaker's Lantern"),
  subtitle: z.string().default('A make.pictures Cinema Studio Short'),
  brandTitle: z.string().default('make.pictures'),
  brandSubtitle: z.string().default('CINEMA STUDIO'),
  brandTagline: z
    .string()
    .default('Cast & 360° Set Bibles • Keyframed Storyboards • 60 FPS Hybrid Cinema'),
});

export type ClockmakersLanternProps = z.infer<typeof clockmakersLanternSchema>;

export const clockmakersLanternDefaultProps: ClockmakersLanternProps =
  clockmakersLanternSchema.parse({});

const OpeningTitleOverlay: React.FC<{
  title: string;
  subtitle: string;
}> = ({ title, subtitle }) => {
  const frame = useCurrentFrame();
  // Keep frame 0..24 completely clear; gentle title reveal over s01_01 and fade out before s01_02
  const opacity = interpolate(
    frame,
    [24, 62, 188, 232],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  const translateY = interpolate(frame, [24, 68], [14, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  if (opacity <= 0.001) return null;

  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        justifyContent: 'flex-start',
        alignItems: 'center',
        paddingTop: 54,
        paddingLeft: 80,
        paddingRight: 80,
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          opacity,
          transform: `translateY(${translateY.toFixed(2)}px)`,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            fontFamily: 'Georgia, "Times New Roman", serif',
            fontSize: 40,
            fontWeight: 600,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: '#FBF5E6',
            textShadow:
              '0 4px 22px rgba(7, 11, 20, 0.92), 0 1px 4px rgba(7, 11, 20, 0.95)',
            lineHeight: 1.15,
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontFamily:
              '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
            fontSize: 20,
            fontWeight: 500,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: '#F3D186',
            textShadow: '0 2px 14px rgba(7, 11, 20, 0.95)',
            lineHeight: 1.3,
          }}
        >
          {subtitle}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const ClosingBrandCard: React.FC<{
  brandTitle: string;
  brandSubtitle: string;
  brandTagline: string;
}> = ({ brandTitle, brandSubtitle, brandTagline }) => {
  const frame = useCurrentFrame();
  const cardOpacity = interpolate(
    frame,
    [0, 36, CLOCKMAKERS_LANTERN_END_CARD_FRAMES - 40, CLOCKMAKERS_LANTERN_END_CARD_FRAMES - 1],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  const riseY = interpolate(frame, [0, 44], [18, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ruleWidth = interpolate(frame, [16, 72], [0, 220], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BG_MIDNIGHT,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 80,
        boxSizing: 'border-box',
      }}
    >
      {/* Subtle warm starlight-brass ambient glow */}
      <AbsoluteFill
        style={{
          opacity: cardOpacity * 0.55,
          background:
            'radial-gradient(circle at 50% 48%, rgba(243, 209, 134, 0.14) 0%, rgba(56, 189, 248, 0.08) 32%, rgba(7, 11, 20, 0) 68%)',
        }}
      />
      <div
        style={{
          opacity: cardOpacity,
          transform: `translateY(${riseY.toFixed(2)}px)`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          textAlign: 'center',
          maxWidth: 1120,
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            fontFamily:
              '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
            fontSize: 24,
            fontWeight: 600,
            letterSpacing: '0.26em',
            textTransform: 'uppercase',
            color: '#F3D186',
            lineHeight: 1.2,
          }}
        >
          {brandSubtitle}
        </div>
        <div
          style={{
            fontFamily: 'Georgia, "Times New Roman", serif',
            fontSize: 78,
            fontWeight: 600,
            letterSpacing: '-0.01em',
            color: '#F8FAFC',
            lineHeight: 1.08,
          }}
        >
          {brandTitle}
        </div>
        <div
          style={{
            width: ruleWidth,
            height: 2,
            background:
              'linear-gradient(90deg, rgba(243,209,134,0) 0%, rgba(243,209,134,0.85) 50%, rgba(56,189,248,0) 100%)',
            marginTop: 6,
            marginBottom: 6,
          }}
        />
        <div
          style={{
            fontFamily:
              '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
            fontSize: 24,
            fontWeight: 400,
            color: '#CBD5E1',
            letterSpacing: '0.02em',
            lineHeight: 1.4,
          }}
        >
          {brandTagline}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const ClockmakersLantern: React.FC<ClockmakersLanternProps> = ({
  title,
  subtitle,
  brandTitle,
  brandSubtitle,
  brandTagline,
}) => {
  const renderOverlay = (shot: CinemaManifestShot, index: number) => {
    // Pure uncluttered cinema for shots 2..7; only delicate title reveal on opening shot
    if (index === 0) {
      return <OpeningTitleOverlay title={title} subtitle={subtitle} />;
    }
    return null;
  };

  return (
    <AbsoluteFill style={{ backgroundColor: BG_MIDNIGHT }}>
      <Series>
        <Series.Sequence
          durationInFrames={CINEMA_TOTAL_FRAMES}
          name="The Clockmaker's Lantern (Cinema v4)"
        >
          <CinemaSequence
            manifest={CINEMA_MANIFEST}
            bgColor={BG_MIDNIGHT}
            cleanFirstFrame
            renderOverlay={renderOverlay}
          />
        </Series.Sequence>
        <Series.Sequence
          durationInFrames={CLOCKMAKERS_LANTERN_END_CARD_FRAMES}
          name="Closing Brand Card"
        >
          <ClosingBrandCard
            brandTitle={brandTitle}
            brandSubtitle={brandSubtitle}
            brandTagline={brandTagline}
          />
        </Series.Sequence>
      </Series>
    </AbsoluteFill>
  );
};

export default ClockmakersLantern;
