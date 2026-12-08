import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AspectRatioSchema,
  CinemaProjectConfigSchema,
  CinemaSceneSchema,
  DEFAULT_GEMINI_IMAGE_MODEL,
  ImageAspectRatioSchema,
  ImageBackgroundSchema,
  ImageThinkingLevelSchema,
  KeyframeSizeSchema,
  SceneMusicSchema,
  SetBibleSchema,
  CastBibleSchema,
  AudioCueRefSchema,
  StabilizeConfigSchema,
  DEPRECATED_OMNI_TAG_RE,
  MAX_IMAGE_REFS,
  MAX_NB21_REFS,
  MAX_OMNI_IMAGES,
  isCropCameraAngle,
  resolveStylePrompt,
  buildStateInstructions,
} from '../src/cinema/schemas';
import {
  sha256File,
  sha256Object,
  getCachePath,
  isCacheHit,
  writeCacheEntry,
  getMetaPath,
  readInteractionId,
  runPool,
} from '../src/cinema/cache';

test('CinemaSceneSchema rejects deprecated Omni tags and invalid durations', () => {
  const baseShot = {
    shotId: 'S01_01',
    mode: 'first_last',
    durationSec: 12, // invalid: > 10s for first_last
    cameraAngle: 'wide',
    startPrompt: 'Wide room',
    endPrompt: 'Lamp lit',
    motionPrompt: 'Use <FIRST_FRAME> to animate.',
  };
  const parsed = CinemaSceneSchema.safeParse({
    sceneId: 'S01',
    locationSet: 'sets/main.json',
    shots: [baseShot],
  });
  assert.equal(parsed.success, false);
});

test('CinemaSceneSchema validates AudioCueRef requiring path or clipId', () => {
  const parsed = CinemaSceneSchema.safeParse({
    sceneId: 'S01',
    locationSet: 'sets/main.json',
    shots: [
      {
        shotId: 'S01_01',
        mode: 'single_frame',
        durationSec: 8,
        cameraAngle: 'wide',
        startPrompt: 'Wide room',
        motionPrompt: 'Slow candle flicker.',
        audioA2: {
          voiceovers: [{ clipId: 'S01_01a', offsetSec: 0.4, gain: 1.0 }],
        },
      },
    ],
  });
  assert.equal(parsed.success, true);

  // Neither path nor clipId -> invalid
  assert.equal(AudioCueRefSchema.safeParse({ offsetSec: 0.2 }).success, false);
  // Both path and clipId -> invalid
  assert.equal(
    AudioCueRefSchema.safeParse({ path: 'a.mp3', clipId: 'a' }).success,
    false
  );
  // Only path -> valid
  assert.equal(AudioCueRefSchema.safeParse({ path: 'a.mp3' }).success, true);
});

test('SetBibleSchema & CastBibleSchema parse valid manifests and buildStateInstructions formats rules', () => {
  const set = SetBibleSchema.parse({
    locationId: 'cottage',
    styleId: 'tactile-craft',
    topologyPrompt: 'Wooden room.',
    baseRefs: [],
    stateRules: { lamp: { on: 'Warm amber glow.' } },
    cameraAngles: { wide: { prompt: 'Wide 28mm.' } },
  });
  assert.equal(
    buildStateInstructions({ lamp: 'on' }, set),
    'LAMP: Warm amber glow.'
  );
  assert.equal(buildStateInstructions(undefined, set), '');
  assert.equal(
    buildStateInstructions({ lamp: 'on', extra: 'custom state' }, set),
    'LAMP: Warm amber glow.\nEXTRA: custom state'
  );

  const cast = CastBibleSchema.parse({
    transparent: true,
    characters: [
      {
        id: 'hero',
        name: 'Hero',
        prompt: 'Young traveler in blue coat.',
        transparent: true,
      },
    ],
  });
  assert.equal(cast.characters.length, 1);
  assert.equal(cast.transparent, true);
  assert.equal(cast.characters[0]?.transparent, true);
});

