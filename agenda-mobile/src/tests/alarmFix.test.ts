import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

if (structuredClone(new Blob(['ok'])).size === undefined) {
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
}

import {
  createReminder,
  listReminders,
  updateReminderStatus,
} from '../services/agendaStore';
import { resetAgendaDBCache } from '../services/db';
import {
  playBuiltinSoundOnce,
  resetAudioContextForTests,
  startAlarmSoundLoop,
  stopAllAlarmSounds,
} from '../services/soundService';
import type { AgendaCustomSound } from '../types/agenda';

function createMockAudioContext() {
  const startedOscs: Array<{ stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const startedBuffers: Array<{
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }> = [];

  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 0;
    destination = {};
    resume = vi.fn(async () => {
      this.state = 'running';
    });
    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
    createOscillator() {
      const osc = {
        type: 'sine' as OscillatorType,
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      startedOscs.push(osc);
      return osc;
    }
    decodeAudioData = vi.fn(async () => ({ duration: 25 }));
    createBufferSource() {
      const src = {
        buffer: null as unknown,
        onended: null as (() => void) | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      startedBuffers.push(src);
      return src;
    }
  }

  return { MockAudioContext, startedOscs, startedBuffers };
}

describe('Correction du bug d’alarme (son unique & arrêt immédiat)', () => {
  const origAudioContext = window.AudioContext;
  const origVibrate = navigator.vibrate;

  beforeEach(async () => {
    vi.useRealTimers();
    resetAudioContextForTests();
    await resetAgendaDBCache();
    await new Promise<void>((res) => {
      const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
  });

  afterEach(() => {
    resetAudioContextForTests();
    vi.useRealTimers();
    window.AudioContext = origAudioContext;
    Object.defineProperty(navigator, 'vibrate', {
      value: origVibrate,
      configurable: true,
    });
  });

  it('coupe immédiatement tous les oscillateurs d’un son intégré à l’appel de stop()', async () => {
    vi.useFakeTimers();
    const mock = createMockAudioContext();
    window.AudioContext = mock.MockAudioContext as unknown as typeof AudioContext;

    const handle = await playBuiltinSoundOnce('alarm', 0.8);
    expect(handle.played).toBe(true);
    expect(mock.startedOscs.length).toBeGreaterThan(0);

    // Chaque oscillateur n'a reçu que le stop(t_end) planifié avant notre arrêt manuel
    const beforeCounts = mock.startedOscs.map((o) => o.stop.mock.calls.length);
    handle.stop();
    mock.startedOscs.forEach((o, idx) => {
      expect(o.stop.mock.calls.length).toBeGreaterThan(beforeCounts[idx]);
      expect(o.disconnect).toHaveBeenCalledTimes(1);
    });
  });

  it('ne superpose jamais un 2e son tant que le 1er n’est pas terminé (même après 5 s ou 20 s)', async () => {
    vi.useFakeTimers();
    const mock = createMockAudioContext();
    window.AudioContext = mock.MockAudioContext as unknown as typeof AudioContext;

    const longCustomSound: AgendaCustomSound = {
      id: 'custom_long',
      name: 'musique_longue.mp3',
      mime_type: 'audio/mpeg',
      size_bytes: 4,
      duration_sec: 25,
      blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mpeg' }),
      is_archived: 0,
      archived_at: null,
      created_at: new Date().toISOString(),
    };

    const loop = startAlarmSoundLoop({
      soundId: 'custom_long',
      defaultSoundId: 'bell',
      customSounds: [longCustomSound],
      volume: 0.9,
      maxDurationSec: 0,
    });

    await vi.advanceTimersByTimeAsync(10);
    expect(mock.startedBuffers).toHaveLength(1);

    // Avancer de 5 s puis 15 s (20 s total > ancien plafond 12 s) : AUCUN 2e son ne doit démarrer !
    await vi.advanceTimersByTimeAsync(20_000);
    expect(mock.startedBuffers).toHaveLength(1);

    // Le 1er son se termine enfin -> le 2e démarre seulement après le délai de pause (700 ms)
    mock.startedBuffers[0].onended?.();
    await vi.advanceTimersByTimeAsync(600);
    expect(mock.startedBuffers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(mock.startedBuffers).toHaveLength(2);

    loop.stop();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mock.startedBuffers).toHaveLength(2);
  });

  it('garantit un singleton strict : une 2e alarme coupe immédiatement la 1re et Arrêter coupe vibration + sons', async () => {
    vi.useFakeTimers();
    const mock = createMockAudioContext();
    window.AudioContext = mock.MockAudioContext as unknown as typeof AudioContext;
    const vibrateMock = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrateMock,
      configurable: true,
    });

    const first = startAlarmSoundLoop({
      soundId: 'bell',
      defaultSoundId: 'bell',
      customSounds: [],
      volume: 0.8,
      maxDurationSec: 0,
    });
    await vi.advanceTimersByTimeAsync(50);
    const firstOscCount = mock.startedOscs.length;
    expect(firstOscCount).toBeGreaterThan(0);

    // Démarrer une 2e alarme stoppe la 1re immédiatement
    startAlarmSoundLoop({
      soundId: 'chime',
      defaultSoundId: 'bell',
      customSounds: [],
      volume: 0.8,
      maxDurationSec: 0,
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(mock.startedOscs[0].disconnect).toHaveBeenCalled();

    // Arrêter coupe tout, y compris la vibration (vibrate(0)), sans reprise
    stopAllAlarmSounds();
    first.stop();
    expect(vibrateMock).toHaveBeenLastCalledWith(0);

    const oscCountAtStop = mock.startedOscs.length;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(mock.startedOscs.length).toBe(oscCountAtStop);
  });

  it('joue le vocal en parallèle uniquement si fourni et le coupe instantanément sur Arrêter', async () => {
    vi.useFakeTimers();
    const mock = createMockAudioContext();
    window.AudioContext = mock.MockAudioContext as unknown as typeof AudioContext;

    const voiceBlob = new Blob([new Uint8Array([9, 8, 7, 6])], { type: 'audio/mp4' });
    startAlarmSoundLoop({
      soundId: 'soft_beep',
      defaultSoundId: 'bell',
      customSounds: [],
      volume: 0.6,
      voiceBlob,
      voiceMimeType: 'audio/mp4',
      voiceVolume: 1,
      maxDurationSec: 0,
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(mock.startedOscs.length).toBeGreaterThan(0);
    expect(mock.startedBuffers).toHaveLength(1); // 1 seul vocal parallèle

    stopAllAlarmSounds();
    expect(mock.startedBuffers[0].stop).toHaveBeenCalled();
    expect(mock.startedOscs[0].disconnect).toHaveBeenCalled();
  });

  it('ne fait revenir un rappel quotidien arrêté qu’à sa prochaine date', async () => {
    vi.setSystemTime(new Date(2026, 11, 24, 9, 0, 10));
    const rem = await createReminder({
      title: 'Boire de l’eau',
      recurrence: 'daily',
      recurrence_time: '09:00',
    });
    // Reculer artificiellement pour simuler l'échéance de maintenant
    const db = await import('../services/db').then((m) => m.getAgendaDB());
    await db.put('reminders', { ...rem, remind_at: '2026-12-24T09:00' });

    const beforeStop = await listReminders(new Date(2026, 11, 24, 9, 0, 10));
    expect(beforeStop.due_now.some((r) => r.uid === rem.uid)).toBe(true);

    await updateReminderStatus(rem.uid, { mark_triggered: true, is_completed: false });

    const sameDayAfterStop = await listReminders(new Date(2026, 11, 24, 9, 0, 45));
    expect(sameDayAfterStop.due_now).toHaveLength(0);
    expect(sameDayAfterStop.missed).toHaveLength(0);

    const nextDay = await listReminders(new Date(2026, 11, 25, 9, 0, 10));
    expect(nextDay.due_now.some((r) => r.uid === rem.uid)).toBe(true);
  });
});
