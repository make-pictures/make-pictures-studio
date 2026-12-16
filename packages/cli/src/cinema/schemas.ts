import { z } from 'zod';
import type { StylePreset } from '@make-pictures/remotion/style/presets';
import {
  buildStyledImagePrompt,
  NO_RASTER_TEXT_GUARD_CLAUSE,
} from '../commands/generate-image';
import { resolveWorkspaceStylePreset } from '../commands/styles';

export const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-nano-banana-3';
export const MAX_IMAGE_REFS = 14;
export const MAX_NB21_REFS = MAX_IMAGE_REFS;
export const MAX_OMNI_IMAGES = 6;
export const DEPRECATED_OMNI_TAG_RE =
  /<(?:FIRST_FRAME|LAST_FRAME|IMAGE_REF_\d+|VIDEO_REF_\d+)>/;

export const IMAGE_ASPECT_RATIOS = [
  '1:1',
  '1:4',
  '1:8',
  '2:3',
  '3:2',
  '3:4',
  '4:1',
  '4:3',
  '4:5',
  '5:4',
  '8:1',
  '9:16',
  '16:9',
  '21:9',
] as const;

export const ImageAspectRatioSchema = z.enum(IMAGE_ASPECT_RATIOS);
export type ImageAspectRatio = z.infer<typeof ImageAspectRatioSchema>;

export const ImageBackgroundSchema = z.enum(['auto', 'opaque', 'transparent']);
export type ImageBackground = z.infer<typeof ImageBackgroundSchema>;

export const ImageThinkingLevelSchema = z.enum(['minimal', 'medium', 'high']);
export type ImageThinkingLevel = z.infer<typeof ImageThinkingLevelSchema>;

export const AspectRatioSchema = z.enum(['16:9', '9:16']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const CinemaLangSchema = z.enum(['pl', 'en']);
export type CinemaLang = z.infer<typeof CinemaLangSchema>;

export const KeyframeSizeSchema = z.enum(['1K', '2K', '4K', '8K']);
export type KeyframeSize = z.infer<typeof KeyframeSizeSchema>;

export const DensePerceptionMapTypeSchema = z.enum([
  'depth',
  'normals',
  'instances',
]);
export type DensePerceptionMapType = z.infer<
  typeof DensePerceptionMapTypeSchema
>;

export const UpscaleTargetSizeSchema = z.enum(['2K', '4K', '8K']);
export type UpscaleTargetSize = z.infer<typeof UpscaleTargetSizeSchema>;

export const VideoResolutionSchema = z.enum(['360p', '720p', '1080p', '4k']);
export type VideoResolution = z.infer<typeof VideoResolutionSchema>;

export const CinemaProjectConfigSchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1),
  aspectRatio: AspectRatioSchema.default('16:9'),
  lang: CinemaLangSchema.default('en'),
  styleId: z.string().min(1).optional(),
  stylePrompt: z.string().optional(),
  keyframeModel: z.string().min(1).default(DEFAULT_GEMINI_IMAGE_MODEL),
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

const SAFE_CINEMA_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const SAFE_FADE_COLOR_RE = /^(?:#[0-9a-fA-F]{6}|0x[0-9a-fA-F]{6}|[a-zA-Z]{3,20})$/;

const SafeCinemaIdSchema = z
  .string()
  .min(1)
  .regex(
    SAFE_CINEMA_ID_RE,
    'ID must start with a letter or digit and contain only letters, digits, hyphens, or underscores.'
  );

export const CastCharacterSchema = z.object({
  id: SafeCinemaIdSchema,
  name: z.string().min(1),
  prompt: z.string().min(1),
  transparent: z.boolean().optional(),
  baseRefs: z.array(z.string().min(1)).max(MAX_IMAGE_REFS).optional(),
  views: z.record(SafeCinemaIdSchema, CastCharacterViewSchema).optional(),
});
export type CastCharacter = z.infer<typeof CastCharacterSchema>;

export const CastBibleSchema = z
  .object({
    styleId: z.string().min(1).optional(),
    stylePrompt: z.string().optional(),
    transparent: z.boolean().optional(),
    characters: z.array(CastCharacterSchema),
  })
  .superRefine((bible, ctx) => {
    const seen = new Set<string>();
    bible.characters.forEach((c, idx) => {
      if (seen.has(c.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['characters', idx, 'id'],
          message: `Duplicate character id "${c.id}" in cast.json.`,
        });
      }
      seen.add(c.id);
    });
  });
