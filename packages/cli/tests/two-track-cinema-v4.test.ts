import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  computeTwoPointLipSync,
  countSilentWordsOutsideSpan,
  createBorderlessScrimStyle,
  evaluateLipSyncVideoTimeSec,
  parseHexColorToRgb01,
} from '@make-pictures/remotion/kits/cinema';
import { runOnboardCommand } from '../src/commands/onboard';
import { StabilizeConfigSchema } from '../src/cinema/schemas';
import { resolveStabilizerScriptPath } from '../src/cinema/stabilizer';
import {
  detectSpeechSpanFromPcm16,
  runCinemaLipSyncStage,
} from '../src/cinema/stages/lipsync';
import { runCinemaInitStage } from '../src/cinema/stages/init';
import { detectCompositionUsesThree } from '../src/commands/render';
import { parseImportedModuleMap } from '../src/utils/composition-resolver';

function createMemoryStdout(isTTY: boolean): {
  stream: { isTTY: boolean; write: (chunk: string) => boolean };
  getOutput: () => string;
} {
  let buf = '';
  return {
    stream: {
      isTTY,
      write(chunk: string) {
        buf += String(chunk);
        return true;
      },
    },
    getOutput: () => buf,
  };
}

test('onboard --track=cinema persists track, prompts for Google AI Studio GEMINI_API_KEY, and finishes when both keys exist', async () => {
  const rootDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'make-pictures-cinema-track-test-')
  );
  try {
    fs.writeFileSync(
      path.join(rootDir, 'package.json'),
      JSON.stringify({
        name: 'cinema-user-studio',
        private: true,
        dependencies: {
          '@make-pictures/remotion': '^3.2.0',
          remotion: '^4.0.545',
        },
        scripts: {
          onboard: 'make-pictures onboard',
          studio: 'remotion studio src/index.ts',
        },
      }),
      'utf8'
    );
    for (const parts of [['remotion'], ['@make-pictures', 'remotion']]) {
      const dir = path.join(rootDir, 'node_modules', ...parts);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"1.0.0"}\n');
    }
    const elKey = 'sk_eleven_live_key_9999';
    fs.writeFileSync(
      path.join(rootDir, '.env.local'),
      `ELEVENLABS_API_KEY=${elKey}\n`,
      'utf8'
    );

    // 1. With ElevenLabs present but GEMINI_API_KEY missing, Cinema track asks user for Google AI Studio key
    const askGeminiOut = createMemoryStdout(true);
    await runOnboardCommand({
      cwd: rootDir,
      step: 'check',
      track: 'cinema',
      lang: 'pl',
      deps: {
        stdout: askGeminiOut.stream,
        env: { ANTIGRAVITY_AGENT: '1' },
        checkFfmpeg: () => true,
        elevenLabsRunner: () => ({ next: 'done', say: 'OK' }),
      },
    });
    const parsedAsk = JSON.parse(askGeminiOut.getOutput().trim()) as {
      next: string;
      say: string;
      run?: string;
      details?: { track?: string; missing_env_var?: string; google_ai_studio_url?: string };
    };
    assert.equal(parsedAsk.next, 'ask_user');
    assert.equal(parsedAsk.details?.track, 'cinema');
    assert.equal(parsedAsk.details?.missing_env_var, 'GEMINI_API_KEY');
    assert.equal(
      parsedAsk.details?.google_ai_studio_url,
      'https://aistudio.google.com/apikey'
    );
    assert.match(parsedAsk.say, /aistudio\.google\.com\/apikey/);
    assert.ok(!askGeminiOut.getOutput().includes(elKey));

    // Persisted track in make-pictures.json and template line in .env.local
    const mpJson = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'make-pictures.json'), 'utf8')
    ) as { track?: string };
    assert.equal(mpJson.track, 'cinema');
    const envContent = fs.readFileSync(path.join(rootDir, '.env.local'), 'utf8');
    assert.match(envContent, /GEMINI_API_KEY=your_gemini_api_key_here/);

    // 2. Once user saves GEMINI_API_KEY, onboard check finishes cleanly for Track 2 (Cinema)
    const gemKey = 'AIzaSyTestCinemaKey5544';
    fs.writeFileSync(
      path.join(rootDir, '.env.local'),
      `ELEVENLABS_API_KEY=${elKey}\nGEMINI_API_KEY=${gemKey}\n`,
      'utf8'
    );
    const readyOut = createMemoryStdout(true);
    await runOnboardCommand({
      cwd: rootDir,
      step: 'check',
      lang: 'pl',
      deps: {
        stdout: readyOut.stream,
        env: { ANTIGRAVITY_AGENT: '1' },
        checkFfmpeg: () => true,
        elevenLabsRunner: () => ({ next: 'done', say: 'OK' }),
      },
    });
    const parsedReady = JSON.parse(readyOut.getOutput().trim()) as {
      next: string;
      say: string;
      details?: { track?: string; key_last4?: string; gemini_key_last4?: string };
    };
    assert.equal(parsedReady.next, 'ask_what_to_build');
    assert.equal(parsedReady.details?.track, 'cinema');
    assert.equal(parsedReady.details?.key_last4, '9999');
    assert.equal(parsedReady.details?.gemini_key_last4, '5544');
    assert.match(parsedReady.say, /Cinema/);
    assert.ok(!readyOut.getOutput().includes(gemKey));
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('computeTwoPointLipSync aligns first & final syllables and flags recommendLCutAtSec when VO outlasts speech', () => {
  const aligned = computeTwoPointLipSync({
    omniSpeechStartSec: 0.6,
    omniSpeechEndSec: 4.6,
    clipDurationSec: 6.0,
    voFirstWordSec: 0.4,
    voLastWordSec: 4.4,
    shotDurationSec: 5.0,
    fps: 60,
  });

  assert.equal(aligned.playbackRate, 1);
  assert.equal(aligned.startFrom, 12); // (0.6 - 0.4) * 60
  assert.equal(aligned.alignedStartSec, 0.6);
  assert.equal(aligned.alignedEndSec, 4.6);
  assert.equal(aligned.recommendLCutAtSec, undefined);

  const tMid = evaluateLipSyncVideoTimeSec({
    startFrom: aligned.startFrom,
    playbackRate: aligned.playbackRate,
    localFrame: 120,
    fps: 60,
  });
  assert.equal(Number(tMid.toFixed(2)), 2.2);

  // Voiceover significantly longer than Omni active speech -> recommends L-cut
  const longVo = computeTwoPointLipSync({
    omniSpeechStartSec: 0.5,
    omniSpeechEndSec: 3.0,
    clipDurationSec: 7.0,
    voFirstWordSec: 0.3,
    voLastWordSec: 5.8,
    shotDurationSec: 6.2,
    fps: 60,
  });
  assert.ok(
    longVo.recommendLCutAtSec !== undefined &&
      longVo.recommendLCutAtSec > 2.0 &&
      longVo.recommendLCutAtSec < 4.0,
    `Expected recommendLCutAtSec in (2.0, 4.0), got ${String(longVo.recommendLCutAtSec)}`
  );

  const scan = countSilentWordsOutsideSpan({
    words: [
      { word: 'pierwsze', start: 0.3, end: 0.8 },
      { word: 'srodkowe', start: 1.5, end: 2.0 },
      { word: 'ogonek', start: 5.0, end: 5.6 },
    ],
    startFrom: longVo.startFrom,
    playbackRate: longVo.playbackRate,
    omniSpeechStartSec: 0.5,
    omniSpeechEndSec: 3.0,
    fps: 60,
  });
  assert.equal(scan.silentWordCount, 1);
  assert.deepEqual(scan.silentWords, ['ogonek']);
});

