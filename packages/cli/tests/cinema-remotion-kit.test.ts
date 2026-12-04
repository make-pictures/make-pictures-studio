import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Thumbnail } from '@remotion/player';
import { StyleProvider } from '@make-pictures/remotion/style';
import {
  CinemaSequence,
  CinemaShotPlate,
  computeCinemaTotalFrames,
  type CinemaManifest,
} from '@make-pictures/remotion/kits/cinema';

const WORKTREE_ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../..'
);

test('computeCinemaTotalFrames sums shot durations cleanly', () => {
  const manifest: CinemaManifest = {
    slug: 'demo',
    sceneId: 'S01',
    fps: 60,
    width: 1920,
    height: 1080,
    shots: [
      {
        shotId: 'S01_01',
        title: 'Opening',
        src: 'cinema/demo/S01/S01_01.mp4',
        durationSec: 5,
        durationInFrames: 300,
      },
      {
        shotId: 'S01_02',
        title: 'Next',
        src: 'cinema/demo/S01/S01_02.mp4',
        durationSec: 4,
        durationInFrames: 240,
      },
    ],
  };
  assert.equal(computeCinemaTotalFrames(manifest), 540);
});

test('kits/cinema has zero Three.js imports', () => {
  const kitDir = path.resolve(
    WORKTREE_ROOT,
    'packages/remotion/src/kits/cinema'
  );
  for (const file of fs.readdirSync(kitDir)) {
    const content = fs.readFileSync(path.join(kitDir, file), 'utf8');
    assert.ok(
      !/from\s+['"](?:three|@react-three\/)/.test(content),
      `Unexpected 3D import in ${file}`
    );
  }
});

test('CinemaShotPlate guards frame 0 when cleanFirstFrame is true and works inside & outside StyleProvider', () => {
  const PlateOutside: React.FC = () =>
    React.createElement(CinemaShotPlate, {
      src: 'cinema/demo/S01/S01_01.mp4',
      durationInFrames: 120,
      bgColor: '#070B14',
      cleanFirstFrame: true,
      fadeInFrames: 12,
      fadeOutFrames: 12,
    });

  const f0Outside = renderToStaticMarkup(
    React.createElement(Thumbnail, {
      component: PlateOutside,
      compositionWidth: 1920,
      compositionHeight: 1080,
      fps: 60,
      durationInFrames: 120,
      frameToDisplay: 0,
    })
  );
  assert.match(f0Outside, /#070B14|rgb\(7,\s*11,\s*20\)/i);
  assert.doesNotMatch(f0Outside, /<video\b/i);

  const f15Outside = renderToStaticMarkup(
    React.createElement(Thumbnail, {
      component: PlateOutside,
      compositionWidth: 1920,
      compositionHeight: 1080,
      fps: 60,
      durationInFrames: 120,
      frameToDisplay: 15,
    })
  );
  assert.match(f15Outside, /cinema\/demo\/S01\/S01_01\.mp4/);
  assert.match(f15Outside, /opacity:1/);

  const f119Outside = renderToStaticMarkup(
    React.createElement(Thumbnail, {
      component: PlateOutside,
      compositionWidth: 1920,
      compositionHeight: 1080,
      fps: 60,
      durationInFrames: 120,
      frameToDisplay: 119,
    })
  );
  assert.match(f119Outside, /opacity:0/);

  const WrappedInsideProvider: React.FC = () =>
    React.createElement(
      StyleProvider,
      { style: 'cyber-telemetry' },
      React.createElement(CinemaShotPlate, {
        src: 'cinema/demo/S01/S01_02.mp4',
        durationInFrames: 120,
      })
    );

  const insideHtml = renderToStaticMarkup(
    React.createElement(Thumbnail, {
      component: WrappedInsideProvider,
      compositionWidth: 1920,
      compositionHeight: 1080,
      fps: 60,
      durationInFrames: 120,
      frameToDisplay: 0,
    })
  );
  assert.match(insideHtml, /cinema\/demo\/S01\/S01_02\.mp4/);
});

test('CinemaSequence renders shots sequentially with clean frame 0 and optional overlays', () => {
  const manifest: CinemaManifest = {
    slug: 'demo',
    sceneId: 'S01',
    fps: 60,
    width: 1920,
    height: 1080,
    shots: [
      {
        shotId: 'S01_01',
        title: 'Opening',
        src: 'cinema/demo/S01/S01_01.mp4',
        durationSec: 2,
        durationInFrames: 120,
      },
      {
        shotId: 'S01_02',
        title: 'Follow-up',
        src: 'cinema/demo/S01/S01_02.mp4',
        durationSec: 2,
        durationInFrames: 120,
      },
    ],
  };

  const SequenceScene: React.FC = () =>
    React.createElement(CinemaSequence, {
      manifest,
      bgColor: '#070B14',
      renderOverlay: (shot, index) =>
        React.createElement('div', { 'data-shot': `${index}:${shot.shotId}` }),
    });

  const f0 = renderToStaticMarkup(
    React.createElement(Thumbnail, {
      component: SequenceScene,
      compositionWidth: 1920,
      compositionHeight: 1080,
      fps: 60,
      durationInFrames: computeCinemaTotalFrames(manifest),
      frameToDisplay: 0,
    })
  );
  assert.doesNotMatch(f0, /data-shot=/);

  const f30 = renderToStaticMarkup(
    React.createElement(Thumbnail, {
      component: SequenceScene,
      compositionWidth: 1920,
      compositionHeight: 1080,
      fps: 60,
      durationInFrames: computeCinemaTotalFrames(manifest),
      frameToDisplay: 30,
    })
  );
  assert.match(f30, /data-shot="0:S01_01"/);
  assert.match(f30, /S01_01\.mp4/);

  const f120 = renderToStaticMarkup(
    React.createElement(Thumbnail, {
      component: SequenceScene,
      compositionWidth: 1920,
      compositionHeight: 1080,
      fps: 60,
      durationInFrames: computeCinemaTotalFrames(manifest),
      frameToDisplay: 120,
    })
  );
  assert.match(f120, /data-shot="1:S01_02"/);
  assert.match(f120, /S01_02\.mp4/);
});

test('packages/remotion/package.json and scripts/build-packages.ts register ./kits/cinema subpath', () => {
  const pkgJson = JSON.parse(
    fs.readFileSync(
      path.join(WORKTREE_ROOT, 'packages/remotion/package.json'),
      'utf8'
    )
  ) as { exports: Record<string, unknown> };
  assert.ok(pkgJson.exports['./kits/cinema']);

  const buildScript = fs.readFileSync(
    path.join(WORKTREE_ROOT, 'scripts/build-packages.ts'),
    'utf8'
  );
  assert.match(buildScript, /'cinema'/);
  assert.match(buildScript, /kits\/cinema\/index/);
});
