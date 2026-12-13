import type {
  AgendaCustomSound,
  BuiltinSoundId,
  SoundRepeatMaxSec,
} from '../types/agenda';

export const DEFAULT_SOUND_ID: BuiltinSoundId = 'bell';
export const MAX_CUSTOM_SOUND_BYTES = 5 * 1024 * 1024; // 5 Mo

export interface BuiltinSoundMeta {
  id: BuiltinSoundId;
  name: string;
  description: string;
  durationSec: number;
}

export const BUILTIN_SOUNDS: BuiltinSoundMeta[] = [
  { id: 'bell', name: 'Cloche', description: 'Sonnerie de cloche claire et chaleureuse', durationSec: 1.3 },
  { id: 'soft_beep', name: 'Bip doux', description: 'Double tonalité discrète et apaisante', durationSec: 0.9 },
  { id: 'alarm', name: 'Alarme', description: 'Impulsions alternées bien audibles', durationSec: 1.2 },
  { id: 'chime', name: 'Carillon', description: 'Arpège ascendant cristallin', durationSec: 1.3 },
  { id: 'wake_up', name: 'Réveil', description: 'Double série énergique type réveil', durationSec: 1.4 },
];

export const REPEAT_DURATION_OPTIONS: Array<{ value: SoundRepeatMaxSec; label: string }> = [
  { value: 30, label: '30 secondes' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 0, label: "Jusqu'à Arrêter" },
];

export type AudioPermissionStatus = 'active' | 'blocked' | 'unsupported';

export type ResolvedSound =
  | { kind: 'builtin'; id: BuiltinSoundId; label: string; meta: BuiltinSoundMeta; fellBack: boolean }
  | { kind: 'custom'; id: string; label: string; sound: AgendaCustomSound; fellBack: boolean };

let sharedAudioCtx: AudioContext | null = null;
let activePreviewStop: (() => void) | null = null;

function getAudioConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export function getOrCreateAudioContext(): AudioContext | null {
  const Ctx = getAudioConstructor();
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function getAudioPermissionStatus(): AudioPermissionStatus {
  const Ctx = getAudioConstructor();
  if (!Ctx) return 'unsupported';
  if (!sharedAudioCtx) return 'blocked';
  return sharedAudioCtx.state === 'running' ? 'active' : 'blocked';
}

export async function unlockAudio(): Promise<AudioPermissionStatus> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return 'unsupported';
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running' ? 'active' : 'blocked';
  } catch {
    return 'blocked';
  }
}

export function formatBytesFr(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function isBuiltinSoundId(id: string | null | undefined): id is BuiltinSoundId {
  return BUILTIN_SOUNDS.some((s) => s.id === id);
}

export function resolveReminderSound(
  requestedSoundId: string | null | undefined,
  defaultSoundId: string | null | undefined,
  customSounds: AgendaCustomSound[],
): ResolvedSound {
  const activeCustomById = new Map(
    customSounds.filter((s) => !s.is_archived).map((s) => [s.id, s]),
  );

  const tryPick = (id: string | null | undefined, fellBack: boolean): ResolvedSound | null => {
    if (!id) return null;
    const custom = activeCustomById.get(id);
    if (custom) {
      return { kind: 'custom', id: custom.id, label: custom.name, sound: custom, fellBack };
    }
    if (isBuiltinSoundId(id)) {
      const meta = BUILTIN_SOUNDS.find((b) => b.id === id)!;
      return { kind: 'builtin', id: meta.id, label: meta.name, meta, fellBack };
    }
    return null;
  };

  if (requestedSoundId && requestedSoundId !== 'default') {
    const direct = tryPick(requestedSoundId, false);
    if (direct) return direct;
    // Le son demandé n'existe plus ou est archivé -> repli sur le son par défaut
    const fallbackDef = tryPick(defaultSoundId, true);
    if (fallbackDef) return fallbackDef;
    const hardDefault = BUILTIN_SOUNDS.find((b) => b.id === DEFAULT_SOUND_ID)!;
    return { kind: 'builtin', id: hardDefault.id, label: hardDefault.name, meta: hardDefault, fellBack: true };
  }

  const defPicked = tryPick(defaultSoundId, false);
  if (defPicked) return defPicked;

  const hardDefault = BUILTIN_SOUNDS.find((b) => b.id === DEFAULT_SOUND_ID)!;
  return { kind: 'builtin', id: hardDefault.id, label: hardDefault.name, meta: hardDefault, fellBack: Boolean(defaultSoundId && defaultSoundId !== DEFAULT_SOUND_ID) };
}

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|aac|webm|flac|opus|oga)$/i;

