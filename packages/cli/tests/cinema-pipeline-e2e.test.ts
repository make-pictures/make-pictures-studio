import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CastBibleSchema,
  CinemaProjectConfigSchema,
  CinemaSceneSchema,
  SetBibleSchema,
} from '../src/cinema/schemas';
import { runCinemaInitStage } from '../src/cinema/stages/init';
import { runCinemaCastStage } from '../src/cinema/stages/cast';
import { runCinemaSetStage } from '../src/cinema/stages/set';
import { runCinemaKeyframesStage } from '../src/cinema/stages/keyframes';
import { generateReviewHtml } from '../src/cinema/stages/review-html';

function createTempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-e2e-'));
}

test('cinema stages init -> cast -> set -> keyframes -> review.html work end-to-end in mock mode', async () => {
  const tmpDir = createTempWorkspace();
  try {
    // 1. init
    const initRes = await runCinemaInitStage({
      slug: 'demo-film',
      style: 'tactile-craft',
      aspectRatio: '16:9',
      lang: 'pl',
      cwd: tmpDir,
    });

    const prodDir = path.join(tmpDir, 'src', 'videos', 'demo-film');
    assert.equal(initRes.productionDir, prodDir);

    const cinemaPath = path.join(prodDir, 'cinema.json');
    const castPath = path.join(prodDir, 'cast.json');
    const setPath = path.join(prodDir, 'sets', 'main.json');
    const scenePath = path.join(prodDir, 'scenes', 's01.json');
    const audioPath = path.join(prodDir, 'audio.json');

    for (const file of [cinemaPath, castPath, setPath, scenePath, audioPath]) {
      assert.ok(fs.existsSync(file), `Expected ${file} to exist`);
    }

    const project = CinemaProjectConfigSchema.parse(
      JSON.parse(fs.readFileSync(cinemaPath, 'utf8'))
    );
    assert.equal(project.slug, 'demo-film');
    assert.equal(project.styleId, 'tactile-craft');
    assert.equal(project.aspectRatio, '16:9');
    assert.equal(project.lang, 'pl');

    const castBible = CastBibleSchema.parse(
      JSON.parse(fs.readFileSync(castPath, 'utf8'))
    );
    assert.ok(castBible.characters.length >= 1);

    const setBible = SetBibleSchema.parse(
      JSON.parse(fs.readFileSync(setPath, 'utf8'))
    );
    assert.equal(setBible.locationId, 'main');
    assert.ok(setBible.cameraAngles.wide);

    const scene = CinemaSceneSchema.parse(
      JSON.parse(fs.readFileSync(scenePath, 'utf8'))
    );
    assert.equal(scene.sceneId, 's01');
    assert.ok(scene.shots.length >= 1);

    const audioJson = JSON.parse(fs.readFileSync(audioPath, 'utf8')) as {
      lang?: string;
      voiceId?: string;
      scenes?: unknown[];
    };
    assert.equal(audioJson.lang, 'pl');
    assert.equal(audioJson.voiceId, 'C8ZVSJxcymeT86xT429O'); // Native Polish Luiza
    assert.ok(Array.isArray(audioJson.scenes) && audioJson.scenes.length >= 1);

    // 2. cast --dry-run (should plan without writing PNGs)
    const castDry = await runCinemaCastStage({
      slug: 'demo-film',
      cwd: tmpDir,
      dryRun: true,
    });
    assert.equal(castDry.dryRun, true);
    assert.ok(castDry.items.length >= 1);
    const outRoot = path.join(tmpDir, 'out', 'cinema', 'demo-film');
    const firstCharId = castBible.characters[0].id;
    assert.equal(
      fs.existsSync(path.join(outRoot, 'cast', `${firstCharId}.png`)),
      false
    );

    // 3. cast --mock
    const castMock = await runCinemaCastStage({
      slug: 'demo-film',
      cwd: tmpDir,
      mock: true,
    });
    assert.equal(castMock.dryRun, false);
    assert.ok(castMock.generated >= 1);
    assert.ok(fs.existsSync(path.join(outRoot, 'cast', `${firstCharId}.png`)));

    // Re-running cast --mock should hit SHA-256 cache
    const castCached = await runCinemaCastStage({
      slug: 'demo-film',
      cwd: tmpDir,
      mock: true,
    });
    assert.equal(castCached.generated, 0);
    assert.ok(castCached.cached >= 1);

    // 4. set --mock
    const setMock = await runCinemaSetStage({
      slug: 'demo-film',
      set: 'main',
      cwd: tmpDir,
      mock: true,
    });
    assert.ok(setMock.generated >= 2);
    assert.ok(
      fs.existsSync(path.join(outRoot, 'sets', 'main', 'master_wide.png'))
    );
    assert.ok(
      fs.existsSync(path.join(outRoot, 'sets', 'main', 'angle_wide.png'))
    );

    // 5. keyframes --mock
    const kfMock = await runCinemaKeyframesStage({
      slug: 'demo-film',
      scene: 's01',
      cwd: tmpDir,
      mock: true,
    });
    assert.ok(kfMock.generated >= 1);
    const firstShot = scene.shots[0];
    assert.ok(
      fs.existsSync(
        path.join(
          outRoot,
          'scenes',
          's01',
          'keyframes',
          `${firstShot.shotId}_start.png`
        )
      )
    );

    const firstLastShot = scene.shots.find((s) => s.mode === 'first_last');
    if (firstLastShot) {
      assert.ok(
        fs.existsSync(
          path.join(
            outRoot,
            'scenes',
            's01',
            'keyframes',
            `${firstLastShot.shotId}_end.png`
          )
        )
      );
    }

    const reviewPath = path.join(outRoot, 'scenes', 's01', 'review.html');
    assert.equal(kfMock.reviewHtmlPath, reviewPath);
    assert.ok(fs.existsSync(reviewPath));
    const html = fs.readFileSync(reviewPath, 'utf8');
    assert.ok(html.includes('demo-film') || html.includes('s01'));
    assert.ok(html.includes(`${firstShot.shotId}_start.png`));

    // Verify previous_interaction_id chaining across cast view, set angle, and first_last end keyframe
    const castBaseMeta = JSON.parse(
      fs.readFileSync(path.join(outRoot, 'cast', `${firstCharId}.meta.json`), 'utf8')
    ) as { interaction_id: string };
    const castViewMeta = JSON.parse(
      fs.readFileSync(
        path.join(outRoot, 'cast', `${firstCharId}_closeup.meta.json`),
        'utf8'
      )
    ) as { previous_interaction_id?: string };
    assert.equal(castViewMeta.previous_interaction_id, castBaseMeta.interaction_id);

    const setMasterMeta = JSON.parse(
      fs.readFileSync(
        path.join(outRoot, 'sets', 'main', 'master_wide.meta.json'),
        'utf8'
      )
    ) as { interaction_id: string };
    const setAngleMeta = JSON.parse(
      fs.readFileSync(
        path.join(outRoot, 'sets', 'main', 'angle_wide.meta.json'),
        'utf8'
      )
    ) as { previous_interaction_id?: string };
    assert.equal(setAngleMeta.previous_interaction_id, setMasterMeta.interaction_id);

    if (firstLastShot) {
      const startMeta = JSON.parse(
        fs.readFileSync(
          path.join(
            outRoot,
            'scenes',
            's01',
            'keyframes',
            `${firstLastShot.shotId}_start.meta.json`
          ),
          'utf8'
        )
      ) as { interaction_id: string };
      const endMeta = JSON.parse(
        fs.readFileSync(
          path.join(
            outRoot,
            'scenes',
            's01',
            'keyframes',
            `${firstLastShot.shotId}_end.meta.json`
          ),
          'utf8'
        )
      ) as { previous_interaction_id?: string };
      assert.equal(endMeta.previous_interaction_id, startMeta.interaction_id);
    }

    // Verify keyframes cache hit on re-run
    const kfCached = await runCinemaKeyframesStage({
      slug: 'demo-film',
      scene: 's01',
      cwd: tmpDir,
      mock: true,
    });
    assert.equal(kfCached.generated, 0);
    assert.ok(kfCached.cached >= 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('generateReviewHtml escapes HTML safely and renders stabilization metrics & A2 audio cues', () => {
  const tmpDir = createTempWorkspace();
  try {
    const sceneOutDir = path.join(tmpDir, 'out', 'cinema', 'xss', 'scenes', 's01');
    fs.mkdirSync(path.join(sceneOutDir, 'shots'), { recursive: true });
    fs.mkdirSync(path.join(sceneOutDir, 'keyframes'), { recursive: true });

    // Write a mock stab.json
    fs.writeFileSync(
      path.join(sceneOutDir, 'shots', 'S01_01_stab.stab.json'),
      JSON.stringify({
        backend: 'opencv_v3',
        camera_mode: 'tripod',
        residual_corner_jitter_max_px: 0.42,
        mad_reduction_pct: 61.5,
      }),
      'utf8'
    );

    const scene = CinemaSceneSchema.parse({
      sceneId: 's01',
      title: 'Scene <script>alert("xss")</script>',
      locationSet: 'sets/main.json',
      shots: [
        {
          shotId: 'S01_01',
          title: '<b>Bold</b> Shot',
          mode: 'single_frame',
          durationSec: 5,
          cameraAngle: 'wide',
          locationState: { lamp: 'on <img src=x onerror=alert(1)>' },
          startPrompt: 'Warm craft desk <script>bad()</script>',
          motionPrompt: 'Gentle breathing camera movement & subtle dust.',
          audioA2: {
            voiceovers: [{ clipId: 'vo_01', offsetSec: 0.5, gain: 1.0 }],
            sfx: [{ path: 'sfx/click.mp3', offsetSec: 1.2, gain: 0.4 }],
          },
        },
      ],
    });

    const html = generateReviewHtml({ scene, sceneOutDir });
    assert.equal(html.includes('<script>alert'), false);
    assert.equal(html.includes('<script>bad()'), false);
    assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
    assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.ok(html.includes('opencv_v3'));
    assert.ok(html.includes('tripod'));
    assert.ok(html.includes('0.42'));
    assert.ok(html.includes('61.5'));
    assert.ok(html.includes('vo_01'));
    assert.ok(html.includes('sfx/click.mp3'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('keyframes stage enforces <= 14 refs cap and supports --only filtering', async () => {
  const tmpDir = createTempWorkspace();
  try {
    await runCinemaInitStage({
      slug: 'cap-test',
      style: 'tactile-craft',
      aspectRatio: '16:9',
      lang: 'en',
      cwd: tmpDir,
    });

    // --only filters to single shot
    const onlyRes = await runCinemaKeyframesStage({
      slug: 'cap-test',
      scene: 's01',
      cwd: tmpDir,
      only: 's01_01',
      dryRun: true,
    });
    assert.equal(onlyRes.items.length, 1);
    assert.equal(onlyRes.items[0].id, 's01_01_start');

    // Exceeding 14 total refs (castIds + angle + master_wide + extraRefs) throws
    const scenePath = path.join(
      tmpDir,
      'src',
      'videos',
      'cap-test',
      'scenes',
      's01.json'
    );
    const sceneJson = JSON.parse(fs.readFileSync(scenePath, 'utf8')) as {
      shots: Array<{ extraRefs?: string[] }>;
    };
    sceneJson.shots[0].extraRefs = Array.from(
      { length: 13 },
      (_, i) => `ref_${i}.png`
    );
    fs.writeFileSync(scenePath, JSON.stringify(sceneJson, null, 2), 'utf8');

    await assert.rejects(
      () =>
        runCinemaKeyframesStage({
          slug: 'cap-test',
          scene: 's01',
          cwd: tmpDir,
          only: 's01_01',
          dryRun: true,
        }),
      /exceeds max 14 reference images/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
