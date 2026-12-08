import fs from 'node:fs';
import path from 'node:path';
import type {
  AudioCueRef,
  CinemaProjectConfig,
  CinemaScene,
  CinemaShot,
  SetBible,
} from '../schemas';
import { extractExportedJson } from './shared';

export interface ReviewHtmlOptions {
  scene: CinemaScene;
  setBible?: SetBible;
  project?: CinemaProjectConfig;
  sceneOutDir: string;
  productionDir?: string;
  title?: string;
}

interface VoiceoverWordEntry {
  word: string;
  start: number;
  end: number;
}

interface VoiceoverManifestEntry {
  sceneId?: string;
  text?: string;
  audioFile?: string;
  durationInSeconds?: number;
  words?: VoiceoverWordEntry[];
}

interface StabMetricsJson {
  backend?: string;
  camera_mode?: string;
  bg_freeze?: number;
  mc_deboil?: string;
  residual_adj_tx_std_px?: number;
  residual_corner_jitter_max_px?: number;
  residual_corner_jitter_mean_px?: number;
  mad_reduction_pct?: number;
  moving_zone_ghost_p99?: number;
  [key: string]: unknown;
}

export function escapeHtml(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readStabMetrics(stabJsonPath: string): StabMetricsJson | null {
  if (!fs.existsSync(stabJsonPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(stabJsonPath, 'utf8')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as StabMetricsJson;
    }
    return null;
  } catch {
    return null;
  }
}

function formatNumber(value: unknown, digits = 2): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value.toFixed(digits);
}

function renderStateBadges(
  label: string,
  state?: Record<string, string>
): string {
  if (!state || Object.keys(state).length === 0) return '';
  const badges = Object.entries(state)
    .map(
      ([k, v]) =>
        `<span class="badge badge-state"><span class="badge-key">${escapeHtml(
          k
        )}:</span> ${escapeHtml(v)}</span>`
    )
    .join('');
  return `<div class="badge-row"><span class="row-label">${escapeHtml(
    label
  )}</span>${badges}</div>`;
}

function readVoiceoverManifest(
  productionDir?: string
): Record<string, VoiceoverManifestEntry> | null {
  if (!productionDir) return null;
  const manifestPath = path.join(
    productionDir,
    'generated',
    'audio-manifest.ts'
  );
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const source = fs.readFileSync(manifestPath, 'utf8');
    return extractExportedJson<Record<string, VoiceoverManifestEntry>>(
      source,
      'VOICEOVER_MANIFEST'
    );
  } catch {
    return null;
  }
}

function findVoiceoverManifestEntry(
  manifest: Record<string, VoiceoverManifestEntry>,
  cue: AudioCueRef
): VoiceoverManifestEntry | null {
  if (cue.clipId) {
    const cleanId = cue.clipId.trim().replace(/\.mp3$/i, '');
    if (manifest[cleanId]) return manifest[cleanId];
  }
  if (cue.path) {
    const targetBase = path.basename(cue.path.trim());
    for (const entry of Object.values(manifest)) {
      if (entry.audioFile && path.basename(entry.audioFile) === targetBase) {
        return entry;
      }
    }
  }
  return null;
}

/**
 * Formats ElevenLabs word timestamps from `VOICEOVER_MANIFEST` into copy-pasteable
 * `[start-end]` dialogue snippets offset by each cue's `offsetSec` for Omni lip-sync prompts.
 */