export async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('Lecture audio impossible.'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function validateAndMeasureAudioBlob(
  blob: Blob,
  fileName: string,
  customDecoder?: (buf: ArrayBuffer) => Promise<number>,
): Promise<{ durationSec: number | null; mimeType: string }> {
  if (!blob || blob.size === 0) {
    throw new Error('Le fichier audio est vide.');
  }
  if (blob.size > MAX_CUSTOM_SOUND_BYTES) {
    throw new Error(
      `Le fichier "${fileName}" fait ${formatBytesFr(blob.size)} et dépasse la limite maximale de 5 Mo.`,
    );
  }

  const mimeType = (blob.type || '').trim();
  const hasAudioMime = mimeType.startsWith('audio/');
  const hasAudioExt = AUDIO_EXT_RE.test(fileName);
  if (!hasAudioMime && !hasAudioExt) {
    throw new Error(`Format non reconnu pour "${fileName}". Choisis un fichier audio (MP3, WAV, OGG, M4A...).`);
  }

  if (customDecoder) {
    try {
      const buf = await readBlobAsArrayBuffer(blob);
      const dur = await customDecoder(buf);
      return {
        durationSec: Number.isFinite(dur) && dur > 0 ? Math.round(dur * 10) / 10 : null,
        mimeType: mimeType || 'audio/mpeg',
      };
    } catch {
      throw new Error(`Le fichier "${fileName}" est illisible ou corrompu.`);
    }
  }

  const ctx = getOrCreateAudioContext();
  if (ctx) {
    try {
      const buf = await readBlobAsArrayBuffer(blob);
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      return {
        durationSec: Math.round(decoded.duration * 10) / 10,
        mimeType: mimeType || 'audio/mpeg',
      };
    } catch {
      throw new Error(`Le fichier audio "${fileName}" est illisible par ce navigateur.`);
    }
  }

  return {
    durationSec: null,
    mimeType: mimeType || 'audio/mpeg',
  };
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await readBlobAsArrayBuffer(blob);
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBlob(base64: string, mimeType = 'audio/mpeg'): Blob {
  const clean = base64.includes(',') ? base64.split(',').pop() || '' : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'audio/mpeg' });
}

function scheduleTone(
  ctx: AudioContext,
  master: GainNode,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'sine',
  peak = 0.6,
) {
  const t0 = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(master);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

export async function playBuiltinSoundOnce(
  soundId: BuiltinSoundId,
  volume = 0.8,
): Promise<{ played: boolean; durationMs: number }> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return { played: false, durationMs: 1200 };
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return { played: false, durationMs: 1200 };
    }
  }
  if (ctx.state !== 'running') {
    return { played: false, durationMs: 1200 };
  }

  const vol = Math.min(1, Math.max(0.02, volume));
  const master = ctx.createGain();
  master.gain.setValueAtTime(vol, ctx.currentTime);
  master.connect(ctx.destination);

  switch (soundId) {
    case 'bell': {
      scheduleTone(ctx, master, 880, 0, 1.15, 'sine', 0.65);
      scheduleTone(ctx, master, 1318.51, 0, 0.8, 'triangle', 0.25);
      scheduleTone(ctx, master, 880, 0.45, 0.9, 'sine', 0.45);
      return { played: true, durationMs: 1350 };
    }
    case 'soft_beep': {
      scheduleTone(ctx, master, 587.33, 0, 0.22, 'sine', 0.45);
      scheduleTone(ctx, master, 783.99, 0.26, 0.35, 'sine', 0.5);
      return { played: true, durationMs: 850 };
    }
    case 'alarm': {
      scheduleTone(ctx, master, 880, 0, 0.18, 'triangle', 0.7);
      scheduleTone(ctx, master, 659.25, 0.2, 0.18, 'triangle', 0.7);
      scheduleTone(ctx, master, 880, 0.42, 0.18, 'triangle', 0.7);
      scheduleTone(ctx, master, 659.25, 0.64, 0.22, 'triangle', 0.7);
      return { played: true, durationMs: 1150 };
    }
    case 'chime': {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => scheduleTone(ctx, master, n, idx * 0.15, 0.55, 'sine', 0.5));
      return { played: true, durationMs: 1300 };
    }
    case 'wake_up': {
      [0, 0.16, 0.42, 0.58, 0.84].forEach((offset, i) =>
        scheduleTone(ctx, master, i % 2 === 0 ? 987.77 : 1174.66, offset, 0.13, 'triangle', 0.7),
      );
      return { played: true, durationMs: 1350 };
    }
  }
}

