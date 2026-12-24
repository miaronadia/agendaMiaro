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
let activeAlarmStop: (() => void) | null = null;
let alarmGeneration = 0;

export interface PlaySoundHandle {
  stop: () => void;
  ended: Promise<void>;
  durationMs: number;
  played: boolean;
}

function stopVibration(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(0);
    }
  } catch {
    // ignorer si bloqué
  }
}

function pulseVibration(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([300, 150, 300]);
    }
  } catch {
    // ignorer si bloqué
  }
}

export function stopAllAlarmSounds(): void {
  alarmGeneration += 1;
  if (activeAlarmStop) {
    const fn = activeAlarmStop;
    activeAlarmStop = null;
    fn();
  }
  stopActiveAudioPreview();
  stopVibration();
}

export function resetAudioContextForTests(): void {
  stopAllAlarmSounds();
  sharedAudioCtx = null;
}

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
): OscillatorNode {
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
  return osc;
}

export async function playBuiltinSoundOnce(
  soundId: BuiltinSoundId,
  volume = 0.8,
  isCancelled?: () => boolean,
): Promise<PlaySoundHandle> {
  const noopEnded = Promise.resolve();
  if (isCancelled?.()) {
    return { stop: () => {}, ended: noopEnded, durationMs: 1200, played: false };
  }
  const ctx = getOrCreateAudioContext();
  if (!ctx) return { stop: () => {}, ended: noopEnded, durationMs: 1200, played: false };
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return { stop: () => {}, ended: noopEnded, durationMs: 1200, played: false };
    }
  }
  if (isCancelled?.() || ctx.state !== 'running') {
    return { stop: () => {}, ended: noopEnded, durationMs: 1200, played: false };
  }

  const vol = Math.min(1, Math.max(0.02, volume));
  const master = ctx.createGain();
  master.gain.setValueAtTime(vol, ctx.currentTime);
  master.connect(ctx.destination);

  const oscs: OscillatorNode[] = [];
  let durationMs = 1200;

  switch (soundId) {
    case 'bell': {
      oscs.push(scheduleTone(ctx, master, 880, 0, 1.15, 'sine', 0.65));
      oscs.push(scheduleTone(ctx, master, 1318.51, 0, 0.8, 'triangle', 0.25));
      oscs.push(scheduleTone(ctx, master, 880, 0.45, 0.9, 'sine', 0.45));
      durationMs = 1350;
      break;
    }
    case 'soft_beep': {
      oscs.push(scheduleTone(ctx, master, 587.33, 0, 0.22, 'sine', 0.45));
      oscs.push(scheduleTone(ctx, master, 783.99, 0.26, 0.35, 'sine', 0.5));
      durationMs = 850;
      break;
    }
    case 'alarm': {
      oscs.push(scheduleTone(ctx, master, 880, 0, 0.18, 'triangle', 0.7));
      oscs.push(scheduleTone(ctx, master, 659.25, 0.2, 0.18, 'triangle', 0.7));
      oscs.push(scheduleTone(ctx, master, 880, 0.42, 0.18, 'triangle', 0.7));
      oscs.push(scheduleTone(ctx, master, 659.25, 0.64, 0.22, 'triangle', 0.7));
      durationMs = 1150;
      break;
    }
    case 'chime': {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => oscs.push(scheduleTone(ctx, master, n, idx * 0.15, 0.55, 'sine', 0.5)));
      durationMs = 1300;
      break;
    }
    case 'wake_up': {
      [0, 0.16, 0.42, 0.58, 0.84].forEach((offset, i) =>
        oscs.push(scheduleTone(ctx, master, i % 2 === 0 ? 987.77 : 1174.66, offset, 0.13, 'triangle', 0.7)),
      );
      durationMs = 1350;
      break;
    }
  }

  let finished = false;
  let endTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveEnded: (() => void) | null = null;
  const ended = new Promise<void>((resolve) => {
    resolveEnded = resolve;
  });

  const finish = () => {
    if (finished) return;
    finished = true;
    if (endTimer) {
      clearTimeout(endTimer);
      endTimer = null;
    }
    resolveEnded?.();
  };

  endTimer = setTimeout(finish, durationMs);

  const stop = () => {
    if (finished) return;
    for (const osc of oscs) {
      try {
        osc.stop();
      } catch {
        // déjà arrêté
      }
      try {
        osc.disconnect();
      } catch {
        // déjà déconnecté
      }
    }
    try {
      master.disconnect();
    } catch {
      // déjà déconnecté
    }
    finish();
  };

  return { stop, ended, durationMs, played: true };
}