export function buildTimecodedDialogueLines(
  voiceovers: readonly AudioCueRef[],
  manifest: Record<string, VoiceoverManifestEntry> | null
): Array<{ label: string; timecodedLine: string }> {
  if (!manifest || voiceovers.length === 0) return [];

  const results: Array<{ label: string; timecodedLine: string }> = [];
  for (const cue of voiceovers) {
    const entry = findVoiceoverManifestEntry(manifest, cue);
    if (!entry) continue;

    const offset = cue.offsetSec ?? 0;
    const label = cue.clipId ?? path.basename(cue.path ?? 'vo');
    const words = Array.isArray(entry.words)
      ? entry.words.filter(
          (w) =>
            typeof w?.word === 'string' &&
            w.word.trim().length > 0 &&
            !/^\[[^\]]+\]$/.test(w.word.trim()) &&
            typeof w.start === 'number' &&
            typeof w.end === 'number'
        )
      : [];

    if (words.length > 0) {
      const phrases: Array<{ start: number; end: number; text: string }> = [];
      let curWords: string[] = [];
      let curStart = words[0].start;
      let curEnd = words[0].end;

      const flush = () => {
        if (curWords.length === 0) return;
        phrases.push({
          start: curStart + offset,
          end: curEnd + offset,
          text: curWords.join(' '),
        });
        curWords = [];
      };

      for (let i = 0; i < words.length; i += 1) {
        const w = words[i];
        const prev = i > 0 ? words[i - 1] : null;
        const pauseGap = prev ? w.start - prev.end : 0;

        if (curWords.length > 0 && pauseGap >= 0.35) {
          flush();
          curStart = w.start;
        }
        if (curWords.length === 0) {
          curStart = w.start;
        }
        curWords.push(w.word.trim());
        curEnd = w.end;

        if (/[.!?…—]$/.test(w.word.trim())) {
          flush();
        }
      }
      flush();

      const timecodedLine = phrases
        .map(
          (p) =>
            `[${p.start.toFixed(2)}-${p.end.toFixed(2)}s] "${p.text}"`
        )
        .join(' ');
      if (timecodedLine) {
        results.push({ label, timecodedLine });
      }
    } else if (entry.text?.trim()) {
      const dur =
        typeof entry.durationInSeconds === 'number' &&
        Number.isFinite(entry.durationInSeconds)
          ? entry.durationInSeconds
          : 0;
      const endSec = offset + dur;
      results.push({
        label,
        timecodedLine: `[${offset.toFixed(2)}-${endSec.toFixed(2)}s] "${entry.text.trim()}"`,
      });
    }
  }
  return results;
}

function renderStabBadge(metrics: StabMetricsJson | null): string {
  if (!metrics) return '';
  const parts: string[] = [];
  if (metrics.backend) {
    parts.push(
      `<span class="badge badge-stab">backend: ${escapeHtml(
        metrics.backend
      )}</span>`
    );
  }
  if (metrics.camera_mode) {
    parts.push(
      `<span class="badge badge-stab">camera: ${escapeHtml(
        metrics.camera_mode
      )}</span>`
    );
  }
  const bgFreeze = formatNumber(metrics.bg_freeze, 2);
  if (bgFreeze !== null) {
    parts.push(
      `<span class="badge badge-stab">bgFreeze: ${escapeHtml(bgFreeze)}</span>`
    );
  }
  if (metrics.mc_deboil) {
    parts.push(
      `<span class="badge badge-stab">mcDeboil: ${escapeHtml(
        metrics.mc_deboil
      )}</span>`
    );
  }
  const txStd = formatNumber(metrics.residual_adj_tx_std_px, 4);
  if (txStd !== null) {
    parts.push(
      `<span class="badge badge-stab">tx std: ${escapeHtml(txStd)} px</span>`
    );
  }
  const jitter = formatNumber(metrics.residual_corner_jitter_max_px, 2);
  if (jitter !== null) {
    parts.push(
      `<span class="badge badge-stab">max jitter: ${escapeHtml(
        jitter
      )} px</span>`
    );
  }
  const mad = formatNumber(metrics.mad_reduction_pct, 1);
  if (mad !== null) {
    parts.push(
      `<span class="badge badge-stab">MAD reduction: ${escapeHtml(
        mad
      )}%</span>`
    );
  }
  const ghost = formatNumber(metrics.moving_zone_ghost_p99, 2);
  if (ghost !== null) {
    parts.push(
      `<span class="badge badge-stab">ghost p99: ${escapeHtml(ghost)}</span>`
    );
  }
  if (parts.length === 0) return '';
  return `<div class="badge-row"><span class="row-label">Stabilization</span>${parts.join(
    ''
  )}</div>`;
}