export type CastBible = z.infer<typeof CastBibleSchema>;

export const NormalizedCropBoxSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
  })
  .refine(
    (box) => box.x + box.w <= 1.001 && box.y + box.h <= 1.001,
    'Crop box (x + w, y + h) must stay within normalized [0, 1] bounds.'
  );
export type NormalizedCropBox = z.infer<typeof NormalizedCropBoxSchema>;

export const SetAiCameraAngleSchema = z.object({
  prompt: z.string().min(1),
  refs: z.array(z.string().min(1)).max(MAX_NB21_REFS).optional(),
});
export type SetAiCameraAngle = z.infer<typeof SetAiCameraAngleSchema>;

export const SetCropCameraAngleSchema = z.object({
  cropFrom: z.string().min(1),
  crop: NormalizedCropBoxSchema,
  upscale: UpscaleTargetSizeSchema.optional(),
});
export type SetCropCameraAngle = z.infer<typeof SetCropCameraAngleSchema>;

export const SetCameraAngleSchema = z.union([
  SetAiCameraAngleSchema,
  SetCropCameraAngleSchema,
]);
export type SetCameraAngle = z.infer<typeof SetCameraAngleSchema>;

export function isCropCameraAngle(
  angle: SetCameraAngle
): angle is SetCropCameraAngle {
  return 'cropFrom' in angle && 'crop' in angle;
}

