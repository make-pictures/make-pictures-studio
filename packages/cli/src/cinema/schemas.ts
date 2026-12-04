import { z } from 'zod';
import {
  BUILT_IN_STYLES,
  isBuiltInStyleId,
  type StylePreset,
} from '@make-pictures/remotion/style/presets';
import {
  buildStyledImagePrompt,
  NO_RASTER_TEXT_GUARD_CLAUSE,
} from '../commands/generate-image';
import { loadWorkspaceCustomStyles } from '../commands/styles';

export const MAX_NB21_REFS = 14;
export const MAX_OMNI_IMAGES = 6;
export const DEPRECATED_OMNI_TAG_RE =
  /<(?:FIRST_FRAME|LAST_FRAME|IMAGE_REF_\d+|VIDEO_REF_\d+)>/;

export const AspectRatioSchema = z.enum(['16:9', '9:16']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const CinemaLangSchema = z.enum(['pl', 'en']);
export type CinemaLang = z.infer<typeof CinemaLangSchema>;

export const KeyframeSizeSchema = z.enum(['1K', '2K', '4K']);
export type KeyframeSize = z.infer<typeof KeyframeSizeSchema>;

export const VideoResolutionSchema = z.enum(['360p', '720p', '1080p', '4k']);
export type VideoResolution = z.infer<typeof VideoResolutionSchema>;

export const CinemaProjectConfigSchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1),
  aspectRatio: AspectRatioSchema.default('16:9'),
  lang: CinemaLangSchema.default('en'),
  styleId: z.string().min(1).optional(),
  stylePrompt: z.string().optional(),
  keyframeModel: z.string().min(1).default('gemini-nano-banana-2.1'),
  videoModel: z.string().min(1).default('gemini-omni-1.2-flash'),
  keyframeSize: KeyframeSizeSchema.default('2K'),
  videoResolution: VideoResolutionSchema.default('1080p'),
});
export type CinemaProjectConfig = z.infer<typeof CinemaProjectConfigSchema>;

export const CastCharacterViewSchema = z.object({
  prompt: z.string().min(1),
  refs: z.array(z.string().min(1)).max(MAX_NB21_REFS).optional(),
});
export type CastCharacterView = z.infer<typeof CastCharacterViewSchema>;

export const CastCharacterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  prompt: z.string().min(1),
  baseRefs: z.array(z.string().min(1)).max(MAX_NB21_REFS).optional(),
  views: z.record(z.string().min(1), CastCharacterViewSchema).optional(),
});
export type CastCharacter = z.infer<typeof CastCharacterSchema>;

export const CastBibleSchema = z.object({
  styleId: z.string().min(1).optional(),
  stylePrompt: z.string().optional(),
  characters: z.array(CastCharacterSchema),
});
export type CastBible = z.infer<typeof CastBibleSchema>;

export const SetCameraAngleSchema = z.object({
  prompt: z.string().min(1),
  refs: z.array(z.string().min(1)).max(MAX_NB21_REFS).optional(),
});
export type SetCameraAngle = z.infer<typeof SetCameraAngleSchema>;

export const SetBibleSchema = z.object({
  locationId: z.string().min(1),
  styleId: z.string().min(1).optional(),
  stylePrompt: z.string().optional(),
  topologyPrompt: z.string().min(1),
  baseRefs: z.array(z.string().min(1)).max(MAX_NB21_REFS).default([]),
  stateRules: z
    .record(z.string(), z.record(z.string(), z.string()))
    .default({}),
  cameraAngles: z.record(z.string(), SetCameraAngleSchema).default({}),
});
export type SetBible = z.infer<typeof SetBibleSchema>;

export const AudioCueRefSchema = z
  .object({
    path: z.string().min(1).optional(),
    clipId: z.string().min(1).optional(),
    offsetSec: z.number().min(0).default(0),
    gain: z.number().min(0).default(1.0),
  })
  .refine(
    (v) => Boolean(v.path) !== Boolean(v.clipId),
    'Provide exactly one of path or clipId'
  );
export type AudioCueRef = z.infer<typeof AudioCueRefSchema>;

export const StabilizeConfigSchema = z.object({
  enabled: z.boolean().default(true),
  mode: z.enum(['auto', 'opencv', 'ffmpeg']).default('auto'),
  deboil: z.enum(['off', 'mild', 'medium']).default('mild'),
});
export type StabilizeConfig = z.infer<typeof StabilizeConfigSchema>;

export const KeepOmniFoleySchema = z.union([
  z.boolean(),
  z.object({
    startSec: z.number().min(0).optional(),
    endSec: z.number().min(0).optional(),
    gain: z.number().min(0).default(1.0),
  }),
]);
export type KeepOmniFoley = z.infer<typeof KeepOmniFoleySchema>;

export const ShotAudioA2Schema = z.object({
  voiceovers: z.array(AudioCueRefSchema).default([]),
  sfx: z.array(AudioCueRefSchema).default([]),
  keepOmniFoley: KeepOmniFoleySchema.optional(),
  useSceneMusic: z.boolean().default(true),
  musicVolume: z.number().min(0).optional(),
  musicFadeOutSec: z.number().min(0).optional(),
});
export type ShotAudioA2 = z.infer<typeof ShotAudioA2Schema>;