function renderAudioCueItems(kind: string, cues: readonly AudioCueRef[]): string {
  if (cues.length === 0) return '';
  return cues
    .map((cue) => {
      const target = cue.clipId ? `clipId: ${cue.clipId}` : `path: ${cue.path}`;
      return `<li><span class="cue-kind">${escapeHtml(
        kind
      )}</span> <code>${escapeHtml(target)}</code> <span class="cue-meta">@ ${escapeHtml(
        cue.offsetSec.toFixed(2)
      )}s · gain ${escapeHtml(cue.gain.toFixed(2))}</span></li>`;
    })
    .join('');
}

function renderAudioSection(
  shot: CinemaShot,
  voManifest: Record<string, VoiceoverManifestEntry> | null
): string {
  const a2 = shot.audioA2;
  if (!a2) return '';
  const items: string[] = [];
  const voHtml = renderAudioCueItems('VO', a2.voiceovers ?? []);
  const sfxHtml = renderAudioCueItems('SFX', a2.sfx ?? []);
  if (voHtml) items.push(voHtml);
  if (sfxHtml) items.push(sfxHtml);

  const timecodedLines = buildTimecodedDialogueLines(
    a2.voiceovers ?? [],
    voManifest
  );
  const timecodedHtml =
    timecodedLines.length > 0
      ? `<div class="dialogue-ref">
          <div class="section-label">Timecoded Dialogue Reference (for Omni Lip-Sync motionPrompt)</div>
          <ul class="cue-list">${timecodedLines
            .map(
              (item) =>
                `<li><span class="cue-kind">${escapeHtml(
                  item.label
                )}</span> <code>${escapeHtml(item.timecodedLine)}</code></li>`
            )
            .join('')}</ul>
        </div>`
      : '';

  const metaBadges: string[] = [];
  if (a2.keepOmniFoley !== undefined) {
    const foleyText =
      typeof a2.keepOmniFoley === 'boolean'
        ? a2.keepOmniFoley
          ? 'omni foley: on'
          : 'omni foley: off'
        : `omni foley: gain ${a2.keepOmniFoley.gain}`;
    metaBadges.push(`<span class="badge badge-audio">${escapeHtml(foleyText)}</span>`);
  }
  metaBadges.push(
    `<span class="badge badge-audio">scene music: ${
      a2.useSceneMusic === false ? 'off' : 'on'
    }</span>`
  );

  if (items.length === 0 && metaBadges.length === 0 && !timecodedHtml) return '';
  return `<div class="audio-box">
    <div class="section-label">A2 Audio Cues</div>
    <div class="badge-row">${metaBadges.join('')}</div>
    ${items.length > 0 ? `<ul class="cue-list">${items.join('')}</ul>` : ''}
    ${timecodedHtml}
  </div>`;
}

