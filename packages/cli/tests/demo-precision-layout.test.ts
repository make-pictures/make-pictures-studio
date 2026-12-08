import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isometricDialogueDefaultProps } from '../../../examples/isometric-dialogue/IsometricDialogueDemo';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

test('Built-in showcase demos maintain unclipped framing defaults and native Remotion Root registration', () => {
  assert.ok(
    isometricDialogueDefaultProps.cameraZoom <= 145,
    `Expected IsometricDialogueDemo cameraZoom <= 145 so top/bottom room corners never clip 1920x1080 bounds (got ${isometricDialogueDefaultProps.cameraZoom})`
  );

  const rootSrc = fs.readFileSync(path.join(repoRoot, 'src/Root.tsx'), 'utf8');
  for (const id of [
    'StyleLab',
    'StarterStory',
    'StarterStoryVertical',
    'ProductPromo',
    'PaperDioramaDemo',
    'IsometricDialogueDemo',
    'Tactile3DShowcase',
    'ClockmakersLantern',
  ]) {
    assert.match(
      rootSrc,
      new RegExp(`id=["']${id}["']`),
      `src/Root.tsx must directly register <Composition id="${id}" ... />`
    );
  }
  assert.doesNotMatch(rootSrc, /registry|STUDIO_COMPOSITIONS|defineProduction/);
});
