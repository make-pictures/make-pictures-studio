import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  NB21_INLINE_REF_LIMIT_BYTES,
  sanitizeSecretText,
  ensureNaturalFrameBinding,
  generateMockPng,
  generateMockMp4,
  generateKeyframeNB21,
  generateVideoOmni,
  type FetchLike,
} from '../src/cinema/gemini-client';
import { getMetaPath, readInteractionId } from '../src/cinema/cache';
import {
  hasUvBinary,
  resolveStabilizerScriptPath,
  stabilizeShot,
} from '../src/cinema/stabilizer';
import { NO_RASTER_TEXT_GUARD_CLAUSE } from '../src/commands/generate-image';
import { runDoctorCommand } from '../src/commands/doctor';

test('sanitizeSecretText redacts GEMINI_API_KEY, AIza, AQ, and query params', () => {
  const raw =
    'Error with AIzaSyDummyKey12345678901234567890, AQ.AbCdEfGhIjKlMnOpQrStUvWxYz, my-exact-secret-key, and ?key=secret123&access_token=tok456';
  const clean = sanitizeSecretText(raw, 'my-exact-secret-key');
  assert.ok(!clean.includes('AIzaSyDummyKey'));
  assert.ok(!clean.includes('AQ.AbCdEfGhIjKlMnOpQrStUvWxYz'));
  assert.ok(!clean.includes('my-exact-secret-key'));
  assert.ok(!clean.includes('secret123'));
  assert.ok(!clean.includes('tok456'));
  assert.ok(clean.includes('[REDACTED_KEY]'));
});

test('ensureNaturalFrameBinding appends natural language binding when absent', () => {
  assert.match(
    ensureNaturalFrameBinding('Lamp ignites.', true, 1),
    /first image as the starting frame, the second image as the final frame/i
  );
  assert.equal(
    ensureNaturalFrameBinding('Use the first frame as starting frame.', false, 0),
    'Use the first frame as starting frame.'
  );
});

