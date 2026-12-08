import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MONOREPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const REQUIRED_DIST_FILES = [
  path.join(MONOREPO_ROOT, 'packages', 'remotion', 'dist', 'index.mjs'),
  path.join(MONOREPO_ROOT, 'packages', 'remotion', 'dist', 'style-lab', 'index.mjs'),
  path.join(MONOREPO_ROOT, 'packages', 'remotion', 'dist', 'elements', 'index.mjs'),
  path.join(MONOREPO_ROOT, 'packages', 'cli', 'dist', 'bin.mjs'),
] as const;

before(() => {
  const missingDist = REQUIRED_DIST_FILES.some((f) => !fs.existsSync(f));
  if (missingDist) {
    const tsxCli = path.join(
      MONOREPO_ROOT,
      'node_modules',
      'tsx',
      'dist',
      'cli.mjs'
    );
    execFileSync(
      process.execPath,
      [tsxCli, path.join(MONOREPO_ROOT, 'scripts', 'build-packages.ts')],
      { cwd: MONOREPO_ROOT, stdio: 'inherit' }
    );
  }
});

function copyBuiltPackageIntoNodeModules(
  pkgDirName: string,
  scopedTargetRel: string,
  destNodeModules: string
): void {
  const srcPkgDir = path.join(MONOREPO_ROOT, 'packages', pkgDirName);
  const destPkgDir = path.join(destNodeModules, scopedTargetRel);
  fs.mkdirSync(destPkgDir, { recursive: true });
  fs.copyFileSync(
    path.join(srcPkgDir, 'package.json'),
    path.join(destPkgDir, 'package.json')
  );
  fs.cpSync(path.join(srcPkgDir, 'dist'), path.join(destPkgDir, 'dist'), {
    recursive: true,
  });
  const assetsDir = path.join(srcPkgDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    fs.cpSync(assetsDir, path.join(destPkgDir, 'assets'), { recursive: true });
  }
}