export async function playBlobOnce(
  blob: Blob,
  mimeType: string | undefined,
  volume = 0.8,
  fallbackDurationSec?: number | null,
  isCancelled?: () => boolean,
): Promise<PlaySoundHandle> {
  const vol = Math.min(1, Math.max(0, volume));
  const noopEnded = Promise.resolve();
  if (isCancelled?.()) {
    return { stop: () => {}, ended: noopEnded, durationMs: 0, played: false };
  }

  const playableBlob = !blob.type && mimeType ? new Blob([blob], { type: mimeType }) : blob;
  const ctx = getOrCreateAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      if (isCancelled?.()) {
        return { stop: () => {}, ended: noopEnded, durationMs: 0, played: false };
      }
      const buf = await readBlobAsArrayBuffer(playableBlob);
      if (isCancelled?.()) {
        return { stop: () => {}, ended: noopEnded, durationMs: 0, played: false };
      }
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      if (isCancelled?.()) {
        return { stop: () => {}, ended: noopEnded, durationMs: 0, played: false };
      }
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = decoded;
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      source.connect(gain);
      gain.connect(ctx.destination);

      let finished = false;
      let resolveEnded: (() => void) | null = null;
      const ended = new Promise<void>((resolve) => {
        resolveEnded = resolve;
      });
      const finish = () => {
        if (finished) return;
        finished = true;
        try {
          source.disconnect();
        } catch {
          // ignorer
        }
        try {
          gain.disconnect();
        } catch {
          // ignorer
        }
        resolveEnded?.();
      };
      source.onended = finish;
      source.start();

      return {
        stop: () => {
          try {
            source.stop();
          } catch {
            // déjà arrêté
          }
          finish();
        },
        ended,
        durationMs: Math.max(800, Math.round(decoded.duration * 1000)),
        played: true,
      };
    } catch {
      // Fallback via HTMLAudioElement
    }
  }

  if (typeof Audio !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    let objUrl: string | null = null;
    try {
      if (isCancelled?.()) {
        return { stop: () => {}, ended: noopEnded, durationMs: 0, played: false };
      }
      objUrl = URL.createObjectURL(playableBlob);
      const el = new Audio(objUrl);
      el.volume = vol;

      let finished = false;
      let resolveEnded: (() => void) | null = null;
      const ended = new Promise<void>((resolve) => {
        resolveEnded = resolve;
      });

      const cleanup = () => {
        if (finished) return;
        finished = true;
        el.onended = null;
        el.onerror = null;
        if (objUrl) {
          URL.revokeObjectURL(objUrl);
          objUrl = null;
        }
        resolveEnded?.();
      };

      el.onended = cleanup;
      el.onerror = cleanup;

      await el.play();
      if (isCancelled?.()) {
        el.pause();
        el.currentTime = 0;
        cleanup();
        return { stop: () => {}, ended, durationMs: 0, played: false };
      }

      const estimatedMs =
        Number.isFinite(el.duration) && el.duration > 0
          ? Math.round(el.duration * 1000)
          : Math.max(1200, Math.round((fallbackDurationSec || 2) * 1000));

      return {
        stop: () => {
          try {
            el.pause();
            el.currentTime = 0;
          } catch {
            // ignorer
          }
          cleanup();
        },
        ended,
        durationMs: estimatedMs,
        played: true,
      };
    } catch {
      if (objUrl) {
        try {
          URL.revokeObjectURL(objUrl);
        } catch {
          // ignorer
        }
      }
    }
  }

  return { stop: () => {}, ended: noopEnded, durationMs: 0, played: false };
}

