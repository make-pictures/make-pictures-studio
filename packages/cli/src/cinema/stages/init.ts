import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_ELEVENLABS_MODEL_ID,
  getDefaultVoiceIdForLang,
} from '@make-pictures/remotion/audio/voices';
import type { AudioManifestFile } from '@make-pictures/remotion/types';
import {
  CastBibleSchema,
  CinemaProjectConfigSchema,
  CinemaSceneSchema,
  DEFAULT_GEMINI_IMAGE_MODEL,
  SetBibleSchema,
  type AspectRatio,
  type CinemaLang,
} from '../schemas';
import { resolveCinemaPaths } from './shared';

export interface CinemaInitOptions {
  slug: string;
  title?: string;
  style?: string;
  aspectRatio?: AspectRatio;
  lang?: CinemaLang;
  cwd?: string;
  dir?: string;
  force?: boolean;
}

function slugToTitle(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function writeJsonFile(
  filePath: string,
  payload: unknown,
  force: boolean
): boolean {
  if (!force && fs.existsSync(filePath)) {
    return false;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return true;
}

export async function runCinemaInitStage(
  opts: CinemaInitOptions
): Promise<{ productionDir: string; files: string[] }> {
  const paths = resolveCinemaPaths({
    slug: opts.slug,
    cwd: opts.cwd,
    dir: opts.dir,
  });

  const lang: CinemaLang = opts.lang ?? paths.config.lang ?? 'en';
  const aspectRatio: AspectRatio = opts.aspectRatio ?? '16:9';
  const styleId = opts.style?.trim() || 'tactile-craft';
  const title = opts.title?.trim() || slugToTitle(paths.slug);
  const force = Boolean(opts.force);

  const projectConfig = CinemaProjectConfigSchema.parse({
    slug: paths.slug,
    title,
    aspectRatio,
    lang,
    styleId,
    keyframeModel: DEFAULT_GEMINI_IMAGE_MODEL,
    videoModel: 'gemini-omni-1.2-flash',
    keyframeSize: '2K',
    videoResolution: '1080p',
  });

  const castBible = CastBibleSchema.parse({
    styleId,
    characters: [
      {
        id: 'hero',
        name: lang === 'pl' ? 'Główny bohater' : 'Lead Protagonist',
        prompt:
          'Expressive young artisan in a textured wool cardigan with warm natural lighting, clean silhouette, consistent wardrobe and facial proportions on a neutral studio backdrop.',
        views: {
          closeup: {
            prompt:
              'Close-up head and shoulders portrait of the same character, warm gentle expression, soft rim light, consistent wardrobe and features.',
          },
        },
      },
    ],
  });

  const setBible = SetBibleSchema.parse({
    locationId: 'main',
    styleId,
    topologyPrompt:
      'Sunlit wooden craft workshop interior with a sturdy oak workbench at center, brass desk lamp on the left, tall window on the right casting soft afternoon rays, shelves of handmade tools along the back wall.',
    baseRefs: [],
    stateRules: {
      lamp: {
        off: 'Brass desk lamp is switched off; cool natural daylight fills the workbench.',
        on: 'Brass desk lamp casts a warm amber pool of light across the oak workbench.',
      },
      timeOfDay: {
        afternoon: 'Soft golden afternoon sunlight streaming through the right window.',
        dusk: 'Deep twilight blue outside the window with cozy warm interior lamp glow.',
      },
    },
    cameraAngles: {
      wide: {
        prompt:
          'Wide establishing 28mm shot showing the full oak workbench, brass desk lamp on the left, and tall sunlit window on the right.',
      },
      closeup: {
        prompt:
          'Intimate 50mm close-up framed on the center of the oak workbench with shallow depth of field and soft bokeh shelves behind.',
      },
    },
  });

  const sceneManifest = CinemaSceneSchema.parse({
    sceneId: 's01',
    title: lang === 'pl' ? 'Scena 1 — Otwarcie pracowni' : 'Scene 1 — Workshop Opening',
    aspectRatio,
    locationSet: 'sets/main.json',
    castIds: ['hero'],
    shots: [
      {
        shotId: 's01_01',
        title: lang === 'pl' ? 'Plan ogólny pracowni' : 'Establishing Workshop Wide',
        mode: 'single_frame',
        durationSec: 5,
        cameraAngle: 'wide',
        locationState: {
          lamp: 'off',
          timeOfDay: 'afternoon',
        },
        startPrompt:
          'The protagonist stands beside the oak workbench inspecting a small handcrafted wooden mechanism in soft afternoon light.',
        motionPrompt:
          'Use the first image as the starting frame. Slow, steady push-in toward the workbench while dust motes drift gently through the sunlit air and the protagonist tilts the wooden piece slightly.',
        stabilize: {
          enabled: true,
          mode: 'auto',
          deboil: 'mild',
        },
        audioA2: {
          voiceovers: [{ clipId: 's01_01', offsetSec: 0.4, gain: 1.0 }],
          sfx: [],
          useSceneMusic: true,
        },
      },
      {
        shotId: 's01_02',
        title: lang === 'pl' ? 'Zapalenie lampy' : 'Switching On the Lamp',
        mode: 'first_last',
        durationSec: 5,
        cameraAngle: 'closeup',
        locationState: {
          lamp: 'off',
          timeOfDay: 'dusk',
        },
        endLocationState: {
          lamp: 'on',
          timeOfDay: 'dusk',
        },
        startPrompt:
          'Close-up on the oak workbench at dusk, the protagonist reaches toward the brass desk lamp switch while the lamp is still off.',
        endPrompt:
          'Close-up on the same oak workbench at dusk, the brass desk lamp is now switched on, bathing the wooden mechanism in warm amber light.',
        motionPrompt:
          'Use the first image as the starting frame and the second image as the final frame. Smooth natural hand motion reaching to click the brass lamp switch as warm amber light illuminates the wooden mechanism.',
        stabilize: {
          enabled: true,
          mode: 'auto',
          deboil: 'mild',
        },
        audioA2: {
          voiceovers: [{ clipId: 's01_02', offsetSec: 0.3, gain: 1.0 }],
          sfx: [{ clipId: 'lamp_click', offsetSec: 1.2, gain: 0.5 }],
          useSceneMusic: true,
        },
      },
    ],
  });

  const voiceId = getDefaultVoiceIdForLang(lang);
  const audioManifest: AudioManifestFile = {
    id: paths.slug,
    title,
    fps: paths.config.fps,
    lang,
    voiceId,
    modelId: DEFAULT_ELEVENLABS_MODEL_ID,
    languageCode: lang,
    scenes: [
      {
        id: 's01_01',
        title: lang === 'pl' ? 'Ujęcie 1' : 'Shot 1',
        text:
          lang === 'pl'
            ? '[warmly] Każda dobra historia zaczyna się w cichej pracowni.'
            : '[warmly] Every memorable story begins in a quiet workshop.',
      },
      {
        id: 's01_02',
        title: lang === 'pl' ? 'Ujęcie 2' : 'Shot 2',
        text:
          lang === 'pl'
            ? '[thoughtful] Wystarczy jeden gest, by światło zmieniło cały kadr.'
            : '[thoughtful] One simple gesture brings the entire frame to life.',
      },
    ],
    sfx: [
      {
        id: 'lamp_click',
        prompt: 'Crisp tactile brass desk lamp toggle switch click in a quiet wooden room',
        durationSeconds: 1.0,
        fallbackPreset: 'click',
      },
    ],
    score: {
      id: 'main_score',
      mode: 'prompt',
      prompt: 'Warm acoustic felt piano and gentle strings underscore, cinematic minimal',
      moodPreset: 'warm-story',
      forceInstrumental: true,
      durationSeconds: 30,
      baseVolume: 0.22,
      duckedVolume: 0.08,
    },
  };

  const targets: Array<{ filePath: string; payload: unknown }> = [
    { filePath: paths.cinemaJsonPath, payload: projectConfig },
    { filePath: paths.castJsonPath, payload: castBible },
    { filePath: path.join(paths.setsDir, 'main.json'), payload: setBible },
    { filePath: path.join(paths.scenesDir, 's01.json'), payload: sceneManifest },
    { filePath: paths.audioJsonPath, payload: audioManifest },
  ];

  const files: string[] = [];
  for (const target of targets) {
    if (writeJsonFile(target.filePath, target.payload, force)) {
      files.push(target.filePath);
    }
  }

  return {
    productionDir: paths.productionDir,
    files,
  };
}
