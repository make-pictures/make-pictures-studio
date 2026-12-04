import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
import {
  resolveAudioCuePath,
  runCinemaAudioStage,
} from '../src/cinema/stages/audio';
import { runCinemaRenderStage } from '../src/cinema/stages/render';
import { runCinemaExportRemotionStage } from '../src/cinema/stages/export-remotion';
import { runCinemaCommand } from '../src/cinema';
import { runAudioCommand } from '../src/commands/audio';
import { runCli } from '../src/index';
import { generateReviewHtml } from '../src/cinema/stages/review-html';
import {
  computeCinemaTotalFrames,
  type CinemaManifest,
} from '@make-pictures/remotion/kits/cinema';

function createTempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-e2e-'));
}

function generateMockAudioFile(
  outPath: string,
  durationSec = 1.5,
  freq = 440
): void {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${freq}:sample_rate=44100:duration=${durationSec}`,
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      outPath,
    ],
    { stdio: 'pipe' }
  );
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

    // 6. Generate mock audio clips matching s01.json cues, then run render --mock
    const audioDir = path.join(tmpDir, 'public', 'audio', 'demo-film');
    generateMockAudioFile(path.join(audioDir, 's01_01.mp3'), 2.0, 440);
    generateMockAudioFile(path.join(audioDir, 's01_02.mp3'), 2.0, 520);
    generateMockAudioFile(path.join(audioDir, 'lamp_click.mp3'), 0.6, 880);

    const renderMock = await runCinemaRenderStage({
      slug: 'demo-film',
      scene: 's01',
      cwd: tmpDir,
      mock: true,
      stabilizeModeOverride: 'ffmpeg',
    });
    assert.equal(renderMock.stage, 'render');
    assert.equal(renderMock.generated, scene.shots.length * 2);
    assert.equal(renderMock.cached, 0);

    const sceneOutDir = path.join(outRoot, 'scenes', 's01');
    for (const shot of scene.shots) {
      assert.ok(
        fs.existsSync(path.join(sceneOutDir, 'shots', `${shot.shotId}_raw.mp4`)),
        `Expected ${shot.shotId}_raw.mp4`
      );
      assert.ok(
        fs.existsSync(path.join(sceneOutDir, 'shots', `${shot.shotId}_stab.mp4`)),
        `Expected ${shot.shotId}_stab.mp4`
      );
      assert.ok(
        fs.existsSync(
          path.join(sceneOutDir, 'shots', `${shot.shotId}_stab.stab.json`)
        ),
        `Expected ${shot.shotId}_stab.stab.json`
      );
      assert.ok(
        fs.existsSync(
          path.join(sceneOutDir, 'shots', `${shot.shotId}_final.mp4`)
        ),
        `Expected ${shot.shotId}_final.mp4`
      );
    }

    const masterPath = path.join(sceneOutDir, 's01-master.mp4');
    assert.ok(fs.existsSync(masterPath), 'Expected s01-master.mp4');
    assert.ok(fs.statSync(masterPath).size > 0, 'Expected non-empty master MP4');

    const updatedHtml = fs.readFileSync(reviewPath, 'utf8');
    assert.ok(updatedHtml.includes('s01-master.mp4'));
    assert.ok(updatedHtml.includes(`${firstShot.shotId}_final.mp4`));

    // 7. Re-running render --mock should hit cache for every shot
    const renderCached = await runCinemaRenderStage({
      slug: 'demo-film',
      scene: 's01',
      cwd: tmpDir,
      mock: true,
      stabilizeModeOverride: 'ffmpeg',
    });
    assert.equal(renderCached.generated, 0);
    assert.equal(renderCached.cached, scene.shots.length * 2);
    assert.ok(renderCached.items.every((item) => item.action === 'cached'));

    // 8. Standalone audio stage re-mixes & re-concats master
    const audioRes = await runCinemaAudioStage({
      slug: 'demo-film',
      scene: 's01',
      cwd: tmpDir,
      mock: true,
    });
    assert.equal(audioRes.stage, 'audio');
    assert.equal(audioRes.generated, scene.shots.length);
    assert.equal(audioRes.reviewHtmlPath, reviewPath);
    assert.ok(fs.existsSync(masterPath));

    // 9. export-remotion copies assets to public/cinema/<slug>/<sceneId>/ and writes generated/cinema-manifest.ts
    const exportRes = await runCinemaExportRemotionStage({
      slug: 'demo-film',
      scene: 's01',
      cwd: tmpDir,
    });
    const expectedPublicDir = path.join(tmpDir, 'public', 'cinema', 'demo-film', 's01');
    const expectedManifestPath = path.join(prodDir, 'generated', 'cinema-manifest.ts');
    assert.equal(exportRes.publicSceneDir, expectedPublicDir);
    assert.equal(exportRes.manifestPath, expectedManifestPath);
    assert.ok(exportRes.totalFrames > 0);
    assert.ok(fs.existsSync(path.join(expectedPublicDir, `${firstShot.shotId}.mp4`)));
    assert.ok(fs.existsSync(path.join(expectedPublicDir, `${firstShot.shotId}_start.png`)));
    assert.ok(fs.existsSync(expectedManifestPath));
    const manifestSrc = fs.readFileSync(expectedManifestPath, 'utf8');
    assert.ok(manifestSrc.includes("from '@make-pictures/remotion/kits/cinema'"));
    assert.ok(manifestSrc.includes('CinemaManifest'));
    assert.ok(manifestSrc.includes(`cinema/demo-film/s01/${firstShot.shotId}.mp4`));

    // Verify generated cinema-manifest.ts exports typed manifest matching computeCinemaTotalFrames
    assert.ok(manifestSrc.includes('export const CINEMA_MANIFEST: CinemaManifest ='));
    assert.ok(manifestSrc.includes('export const CINEMA_TOTAL_FRAMES: number ='));
    const jsonMatch = manifestSrc.match(
      /export const CINEMA_MANIFEST: CinemaManifest = (\{[\s\S]*?\});\n/
    );
    assert.ok(jsonMatch, 'Expected CINEMA_MANIFEST JSON object in cinema-manifest.ts');
    const parsedManifest = JSON.parse(jsonMatch[1]) as CinemaManifest;
    assert.equal(parsedManifest.slug, 'demo-film');
    assert.equal(parsedManifest.sceneId, 's01');
    assert.equal(parsedManifest.width, 1920);
    assert.equal(parsedManifest.height, 1080);
    assert.equal(computeCinemaTotalFrames(parsedManifest), exportRes.totalFrames);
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

test('resolveAudioCuePath resolves clipId and relative path cues', () => {
  const studioDir = '/workspace/studio';
  const publicDir = '/workspace/studio/public';
  const slug = 'demo-film';

  assert.equal(
    resolveAudioCuePath(
      { clipId: 'intro', offsetSec: 0, gain: 1.0 },
      studioDir,
      publicDir,
      slug
    ),
    path.resolve(publicDir, 'audio', slug, 'intro.mp3')
  );

  assert.equal(
    resolveAudioCuePath(
      { clipId: 'intro.mp3', offsetSec: 0, gain: 1.0 },
      studioDir,
      publicDir,
      slug
    ),
    path.resolve(publicDir, 'audio', slug, 'intro.mp3')
  );

  assert.equal(
    resolveAudioCuePath(
      { path: 'sfx/whoosh.wav', offsetSec: 0.5, gain: 0.8 },
      studioDir,
      publicDir,
      slug
    ),
    path.resolve(studioDir, 'sfx/whoosh.wav')
  );
});

test('audio stage handles video without audio stream (pure silence loudnorm fallback) and video fades + music + foley', async () => {
  const tmpDir = createTempWorkspace();
  try {
    await runCinemaInitStage({
      slug: 'audio-edge',
      style: 'tactile-craft',
      aspectRatio: '16:9',
      lang: 'en',
      cwd: tmpDir,
    });

    const prodDir = path.join(tmpDir, 'src', 'videos', 'audio-edge');
    const sceneOutDir = path.join(
      tmpDir,
      'out',
      'cinema',
      'audio-edge',
      'scenes',
      's01'
    );
    const shotsDir = path.join(sceneOutDir, 'shots');
    fs.mkdirSync(shotsDir, { recursive: true });

    // Create a silent video with NO audio stream for s01_01
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=#141b28:s=320x180:r=24:d=3',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-an',
        path.join(shotsDir, 's01_01_stab.mp4'),
      ],
      { stdio: 'pipe' }
    );

    // Create a video WITH audio stream for s01_02
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=#1c273b:s=320x180:r=24:d=3',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=330:sample_rate=44100:duration=3',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-shortest',
        path.join(shotsDir, 's01_02_stab.mp4'),
      ],
      { stdio: 'pipe' }
    );

    const musicPath = path.join(
      tmpDir,
      'public',
      'audio',
      'audio-edge',
      'score.mp3'
    );
    generateMockAudioFile(musicPath, 10.0, 220);

    // Update s01.json:
    // - s01_01: no audio cues, useSceneMusic: false (triggers anullsrc + silence loudnorm fallback)
    // - s01_02: scene music + keepOmniFoley + videoFadeInSec + videoFadeOutSec
    const scenePath = path.join(prodDir, 'scenes', 's01.json');
    const sceneJson = JSON.parse(fs.readFileSync(scenePath, 'utf8')) as {
      music?: unknown;
      shots: Array<Record<string, unknown>>;
    };
    sceneJson.music = {
      clipId: 'score',
      baseVolume: 0.2,
      duckedVolume: 0.08,
      fadeInSec: 0.2,
      fadeOutSec: 0.3,
    };
    sceneJson.shots[0].durationSec = 3;
    sceneJson.shots[0].audioA2 = {
      voiceovers: [],
      sfx: [],
      useSceneMusic: false,
    };
    sceneJson.shots[1].durationSec = 3;
    sceneJson.shots[1].videoFadeInSec = 0.25;
    sceneJson.shots[1].videoFadeOutSec = 0.25;
    sceneJson.shots[1].audioA2 = {
      voiceovers: [],
      sfx: [],
      useSceneMusic: true,
      musicFadeOutSec: 0.3,
      keepOmniFoley: { startSec: 0.2, endSec: 2.0, gain: 0.6 },
    };
    fs.writeFileSync(scenePath, JSON.stringify(sceneJson, null, 2), 'utf8');

    const audioRes = await runCinemaAudioStage({
      slug: 'audio-edge',
      scene: 's01',
      cwd: tmpDir,
      mock: true,
    });
    assert.equal(audioRes.generated, 2);
    assert.ok(fs.existsSync(path.join(shotsDir, 's01_01_final.mp4')));
    assert.ok(fs.existsSync(path.join(shotsDir, 's01_02_final.mp4')));
    assert.ok(fs.existsSync(path.join(sceneOutDir, 's01-master.mp4')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runCinemaCommand and runCli dispatch cinema subcommands and boolean flags', async () => {
  const tmpDir = createTempWorkspace();
  try {
    // Missing subcommand / --help prints usage without throwing
    await runCinemaCommand(undefined, [], {});
    await runCinemaCommand(undefined, [], { help: true });
    await runCli(['cinema', '--help']);

    // Unknown subcommand rejects clearly
    await assert.rejects(
      () => runCinemaCommand('bogus', ['demo'], { cwd: tmpDir }),
      /Unknown cinema subcommand/
    );

    // runCli routes boolean flags --dry-run, --skip-audio, --use-stab without swallowing positional slug
    await runCli([
      'cinema',
      'init',
      'cli-film',
      '--cwd',
      tmpDir,
      '--style=tactile-craft',
      '--aspect=9:16',
      '--lang=en',
    ]);

    const prodDir = path.join(tmpDir, 'src', 'videos', 'cli-film');
    assert.ok(fs.existsSync(path.join(prodDir, 'cinema.json')));

    await runCinemaCommand('cast', ['cli-film'], {
      cwd: tmpDir,
      mock: true,
    });
    await runCinemaCommand('set', ['cli-film', 'main'], {
      cwd: tmpDir,
      mock: true,
    });
    await runCinemaCommand('keyframes', ['cli-film'], {
      cwd: tmpDir,
      scene: 's01',
      mock: true,
    });

    // Dry-run via runCli preserves positional slug when --dry-run and --skip-audio precede or follow
    await runCli([
      'cinema',
      'render',
      '--dry-run',
      '--skip-audio',
      'cli-film',
      '--cwd',
      tmpDir,
    ]);

    await runCli([
      'cinema',
      'render',
      'cli-film',
      '--cwd',
      tmpDir,
      '--mock',
      '--skip-audio',
      '--stabilize=ffmpeg',
    ]);

    await runCli([
      'cinema',
      'export-remotion',
      '--use-stab',
      'cli-film',
      '--cwd',
      tmpDir,
    ]);

    const publicVideo = path.join(
      tmpDir,
      'public',
      'cinema',
      'cli-film',
      's01',
      's01_01.mp4'
    );
    const manifestPath = path.join(prodDir, 'generated', 'cinema-manifest.ts');
    assert.ok(fs.existsSync(publicVideo));
    assert.ok(fs.existsSync(manifestPath));
    const manifestSrc = fs.readFileSync(manifestPath, 'utf8');
    assert.ok(manifestSrc.includes('"width": 1080'));
    assert.ok(manifestSrc.includes('"height": 1920'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveAudioCuePath resolves flat, audio-manifest.ts, and subdirectory fallbacks in order', () => {
  const tmpDir = createTempWorkspace();
  try {
    const studioDir = tmpDir;
    const publicDir = path.join(tmpDir, 'public');
    const prodDir = path.join(tmpDir, 'src', 'videos', 'res-test');
    const slug = 'res-test';

    // Missing file with kind returns expected subdir path
    assert.equal(
      resolveAudioCuePath(
        { clipId: 'missing_vo', offsetSec: 0, gain: 1.0 },
        studioDir,
        publicDir,
        slug,
        prodDir,
        'voiceover'
      ),
      path.join(publicDir, 'audio', slug, 'voiceovers', 'missing_vo.mp3')
    );

    // Subdirectory fallback without manifest
    const sfxSub = path.join(publicDir, 'audio', slug, 'sfx', 'click.mp3');
    fs.mkdirSync(path.dirname(sfxSub), { recursive: true });
    fs.writeFileSync(sfxSub, 'stub', 'utf8');
    assert.equal(
      resolveAudioCuePath(
        { clipId: 'click', offsetSec: 0, gain: 1.0 },
        studioDir,
        publicDir,
        slug,
        prodDir,
        'sfx'
      ),
      sfxSub
    );

    // Manifest lookup resolves custom audioFile paths for voiceover, sfx, and music
    const customMusic = path.join(publicDir, 'custom', 'theme.mp3');
    fs.mkdirSync(path.dirname(customMusic), { recursive: true });
    fs.writeFileSync(customMusic, 'stub', 'utf8');

    const manifestPath = path.join(prodDir, 'generated', 'audio-manifest.ts');
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(
      manifestPath,
      `export const VOICEOVER_MANIFEST = {};\n` +
        `export const MUSIC_MANIFEST = ${JSON.stringify({
          id: 'main_score',
          audioFile: 'custom/theme.mp3',
        })};\n` +
        `export const SFX_MANIFEST = {};\n`,
      'utf8'
    );

    assert.equal(
      resolveAudioCuePath(
        { clipId: 'main_score', baseVolume: 0.2, duckedVolume: 0.08, fadeInSec: 0, fadeOutSec: 0 },
        studioDir,
        publicDir,
        slug,
        prodDir,
        'music'
      ),
      customMusic
    );

    // Flat path takes precedence when present
    const flatMusic = path.join(publicDir, 'audio', slug, 'main_score.mp3');
    fs.mkdirSync(path.dirname(flatMusic), { recursive: true });
    fs.writeFileSync(flatMusic, 'stub', 'utf8');
    assert.equal(
      resolveAudioCuePath(
        { clipId: 'main_score', baseVolume: 0.2, duckedVolume: 0.08, fadeInSec: 0, fadeOutSec: 0 },
        studioDir,
        publicDir,
        slug,
        prodDir,
        'music'
      ),
      flatMusic
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cinema init -> make-pictures audio --mock -> keyframes -> render produces s01-master.mp4 using real audio outputs', async () => {
  const tmpDir = createTempWorkspace();
  try {
    const slug = 'real-audio-film';
    await runCinemaInitStage({
      slug,
      style: 'tactile-craft',
      aspectRatio: '16:9',
      lang: 'en',
      cwd: tmpDir,
    });

    // Wire scene.music to the score id scaffolded in audio.json ('main_score') with fadeOutSec
    const prodDir = path.join(tmpDir, 'src', 'videos', slug);
    const scenePath = path.join(prodDir, 'scenes', 's01.json');
    const sceneJson = JSON.parse(fs.readFileSync(scenePath, 'utf8')) as {
      music?: unknown;
    };
    sceneJson.music = {
      clipId: 'main_score',
      baseVolume: 0.22,
      duckedVolume: 0.08,
      fadeInSec: 0.3,
      fadeOutSec: 0.4,
    };
    fs.writeFileSync(scenePath, JSON.stringify(sceneJson, null, 2), 'utf8');

    // Run real make-pictures audio command in --mock mode
    await runAudioCommand({
      productionSlug: slug,
      cwd: tmpDir,
      mock: true,
    });

    assert.ok(
      fs.existsSync(path.join(prodDir, 'generated', 'audio-manifest.ts')),
      'Expected generated/audio-manifest.ts from runAudioCommand'
    );
    assert.ok(
      fs.existsSync(
        path.join(tmpDir, 'public', 'audio', slug, 'voiceovers', 's01_01.mp3')
      )
    );
    assert.ok(
      fs.existsSync(
        path.join(tmpDir, 'public', 'audio', slug, 'sfx', 'lamp_click.mp3')
      )
    );
    assert.ok(
      fs.existsSync(
        path.join(tmpDir, 'public', 'audio', slug, 'music', 'main_score.mp3')
      )
    );

    // Run keyframes --mock and render --mock (which automatically runs cinema audio)
    await runCinemaKeyframesStage({
      slug,
      scene: 's01',
      cwd: tmpDir,
      mock: true,
    });

    const renderRes = await runCinemaRenderStage({
      slug,
      scene: 's01',
      cwd: tmpDir,
      mock: true,
      stabilizeModeOverride: 'ffmpeg',
    });
    assert.equal(renderRes.stage, 'render');

    const masterPath = path.join(
      tmpDir,
      'out',
      'cinema',
      slug,
      'scenes',
      's01',
      's01-master.mp4'
    );
    assert.ok(fs.existsSync(masterPath), 'Expected s01-master.mp4 to be produced');
    assert.ok(fs.statSync(masterPath).size > 0, 'Expected non-empty s01-master.mp4');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