export const SetBibleSchema = z.object({
  locationId: z.string().min(1),
  styleId: z.string().min(1).optional(),
  stylePrompt: z.string().optional(),
  masterSize: KeyframeSizeSchema.optional(),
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

export const StabilizeCameraModeSchema = z.enum(['auto', 'static', 'moving']);
export type StabilizeCameraMode = z.infer<typeof StabilizeCameraModeSchema>;

export const StabilizeMcDeboilSchema = z.enum(['on', 'off']);
export type StabilizeMcDeboil = z.infer<typeof StabilizeMcDeboilSchema>;

export const StabilizeRoiSchema = z.tuple([
  z.number().int().min(0),
  z.number().int().min(0),
  z.number().int().positive(),
  z.number().int().positive(),
]);
export type StabilizeRoi = z.infer<typeof StabilizeRoiSchema>;

export const StabilizePolygonPointSchema = z.tuple([
  z.number().min(0),
  z.number().min(0),
]);
export type StabilizePolygonPoint = z.infer<typeof StabilizePolygonPointSchema>;

export const StabilizePolygonSchema = z
  .array(StabilizePolygonPointSchema)
  .min(3);
export type StabilizePolygon = z.infer<typeof StabilizePolygonSchema>;

export const StabilizeConfigSchema = z.object({
  enabled: z.boolean().default(true),
  mode: z.enum(['auto', 'opencv', 'ffmpeg']).default('auto'),
  cameraMode: StabilizeCameraModeSchema.optional(),
  bgFreeze: z.number().min(0).max(1).default(1.0),
  mcDeboil: StabilizeMcDeboilSchema.default('on'),
  deboil: z.enum(['off', 'mild', 'medium']).default('mild'),
  lockRois: z.array(StabilizeRoiSchema).optional(),
  lockPolygons: z.array(StabilizePolygonSchema).optional(),
  lockRoiSource: z.string().min(1).optional(),
  sharedBg: z.string().min(1).optional(),
  autoCleanBg: z.boolean().optional(),
});
export type StabilizeConfig = z.infer<typeof StabilizeConfigSchema>;

export const KeepOmniFoleySchema = z.union([
  z.boolean(),
  z
    .object({
      startSec: z.number().min(0).optional(),
      endSec: z.number().min(0).optional(),
      gain: z.number().min(0).default(1.0),
    })
    .refine(
      (v) =>
        v.startSec === undefined ||
        v.endSec === undefined ||
        v.endSec > v.startSec,
      'keepOmniFoley.endSec must be strictly greater than startSec.'
    ),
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
    loop: z.boolean().default(true),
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
    shotId: SafeCinemaIdSchema,
    title: z.string().optional(),
    mode: z.enum(['single_frame', 'first_last']),
    durationSec: z.number().min(3).max(15),
    cameraAngle: z.string().min(1),
    skipSetTopology: z.boolean().optional(),
    startFromKeyframe: z.string().min(1).optional(),
    startMask: z.string().min(1).optional(),
    endMask: z.string().min(1).optional(),
    locationState: z.record(z.string(), z.string()).optional(),
    endLocationState: z.record(z.string(), z.string()).optional(),
    startPrompt: z.string().min(1).optional(),
    endPrompt: z.string().min(1).optional(),
    motionPrompt: z.string().min(1),
    extraRefs: z.array(z.string().min(1)).max(MAX_IMAGE_REFS).optional(),
    endRefs: z.array(z.string().min(1)).max(MAX_IMAGE_REFS).optional(),
    omniRefs: z.array(z.string().min(1)).max(MAX_OMNI_IMAGES).optional(),
    videoFadeInSec: z.number().min(0).optional(),
    videoFadeOutSec: z.number().min(0).optional(),
    videoFadeColor: z
      .string()
      .regex(SAFE_FADE_COLOR_RE, 'videoFadeColor must be #RRGGBB or a CSS color name.')
      .default('#070B14'),
    stabilize: StabilizeConfigSchema.optional(),
    audioA2: ShotAudioA2Schema.optional(),
  })
  .superRefine((shot, ctx) => {
    if (shot.startMask && (shot.extraRefs?.length ?? 0) > MAX_IMAGE_REFS - 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['extraRefs'],
        message: `extraRefs must have <= ${MAX_IMAGE_REFS - 2} items when startMask is set.`,
      });
    }
    if (shot.endMask && (shot.endRefs?.length ?? 0) > MAX_IMAGE_REFS - 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endRefs'],
        message: `endRefs must have <= ${MAX_IMAGE_REFS - 2} items when endMask is set.`,
      });
    }
    if (!shot.startFromKeyframe && !shot.startPrompt?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startPrompt'],
        message:
          'startPrompt is required unless startFromKeyframe is specified.',
      });
    }
    if (shot.startMask) {
      if (!shot.startFromKeyframe) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startMask'],
          message:
            'startMask requires startFromKeyframe to provide the base image for hard-mask editing.',
        });
      }
      if (!shot.startPrompt?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startPrompt'],
          message:
            'startPrompt is required when startMask is specified.',
        });
      }
    }
    if (shot.endMask && shot.mode !== 'first_last') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endMask'],
        message: 'endMask is only supported when mode is "first_last".',
      });
    }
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

export const CinemaSceneSchema = z
  .object({
    sceneId: SafeCinemaIdSchema,
    title: z.string().optional(),
    aspectRatio: AspectRatioSchema.optional(),
    locationSet: z.string().min(1),
    castIds: z.array(z.string().min(1)).optional(),
    castRefs: z.array(z.string().min(1)).optional(),
    music: SceneMusicSchema.optional(),
    shots: z.array(CinemaShotSchema).min(1),
  })
  .superRefine((scene, ctx) => {
    const seen = new Set<string>();
    scene.shots.forEach((s, idx) => {
      if (seen.has(s.shotId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['shots', idx, 'shotId'],
          message: `Duplicate shotId "${s.shotId}" in scene "${scene.sceneId}".`,
        });
      }
      seen.add(s.shotId);
    });
  });
export type CinemaScene = z.infer<typeof CinemaSceneSchema>;

function resolveStylePreset(
  studioDir: string,
  styleId?: string
): StylePreset | undefined {
  const trimmed = styleId?.trim();
  if (!trimmed) return undefined;
  return resolveWorkspaceStylePreset(studioDir, trimmed, 'style');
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