test('generateMockPng and generateMockMp4 produce valid media files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-mock-'));
  try {
    const png = path.join(dir, 'frame.png');
    const mp4 = path.join(dir, 'clip.mp4');
    generateMockPng(png, 'S01_01', '16:9');
    generateMockMp4(mp4, 3, '16:9');
    assert.ok(fs.existsSync(png) && fs.statSync(png).size > 200);
    assert.deepEqual(
      fs.readFileSync(png).subarray(0, 8),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
    assert.ok(fs.existsSync(mp4) && fs.statSync(mp4).size > 1000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateKeyframeNB21 mock mode creates PNG, writes .meta.json, and enforces MAX_NB21_REFS', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-nb21-mock-'));
  try {
    const outPath = path.join(dir, 'frames', 'S01_01_start.png');
    const result = await generateKeyframeNB21({
      prompt: 'Warm lantern on wooden desk',
      outPath,
      aspectRatio: '9:16',
      imageSize: '2K',
      mock: true,
      mockLabel: 'S01_01',
    });

    assert.equal(result.mock, true);
    assert.equal(result.width, 720);
    assert.equal(result.height, 1280);
    assert.ok(fs.existsSync(outPath));
    assert.equal(readInteractionId(outPath), result.interactionId);
    const meta = JSON.parse(fs.readFileSync(getMetaPath(outPath), 'utf8'));
    assert.equal(meta.aspect_ratio, '9:16');
    assert.equal(meta.mock, true);

    await assert.rejects(
      generateKeyframeNB21({
        prompt: 'Too many refs',
        outPath: path.join(dir, 'fail.png'),
        refs: Array.from({ length: 15 }, (_, i) => `ref-${i}.png`),
        mock: true,
      }),
      /14/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateKeyframeNB21 calls Interactions API, converts non-PNG bytes via ffmpeg, and sanitizes errors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-nb21-api-'));
  try {
    // Produce a real JPEG fixture via ffmpeg to verify non-PNG -> PNG conversion
    const jpgFixture = path.join(dir, 'fixture.jpg');
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=#223344:s=320x180:d=1',
        '-frames:v',
        '1',
        jpgFixture,
      ],
      { stdio: 'pipe' }
    );
    const jpgB64 = fs.readFileSync(jpgFixture).toString('base64');

    const refPng = path.join(dir, 'ref.png');
    generateMockPng(refPng, 'REF', '16:9');

    let capturedBody: Record<string, unknown> | undefined;
    let capturedUrl = '';
    const mockFetch: FetchLike = async (input, init) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: 'inter_nb21_abc',
          status: 'completed',
          outputs: [
            {
              type: 'image',
              mime_type: 'image/jpeg',
              data: jpgB64,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const outPath = path.join(dir, 'keyframe.png');
    const result = await generateKeyframeNB21({
      apiKey: 'AIzaSyFakeKeyForTest1234567890123456',
      prompt: 'Brass compass on chart',
      outPath,
      aspectRatio: '16:9',
      imageSize: '2K',
      refs: [refPng],
      previousInteractionId: 'inter_prev_01',
      fetchImpl: mockFetch,
    });

    assert.match(capturedUrl, /\/v1beta\/interactions\?key=/);
    assert.equal(capturedBody?.model, 'gemini-nano-banana-2.1');
    assert.equal(capturedBody?.previous_interaction_id, 'inter_prev_01');
    assert.deepEqual(capturedBody?.generation_config, { thinking_level: 'high' });
    assert.deepEqual(capturedBody?.response_format, {
      type: 'image',
      aspect_ratio: '16:9',
      image_size: '2K',
    });
    const inputParts = capturedBody?.input as Array<{ type: string; text?: string }>;
    assert.ok(Array.isArray(inputParts));
    assert.ok(inputParts[0].text?.includes(NO_RASTER_TEXT_GUARD_CLAUSE));

    assert.equal(result.interactionId, 'inter_nb21_abc');
    assert.equal(result.width, 320);
    assert.equal(result.height, 180);
    assert.deepEqual(
      fs.readFileSync(outPath).subarray(0, 8),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );

    const failingFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({
          error: {
            message:
              'Bad request with key AIzaSyFakeKeyForTest1234567890123456 on ?key=secret999',
          },
        }),
        { status: 400 }
      );
    await assert.rejects(
      generateKeyframeNB21({
        apiKey: 'AIzaSyFakeKeyForTest1234567890123456',
        prompt: 'Will fail',
        outPath: path.join(dir, 'err.png'),
        fetchImpl: failingFetch,
      }),
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        assert.ok(!msg.includes('AIzaSyFakeKeyForTest'));
        assert.ok(!msg.includes('secret999'));
        assert.ok(msg.includes('[REDACTED_KEY]'));
        return true;
      }
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateVideoOmni validates limits/tags and runs mock & Files+Interactions flow', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-omni-'));
  try {
    const first = path.join(dir, 'first.png');
    const last = path.join(dir, 'last.png');
    generateMockPng(first, 'FIRST', '16:9');
    generateMockPng(last, 'LAST', '16:9');

    await assert.rejects(
      generateVideoOmni({
        prompt: 'Use <FIRST_FRAME> to animate.',
        firstFrame: first,
        outPath: path.join(dir, 'bad-tag.mp4'),
        durationSec: 4,
        mock: true,
      }),
      /deprecated Omni tags/i
    );

    await assert.rejects(
      generateVideoOmni({
        prompt: 'Too long with lastFrame.',
        firstFrame: first,
        lastFrame: last,
        outPath: path.join(dir, 'bad-dur.mp4'),
        durationSec: 12,
        mock: true,
      }),
      /3.*10/
    );

    await assert.rejects(
      generateVideoOmni({
        prompt: 'Too many images.',
        firstFrame: first,
        lastFrame: last,
        extraRefs: [first, first, first, first, first],
        outPath: path.join(dir, 'bad-count.mp4'),
        durationSec: 5,
        mock: true,
      }),
      /6/
    );

    const mockOut = path.join(dir, 'mock-clip.mp4');
    const mockRes = await generateVideoOmni({
      prompt: 'Lamp ignites.',
      firstFrame: first,
      lastFrame: last,
      outPath: mockOut,
      durationSec: 3,
      aspectRatio: '16:9',
      mock: true,
    });
    assert.equal(mockRes.mock, true);
    assert.equal(mockRes.hasAudio, true);
    assert.equal(readInteractionId(mockOut), mockRes.interactionId);

    // Mocked network flow: upload -> poll file -> create interaction -> poll interaction -> download MP4
    const mp4Bytes = fs.readFileSync(mockOut);
    let uploadCalls = 0;
    let filePollCalls = 0;
    let interactionPollCalls = 0;
    let interactionPostBody: Record<string, unknown> | undefined;
    let downloadHeaders: HeadersInit | undefined;
    let downloadUrl = '';

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/upload/v1beta/files') && method === 'POST') {
        uploadCalls += 1;
        return new Response(
          JSON.stringify({
            file: {
              name: `files/img_${uploadCalls}`,
              uri: `https://generativelanguage.googleapis.com/v1beta/files/img_${uploadCalls}`,
              mimeType: 'image/png',
              state: uploadCalls === 1 ? 'PROCESSING' : 'ACTIVE',
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes('/v1beta/files/img_1') && method === 'GET' && !url.includes('alt=media')) {
        filePollCalls += 1;
        return new Response(
          JSON.stringify({
            name: 'files/img_1',
            uri: 'https://generativelanguage.googleapis.com/v1beta/files/img_1',
            mimeType: 'image/png',
            state: 'ACTIVE',
          }),
          { status: 200 }
        );
      }

      if (url.includes('/v1beta/interactions?') && method === 'POST') {
        interactionPostBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: 'inter_omni_999',
            status: 'in_progress',
          }),
          { status: 200 }
        );
      }

      if (url.includes('/v1beta/interactions/inter_omni_999') && method === 'GET') {
        interactionPollCalls += 1;
        if (interactionPollCalls === 1) {
          return new Response(JSON.stringify({ id: 'inter_omni_999', status: 'running' }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            id: 'inter_omni_999',
            status: 'completed',
            outputs: [
              {
                type: 'video',
                mime_type: 'video/mp4',
                uri: 'https://generativelanguage.googleapis.com/v1beta/files/video_out_1',
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes('/v1beta/files/video_out_1') && method === 'GET') {
        downloadUrl = url;
        downloadHeaders = init?.headers;
        return new Response(mp4Bytes, { status: 200 });
      }

      return new Response(`Unexpected ${method} ${url}`, { status: 404 });
    };

    const apiOut = path.join(dir, 'api-clip.mp4');
    const apiRes = await generateVideoOmni({
      apiKey: 'AIzaSyFakeKeyForOmni1234567890123456',
      prompt: 'Lamp ignites.',
      firstFrame: first,
      lastFrame: last,
      outPath: apiOut,
      durationSec: 4,
      aspectRatio: '16:9',
      resolution: '1080p',
      pollIntervalMs: 1,
      fetchImpl: mockFetch,
    });

    assert.equal(uploadCalls, 2);
    assert.equal(filePollCalls, 1);
    assert.equal(interactionPollCalls, 2);
    assert.equal(interactionPostBody?.model, 'gemini-omni-1.2-flash');
    assert.deepEqual(interactionPostBody?.response_format, {
      type: 'video',
      delivery: 'uri',
      aspect_ratio: '16:9',
      duration: '4s',
      resolution: '1080p',
    });
    const sentInput = interactionPostBody?.input as Array<{ type: string; text?: string }>;
    assert.match(
      sentInput[0]?.text ?? '',
      /first image as the starting frame, the second image as the final frame/i
    );
    assert.match(downloadUrl, /alt=media/);
    assert.equal(
      new Headers(downloadHeaders).get('x-goog-api-key'),
      'AIzaSyFakeKeyForOmni1234567890123456'
    );
    assert.equal(apiRes.interactionId, 'inter_omni_999');
    assert.equal(apiRes.width, 1280);
    assert.equal(apiRes.height, 720);
    assert.equal(readInteractionId(apiOut), 'inter_omni_999');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateKeyframeNB21 switches from inline base64 to Files URI above 12 MB threshold', async () => {
  assert.equal(NB21_INLINE_REF_LIMIT_BYTES, 12 * 1024 * 1024);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-nb21-files-'));
  try {
    const refA = path.join(dir, 'refA.png');
    const refB = path.join(dir, 'refB.png');
    generateMockPng(refA, 'REF_A', '16:9');
    generateMockPng(refB, 'REF_B', '16:9');

    const totalSize = fs.statSync(refA).size + fs.statSync(refB).size;
    const outPngBytes = fs.readFileSync(refA);

    let uploadCalls = 0;
    let capturedBody: Record<string, unknown> | undefined;
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/upload/v1beta/files') && method === 'POST') {
        uploadCalls += 1;
        return new Response(
          JSON.stringify({
            file: {
              name: `files/nb21_ref_${uploadCalls}`,
              uri: `https://generativelanguage.googleapis.com/v1beta/files/nb21_ref_${uploadCalls}`,
              mimeType: 'image/png',
              state: 'ACTIVE',
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes('/v1beta/interactions?') && method === 'POST') {
        capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: 'inter_nb21_files_01',
            status: 'completed',
            outputs: [
              {
                type: 'image',
                mime_type: 'image/png',
                data: outPngBytes.toString('base64'),
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response(`Unexpected ${method} ${url}`, { status: 404 });
    };

    const outPath = path.join(dir, 'keyframe-files.png');
    const result = await generateKeyframeNB21({
      apiKey: 'AIzaSyFakeKeyForNb21Files12345678901',
      prompt: 'Studio desk with two reference frames',
      outPath,
      refs: [refA, refB],
      inlineRefLimitBytes: totalSize - 1,
      fetchImpl: mockFetch,
    });

    assert.equal(uploadCalls, 2);
    const inputParts = capturedBody?.input as Array<{
      type: string;
      uri?: string;
      data?: string;
      mime_type?: string;
    }>;
    assert.equal(inputParts.length, 3);
    assert.equal(
      inputParts[1].uri,
      'https://generativelanguage.googleapis.com/v1beta/files/nb21_ref_1'
    );
    assert.equal(inputParts[1].data, undefined);
    assert.equal(
      inputParts[2].uri,
      'https://generativelanguage.googleapis.com/v1beta/files/nb21_ref_2'
    );
    assert.equal(inputParts[2].data, undefined);
    assert.equal(result.interactionId, 'inter_nb21_files_01');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeMetaFile recursively sanitizes secrets inside .meta.json payloads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-meta-redact-'));
  try {
    const outPath = path.join(dir, 'frame.png');
    await generateKeyframeNB21({
      apiKey: 'my-meta-secret-key',
      prompt: 'Desk close-up',
      outPath,
      refs: ['/tmp/ref?key=leak123&name=AIzaSyDummyKey12345678901234567890'],
      previousInteractionId: 'prev-my-meta-secret-key',
      mock: true,
    });

    const rawMeta = fs.readFileSync(getMetaPath(outPath), 'utf8');
    assert.ok(!rawMeta.includes('my-meta-secret-key'));
    assert.ok(!rawMeta.includes('leak123'));
    assert.ok(!rawMeta.includes('AIzaSyDummyKey12345678901234567890'));
    assert.ok(rawMeta.includes('[REDACTED_KEY]'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveStabilizerScriptPath resolves to existing stabilize_cinema_shot.py and dry-run emits v3 plan JSON', () => {
  const scriptPath = resolveStabilizerScriptPath();
  assert.ok(scriptPath.endsWith('stabilize_cinema_shot.py'));
  assert.ok(fs.existsSync(scriptPath));
  assert.equal(typeof hasUvBinary(), 'boolean');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-stab-dry-'));
  try {
    const mockMp4 = path.join(dir, 'raw.mp4');
    const outMp4 = path.join(dir, 'stab.mp4');
    generateMockMp4(mockMp4, 3, '16:9');

    const stdout = execFileSync(
      'python3',
      [
        scriptPath,
        '--in',
        mockMp4,
        '--out',
        outMp4,
        '--deboil',
        'mild',
        '--dry-run',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const plan = JSON.parse(stdout) as Record<string, unknown>;
    assert.equal(plan.version, 'v3');
    assert.equal(plan.deboil, 'mild');
    assert.equal(plan.backend, 'opencv_v3');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stabilizeShot ffmpeg fallback produces valid MP4 and writes .stab.json audit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-stab-ffmpeg-'));
  try {
    const mockMp4 = path.join(dir, 'raw.mp4');
    const stabMp4 = path.join(dir, 'stab.mp4');
    const auditJsonPath = path.join(dir, 'stab.stab.json');
    generateMockMp4(mockMp4, 3, '16:9');

    const summary = stabilizeShot({
      inPath: mockMp4,
      outPath: stabMp4,
      auditJsonPath,
      mode: 'ffmpeg',
      deboil: 'mild',
    });

    assert.equal(summary.backend, 'ffmpeg_fallback');
    assert.equal(summary.deboil, 'mild');
    assert.equal(summary.version, 'v3');
    assert.ok(fs.existsSync(stabMp4) && fs.statSync(stabMp4).size > 1000);
    assert.ok(fs.existsSync(auditJsonPath));

    const audit = JSON.parse(
      fs.readFileSync(auditJsonPath, 'utf8')
    ) as Record<string, unknown>;
    assert.equal(audit.backend, 'ffmpeg_fallback');
    assert.equal(audit.deboil, 'mild');
    assert.equal(audit.version, 'v3');

    // Verify valid MP4 via ffprobe
    const probe = JSON.parse(
      execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_streams',
          '-of',
          'json',
          stabMp4,
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      )
    ) as { streams?: Array<{ codec_type?: string }> };
    assert.ok(
      probe.streams?.some((s) => s.codec_type === 'video'),
      'expected video stream in stabilized MP4'
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stabilizeShot handles enabled=false bypass and throws actionable error for mode=opencv without uv', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-stab-opts-'));
  try {
    const mockMp4 = path.join(dir, 'raw.mp4');
    const bypassMp4 = path.join(dir, 'bypass.mp4');
    const bypassAudit = path.join(dir, 'bypass.stab.json');
    generateMockMp4(mockMp4, 3, '16:9');

    const bypassSummary = stabilizeShot({
      inPath: mockMp4,
      outPath: bypassMp4,
      auditJsonPath: bypassAudit,
      enabled: false,
    });

    assert.equal(bypassSummary.backend, 'bypass');
    assert.equal(bypassSummary.enabled, false);
    assert.ok(fs.existsSync(bypassMp4));
    assert.equal(
      fs.statSync(bypassMp4).size,
      fs.statSync(mockMp4).size
    );
    const written = JSON.parse(
      fs.readFileSync(bypassAudit, 'utf8')
    ) as Record<string, unknown>;
    assert.equal(written.backend, 'bypass');
    assert.equal(written.enabled, false);

    assert.throws(
      () =>
        stabilizeShot({
          inPath: mockMp4,
          outPath: path.join(dir, 'opencv.mp4'),
          mode: 'opencv',
          deboil: 'mild',
          hasUv: () => false,
        }),
      /uv is required for stabilize\.mode="opencv"/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runDoctorCommand reports Cinema Studio GEMINI_API_KEY and uv diagnostics without leaking secrets', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-cinema-doctor-'));
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevElevenKey = process.env.ELEVENLABS_API_KEY;
  const origConsoleLog = console.log;

  const captureDoctorOutput = async (): Promise<string> => {
    const lines: string[] = [];
    console.log = (...args: unknown[]) => {
      lines.push(args.map((a) => String(a)).join(' '));
    };
    try {
      await runDoctorCommand({ cwd: dir });
    } finally {
      console.log = origConsoleLog;
    }
    return lines.join('\n');
  };

  try {
    // Provide minimal Remotion package stubs so doctor completes without throwing
    fs.mkdirSync(path.join(dir, 'node_modules', 'remotion'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'node_modules', 'remotion', 'package.json'),
      JSON.stringify({ name: 'remotion', version: '4.0.0' })
    );
    fs.mkdirSync(path.join(dir, 'node_modules', '@remotion', 'cli'), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(dir, 'node_modules', '@remotion/cli', 'package.json'),
      JSON.stringify({ name: '@remotion/cli', version: '4.0.0' })
    );

    delete process.env.GEMINI_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;

    // 1. Without GEMINI_API_KEY -> warn (non-blocking) + uv check
    const missingOutput = await captureDoctorOutput();
    assert.match(missingOutput, /Gemini API Key \(Cinema Studio\)/);
    assert.match(missingOutput, /--mock and --dry-run work without it/);
    assert.match(missingOutput, /uv Python Runner \(Cinema Stabilizer v3\)/);
    if (hasUvBinary()) {
      assert.match(missingOutput, /OpenCV 6-DOF \+ DIS stabilizer enabled/);
    } else {
      assert.match(missingOutput, /FFmpeg fallback/);
    }

    // 2. With real-looking GEMINI_API_KEY in .env.local -> ok, key value NEVER printed
    const secretValue = 'AIzaSyDoctorSecretTestValue987654321';
    fs.writeFileSync(
      path.join(dir, '.env.local'),
      `GEMINI_API_KEY=${secretValue}\n`,
      'utf8'
    );
    delete process.env.GEMINI_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;

    const configuredOutput = await captureDoctorOutput();
    assert.match(configuredOutput, /✅\s+Gemini API Key \(Cinema Studio\)/);
    assert.match(configuredOutput, /uv Python Runner \(Cinema Stabilizer v3\)/);
    assert.ok(
      !configuredOutput.includes(secretValue),
      'GEMINI_API_KEY value must NEVER be printed by doctor'
    );
  } finally {
    console.log = origConsoleLog;
    if (prevGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    }
    if (prevElevenKey === undefined) {
      delete process.env.ELEVENLABS_API_KEY;
    } else {
      process.env.ELEVENLABS_API_KEY = prevElevenKey;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