test('detectSpeechSpanFromPcm16 isolates active 22% peak RMS speech window accurately', () => {
  const sampleRate = 16000;
  const totalSec = 3.0;
  const buf = Buffer.alloc(sampleRate * totalSec * 2);
  // Write a 440 Hz tone strictly from 0.8 s to 2.2 s
  for (let i = Math.floor(0.8 * sampleRate); i < Math.floor(2.2 * sampleRate); i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 18000);
    buf.writeInt16LE(v, i * 2);
  }
  const span = detectSpeechSpanFromPcm16(buf, sampleRate, 0.22);
  assert.ok(Math.abs(span.speechStartSec - 0.8) <= 0.06, `Got start ${span.speechStartSec}`);
  assert.ok(Math.abs(span.speechEndSec - 2.2) <= 0.06, `Got end ${span.speechEndSec}`);
});

test('NormalLitPlate & LightDustDissipation helpers parse colors & produce borderless scrims cleanly', () => {
  assert.deepEqual(parseHexColorToRgb01('#FF0080').map((v) => Number(v.toFixed(2))), [1, 0, 0.5]);
  const scrim = createBorderlessScrimStyle({ radiusXPercent: 80, radiusYPercent: 80 });
  assert.match(String(scrim.background), /ellipse 46% 36%/);
  assert.match(String(scrim.background), /0\) 76%/);
});

