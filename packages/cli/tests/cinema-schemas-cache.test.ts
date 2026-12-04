import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AspectRatioSchema,
  CinemaProjectConfigSchema,
  CinemaSceneSchema,
  SetBibleSchema,
  CastBibleSchema,
  AudioCueRefSchema,
  StabilizeConfigSchema,
  DEPRECATED_OMNI_TAG_RE,
  MAX_NB21_REFS,
  MAX_OMNI_IMAGES,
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
    characters: [
      { id: 'hero', name: 'Hero', prompt: 'Young traveler in blue coat.' },
    ],
  });
  assert.equal(cast.characters.length, 1);
});

test('CinemaShotSchema & CinemaProjectConfigSchema enforce limits and defaults', () => {
  assert.equal(MAX_NB21_REFS, 14);
  assert.equal(MAX_OMNI_IMAGES, 6);
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<FIRST_FRAME>'));
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<LAST_FRAME>'));
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<IMAGE_REF_1>'));
  assert.ok(DEPRECATED_OMNI_TAG_RE.test('<VIDEO_REF_0>'));

  assert.equal(AspectRatioSchema.parse('16:9'), '16:9');
  assert.equal(AspectRatioSchema.parse('9:16'), '9:16');
  assert.equal(AspectRatioSchema.safeParse('4:3').success, false);

  const cfg = CinemaProjectConfigSchema.parse({
    slug: 'demo-film',
    title: 'Demo Film',
  });
  assert.equal(cfg.aspectRatio, '16:9');
  assert.equal(cfg.lang, 'en');
  assert.equal(cfg.keyframeModel, 'gemini-nano-banana-2.1');
  assert.equal(cfg.videoModel, 'gemini-omni-1.2-flash');
  assert.equal(cfg.keyframeSize, '2K');
  assert.equal(cfg.videoResolution, '1080p');

  const stab = StabilizeConfigSchema.parse({});
  assert.equal(stab.enabled, true);
  assert.equal(stab.mode, 'auto');
  assert.equal(stab.deboil, 'mild');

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