test('CinemaShotSchema & CinemaProjectConfigSchema enforce limits and defaults', () => {
  assert.equal(MAX_IMAGE_REFS, 14);
  assert.equal(MAX_NB21_REFS, 14);
  assert.equal(MAX_OMNI_IMAGES, 6);
  assert.equal(DEFAULT_GEMINI_IMAGE_MODEL, 'gemini-nano-banana-3');
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<FIRST_FRAME>'));
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<LAST_FRAME>'));
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<IMAGE_REF_1>'));
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<VIDEO_REF_0>'));

  assert.equal(AspectRatioSchema.parse('16:9'), '16:9');
  assert.equal(AspectRatioSchema.parse('9:16'), '9:16');
  assert.equal(AspectRatioSchema.safeParse('4:3').success, false);

  // Nano Banana 3 extended image aspect ratios, sizes (including 8K), background & thinking
  for (const ratio of ['1:1', '4:1', '8:1', '1:4', '1:8', '21:9', '16:9', '9:16']) {
    assert.equal(ImageAspectRatioSchema.parse(ratio), ratio);
  }
  assert.equal(KeyframeSizeSchema.parse('8K'), '8K');
  assert.equal(KeyframeSizeSchema.safeParse('0.5K').success, false);
  assert.equal(ImageBackgroundSchema.parse('transparent'), 'transparent');
  assert.equal(ImageThinkingLevelSchema.parse('medium'), 'medium');

  const cfg = CinemaProjectConfigSchema.parse({
    slug: 'demo-film',
    title: 'Demo Film',
  });
  assert.equal(cfg.aspectRatio, '16:9');
  assert.equal(cfg.lang, 'en');
  assert.equal(cfg.keyframeModel, 'gemini-nano-banana-3');
  assert.equal(cfg.videoModel, 'gemini-omni-1.2-flash');
  assert.equal(cfg.keyframeSize, '2K');
  assert.equal(cfg.videoResolution, '1080p');

  const stab = StabilizeConfigSchema.parse({});
  assert.equal(stab.enabled, true);
  assert.equal(stab.mode, 'auto');
  assert.equal(stab.cameraMode, undefined);
  assert.equal(stab.bgFreeze, 1.0);
  assert.equal(stab.mcDeboil, 'on');
  assert.equal(stab.deboil, 'mild');

  const stabV4 = StabilizeConfigSchema.parse({
    enabled: true,
    mode: 'opencv',
    cameraMode: 'static',
    bgFreeze: 0.65,
    mcDeboil: 'off',
    deboil: 'medium',
    lockRois: [[712, 200, 95, 142]],
    lockRoiSource: 'out/cinema/s01/shots/s01_01_raw.mp4',
  });
  assert.equal(stabV4.cameraMode, 'static');
  assert.equal(stabV4.bgFreeze, 0.65);
  assert.equal(stabV4.mcDeboil, 'off');
  assert.deepEqual(stabV4.lockRois, [[712, 200, 95, 142]]);

  assert.equal(
    StabilizeConfigSchema.safeParse({ bgFreeze: 1.5 }).success,
    false
  );
  assert.equal(
    StabilizeConfigSchema.safeParse({ lockRois: [[10, 20, 0, 50]] }).success,
    false
  );

  // SceneMusic loop defaults to true
  const music = SceneMusicSchema.parse({ clipId: 'theme' });
  assert.equal(music.loop, true);

  // SetBible masterSize + optical crop angle (with optional NB3 upscale) + bounds validation
  const setWithCrop = SetBibleSchema.parse({
    locationId: 'cottage',
    masterSize: '8K',
    topologyPrompt: 'Room.',
    cameraAngles: {
      wide: { prompt: 'Wide 28mm.' },
      clock_50mm: {
        cropFrom: 'master_wide',
        crop: { x: 0.05, y: 0.05, w: 0.55, h: 0.55 },
        upscale: '4K',
      },
    },
  });
  assert.equal(setWithCrop.masterSize, '8K');
  assert.equal(isCropCameraAngle(setWithCrop.cameraAngles.wide), false);
  assert.equal(isCropCameraAngle(setWithCrop.cameraAngles.clock_50mm), true);
  if (isCropCameraAngle(setWithCrop.cameraAngles.clock_50mm)) {
    assert.equal(setWithCrop.cameraAngles.clock_50mm.upscale, '4K');
  }

  assert.equal(
    SetBibleSchema.safeParse({
      locationId: 'cottage',
      topologyPrompt: 'Room.',
      cameraAngles: {
        bad_crop: {
          cropFrom: 'master_wide',
          crop: { x: 0.7, y: 0.0, w: 0.5, h: 0.5 },
        },
      },
    }).success,
    false
  );

  // startFromKeyframe permits omitting startPrompt; omitting both fails
  const anchoredShot = CinemaSceneSchema.safeParse({
    sceneId: 'S01',
    locationSet: 'main',
    shots: [
      {
        shotId: 'S01_02',
        mode: 'single_frame',
        durationSec: 5,
        cameraAngle: 'wide',
        startFromKeyframe: 'S01_01_end',
        skipSetTopology: true,
        motionPrompt: 'LOCKED-OFF STATIC TRIPOD CAMERA. Characters react.',
      },
    ],
  });
  assert.equal(anchoredShot.success, true);

  const missingBothStart = CinemaSceneSchema.safeParse({
    sceneId: 'S01',
    locationSet: 'main',
    shots: [
      {
        shotId: 'S01_02',
        mode: 'single_frame',
        durationSec: 5,
        cameraAngle: 'wide',
        motionPrompt: 'Missing startPrompt and startFromKeyframe.',
      },
    ],
  });
  assert.equal(missingBothStart.success, false);

  // first_last without endPrompt fails
  const missingEnd = CinemaSceneSchema.safeParse({
    sceneId: 'S01',
    locationSet: 'main',
    shots: [
      {
        shotId: 'S01_01',
        mode: 'first_last',
        durationSec: 5,
        cameraAngle: 'wide',
        startPrompt: 'Start',
        motionPrompt: 'Smooth pan.',
      },
    ],
  });
  assert.equal(missingEnd.success, false);

  // single_frame allows up to 15s, rejects > 15s or < 3s
  const single15 = CinemaSceneSchema.safeParse({
    sceneId: 'S01',
    locationSet: 'main',
    shots: [
      {
        shotId: 'S01_01',
        mode: 'single_frame',
        durationSec: 15,
        cameraAngle: 'wide',
        startPrompt: 'Start',
        motionPrompt: 'Static tripod shot.',
      },
    ],
  });
  assert.equal(single15.success, true);

  const single16 = CinemaSceneSchema.safeParse({
    sceneId: 'S01',
    locationSet: 'main',
    shots: [
      {
        shotId: 'S01_01',
        mode: 'single_frame',
        durationSec: 16,
        cameraAngle: 'wide',
        startPrompt: 'Start',
        motionPrompt: 'Static tripod shot.',
      },
    ],
  });
  assert.equal(single16.success, false);

  // Hard-mask validation: startMask requires startFromKeyframe + startPrompt; endMask requires first_last
  assert.equal(
    CinemaSceneSchema.safeParse({
      sceneId: 'S01',
      locationSet: 'main',
      shots: [
        {
          shotId: 'S01_01',
          mode: 'first_last',
          durationSec: 5,
          cameraAngle: 'wide',
          startFromKeyframe: 'S01_00_end',
          startMask: 'masks/lamp_start.png',
          startPrompt: 'Replace unlit bulb inside mask.',
          endMask: 'masks/lamp_end.png',
          endPrompt: 'Ignite amber bulb inside mask.',
          motionPrompt: 'Warm glow blooms steadily.',
        },
      ],
    }).success,
    true
  );
  assert.equal(
    CinemaSceneSchema.safeParse({
      sceneId: 'S01',
      locationSet: 'main',
      shots: [
        {
          shotId: 'S01_01',
          mode: 'single_frame',
          durationSec: 5,
          cameraAngle: 'wide',
          startPrompt: 'Start',
          startMask: 'masks/orphan.png',
          motionPrompt: 'Missing startFromKeyframe.',
        },
      ],
    }).success,
    false
  );
  assert.equal(
    CinemaSceneSchema.safeParse({
      sceneId: 'S01',
      locationSet: 'main',
      shots: [
        {
          shotId: 'S01_01',
          mode: 'single_frame',
          durationSec: 5,
          cameraAngle: 'wide',
          startPrompt: 'Start',
          endMask: 'masks/wrong_mode.png',
          motionPrompt: 'endMask on single_frame must fail.',
        },
      ],
    }).success,
    false
  );
});

