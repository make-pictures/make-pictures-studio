import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import {
  GEMINI_API_REVISION,
  blendOriginalBackgroundOutsideForeground,
  decomposeImageLayersNB3,
  generateDensePerceptionMapNB3,
  generateImageNB3,
  generateLayeredSvgNB3,
  generateMockPng,
  isChainableInteractionId,
  type FetchLike,
} from '../src/cinema/gemini-client';
import { runAssetsDecomposeCommand, runAssetsMapsCommand } from '../src/commands/assets';
import { runGenerateImageCommand } from '../src/commands/generate-image';
import { runCinemaInitStage } from '../src/cinema/stages/init';
import { runCinemaCastStage } from '../src/cinema/stages/cast';
import { runCinemaSetStage } from '../src/cinema/stages/set';
import { runCinemaKeyframesStage } from '../src/cinema/stages/keyframes';
import { runCinemaRenderStage } from '../src/cinema/stages/render';
import { runCli } from '../src/index';
import { computeParallaxLayerTransform } from '@make-pictures/remotion/kits/editorial-collage';
import { syncDeformableSheetMaterials } from '@make-pictures/remotion/kits/tactile-3d';

test('blendOriginalBackgroundOutsideForeground preserves original background pixels outside dilated foreground mask', () => {
  const W = 20;
  const H = 20;
  const orig = new Uint8ClampedArray(W * H * 4);
  const layer0 = new Uint8ClampedArray(W * H * 4);
  const fg = new Uint8ClampedArray(W * H * 4);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      // Original background = (10, 20, 30, 255)
      orig[idx] = 10;
      orig[idx + 1] = 20;
      orig[idx + 2] = 30;
      orig[idx + 3] = 255;
      // Inpainted Layer 0 drifted to (200, 180, 160, 255)
      layer0[idx] = 200;
      layer0[idx + 1] = 180;
      layer0[idx + 2] = 160;
      layer0[idx + 3] = 255;
      // Foreground object occupies center box [8..11, 8..11]
      if (x >= 8 && x <= 11 && y >= 8 && y <= 11) {
        fg[idx] = 255;
        fg[idx + 1] = 0;
        fg[idx + 2] = 0;
        fg[idx + 3] = 255;
      }
    }
  }

  const blended = blendOriginalBackgroundOutsideForeground(orig, layer0, [fg], W, H, 2);
  // Corner (0,0) far outside foreground mask keeps original (10, 20, 30)
  assert.equal(blended[0], 10);
  assert.equal(blended[1], 20);
  assert.equal(blended[2], 30);
  assert.equal(blended[3], 255);
  // Center (9,9) inside foreground mask keeps inpainted Layer 0 (200, 180, 160)
  const centerIdx = (9 * W + 9) * 4;
  assert.equal(blended[centerIdx], 200);
  assert.equal(blended[centerIdx + 1], 180);
  assert.equal(blended[centerIdx + 2], 160);
});