export async function playResolvedSoundOnce(
  resolved: ResolvedSound,
  volume = 0.8,
  isCancelled?: () => boolean,
): Promise<PlaySoundHandle> {
  const vol = Math.min(1, Math.max(0, volume));

  if (resolved.kind === 'custom') {
    const customHandle = await playBlobOnce(
      resolved.sound.blob,
      resolved.sound.mime_type,
      vol,
      resolved.sound.duration_sec,
      isCancelled,
    );
    if (customHandle.played || isCancelled?.()) return customHandle;
    return playBuiltinSoundOnce(DEFAULT_SOUND_ID, vol, isCancelled);
  }

  return playBuiltinSoundOnce(resolved.id, vol, isCancelled);
}

export function stopActiveAudioPreview(): void {
  if (activePreviewStop) {
    const fn = activePreviewStop;
    activePreviewStop = null;
    fn();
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
  voiceBlob?: Blob | null;
  voiceMimeType?: string;
  voiceVolume?: number;
  voiceDurationSec?: number | null;
  enableVibration?: boolean;
  onAutoStop?: () => void;
}): { stop: () => void; resolved: ResolvedSound } {
  // Singleton strict : un seul son/boucle d'alarme actif dans toute l'application
  stopAllAlarmSounds();
  const runGen = alarmGeneration;

  const resolved = resolveReminderSound(
    params.soundId,
    params.defaultSoundId,
    params.customSounds,
  );

  let stopped = false;
  let currentRingStop: (() => void) | null = null;
  let currentVoiceStop: (() => void) | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let maxTimerId: ReturnType<typeof setTimeout> | null = null;

  const isCancelled = () => stopped || runGen !== alarmGeneration;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timerId) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (maxTimerId) {
      clearTimeout(maxTimerId);
      maxTimerId = null;
    }
    if (currentRingStop) {
      const fn = currentRingStop;
      currentRingStop = null;
      fn();
    }
    if (currentVoiceStop) {
      const fn = currentVoiceStop;
      currentVoiceStop = null;
      fn();
    }
    stopVibration();
    if (activeAlarmStop === stop) {
      activeAlarmStop = null;
    }
  };

  activeAlarmStop = stop;

  if (params.maxDurationSec > 0) {
    maxTimerId = setTimeout(() => {
      if (isCancelled()) return;
      stop();
      params.onAutoStop?.();
    }, params.maxDurationSec * 1000);
  }

  // Joue le vocal en parallèle UNE fois uniquement si un vocal a été choisi
  if (params.voiceBlob) {
    void (async () => {
      const voiceHandle = await playBlobOnce(
        params.voiceBlob!,
        params.voiceMimeType,
        params.voiceVolume ?? params.volume,
        params.voiceDurationSec,
        isCancelled,
      );
      if (isCancelled()) {
        voiceHandle.stop();
        return;
      }
      currentVoiceStop = voiceHandle.stop;
    })();
  }

  // Boucle stricte : attend la FIN RÉELLE de la lecture avant de rejouer (jamais de superposition)
  const loopTick = async () => {
    if (isCancelled()) return;
    if (params.enableVibration !== false) {
      pulseVibration();
    }
    const handle = await playResolvedSoundOnce(resolved, params.volume, isCancelled);
    if (isCancelled()) {
      handle.stop();
      return;
    }
    currentRingStop = handle.stop;

    // Si aucun son n'a pu être joué (audio bloqué), attendre prudemment avant de retenter
    if (!handle.played) {
      timerId = setTimeout(() => {
        void loopTick();
      }, 3000);
      return;
    }

    // Attendre la vraie fin du son (ended) avant la répétition suivante
    await handle.ended;
    if (isCancelled()) return;
    timerId = setTimeout(() => {
      void loopTick();
    }, 700);
  };

  void loopTick();
  return { stop, resolved };
}