export async function playResolvedSoundOnce(
  resolved: ResolvedSound,
  volume = 0.8,
): Promise<{ stop: () => void; durationMs: number; played: boolean }> {
  const vol = Math.min(1, Math.max(0, volume));

  if (resolved.kind === 'custom') {
    const ctx = getOrCreateAudioContext();
    if (ctx) {
      try {
        if (ctx.state === 'suspended') await ctx.resume();
        const buf = await readBlobAsArrayBuffer(resolved.sound.blob);
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = decoded;
        gain.gain.setValueAtTime(vol, ctx.currentTime);
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start();
        return {
          stop: () => {
            try {
              source.stop();
            } catch {
              // déjà arrêté
            }
          },
          durationMs: Math.max(800, Math.round(decoded.duration * 1000)),
          played: true,
        };
      } catch {
        // Fallback via HTMLAudioElement ou cloche
      }
    }

    if (typeof Audio !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
      try {
        const objUrl = URL.createObjectURL(resolved.sound.blob);
        const el = new Audio(objUrl);
        el.volume = vol;
        await el.play();
        return {
          stop: () => {
            el.pause();
            el.currentTime = 0;
            URL.revokeObjectURL(objUrl);
          },
          durationMs: Math.max(1200, Math.round((resolved.sound.duration_sec || 2) * 1000)),
          played: true,
        };
      } catch {
        // Repli sur Cloche si lecture bloquée ou impossible
      }
    }

    const fallbackRes = await playBuiltinSoundOnce(DEFAULT_SOUND_ID, vol);
    return { stop: () => {}, durationMs: fallbackRes.durationMs, played: fallbackRes.played };
  }

  const res = await playBuiltinSoundOnce(resolved.id, vol);
  return { stop: () => {}, durationMs: res.durationMs, played: res.played };
}

export function stopActiveAudioPreview(): void {
  if (activePreviewStop) {
    activePreviewStop();
    activePreviewStop = null;
  }
}

export async function previewSound(
  soundId: string,
  defaultSoundId: string | undefined,
  customSounds: AgendaCustomSound[],
  volume: number,
): Promise<ResolvedSound> {
  stopActiveAudioPreview();
  await unlockAudio();
  const resolved = resolveReminderSound(soundId, defaultSoundId, customSounds);
  const handle = await playResolvedSoundOnce(resolved, volume);
  activePreviewStop = handle.stop;
  return resolved;
}

export function startAlarmSoundLoop(params: {
  soundId: string | null | undefined;
  defaultSoundId: string | undefined;
  customSounds: AgendaCustomSound[];
  volume: number;
  maxDurationSec: SoundRepeatMaxSec;
  onAutoStop?: () => void;
}): { stop: () => void; resolved: ResolvedSound } {
  const resolved = resolveReminderSound(
    params.soundId,
    params.defaultSoundId,
    params.customSounds,
  );

  let stopped = false;
  let currentClipStop: (() => void) | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let maxTimerId: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timerId) clearTimeout(timerId);
    if (maxTimerId) clearTimeout(maxTimerId);
    if (currentClipStop) currentClipStop();
  };

  if (params.maxDurationSec > 0) {
    maxTimerId = setTimeout(() => {
      stop();
      params.onAutoStop?.();
    }, params.maxDurationSec * 1000);
  }

  const loopTick = async () => {
    if (stopped) return;
    const handle = await playResolvedSoundOnce(resolved, params.volume);
    if (stopped) {
      handle.stop();
      return;
    }
    currentClipStop = handle.stop;
    const nextDelayMs = Math.min(12_000, Math.max(1800, handle.durationMs + 700));
    timerId = setTimeout(loopTick, nextDelayMs);
  };

  void loopTick();
  return { stop, resolved };
}