test('decomposeImageLayersNB3 and CLI `assets decompose` enforce background=auto, write 3+ layers, layers.json, and QA contact sheet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-nb3-decompose-'));
  try {
    const srcPng = path.join(dir, 'scene.png');
    generateMockPng(srcPng, 'SCENE', '16:9');
    const bgFixture = path.join(dir, 'bg-fixture.png');
    const fgFixture = path.join(dir, 'fg-fixture.png');
    generateMockPng(bgFixture, 'BG', '16:9');
    generateMockPng(fgFixture, 'FG', '16:9', { transparent: true });
    const bgB64 = fs.readFileSync(bgFixture).toString('base64');
    const fgB64 = fs.readFileSync(fgFixture).toString('base64');

    let capturedBody: Record<string, unknown> = {};
    let capturedRevision: string | null = null;
    const mockFetch: FetchLike = async (_url, init) => {
      capturedRevision = new Headers(init?.headers).get('api-revision');
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: 'inter_nb3_decompose_01',
          status: 'completed',
          outputs: [
            { type: 'image', mime_type: 'image/png', data: bgB64 },
            { type: 'image', mime_type: 'image/png', data: fgB64 },
            { type: 'image', mime_type: 'image/png', data: fgB64 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const outDirApi = path.join(dir, 'layers-api');
    const apiRes = await decomposeImageLayersNB3({
      apiKey: 'AIzaSyFakeDecomposeKey1234567890123',
      inputPath: srcPng,
      outDir: outDirApi,
      layerCount: 3,
      fetchImpl: mockFetch,
    });
    assert.equal(capturedRevision, GEMINI_API_REVISION);
    assert.deepEqual(capturedBody.response_format, {
      type: 'image',
      background: 'auto',
      mime_type: 'image/png',
      image_size: '2K',
    });
    assert.equal(apiRes.layers.length, 3);
    assert.equal(apiRes.layers[0]?.file, 'layer_0_bg.png');
    assert.equal(apiRes.layers[0]?.role, 'background');
    assert.equal(apiRes.layers[0]?.depth, 0);
    assert.equal(apiRes.layers[2]?.role, 'foreground');
    assert.equal(apiRes.layers[2]?.depth, 1);
    assert.equal(apiRes.preservedOriginalBg, true);
    assert.ok(fs.existsSync(apiRes.manifestPath));

    // CLI `assets decompose --mock`
    await runCli([
      'assets',
      'decompose',
      srcPng,
      '--out-dir=layers-cli',
      '--layers=4',
      '--mock',
      `--cwd=${dir}`,
    ]);
    const cliDir = path.join(dir, 'layers-cli');
    assert.ok(fs.existsSync(path.join(cliDir, 'layer_0_bg.png')));
    assert.ok(fs.existsSync(path.join(cliDir, 'layer_1.png')));
    assert.ok(fs.existsSync(path.join(cliDir, 'layers.json')));
    assert.ok(fs.existsSync(path.join(cliDir, '_qa-layers-contact-sheet.png')));

    // Invalid --layers rejects cleanly
    await assert.rejects(
      () =>
        runAssetsDecomposeCommand({
          cwd: dir,
          inputPath: srcPng,
          outDir: 'bad-layers',
          layers: 2,
          mock: true,
        }),
      /3 to 6/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateLayeredSvgNB3 and `image --svg` use task=svg_layering, extract <svg>, and save optional PNG preview', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-nb3-svg-'));
  try {
    const samplePng = path.join(dir, 'preview-fixture.png');
    generateMockPng(samplePng, 'PREV', '16:9');
    const previewB64 = fs.readFileSync(samplePng).toString('base64');
    const rawSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><g id="bg"><rect width="1280" height="720" fill="#fff"/></g><g id="fg"><circle cx="640" cy="360" r="120" fill="#C83E2B"/></g></svg>';

    let capturedBody: Record<string, unknown> = {};
    const mockFetch: FetchLike = async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: 'inter_nb3_svg_01',
          status: 'completed',
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'image',
                  mime_type: 'image/png',
                  data: previewB64,
                },
                {
                  type: 'image',
                  mime_type: 'image/svg+xml',
                  data: Buffer.from(rawSvg, 'utf8').toString('base64'),
                },
              ],
            },
          ],
        }),
        { status: 200 }
      );
    };

    const svgOut = path.join(dir, 'poster.svg');
    const prevOut = path.join(dir, 'poster.preview.png');
    const svgRes = await generateLayeredSvgNB3({
      apiKey: 'AIzaSyFakeSvgKey123456789012345678',
      prompt: 'Minimalist mid-century modern architecture icon',
      outPath: svgOut,
      previewOutPath: prevOut,
      aspectRatio: '3:4',
      imageSize: '2K',
      fetchImpl: mockFetch,
    });
    assert.deepEqual(capturedBody.response_modalities, ['text', 'image']);
    assert.deepEqual(capturedBody.generation_config, {
      image_config: { task: 'svg_layering' },
      thinking_level: 'medium',
    });
    assert.equal(svgRes.groupCount, 2);
    assert.ok(fs.readFileSync(svgOut, 'utf8').includes('<g id="fg">'));
    assert.ok(fs.existsSync(prevOut));

    // CLI `image --svg --mock` & `runGenerateImageCommand` auto-detecting `.svg`
    await runCli([
      'image',
      'Clean vector diagram of a brass compass',
      '--style=sketch-notebook',
      '--svg',
      '--mock',
      '--out=out/diagram.svg',
      '--preview-out=out/diagram.preview.png',
      `--cwd=${dir}`,
    ]);
    const cliSvg = fs.readFileSync(path.join(dir, 'out', 'diagram.svg'), 'utf8');
    assert.match(cliSvg, /<svg\b/);
    assert.match(cliSvg, /<g id="layer-fg">/);
    assert.ok(fs.existsSync(path.join(dir, 'out', 'diagram.preview.png')));

    const autoSvg = await runGenerateImageCommand({
      cwd: dir,
      prompt: 'Simple geometric prism',
      outPath: 'out/auto.svg',
      mock: true,
    });
    assert.equal(autoSvg.svg, true);
    assert.equal(autoSvg.generated, true);

    // Rejects --svg + --refs cleanly instead of silently ignoring refs
    await assert.rejects(
      () =>
        runGenerateImageCommand({
          cwd: dir,
          prompt: 'Vector icon with ref',
          svg: true,
          refs: [samplePng],
          outPath: 'out/bad.svg',
          mock: true,
        }),
      /does not support --refs/i
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateDensePerceptionMapNB3 and CLI `assets maps` produce lossless depth, normals, and instances maps + maps.json', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-nb3-maps-'));
  try {
    const srcPng = path.join(dir, 'plate.png');
    generateMockPng(srcPng, 'PLATE', '16:9');
    const pngB64 = fs.readFileSync(srcPng).toString('base64');

    let capturedBody: Record<string, unknown> = {};
    const apiRes = await generateDensePerceptionMapNB3({
      apiKey: 'AIzaSyFakeMapsKey12345678901234567',
      inputPath: srcPng,
      outPath: path.join(dir, 'plate_normals.png'),
      mapType: 'normals',
      fetchImpl: async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: 'inter_nb3_normals_01',
            status: 'completed',
            outputs: [{ type: 'image', mime_type: 'image/png', data: pngB64 }],
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(apiRes.interactionId, 'inter_nb3_normals_01');
    // Dense perception maps MUST omit aspect_ratio so pixel alignment stays 1:1 with input
    assert.deepEqual(capturedBody.response_format, {
      type: 'image',
      image_size: '2K',
      background: 'opaque',
      mime_type: 'image/png',
    });

    // CLI `assets maps --types=depth,normals,instances --mock`
    await runCli([
      'assets',
      'maps',
      srcPng,
      '--out-dir=maps-out',
      '--types=depth,normals,instances',
      '--mock',
      `--cwd=${dir}`,
    ]);
    const mapsDir = path.join(dir, 'maps-out');
    assert.ok(fs.existsSync(path.join(mapsDir, 'plate_depth.png')));
    assert.ok(fs.existsSync(path.join(mapsDir, 'plate_normals.png')));
    assert.ok(fs.existsSync(path.join(mapsDir, 'plate_instances.png')));
    const manifest = JSON.parse(
      fs.readFileSync(path.join(mapsDir, 'maps.json'), 'utf8')
    ) as { maps: Record<string, { file: string }> };
    assert.equal(manifest.maps.normals?.file, 'plate_normals.png');
    assert.equal(manifest.maps.depth?.file, 'plate_depth.png');
    assert.equal(manifest.maps.instances?.file, 'plate_instances.png');

    await assert.rejects(
      () =>
        runAssetsMapsCommand({
          cwd: dir,
          inputPath: srcPng,
          outDir: 'bad-maps',
          types: ['albedo'],
          mock: true,
        }),
      /Invalid --types/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cinema render with stabilize.autoCleanBg decomposes Layer 0 background plate automatically', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-nb3-cleanbg-'));
  try {
    const slug = 'cleanbg-film';
    await runCinemaInitStage({ slug, cwd: dir, lang: 'en', aspectRatio: '16:9' });
    await runCinemaCastStage({ slug, cwd: dir, mock: true });
    await runCinemaSetStage({ slug, set: 'main', cwd: dir, mock: true });

    const scenePath = path.join(dir, 'src', 'videos', slug, 'scenes', 's01.json');
    const sceneJson = JSON.parse(fs.readFileSync(scenePath, 'utf8'));
    sceneJson.shots = [sceneJson.shots[0]];
    sceneJson.shots[0].stabilize = {
      enabled: true,
      mode: 'ffmpeg',
      deboil: 'mild',
      autoCleanBg: true,
    };
    fs.writeFileSync(scenePath, JSON.stringify(sceneJson, null, 2), 'utf8');

    await runCinemaKeyframesStage({ slug, scene: 's01', cwd: dir, mock: true });
    await runCinemaRenderStage({
      slug,
      scene: 's01',
      cwd: dir,
      mock: true,
      skipAudio: true,
      stabilizeModeOverride: 'ffmpeg',
    });

    const cleanBgPlate = path.join(
      dir,
      'out',
      'cinema',
      slug,
      'scenes',
      's01',
      'shots',
      's01_01_clean_bg_layers',
      'layer_0_bg.png'
    );
    assert.ok(fs.existsSync(cleanBgPlate), 'Expected autoCleanBg to generate Layer 0 clean bg plate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('isChainableInteractionId guards Interactions API against synthetic batch:* IDs', async () => {
  assert.equal(isChainableInteractionId('inter_abc123'), true);
  assert.equal(isChainableInteractionId('batch:batches/123:shot_a'), false);
  assert.equal(isChainableInteractionId(''), false);
  assert.equal(isChainableInteractionId(undefined), false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-nb3-batch-guard-'));
  try {
    const fixture = path.join(dir, 'f.png');
    generateMockPng(fixture, 'F', '16:9');
    const b64 = fs.readFileSync(fixture).toString('base64');
    let sentBody: Record<string, unknown> = {};
    await generateImageNB3({
      apiKey: 'AIzaSyFakeGuardKey1234567890123456',
      prompt: 'Warm lantern',
      outPath: path.join(dir, 'out.png'),
      previousInteractionId: 'batch:batches/999:cast-base',
      fetchImpl: async (_url, init) => {
        sentBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: 'inter_clean_01',
            status: 'completed',
            outputs: [{ type: 'image', mime_type: 'image/png', data: b64 }],
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(
      sentBody.previous_interaction_id,
      undefined,
      'batch:* synthetic ID must never be sent as previous_interaction_id to Interactions API'
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Remotion Stage 3 primitives: computeParallaxLayerTransform & DeformableSheet3D normal/displacement scalars', () => {
  const bgStart = computeParallaxLayerTransform(0, 0, { panX: 60, dolly: 0.08, overscan: 0.08 });
  const bgEnd = computeParallaxLayerTransform(0, 1, { panX: 60, dolly: 0.08, overscan: 0.08 });
  const fgStart = computeParallaxLayerTransform(1, 0, { panX: 60, dolly: 0.08, overscan: 0.08 });
  const fgEnd = computeParallaxLayerTransform(1, 1, { panX: 60, dolly: 0.08, overscan: 0.08 });

  assert.ok(bgStart.scale >= 1.08, 'Overscan keeps background >= 1.08 scale to avoid edge reveal');
  assert.ok(
    Math.abs(fgEnd.translateX - fgStart.translateX) >
      Math.abs(bgEnd.translateX - bgStart.translateX) * 2,
    'Foreground layer must travel significantly faster than background layer for true 2.5D parallax'
  );
  assert.ok(
    fgEnd.scale - fgStart.scale > bgEnd.scale - bgStart.scale,
    'Foreground layer must dolly faster than background layer'
  );

  // Verify DeformableSheet3D material scalar sync applies NB3 normalScale & displacementScale cleanly
  const mats: [THREE.MeshPhysicalMaterial, THREE.MeshPhysicalMaterial, THREE.MeshPhysicalMaterial] = [
    new THREE.MeshPhysicalMaterial(),
    new THREE.MeshPhysicalMaterial(),
    new THREE.MeshPhysicalMaterial(),
  ];
  syncDeformableSheetMaterials(mats, {
    frontColor: '#FFFFFF',
    backColor: '#FFFFFF',
    edgeColor: '#E2E8F0',
    frontRoughness: 0.5,
    backRoughness: 0.5,
    edgeRoughness: 0.7,
    frontMetalness: 0,
    backMetalness: 0,
    clearcoat: 0,
    clearcoatRoughness: 0.2,
    bumpScale: 0.01,
    normalScale: [0.9, 0.9],
    displacementScale: 0.05,
    displacementBias: -0.025,
    sheen: 0,
    sheenRoughness: 0.5,
    emissiveIntensity: 0,
    opacity: 1,
  });
  assert.equal(mats[0].normalScale.x, 0.9);
  assert.equal(mats[0].normalScale.y, 0.9);
  assert.equal(mats[0].displacementScale, 0.05);
  assert.equal(mats[0].displacementBias, -0.025);
  mats.forEach((m) => m.dispose());
});
