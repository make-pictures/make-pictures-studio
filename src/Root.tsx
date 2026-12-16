import React from 'react';
import { Composition } from 'remotion';
import {
  DEFAULT_STYLE_LAB_PROPS,
  StyleLabComposition,
  StyleLabSchema,
} from '@make-pictures/remotion/style-lab';
import {
  IsometricDialogueDemo,
  isometricDialogueSchema,
  isometricDialogueDefaultProps,
  ISOMETRIC_DIALOGUE_DURATION_FRAMES,
  ISOMETRIC_DIALOGUE_FPS,
  ISOMETRIC_DIALOGUE_WIDTH,
  ISOMETRIC_DIALOGUE_HEIGHT,
} from '../examples/isometric-dialogue';
import {
  ClockmakersLantern,
  clockmakersLanternSchema,
  clockmakersLanternDefaultProps,
  CLOCKMAKERS_LANTERN_DURATION_FRAMES,
  CLOCKMAKERS_LANTERN_FPS,
  CLOCKMAKERS_LANTERN_WIDTH,
  CLOCKMAKERS_LANTERN_HEIGHT,
} from '../examples/clockmakers-lantern';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      {/* Interactive style & space explorer */}
      <Composition
        id="StyleLab"
        component={StyleLabComposition}
        schema={StyleLabSchema}
        defaultProps={DEFAULT_STYLE_LAB_PROPS}
        durationInFrames={360}
        fps={60}
        width={1920}
        height={1080}
      />

      {/* Track 1 — Motion (100% code-generated visuals + ElevenLabs audio, zero Gemini key required) */}
      <Composition
        id="IsometricDialogueDemo"
        component={IsometricDialogueDemo}
        schema={isometricDialogueSchema}
        defaultProps={isometricDialogueDefaultProps}
        durationInFrames={ISOMETRIC_DIALOGUE_DURATION_FRAMES}
        fps={ISOMETRIC_DIALOGUE_FPS}
        width={ISOMETRIC_DIALOGUE_WIDTH}
        height={ISOMETRIC_DIALOGUE_HEIGHT}
      />

      {/* Track 2 — Cinema (Gemini Nano Banana 3 + Gemini Omni 1.2 + ElevenLabs + Remotion 60 FPS) */}
      <Composition
        id="ClockmakersLantern"
        component={ClockmakersLantern}
        schema={clockmakersLanternSchema}
        defaultProps={clockmakersLanternDefaultProps}
        durationInFrames={CLOCKMAKERS_LANTERN_DURATION_FRAMES}
        fps={CLOCKMAKERS_LANTERN_FPS}
        width={CLOCKMAKERS_LANTERN_WIDTH}
        height={CLOCKMAKERS_LANTERN_HEIGHT}
      />
    </>
  );
};