function renderShotCard(
  shot: CinemaShot,
  sceneOutDir: string,
  voManifest: Record<string, VoiceoverManifestEntry> | null
): string {
  const sid = shot.shotId;
  const startRel = `keyframes/${sid}_start.png`;
  const endRel = `keyframes/${sid}_end.png`;
  const hasStart = fs.existsSync(path.join(sceneOutDir, startRel));
  const hasEnd = fs.existsSync(path.join(sceneOutDir, endRel));

  const finalCandidates = [
    `shots/${sid}_final.mp4`,
    `shots/${sid}_stab.mp4`,
    `shots/${sid}_raw.mp4`,
  ];
  const videoRel = finalCandidates.find((rel) =>
    fs.existsSync(path.join(sceneOutDir, rel))
  );

  const stabMetrics = readStabMetrics(
    path.join(sceneOutDir, 'shots', `${sid}_stab.stab.json`)
  );

  const shotTitle = shot.title ? ` — ${escapeHtml(shot.title)}` : '';

  const startMediaHtml = hasStart
    ? `<figure class="media-tile"><figcaption>Start Keyframe</figcaption><img src="${escapeHtml(
        startRel
      )}" alt="${escapeHtml(sid)} start" loading="lazy" /></figure>`
    : `<div class="media-tile media-placeholder"><div class="placeholder-title">Start Keyframe</div><div class="placeholder-sub">Not generated yet</div></div>`;

  const endMediaHtml =
    shot.mode === 'first_last' || hasEnd
      ? hasEnd
        ? `<figure class="media-tile"><figcaption>End Keyframe</figcaption><img src="${escapeHtml(
            endRel
          )}" alt="${escapeHtml(sid)} end" loading="lazy" /></figure>`
        : `<div class="media-tile media-placeholder"><div class="placeholder-title">End Keyframe</div><div class="placeholder-sub">Pending first_last end frame</div></div>`
      : '';

  const videoMediaHtml = videoRel
    ? `<figure class="media-tile media-video"><figcaption>Shot Video (${escapeHtml(
        path.basename(videoRel)
      )})</figcaption><video controls preload="metadata" src="${escapeHtml(
        videoRel
      )}"></video></figure>`
    : '';

  return `<article class="shot-card" id="shot-${escapeHtml(sid)}">
    <header class="shot-header">
      <div>
        <h2 class="shot-title">${escapeHtml(sid)}${shotTitle}</h2>
      </div>
      <div class="shot-meta">
        <span class="badge badge-mode">${escapeHtml(shot.mode)}</span>
        <span class="badge">${escapeHtml(shot.durationSec)}s</span>
        <span class="badge">angle: ${escapeHtml(shot.cameraAngle)}</span>
        ${
          shot.skipSetTopology
            ? '<span class="badge">skipSetTopology</span>'
            : ''
        }
        ${
          shot.startFromKeyframe
            ? `<span class="badge">from: ${escapeHtml(
                shot.startFromKeyframe
              )}</span>`
            : ''
        }
      </div>
    </header>
    ${renderStateBadges('Location State', shot.locationState)}
    ${renderStateBadges('End Location State', shot.endLocationState)}
    ${renderStabBadge(stabMetrics)}
    <div class="media-grid">
      ${startMediaHtml}
      ${endMediaHtml}
      ${videoMediaHtml}
    </div>
    <div class="prompts">
      <div class="prompt-block">
        <div class="section-label">Start Prompt</div>
        <p>${escapeHtml(
          shot.startPrompt ??
            (shot.startFromKeyframe
              ? `Copied from keyframe: ${shot.startFromKeyframe}`
              : '')
        )}</p>
      </div>
      ${
        shot.endPrompt
          ? `<div class="prompt-block">
        <div class="section-label">End Prompt</div>
        <p>${escapeHtml(shot.endPrompt)}</p>
      </div>`
          : ''
      }
      <div class="prompt-block">
        <div class="section-label">Motion Prompt</div>
        <p>${escapeHtml(shot.motionPrompt)}</p>
      </div>
    </div>
    ${renderAudioSection(shot, voManifest)}
  </article>`;
}

/**
 * Generates a self-contained dark HTML review board for a Cinema scene.
 */
