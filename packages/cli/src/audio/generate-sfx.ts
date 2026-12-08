import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';
import type {
  SfxAssetSpec,
  SfxFallbackPreset,
} from '@make-pictures/remotion/types';
import { assertSafeIdSegment, execFfmpegChecked } from '../utils/cli-helpers';

export interface GeneratedSfxMetadata {
  id: string;
  prompt: string;
  provider: 'elevenlabs-sfx' | 'procedural-fallback';
  specHash: string;
  audioFile: string;
  durationSeconds: number;
  loop: boolean;
  generatedAt: string;
}

export interface GenerateSfxOptions {
  outputDir: string;
  /** Public-relative prefix before `<id>.mp3`, e.g. `audio/<slug>/sfx` or `sfx` */
  publicRelPrefix: string;
  useLiveApi: boolean;
  force?: boolean;
  apiKey?: string;
}

const PROCEDURAL_SFX_PRESETS: Record<
  SfxFallbackPreset,
  { filter: string; defaultDuration: number }
> = {
  whoosh: {
    filter:
      'aevalsrc=0.14*sin(2*PI*(140+280*t)*t)*exp(-4.5*t):s=44100:d=0.4',
    defaultDuration: 0.4,
  },
  pop: {
    filter:
      'aevalsrc=0.18*sin(2*PI*(520-260*t)*t)*exp(-18*t):s=44100:d=0.16',
    defaultDuration: 0.16,
  },
  click: {
    filter: 'aevalsrc=0.15*sin(2*PI*1100*t)*exp(-35*t):s=44100:d=0.08',
    defaultDuration: 0.08,
  },
  chime: {
    filter:
      'aevalsrc=0.14*(sin(2*PI*523.25*t)*exp(-2.8*t)+0.8*sin(2*PI*783.99*max(0\\,t-0.08))*exp(-2.5*max(0\\,t-0.08))+0.7*sin(2*PI*1046.5*max(0\\,t-0.16))*exp(-2.2*max(0\\,t-0.16))):s=44100:d=1.1',
    defaultDuration: 1.1,
  },
  wind: {
    filter:
      'anoisesrc=d=1.8:c=pink:r=44100:a=0.12,bandpass=f=680:w=520,afade=t=in:st=0:d=0.25,afade=t=out:st=1.2:d=0.6',
    defaultDuration: 1.8,
  },
  impact: {
    filter:
      'aevalsrc=0.26*(sin(2*PI*(95-55*min(1\\,t*3))*t)*exp(-4.2*t)+0.35*sin(2*PI*190*t)*exp(-9*t)):s=44100:d=0.85',
    defaultDuration: 0.85,
  },
  'ambient-hum': {
    filter:
      'aevalsrc=0.06*(sin(2*PI*65.41*t)+0.6*sin(2*PI*130.81*t+0.2*sin(2*PI*0.3*t))+0.3*sin(2*PI*196*t)):s=44100:d=4.0,lowpass=f=900,afade=t=in:st=0:d=0.3,afade=t=out:st=3.7:d=0.3',
    defaultDuration: 4.0,
  },
};

