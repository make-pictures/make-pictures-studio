import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';
import dotenv from 'dotenv';
import {
  DEFAULT_ELEVENLABS_MODEL_ID,
  getDefaultVoiceIdForLang,
} from '@make-pictures/remotion/audio/voices';
import { auditStudioAudioLifetimes } from '../audio/audit-audio-tags';
import { hasUvBinary } from '../cinema/stabilizer';
import { isMissingGeminiApiKey } from '../utils/gemini-env';
import { discoverAudioManifests } from './audio';
import {
  findInstalledPackageJson,
  loadMakePicturesConfig,
  resolveWorkspaceContext,
} from './workspace-paths';

export interface DoctorCommandOptions {
  cwd?: string;
  dir?: string;
  setup?: boolean;
}

interface CheckResult {
  name: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
}

function formatIcon(status: CheckResult['status']): string {
  if (status === 'ok') return '✅';
  if (status === 'warn') return '⚠️ ';
  return '❌';
}

/**
 * Runs environment health checks for Node.js, FFmpeg, `.env.local` / ElevenLabs API,
 * `audio.json` manifests, Remotion Studio/Renderer, and AI skills.
 */
export async function runDoctorCommand(
  options: DoctorCommandOptions = {}
): Promise<void> {
  const { rootDir, studioDir, dirRel } = resolveWorkspaceContext({
    cwd: options.cwd,
    dir: options.dir,
  });
  const config = loadMakePicturesConfig(studioDir, rootDir);

  const envLocalPath = path.join(rootDir, '.env.local');
  const envExamplePath = path.join(rootDir, '.env.example');

  console.log('==============================================================');
  console.log(' 🎬 make.pictures — Remotion Toolkit Environment Doctor');
  console.log('    https://make.pictures');
  console.log('==============================================================\n');

  const results: CheckResult[] = [];

  // 1. Node.js version check
  const nodeVersion = process.versions.node;
  const major = Number(nodeVersion.split('.')[0] ?? 0);
  if (major >= 18) {
    results.push({
      name: 'Node.js Runtime',
      status: 'ok',
      detail: `v${nodeVersion} (required >= 18.0.0)`,
    });
  } else {
    results.push({
      name: 'Node.js Runtime',
      status: 'fail',
      detail: `v${nodeVersion} — please upgrade to Node.js 18 or 22+`,
    });
  }

  // 2. FFmpeg binary check
  try {
    const ffmpegOut = execFileSync('ffmpeg', ['-version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const firstLine = ffmpegOut.split('\n')[0]?.trim() ?? 'ffmpeg found';
    results.push({
      name: 'FFmpeg Audio/Video Engine',
      status: 'ok',
      detail: firstLine,
    });
  } catch {
    results.push({
      name: 'FFmpeg Audio/Video Engine',
      status: 'warn',
      detail:
        'ffmpeg not found in PATH — install via `brew install ffmpeg` (macOS), `sudo apt install ffmpeg` (Linux), or `winget install Gyan.FFmpeg` (Windows)',
    });
  }

  // 3. .env.local & ElevenLabs API Key check
  if (!fs.existsSync(envLocalPath) && options.setup) {
    if (fs.existsSync(envExamplePath)) {
      fs.copyFileSync(envExamplePath, envLocalPath);
      try {
        fs.chmodSync(envLocalPath, 0o600);
      } catch {
        // Ignore chmod failures on filesystems that do not support POSIX modes
      }
    } else {
      const defaultVoice = getDefaultVoiceIdForLang(config.lang);
      const envLines = [
        'ELEVENLABS_API_KEY=your_elevenlabs_api_key_here',
        `ELEVENLABS_VOICE_ID=${defaultVoice}`,
        `ELEVENLABS_MODEL_ID=${DEFAULT_ELEVENLABS_MODEL_ID}`,
      ];
      if (config.track === 'cinema') {
        envLines.push('GEMINI_API_KEY=your_gemini_api_key_here');
      }
      fs.writeFileSync(envLocalPath, `${envLines.join('\n')}\n`, { mode: 0o600 });
    }
    console.log('📄 Created `.env.local` template.\n');
  }

  dotenv.config({ path: envLocalPath });
  dotenv.config({ path: path.join(rootDir, '.env') });

  const apiKey = process.env.ELEVENLABS_API_KEY?.trim() ?? '';
  const hasEnvLocal = fs.existsSync(envLocalPath);
  const isPlaceholder =
    !apiKey ||
    apiKey === 'your_elevenlabs_api_key_here' ||
    apiKey === 'twoj_klucz_api_elevenlabs';

  if (!hasEnvLocal && isPlaceholder) {
    results.push({
      name: 'Environment File (.env.local)',
      status: 'warn',
      detail:
        'Missing `.env.local`. Run `npx make-pictures onboard` (or use `audio --mock` for offline mode).',
    });
  } else if (isPlaceholder) {
    results.push({
      name: 'ElevenLabs API Key',
      status: 'warn',
      detail:
        '`ELEVENLABS_API_KEY` in `.env.local` is set to placeholder. Use `--mock` until connected.',
    });
  } else {
    try {
      const client = new ElevenLabsClient({ apiKey });
      const userResponse = await client.user.get();
      const tier = userResponse.subscription?.tier ?? 'active';
      const charCount = userResponse.subscription?.characterCount ?? 0;
      const charLimit = userResponse.subscription?.characterLimit ?? 0;
      results.push({
        name: 'ElevenLabs API Connection',
        status: 'ok',
        detail: `Connected! Plan: ${tier} (${charCount.toLocaleString()} / ${charLimit.toLocaleString()} characters used)`,
      });
    } catch {
      try {
        const client = new ElevenLabsClient({ apiKey });
        const voices = await client.voices.getAll();
        results.push({
          name: 'ElevenLabs API Connection',
          status: 'ok',
          detail: `Connected! (${voices.voices?.length ?? 0} voices available)`,
        });
      } catch (innerErr) {
        const msg =
          innerErr instanceof Error ? innerErr.message : String(innerErr);
        results.push({
          name: 'ElevenLabs API Connection',
          status: 'warn',
          detail: `API key present, but live check could not complete (${msg.slice(
            0,
            90
          )}). Offline \`--mock\` remains available.`,
        });
      }
    }
  }

  // 4. Audio manifests (`<videosDir>/*/audio.json`) & Audio Tag Pool Safety
  const audioManifests = discoverAudioManifests(studioDir, config.videosDir);
  if (audioManifests.length > 0) {
    try {
      let totalScenes = 0;
      for (const m of audioManifests) {
        const parsed = JSON.parse(fs.readFileSync(m.manifestPath, 'utf8')) as {
          scenes?: unknown[];
        };
        totalScenes += Array.isArray(parsed.scenes) ? parsed.scenes.length : 0;
      }
      results.push({
        name: 'Audio Manifests (audio.json)',
        status: 'ok',
        detail: `${audioManifests.length} video(s) in ${config.videosDir} (${totalScenes} scenes @ ${config.fps} FPS)`,
      });

      const audioWarnings = auditStudioAudioLifetimes(studioDir);
      if (audioWarnings.length === 0) {
        results.push({
          name: 'Audio Tag Pool Safety',
          status: 'ok',
          detail:
            'All <Audio /> sequences specify finite lifetimes (no <Html5Audio /> tag leaks)',
        });
      } else {
        const first = audioWarnings[0];
        const relFile = path.relative(rootDir, first.filePath);
        results.push({
          name: 'Audio Tag Pool Safety',
          status: 'warn',
          detail: `${audioWarnings.length} unbounded <Sequence><Audio /></Sequence> block(s) (e.g. ${relFile}:${first.line}) — add \`durationInFrames\` or use \`<VoiceoverTrack />\``,
        });
      }
    } catch (err) {
      results.push({
        name: 'Audio Manifests (audio.json)',
        status: 'fail',
        detail: `Invalid JSON in audio.json: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    }
  } else {
    results.push({
      name: 'Audio Manifests (audio.json)',
      status: 'warn',
      detail: `No audio.json found yet in ${config.videosDir}. Run \`npx make-pictures new hello-studio${dirRel !== '.' ? ` --dir=${dirRel}` : ''}\` to scaffold one.`,
    });
  }

  // 5. Remotion CLI & Entrypoint check
  const remotionPkgPath = findInstalledPackageJson(rootDir, 'remotion');
  const cliPkgPath = findInstalledPackageJson(rootDir, '@remotion/cli');
  if (remotionPkgPath && cliPkgPath) {
    const remotionPkg = JSON.parse(
      fs.readFileSync(remotionPkgPath, 'utf8')
    ) as { version?: string };
    const remotionVer = remotionPkg.version ?? '4.x';
    const configuredEntry = path.resolve(studioDir, config.entryPoint);
    const foundEntry = fs.existsSync(configuredEntry)
      ? configuredEntry
      : [
          path.join(studioDir, 'src', 'index.ts'),
          path.join(studioDir, 'src', 'index.tsx'),
          path.join(rootDir, 'src', 'index.ts'),
        ].find((p) => fs.existsSync(p));

    results.push({
      name: 'Remotion Studio & Renderer',
      status: foundEntry ? 'ok' : 'warn',
      detail: foundEntry
        ? `Remotion v${remotionVer} ready (entry: ${path.relative(rootDir, foundEntry)})`
        : `Remotion v${remotionVer} installed (no entry found at ${config.entryPoint}; run \`npx make-pictures init\`)`,
    });
  } else {
    results.push({
      name: 'Remotion Studio & Renderer',
      status: 'fail',
      detail: 'Missing `remotion` or `@remotion/cli`. Run `npm install remotion @remotion/cli`.',
    });
  }

  // 6. @make-pictures/remotion & AI Skills check
  const mpRemotionPkg = findInstalledPackageJson(
    rootDir,
    '@make-pictures/remotion'
  );
  const isMonorepo = fs.existsSync(
    path.join(rootDir, 'packages', 'remotion', 'src', 'index.ts')
  );
  if (mpRemotionPkg || isMonorepo) {
    results.push({
      name: '@make-pictures/remotion',
      status: 'ok',
      detail: isMonorepo
        ? 'Monorepo source (packages/remotion/src)'
        : 'Installed in node_modules/@make-pictures/remotion',
    });
  } else {
    results.push({
      name: '@make-pictures/remotion',
      status: 'warn',
      detail:
        'Not installed yet. Run `npm install @make-pictures/remotion` to use visual kits & StyleLab.',
    });
  }

  // 6b. AI Director Skills & AGENTS.md check
  const hasAgentsMd = fs.existsSync(path.join(rootDir, 'AGENTS.md'));
  const hasSkillsDir =
    fs.existsSync(path.join(rootDir, '.agents', 'skills')) ||
    fs.existsSync(path.join(rootDir, 'skills'));
  if (hasAgentsMd && hasSkillsDir) {
    results.push({
      name: 'AI Director Skills & AGENTS.md',
      status: 'ok',
      detail: 'AGENTS.md and bundled make.pictures skills present',
    });
  } else {
    results.push({
      name: 'AI Director Skills & AGENTS.md',
      status: 'warn',
      detail: 'Missing AGENTS.md or .agents/skills/ — run `npx make-pictures init` to sync skills',
    });
  }

  // 7. Cinema Studio diagnostics (Gemini API Key & uv OpenCV v4 stabilizer)
  const isGeminiPlaceholder = isMissingGeminiApiKey(process.env.GEMINI_API_KEY);
  const isCinemaTrack = config.track === 'cinema';
  const isMotionOnlyTrack = config.track === 'motion';
  if (!isGeminiPlaceholder) {
    results.push({
      name: 'Gemini API Key (Track 2 Cinema)',
      status: 'ok',
      detail: 'Configured in environment/.env.local (Nano Banana 3 + Gemini Omni enabled)',
    });
  } else if (isMotionOnlyTrack) {
    results.push({
      name: 'Gemini API Key (Track 2 Cinema)',
      status: 'ok',
      detail: 'Not required for Track 1 (Motion); add anytime from https://aistudio.google.com/apikey to unlock Cinema',
    });
  } else {
    results.push({
      name: 'Gemini API Key (Track 2 Cinema)',
      status: 'warn',
      detail: isCinemaTrack
        ? 'Required for active Track 2 (Cinema) — get a key at https://aistudio.google.com/apikey and add GEMINI_API_KEY to .env.local'
        : 'Optional — needed only for Track 2 (Cinema: Nano Banana 3 + Omni); --mock and --dry-run work without it',
    });
  }

  if (hasUvBinary()) {
    results.push({
      name: 'uv Python Runner (Cinema Stabilizer v4)',
      status: 'ok',
      detail: 'OpenCV 6-DOF + Ghost-Free Freeze + DIS MC-DeBoil + Polygonal Locks enabled',
    });
  } else if (!isMotionOnlyTrack) {
    results.push({
      name: 'uv Python Runner (Cinema Stabilizer v4)',
      status: 'warn',
      detail:
        'Optional — Cinema stabilization will automatically use FFmpeg fallback',
    });
  }

  for (const r of results) {
    console.log(`${formatIcon(r.status)} ${r.name.padEnd(30)} ${r.detail}`);
  }

  const hasFailures = results.some((r) => r.status === 'fail');
  console.log('\n--------------------------------------------------------------');
  if (hasFailures) {
    throw new Error('Some required environment checks failed.');
  }

  const dirFlag = dirRel !== '.' ? ` --dir=${dirRel}` : '';
  const motionReady = !isPlaceholder;
  const cinemaReady = !isPlaceholder && !isGeminiPlaceholder;

  console.log('🎬 Production Track Readiness:');
  if (config.track) {
    console.log(
      `   • Active Track:        ${config.track === 'cinema' ? 'Track 2 — Cinema' : 'Track 1 — Motion'} (make-pictures.json)`
    );
  }
  console.log(
    `   ${motionReady ? '✅' : '⚠️ '} Track 1 — Motion   (Code 2D/2.5D/3D + ElevenLabs): ${motionReady ? 'READY' : 'Add ELEVENLABS_API_KEY (or use --mock)'}`
  );
  console.log(
    `   ${cinemaReady ? '✅' : '⚠️ '} Track 2 — Cinema   (Nano Banana 3 + Omni + ElevenLabs): ${
      cinemaReady
        ? 'READY'
        : isPlaceholder && isGeminiPlaceholder
          ? 'Add ELEVENLABS_API_KEY + GEMINI_API_KEY (https://aistudio.google.com/apikey)'
          : isGeminiPlaceholder
            ? 'Add GEMINI_API_KEY from Google AI Studio (https://aistudio.google.com/apikey)'
            : 'Add ELEVENLABS_API_KEY'
    }`
  );
  console.log('\n🚀 Next steps:');
  console.log('   1. Guided setup (pick track):  npx make-pictures onboard');
  console.log(
    dirRel !== '.'
      ? `   2. Launch Remotion Studio:     npx make-pictures studio${dirFlag}`
      : '   2. Launch Remotion Studio:     npx remotion studio'
  );
  if (config.track === 'motion') {
    console.log(`   3. Track 1 (Motion) new film:  npx make-pictures new my-film${dirFlag}`);
  } else if (config.track === 'cinema') {
    console.log(`   3. Track 2 (Cinema) new film:  npx make-pictures cinema init my-film${dirFlag}`);
    console.log(`   4. Track 1 (Motion) new film:  npx make-pictures new my-film${dirFlag}  (also available)`);
  } else {
    console.log(`   3. Track 1 (Motion) new film:  npx make-pictures new my-film${dirFlag}`);
    console.log(`   4. Track 2 (Cinema) new film:  npx make-pictures cinema init my-film${dirFlag}`);
  }
}