export const SceneMusicSchema = z
  .object({
    path: z.string().min(1).optional(),
    clipId: z.string().min(1).optional(),
    baseVolume: z.number().min(0).default(0.22),
    duckedVolume: z.number().min(0).default(0.08),
    fadeInSec: z.number().min(0).default(0),
    fadeOutSec: z.number().min(0).default(0),
  })
  .refine(
    (v) => Boolean(v.path) !== Boolean(v.clipId),
    'Provide exactly one of path or clipId'
  );
export type SceneMusic = z.infer<typeof SceneMusicSchema>;

export const CinemaShotSchema = z
  .object({
    shotId: z.string().min(1),
    title: z.string().optional(),
    mode: z.enum(['single_frame', 'first_last']),
    durationSec: z.number().min(3).max(15),
    cameraAngle: z.string().min(1),
    locationState: z.record(z.string(), z.string()).optional(),
    endLocationState: z.record(z.string(), z.string()).optional(),
    startPrompt: z.string().min(1),
    endPrompt: z.string().min(1).optional(),
    motionPrompt: z.string().min(1),
    extraRefs: z.array(z.string().min(1)).max(MAX_NB21_REFS).optional(),
    endRefs: z.array(z.string().min(1)).max(MAX_NB21_REFS).optional(),
    omniRefs: z.array(z.string().min(1)).max(MAX_OMNI_IMAGES).optional(),
    videoFadeInSec: z.number().min(0).optional(),
    videoFadeOutSec: z.number().min(0).optional(),
    videoFadeColor: z.string().min(1).default('#070B14'),
    stabilize: StabilizeConfigSchema.optional(),
    audioA2: ShotAudioA2Schema.optional(),
  })
  .superRefine((shot, ctx) => {
    if (shot.mode === 'first_last') {
      if (!shot.endPrompt?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endPrompt'],
          message: 'endPrompt is required when mode is "first_last".',
        });
      }
      if (shot.durationSec > 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['durationSec'],
          message:
            'durationSec must be between 3 and 10 seconds when mode is "first_last".',
        });
      }
    }
    if (DEPRECATED_OMNI_TAG_RE.test(shot.motionPrompt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['motionPrompt'],
        message:
          'motionPrompt must not contain deprecated Omni tags (<FIRST_FRAME>, <LAST_FRAME>, <IMAGE_REF_*>, <VIDEO_REF_*>); use natural language frame descriptions instead.',
      });
    }
  });
export type CinemaShot = z.infer<typeof CinemaShotSchema>;

export const CinemaSceneSchema = z.object({
  sceneId: z.string().min(1),
  title: z.string().optional(),
  aspectRatio: AspectRatioSchema.optional(),
  locationSet: z.string().min(1),
  castIds: z.array(z.string().min(1)).optional(),
  castRefs: z.array(z.string().min(1)).optional(),
  music: SceneMusicSchema.optional(),
  shots: z.array(CinemaShotSchema).min(1),
});
export type CinemaScene = z.infer<typeof CinemaSceneSchema>;

function resolveStylePreset(
  studioDir: string,
  styleId?: string
): StylePreset | undefined {
  const trimmed = styleId?.trim();
  if (!trimmed) return undefined;

  const { styles: customStyles } = loadWorkspaceCustomStyles(studioDir);
  const customHit = customStyles.find((s) => s.id === trimmed);
  if (customHit) return customHit;

  if (isBuiltInStyleId(trimmed)) {
    return BUILT_IN_STYLES[trimmed];
  }

  throw new Error(
    `Unknown style "${trimmed}". Run \`npx make-pictures styles\` to list available built-in and custom styles.`
  );
}

/**
 * Resolves a style prompt from a built-in/custom `StylePreset` (`styleId`)
 * and/or an explicit `stylePrompt`, always appending `NO_RASTER_TEXT_GUARD_CLAUSE`.
 */
export function resolveStylePrompt(
  studioDir: string,
  styleId?: string,
  stylePrompt?: string
): string {
  const preset = resolveStylePreset(studioDir, styleId);
  const cleanExtra = stylePrompt?.trim().replace(/\s+/g, ' ') ?? '';

  if (preset) {
    if (cleanExtra) {
      return buildStyledImagePrompt(cleanExtra, preset);
    }
    return buildStyledImagePrompt('', preset).replace(/\s*Subject:\s*\./, '');
  }

  if (cleanExtra) {
    return buildStyledImagePrompt(cleanExtra, undefined);
  }

  return NO_RASTER_TEXT_GUARD_CLAUSE;
}

/**
 * Converts a shot's `locationState` map into concrete state instructions
 * using `setBible.stateRules`, falling back to raw key/value pairs when no rule exists.
 */
export function buildStateInstructions(
  locationState: Record<string, string> | undefined,
  setBible: SetBible
): string {
  if (!locationState) return '';
  const lines: string[] = [];
  for (const [key, value] of Object.entries(locationState)) {
    const rule = setBible.stateRules?.[key]?.[value] ?? value;
    if (rule.trim()) {
      lines.push(`${key.toUpperCase()}: ${rule.trim()}`);
    }
  }
  return lines.join('\n');
}