test('Stabilizer v4 schema & python dry-run accept polygonal architecture locks (--lock-polygon)', () => {
  const parsed = StabilizeConfigSchema.parse({
    cameraMode: 'static',
    lockPolygons: [
      [
        [100, 120],
        [260, 180],
        [240, 210],
        [90, 150],
      ],
    ],
  });
  assert.equal(parsed.lockPolygons?.length, 1);
  assert.equal(parsed.lockPolygons?.[0].length, 4);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'make-pictures-poly-test-'));
  try {
    const dummyIn = path.join(tmpDir, 'in.mp4');
    const dummyOut = path.join(tmpDir, 'out.mp4');
    fs.writeFileSync(dummyIn, 'stub');
    const scriptPath = resolveStabilizerScriptPath();
    const out = execFileSync(
      'python3',
      [
        scriptPath,
        '--in',
        dummyIn,
        '--out',
        dummyOut,
        '--lock-polygon',
        '100,120;260,180;240,210;90,150',
        '--dry-run',
      ],
      { encoding: 'utf8' }
    );
    const plan = JSON.parse(out) as { lock_polygons?: number[][][] };
    assert.deepEqual(plan.lock_polygons, [
      [
        [100, 120],
        [260, 180],
        [240, 210],
        [90, 150],
      ],
    ]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cinema lipsync stage runs cleanly in --mock mode on a scaffolded cinema production', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'make-pictures-lipsync-stage-'));
  try {
    await runCinemaInitStage({
      slug: 'demo-film',
      cwd: tmpDir,
      lang: 'pl',
    });
    const res = await runCinemaLipSyncStage({
      slug: 'demo-film',
      cwd: tmpDir,
      mock: true,
      points: 8,
    });
    assert.equal(res.stage, 'lipsync');
    assert.equal(res.sceneId, 's01');
    assert.ok(res.shotsAudited >= 1);
    assert.ok(fs.existsSync(res.auditJsonPath));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('computeTwoPointLipSync never exceeds clipDurationSec when shot outlasts Omni clip', () => {
  const res = computeTwoPointLipSync({
    omniSpeechStartSec: 1.0,
    omniSpeechEndSec: 4.5,
    clipDurationSec: 5.0,
    voFirstWordSec: 0.5,
    voLastWordSec: 4.5,
    shotDurationSec: 5.0,
    fps: 60,
  });
  const endVideoSec = evaluateLipSyncVideoTimeSec({
    startFrom: res.startFrom,
    playbackRate: res.playbackRate,
    localFrame: Math.round(5.0 * 60),
    fps: 60,
  });
  assert.ok(
    endVideoSec <= 5.0 - 0.03,
    `Expected final video time <= 4.97s to prevent EOF freeze, got ${endVideoSec}`
  );
});

test('detectSpeechSpanFromPcm16 reports hasSpeech=false on silent PCM buffer', () => {
  const silentBuf = Buffer.alloc(16000 * 2 * 2); // 2 seconds of silence
  const span = detectSpeechSpanFromPcm16(silentBuf, 16000, 0.22);
  assert.equal(span.hasSpeech, false);
  assert.equal(span.speechStartSec, 0);
  assert.equal(span.speechEndSec, 0);
});

test('createBorderlessScrimStyle accepts #RGB and #RRGGBB hex colors', () => {
  const shortHex = createBorderlessScrimStyle({ rgb: '#123' });
  const longHex = createBorderlessScrimStyle({ rgb: '#112233' });
  assert.match(String(shortHex.background), /rgba\(17, 34, 51,/);
  assert.match(String(longHex.background), /rgba\(17, 34, 51,/);
});

test('parseImportedModuleMap ignores side-effect CSS imports without dropping subsequent bindings', () => {
  const source = `
import './index.css';
import MyComp from './MyComp';
import * as ns from './helpers';
import { Foo as Bar } from './bar';
`;
  const map = parseImportedModuleMap(source);
  assert.deepEqual(map.get('MyComp'), { specifier: './MyComp', importedName: 'default' });
  assert.deepEqual(map.get('ns'), { specifier: './helpers', importedName: '*' });
  assert.deepEqual(map.get('Bar'), { specifier: './bar', importedName: 'Foo' });
});

test('detectCompositionUsesThree detects WebGL2 <NormalLitPlate /> for --gl=angle', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'make-pictures-normal-gl-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'index.ts'),
      `import { registerRoot } from 'remotion';\nimport { RemotionRoot } from './Root';\nregisterRoot(RemotionRoot);\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'Root.tsx'),
      `import './index.css';\nimport { Composition } from 'remotion';\nimport { CinemaDemo } from './CinemaDemo';\nexport const RemotionRoot = () => <Composition id="CinemaDemo" component={CinemaDemo} durationInFrames={60} fps={60} width={1920} height={1080} />;\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'CinemaDemo.tsx'),
      `import { NormalLitPlate } from '@make-pictures/remotion/kits/cinema';\nexport const CinemaDemo = () => <NormalLitPlate albedoSrc="a.png" normalSrc="n.png" />;\n`,
      'utf8'
    );
    assert.equal(
      detectCompositionUsesThree(tmpDir, path.join(tmpDir, 'src', 'index.ts'), 'CinemaDemo'),
      true
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