function symlinkThirdPartyPkg(name: string, destNodeModules: string): void {
  const src = path.join(MONOREPO_ROOT, 'node_modules', name);
  const dest = path.join(destNodeModules, name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.symlinkSync(src, dest, process.platform === 'win32' ? 'junction' : 'dir');
}

test('built @make-pictures/cli runs `onboard --lang=pl --json` and `styles --json` in a minimal npx cache without @react-three/fiber, three, react, or remotion', () => {
  const tmpRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'mp-npx-minimal-cache-')
  );
  try {
    const npxCacheDir = path.join(tmpRoot, 'npx-cache');
    const npxNodeModules = path.join(npxCacheDir, 'node_modules');
    const emptyUserDir = path.join(tmpRoot, 'make-pictures-videos');
    fs.mkdirSync(npxNodeModules, { recursive: true });
    fs.mkdirSync(emptyUserDir, { recursive: true });

    copyBuiltPackageIntoNodeModules(
      'remotion',
      '@make-pictures/remotion',
      npxNodeModules
    );
    copyBuiltPackageIntoNodeModules('cli', '@make-pictures/cli', npxNodeModules);

    // Only direct runtime dependencies (no @react-three/fiber, no three, no react, no remotion)
    for (const dep of [
      'dotenv',
      '@elevenlabs/elevenlabs-js',
      'zod',
      '@remotion/studio-protocol',
    ]) {
      symlinkThirdPartyPkg(dep, npxNodeModules);
    }

    const binMjs = path.join(
      npxNodeModules,
      '@make-pictures',
      'cli',
      'dist',
      'bin.mjs'
    );
    const res = spawnSync(
      process.execPath,
      [binMjs, 'onboard', '--lang=pl', '--json'],
      {
        cwd: emptyUserDir,
        encoding: 'utf8',
      }
    );

    assert.equal(
      res.status,
      0,
      `Expected bin.mjs onboard to exit 0 without 3D/React peers, got ${res.status}:\nSTDERR:\n${res.stderr}\nSTDOUT:\n${res.stdout}`
    );

    const payload = JSON.parse(res.stdout.trim()) as {
      next?: string;
      say?: string;
    };
    assert.ok(payload.next, 'Expected onboard JSON `next` field');
    assert.ok(payload.say, 'Expected onboard JSON `say` field');

    const stylesRes = spawnSync(
      process.execPath,
      [binMjs, 'styles', '--json'],
      {
        cwd: emptyUserDir,
        encoding: 'utf8',
      }
    );
    assert.equal(
      stylesRes.status,
      0,
      `Expected bin.mjs styles --json to exit 0 without 3D/React peers:\n${stylesRes.stderr}`
    );
    const stylesPayload = JSON.parse(stylesRes.stdout.trim()) as {
      builtInStyles?: unknown[];
    };
    assert.equal(stylesPayload.builtInStyles?.length, 10);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('built @make-pictures/remotion root, camera, kinematics, style-lab, and elements load in ESM without optional @react-three/fiber or three installed', () => {
  const tmpRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'mp-remotion-2d-only-')
  );
  try {
    const consumerNodeModules = path.join(tmpRoot, 'node_modules');
    fs.mkdirSync(consumerNodeModules, { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, 'package.json'),
      JSON.stringify({ name: 'consumer-2d-only', private: true, type: 'module' }),
      'utf8'
    );

    copyBuiltPackageIntoNodeModules(
      'remotion',
      '@make-pictures/remotion',
      consumerNodeModules
    );

    // Install ONLY 2D required peers — strictly NO three, @react-three/*, @remotion/google-fonts, @remotion/zod-types, or lucide-react
    for (const peer of [
      'react',
      'react-dom',
      'scheduler',
      'remotion',
      '@remotion/media-utils',
      'zod',
    ]) {
      symlinkThirdPartyPkg(peer, consumerNodeModules);
    }

    const probeOut = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
          import * as mp from '@make-pictures/remotion';
          import * as cam from '@make-pictures/remotion/camera';
          import * as kin from '@make-pictures/remotion/kinematics';
          import * as lab from '@make-pictures/remotion/style-lab';
          import * as el from '@make-pictures/remotion/elements';
          import * as ed from '@make-pictures/remotion/kits/editorial-collage';
          import * as vec from '@make-pictures/remotion/kits/vector-scene-2d';
          import * as diag from '@make-pictures/remotion/kits/motion-diagrams-2d';
          import * as ktype from '@make-pictures/remotion/kits/kinetic-typography';
          import * as data from '@make-pictures/remotion/kits/data-storytelling';
          import * as prod from '@make-pictures/remotion/kits/product-frames';
          import * as cin from '@make-pictures/remotion/kits/cinema';
          if (typeof mp.StyleProvider !== 'function') throw new Error('Missing StyleProvider');
          if (typeof mp.DirectorCamera2D !== 'function') throw new Error('Missing DirectorCamera2D');
          if (typeof cam.DirectorCamera3D !== 'function') throw new Error('Missing DirectorCamera3D');
          if (typeof cam.evaluateDirectorCamera3D !== 'function') throw new Error('Missing evaluateDirectorCamera3D');
          if (typeof kin.obbClearanceSat3D !== 'function') throw new Error('Missing obbClearanceSat3D');
          if (typeof lab.StyleLabComposition !== 'function') throw new Error('Missing StyleLabComposition');
          if (!Array.isArray(el.REMOTION_ELEMENTS_CATALOG) || el.REMOTION_ELEMENTS_CATALOG.length !== 7) throw new Error('Missing REMOTION_ELEMENTS_CATALOG');
          if (typeof ed.EditorialDeskStage !== 'function') throw new Error('Missing EditorialDeskStage');
          if (typeof vec.VectorSceneStage2D !== 'function') throw new Error('Missing VectorSceneStage2D');
          if (typeof diag.MotionDiagramStage2D !== 'function') throw new Error('Missing MotionDiagramStage2D');
          if (typeof ktype.WordByWordStage !== 'function') throw new Error('Missing WordByWordStage');
          if (typeof data.DataStoryStage2D !== 'function') throw new Error('Missing DataStoryStage2D');
          if (typeof prod.BrowserFrame !== 'function') throw new Error('Missing BrowserFrame');
          if (typeof cin.CinemaSequence !== 'function') throw new Error('Missing CinemaSequence');
          console.log('OK_2D_REMOTION');
        `,
      ],
      { cwd: tmpRoot, encoding: 'utf8' }
    );

    assert.match(probeOut, /OK_2D_REMOTION/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