export function generateReviewHtml(opts: ReviewHtmlOptions): string {
  const { scene, project, setBible, sceneOutDir, productionDir } = opts;
  const voManifest = readVoiceoverManifest(productionDir);
  const pageTitle =
    opts.title ||
    scene.title ||
    (project ? `${project.title} — ${scene.sceneId}` : `Cinema Review — ${scene.sceneId}`);

  const masterRel = `${scene.sceneId}-master.mp4`;
  const hasMaster = fs.existsSync(path.join(sceneOutDir, masterRel));
  const aspectRatio = scene.aspectRatio ?? project?.aspectRatio ?? '16:9';

  const masterSection = hasMaster
    ? `<section class="master-panel">
      <div class="section-label">Scene Master Cut (${escapeHtml(masterRel)})</div>
      <video class="master-video" controls preload="metadata" src="${escapeHtml(
        masterRel
      )}"></video>
    </section>`
    : '';

  const shotCards = scene.shots
    .map((shot) => renderShotCard(shot, sceneOutDir, voManifest))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(pageTitle)}</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0f17;
      --surface: #131a26;
      --surface-2: #1a2333;
      --border: #263248;
      --text: #e6edf3;
      --muted: #93a4bd;
      --accent: #60a5fa;
      --green: #34d399;
      --amber: #fbbf24;
      --purple: #c084fc;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 32px 64px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      line-height: 1.5;
    }
    .page-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 18px;
      margin-bottom: 24px;
    }
    .page-header h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 650;
      letter-spacing: -0.01em;
    }
    .header-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .master-panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
      margin-bottom: 24px;
    }
    .master-video {
      width: 100%;
      max-height: 520px;
      border-radius: 8px;
      background: #000;
      margin-top: 10px;
    }
    .shots-list {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .shot-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px 20px;
    }
    .shot-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 12px;
    }
    .shot-title {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
    }
    .shot-meta, .badge-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .badge-row {
      margin-bottom: 10px;
    }
    .row-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-right: 4px;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 12px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
    }
    .badge-mode { border-color: rgba(96, 165, 250, 0.45); color: var(--accent); }
    .badge-state { border-color: rgba(251, 191, 36, 0.4); color: var(--amber); }
    .badge-stab { border-color: rgba(52, 211, 153, 0.45); color: var(--green); }
    .badge-audio { border-color: rgba(192, 132, 252, 0.45); color: var(--purple); }
    .badge-key { opacity: 0.8; }
    .media-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 14px;
      margin: 14px 0;
    }
    .media-tile {
      margin: 0;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
    }
    .media-tile figcaption {
      padding: 8px 10px;
      font-size: 12px;
      color: var(--muted);
      border-bottom: 1px solid var(--border);
    }
    .media-tile img, .media-tile video {
      display: block;
      width: 100%;
      height: auto;
      background: #05080f;
    }
    .media-placeholder {
      min-height: 140px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      color: var(--muted);
      padding: 16px;
      text-align: center;
    }
    .placeholder-title { font-weight: 600; font-size: 13px; color: var(--text); }
    .placeholder-sub { font-size: 12px; margin-top: 4px; }
    .prompts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 12px;
      margin-top: 12px;
    }
    .prompt-block, .audio-box {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px 12px;
    }
    .prompt-block p {
      margin: 6px 0 0;
      font-size: 13px;
      color: #d6e0ec;
      white-space: pre-wrap;
    }
    .audio-box {
      margin-top: 12px;
    }
    .dialogue-ref {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px dashed var(--border);
    }
    .section-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      font-weight: 600;
    }
    .cue-list {
      margin: 8px 0 0;
      padding-left: 18px;
      font-size: 13px;
    }
    .cue-list li { margin: 4px 0; }
    .cue-kind {
      font-weight: 600;
      color: var(--purple);
      margin-right: 4px;
    }
    .cue-meta {
      color: var(--muted);
      font-size: 12px;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      background: rgba(255,255,255,0.06);
      padding: 1px 5px;
      border-radius: 4px;
    }
  </style>
</head>
<body>
  <header class="page-header">
    <div>
      <h1>${escapeHtml(pageTitle)}</h1>
    </div>
    <div class="header-meta">
      ${project ? `<span class="badge">slug: ${escapeHtml(project.slug)}</span>` : ''}
      <span class="badge">scene: ${escapeHtml(scene.sceneId)}</span>
      <span class="badge">aspect: ${escapeHtml(aspectRatio)}</span>
      ${setBible ? `<span class="badge">set: ${escapeHtml(setBible.locationId)}</span>` : ''}
      <span class="badge">shots: ${escapeHtml(scene.shots.length)}</span>
    </div>
  </header>
  ${masterSection}
  <main class="shots-list">
    ${shotCards}
  </main>
</body>
</html>
`;
}

export function writeReviewHtml(opts: ReviewHtmlOptions): string {
  const html = generateReviewHtml(opts);
  const outPath = path.join(opts.sceneOutDir, 'review.html');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf8');
  return outPath;
}