export function computeSfxSpecHash(spec: SfxAssetSpec): string {
  const canonical = JSON.stringify({
    id: spec.id,
    prompt: spec.prompt,
    durationSeconds: spec.durationSeconds ?? null,
    loop: spec.loop ?? false,
    promptInfluence: spec.promptInfluence ?? 0.35,
    fallbackPreset: spec.fallbackPreset ?? null,
    customFfmpegFilter: spec.customFfmpegFilter ?? null,
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function inferPresetFromPrompt(prompt: string): SfxFallbackPreset {
  const lower = prompt.toLowerCase();
  if (/whoosh|swoosh|swipe|transition|pan/.test(lower)) return 'whoosh';
  if (/click|tap|key|switch|snap/.test(lower)) return 'click';
  if (/pop|bubble|card/.test(lower)) return 'pop';
  if (/chime|bell|sparkle|ding|magic|success/.test(lower)) return 'chime';
  if (/wind|breeze|paper|air/.test(lower)) return 'wind';
  if (/impact|boom|hit|thud|slam|drop/.test(lower)) return 'impact';
  if (/hum|drone|room|ambient|atmosphere/.test(lower)) return 'ambient-hum';
  return 'pop';
}

async function streamToBuffer(
  stream: ReadableStream<Uint8Array>
): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks);
}

/**
 * Generates or retrieves a cached Foley/SFX asset via ElevenLabs Sound Effects API
 * (`client.textToSoundEffects.convert`) or procedural `ffmpeg` synthesis fallback.
 */
export async function generateSfxAsset(
  spec: SfxAssetSpec,
  options: GenerateSfxOptions
): Promise<GeneratedSfxMetadata> {
  const safeSpecId = assertSafeIdSegment(spec.id, 'spec.id');
  fs.mkdirSync(options.outputDir, { recursive: true });

  const specHash = computeSfxSpecHash(spec);
  const mp3Path = path.join(options.outputDir, `${safeSpecId}.mp3`);
  const jsonPath = path.join(options.outputDir, `${safeSpecId}.json`);
  const relPrefix = options.publicRelPrefix.replace(/^\/+|\/+$/g, '');
  const audioFile = relPrefix
    ? `${relPrefix}/${safeSpecId}.mp3`
    : `${safeSpecId}.mp3`;

  // SHA-256 Cache Check
  if (!options.force && fs.existsSync(mp3Path) && fs.existsSync(jsonPath)) {
    try {
      const existing = JSON.parse(
        fs.readFileSync(jsonPath, 'utf8')
      ) as GeneratedSfxMetadata;
      const providerMatches =
        !options.useLiveApi || existing.provider === 'elevenlabs-sfx';
      if (existing.specHash === specHash && providerMatches) {
        console.log(
          `  [SFX CACHE]   "${spec.id}" (SHA-256: ${specHash.slice(0, 12)}…) — cache hit.`
        );
        return existing;
      }
    } catch {
      // Regenerate on corrupt cache
    }
  }

  if (options.useLiveApi) {
    try {
      const client = new ElevenLabsClient({
        apiKey: options.apiKey || process.env.ELEVENLABS_API_KEY?.trim(),
      });

      const clampedDuration =
        spec.durationSeconds !== undefined
          ? Math.max(0.5, Math.min(30, spec.durationSeconds))
          : undefined;

      console.log(
        `  [ELEVENLABS SFX] Generating "${spec.id}" (${spec.prompt.slice(0, 56)}…)`
      );

      const audioStream = await client.textToSoundEffects.convert({
        text: spec.prompt,
        ...(clampedDuration !== undefined
          ? { durationSeconds: clampedDuration }
          : {}),
        ...(spec.loop !== undefined ? { loop: spec.loop } : {}),
        promptInfluence: spec.promptInfluence ?? 0.35,
      });

      const rawBuffer = await streamToBuffer(audioStream);
      const rawTmpPath = `${mp3Path}.raw.mp3`;
      fs.writeFileSync(rawTmpPath, rawBuffer);

      try {
        const postFilter = spec.loop
          ? 'alimiter=limit=0.95'
          : 'alimiter=limit=0.95,apad=pad_dur=0.06';

        execFfmpegChecked(
          [
            '-y',
            '-i',
            rawTmpPath,
            '-af',
            postFilter,
            '-c:a',
            'libmp3lame',
            '-q:a',
            '2',
            mp3Path,
          ],
          { stdio: 'ignore' }
        );
      } finally {
        if (fs.existsSync(rawTmpPath)) {
          try {
            fs.unlinkSync(rawTmpPath);
          } catch {
            // ignore cleanup error
          }
        }
      }

      const metadata: GeneratedSfxMetadata = {
        id: spec.id,
        prompt: spec.prompt,
        provider: 'elevenlabs-sfx',
        specHash,
        audioFile,
        durationSeconds: clampedDuration ?? 1.0,
        loop: Boolean(spec.loop),
        generatedAt: new Date().toISOString(),
      };
      fs.writeFileSync(jsonPath, JSON.stringify(metadata, null, 2), 'utf8');
      console.log(`  [SFX SAVED]   ${audioFile} (ElevenLabs SFX API)`);
      return metadata;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.warn(
        `  [SFX FALLBACK] ElevenLabs SFX API unavailable (${reason}). Using procedural synth…`
      );
    }
  }

  const presetKey = spec.fallbackPreset ?? inferPresetFromPrompt(spec.prompt);
  const preset =
    PROCEDURAL_SFX_PRESETS[presetKey] ?? PROCEDURAL_SFX_PRESETS.pop;
  const durationSec = spec.durationSeconds ?? preset.defaultDuration;
  const lavfiFilter = spec.customFfmpegFilter ?? preset.filter;

  execFfmpegChecked(
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      lavfiFilter,
      '-t',
      String(Math.max(0.05, durationSec)),
      '-c:a',
      'libmp3lame',
      '-q:a',
      '2',
      mp3Path,
    ],
    { stdio: 'ignore' }
  );

  const fallbackMeta: GeneratedSfxMetadata = {
    id: spec.id,
    prompt: spec.prompt,
    provider: 'procedural-fallback',
    specHash,
    audioFile,
    durationSeconds: durationSec,
    loop: Boolean(spec.loop),
    generatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(jsonPath, JSON.stringify(fallbackMeta, null, 2), 'utf8');
  console.log(`  [SFX SAVED]   ${audioFile} (procedural "${presetKey}")`);
  return fallbackMeta;
}