test('resolveStylePrompt composes built-in StylePreset, custom stylePrompt, and NO_RASTER_TEXT guard', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-style-'));
  try {
    const builtIn = resolveStylePrompt(dir, 'tactile-craft');
    assert.ok(builtIn.includes('Tactile Craft'));
    assert.ok(builtIn.includes('Strictly no text'));

    const combined = resolveStylePrompt(
      dir,
      'editorial-press',
      'Warm 35mm film grain'
    );
    assert.ok(combined.includes('Editorial Press'));
    assert.ok(combined.includes('Warm 35mm film grain'));
    assert.ok(combined.includes('Strictly no text'));

    const promptOnly = resolveStylePrompt(dir, undefined, 'Noir charcoal');
    assert.ok(promptOnly.includes('Noir charcoal'));
    assert.ok(promptOnly.includes('Strictly no text'));

    const empty = resolveStylePrompt(dir);
    assert.ok(empty.includes('Strictly no text'));

    assert.throws(
      () => resolveStylePrompt(dir, 'non-existent-style-id'),
      /Unknown style/i
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cache helpers detect hits/misses, read interaction_id, and runPool respects concurrency', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-cache-'));
  try {
    const png = path.join(dir, 'shot.png');
    fs.writeFileSync(png, Buffer.from('png-bytes'));
    assert.equal(sha256File(png).length, 64);
    assert.equal(getCachePath(png), path.join(dir, 'shot.png.cache.json'));
    assert.equal(getMetaPath(png), path.join(dir, 'shot.meta.json'));

    const key = sha256Object({ a: 1, b: 'two' });
    const keyReordered = sha256Object({ b: 'two', a: 1 });
    assert.equal(key, keyReordered);

    assert.equal(isCacheHit(png, key), false);
    writeCacheEntry(png, key, { stage: 'test' });
    assert.equal(isCacheHit(png, key), true);
    assert.equal(isCacheHit(png, 'different-key'), false);

    fs.writeFileSync(
      path.join(dir, 'shot.meta.json'),
      JSON.stringify({ interaction_id: 'int_123' })
    );
    assert.equal(readInteractionId(png), 'int_123');

    let active = 0;
    let peak = 0;
    const out = await runPool([1, 2, 3, 4, 5], 2, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 15));
      active -= 1;
      return n * 10;
    });
    assert.deepEqual(out, [10, 20, 30, 40, 50]);
    assert.ok(peak <= 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
