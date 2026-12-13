import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Dans jsdom, le Blob simulé n'est pas clonable par structuredClone de fake-indexeddb ;
// on utilise le Blob natif Node si nécessaire pour tester IndexedDB avec de vrais Blobs.
if (structuredClone(new Blob(['ok'])).size === undefined) {
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
}
import {
  archiveAgendaPage,
  archiveCustomSound,
  confirmJsonBackupImport,
  createReminder,
  evaluateWeekLocally,
  exportAgendaBackup,
  getAgendaPage,
  getReminderTimingStatus,
  listArchivedItems,
  listCustomSounds,
  listPageVersions,
  listReminders,
  previewJsonBackupImport,
  restoreAgendaPage,
  restoreCustomSound,
  restorePageVersion,
  saveAgendaPage,
  saveCustomSound,
  updateAgendaSettings,
} from '../services/agendaStore';
import { resetAgendaDBCache } from '../services/db';
import { generateRemindersIcs } from '../services/icsExporter';
import { generateAgendaPdfBytes } from '../services/pdfExporter';
import {
  MAX_CUSTOM_SOUND_BYTES,
  playResolvedSoundOnce,
  resolveReminderSound,
} from '../services/soundService';
import type { AgendaDayData } from '../types/agenda';

describe('Agenda MIARO Hors Ligne (PWA)', () => {
  beforeEach(async () => {
    await resetAgendaDBCache();
    // Nettoyer la base IndexedDB simulée entre chaque test
    await new Promise<void>((res) => {
      const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
  });

  it('sauvegarde et restaure les versions sans perte', async () => {
    const p1 = await saveAgendaPage<AgendaDayData>('day', '2027-01-04', {
      date: '2027-01-04',
      priorities: ['Réviser subjonctif', '', ''],
      hours: { '09:00': 'Lecture' } as Record<string, string>,
      tasks: [{ text: 'Quiz 1', done: false }],
    });
    expect(p1.version).toBe(1);

    const p2 = await saveAgendaPage<AgendaDayData>('day', '2027-01-04', {
      date: '2027-01-04',
      priorities: ['Réviser subjonctif', 'Audio café', ''],
      hours: { '09:00': 'Lecture', '14:00': 'Oral' } as Record<string, string>,
      tasks: [{ text: 'Quiz 1', done: true }],
    });
    expect(p2.version).toBe(2);

    const versions = await listPageVersions('day:2027-01-04');
    expect(versions.map((v) => v.version)).toEqual([2, 1]);

    const restored = await restorePageVersion('day:2027-01-04', 1);
    expect(restored.version).toBe(3);
    expect((restored.data as AgendaDayData).priorities[1]).toBe('');
  });

  it('applique la suppression douce (archive) et permet la restauration', async () => {
    await saveAgendaPage<AgendaDayData>('day', '2027-02-10', {
      date: '2027-02-10',
      priorities: ['Priorité A', '', ''],
      hours: {},
      tasks: [],
    });

    await archiveAgendaPage('day:2027-02-10');
    const archives = await listArchivedItems();
    expect(archives.pages.some((p) => p.id === 'day:2027-02-10')).toBe(true);

    const restored = await restoreAgendaPage('day:2027-02-10');
    expect(restored.is_archived).toBe(0);
    const archivesAfter = await listArchivedItems();
    expect(archivesAfter.pages.some((p) => p.id === 'day:2027-02-10')).toBe(false);
  });

  it('importe une sauvegarde JSON avec aperçu et fusion sans doublons', async () => {
    await saveAgendaPage<AgendaDayData>('day', '2027-03-01', {
      date: '2027-03-01',
      priorities: ['Local v1', '', ''],
      hours: {},
      tasks: [],
    });
    await createReminder({
      title: 'Rappel existant',
      remind_at: '2027-03-01T09:00',
      recurrence: 'none',
    });

    const backup = await exportAgendaBackup();
    const raw = JSON.stringify(backup);

    // Ré-importer exactement le même export -> 0 doublon, pages ignorées car identiques
    const previewSame = await previewJsonBackupImport(raw);
    expect(previewSame.pages_new).toBe(0);
    expect(previewSame.pages_updated).toBe(0);
    expect(previewSame.pages_skipped_older_or_same).toBe(1);
    expect(previewSame.reminders_new).toBe(0);

    // Simuler une sauvegarde PC avec une version plus récente + nouvelle page + nouveau rappel
    const pcPayload = {
      ...backup,
      pages: [
        ...backup.pages.map((p) => ({
          ...p,
          version: p.version + 1,
          data: {
            ...(p.data as AgendaDayData),
            priorities: ['Mise à jour depuis PC', '', ''] as [string, string, string],
          },
        })),
        {
          id: 'day:2027-03-02',
          page_type: 'day' as const,
          page_key: '2027-03-02',
          data: {
            date: '2027-03-02',
            priorities: ['Nouvelle page PC', '', ''] as [string, string, string],
            hours: {},
            tasks: [],
          },
          version: 1,
        },
      ],
      reminders: [
        ...backup.reminders,
        {
          id: 99,
          title: 'Nouveau rappel PC',
          remind_at: '2027-03-02T10:00',
          recurrence: 'none' as const,
          created_at: '2027-03-01T12:00:00Z',
        },
      ],
    };

    const previewMerge = await previewJsonBackupImport(JSON.stringify(pcPayload));
    expect(previewMerge.pages_new).toBe(1);
    expect(previewMerge.pages_updated).toBe(1);
    expect(previewMerge.reminders_new).toBe(1);

    const res = await confirmJsonBackupImport(previewMerge);
    expect(res.merged_pages).toBe(2);
    expect(res.merged_reminders).toBe(1);

    const updatedDay = await getAgendaPage<AgendaDayData>('day', '2027-03-01');
    expect(updatedDay.data.priorities[0]).toBe('Mise à jour depuis PC');
  });

  it('calcule le score local de discipline sur 100 sans IA', async () => {
    await saveAgendaPage<AgendaDayData>('day', '2027-04-05', {
      date: '2027-04-05',
      priorities: ['Lire article', '', ''],
      hours: { '09:00': 'Lecture' } as Record<string, string>,
      tasks: [
        { text: 'Tâche 1', done: true },
        { text: 'Tâche 2', done: true },
        { text: 'Tâche 3', done: false },
      ],
    });
    await saveAgendaPage<AgendaDayData>('day', '2027-04-06', {
      date: '2027-04-06',
      priorities: ['Audio', '', ''],
      hours: { '10:00': 'Écoute' } as Record<string, string>,
      tasks: [{ text: 'Tâche 4', done: true }],
    });

    const { review, history } = await evaluateWeekLocally('2027-04-05');
    // 3/4 tâches (52.5) + 2/7 jours (5.7) + 10 = ~68
    expect(review.discipline_score).toBeGreaterThanOrEqual(60);
    expect(review.discipline_score).toBeLessThanOrEqual(75);
    expect(review.provider).toBe('local');
    expect(history.length).toBe(1);
  });

  it('génère un fichier .ics avec alarmes VALARM et récurrences RRULE', async () => {
    const r1 = await createReminder({
      title: 'Réviser grammaire',
      remind_at: '2027-05-10T14:00',
      minutes_before: 15,
      recurrence: 'none',
    });
    const r2 = await createReminder({
      title: 'Écrire ma semaine',
      recurrence: 'weekly_sunday',
      recurrence_time: '19:00',
    });
    const r3 = await createReminder({
      title: 'Lecture quotidienne',
      recurrence: 'daily',
      recurrence_time: '08:30',
    });

    const ics = generateRemindersIcs([r1, r2, r3], 'Agenda MIARO Test');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU');
    expect(ics).toContain('RRULE:FREQ=DAILY');
    expect(ics).toContain('SUMMARY:Réviser grammaire');
  });

  it('génère un PDF A4 avec accents français dans le navigateur', async () => {
    await updateAgendaSettings({ default_year: 2027, owner_name: 'Miaro Élève' });
    await saveAgendaPage<AgendaDayData>('day', '2027-01-04', {
      date: '2027-01-04',
      priorities: ['Maîtriser les accents : é è ê à ç œ', '', ''],
      hours: { '08:00': 'Compréhension écrite' } as Record<string, string>,
      tasks: [{ text: 'Évaluation finale', done: true }],
    });

    const regular = new Uint8Array(
      readFileSync(resolve(process.cwd(), 'public/fonts/DejaVuSans.ttf')),
    );
    const bold = new Uint8Array(
      readFileSync(resolve(process.cwd(), 'public/fonts/DejaVuSans-Bold.ttf')),
    );

    const pdfBytes = await generateAgendaPdfBytes({
      scope: 'day',
      year: 2027,
      dayDate: '2027-01-04',
      blank: false,
      fontBytes: { regular, bold },
    });

    const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
    expect(header.startsWith('%PDF-1.')).toBe(true);
    expect(pdfBytes.length).toBeGreaterThan(5000);
  });

  it('classe correctement les rappels en à venir / à l heure / en retard / manqué (> 5 min)', async () => {
    const target = '2027-06-15T10:35';
    const baseMs = new Date(2027, 5, 15, 10, 35, 0, 0).getTime();

    expect(getReminderTimingStatus(target, baseMs - 1000)).toBe('upcoming');
    expect(getReminderTimingStatus(target, baseMs)).toBe('on_time');
    expect(getReminderTimingStatus(target, baseMs + 25_000)).toBe('on_time');
    expect(getReminderTimingStatus(target, baseMs + 2 * 60_000)).toBe('late');
    expect(getReminderTimingStatus(target, baseMs + 5 * 60_000)).toBe('late');
    expect(getReminderTimingStatus(target, baseMs + 5 * 60_000 + 1000)).toBe('missed');

    await createReminder({
      title: 'Rappel 10h35',
      remind_at: '2027-06-15T10:35',
      recurrence: 'none',
    });
    await createReminder({
      title: 'Rappel manqué 10h20',
      remind_at: '2027-06-15T10:20',
      recurrence: 'none',
    });

    const atExact = await listReminders(new Date(baseMs + 5000));
    expect(atExact.due_now.map((r) => r.title)).toEqual(['Rappel 10h35']);
    expect(atExact.missed.map((r) => r.title)).toEqual(['Rappel manqué 10h20']);
  });

  it('enregistre, lit, archive/restaure un son personnalisé (Blob) et exporte/importe en JSON', async () => {
    const wavHeader = new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69]);
    const fakeBlob = new Blob([wavHeader], { type: 'audio/wav' });
    const saved = await saveCustomSound(fakeBlob, 'mon_reveil.wav', async () => 2.4);

    expect(saved.name).toBe('mon_reveil.wav');
    expect(saved.size_bytes).toBe(wavHeader.byteLength);
    expect(saved.duration_sec).toBe(2.4);

    const activeSounds = await listCustomSounds();
    expect(activeSounds.length).toBe(1);
    expect(activeSounds[0].blob.size).toBe(wavHeader.byteLength);

    // Simulation lecture audio via HTMLAudioElement dans jsdom
    const playMock = vi.fn().mockResolvedValue(undefined);
    const origAudio = globalThis.Audio;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-sound');
    URL.revokeObjectURL = vi.fn();
    globalThis.Audio = vi.fn().mockImplementation(() => ({
      play: playMock,
      pause: vi.fn(),
      currentTime: 0,
      volume: 1,
    })) as unknown as typeof Audio;

    try {
      const resolved = resolveReminderSound(saved.id, 'bell', activeSounds);
      expect(resolved.kind).toBe('custom');
      const playRes = await playResolvedSoundOnce(resolved, 0.75);
      expect(playRes.played).toBe(true);
      expect(playMock).toHaveBeenCalledTimes(1);
      playRes.stop();
    } finally {
      globalThis.Audio = origAudio;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevoke;
    }

    // Export JSON inclut le son personnalisé en base64 puis import sans doublons
    const backup = await exportAgendaBackup();
    expect(backup.sounds?.length).toBe(1);
    expect(backup.sounds?.[0].data_base64.length).toBeGreaterThan(5);

    const prev = await previewJsonBackupImport(JSON.stringify(backup));
    expect(prev.sounds_new).toBe(0);
    expect(prev.sounds_bytes).toBe(wavHeader.byteLength);

    // Suppression douce puis restauration
    await archiveCustomSound(saved.id);
    expect((await listCustomSounds()).length).toBe(0);
    expect((await listArchivedItems()).sounds.some((s) => s.id === saved.id)).toBe(true);

    // Ré-import dans une base vide doit restaurer le son
    await resetAgendaDBCache();
    await new Promise<void>((res) => {
      const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
    const prevFresh = await previewJsonBackupImport(JSON.stringify(backup));
    expect(prevFresh.sounds_new).toBe(1);
    const merged = await confirmJsonBackupImport(prevFresh);
    expect(merged.merged_sounds).toBe(1);

    await restoreCustomSound(saved.id);
    expect((await listCustomSounds()).length).toBe(1);
  });

  it('se replie sur le son par défaut sans planter si le son choisi est absent et rejette > 5 Mo', async () => {
    const custom = await saveCustomSound(
      new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp3' }),
      'temp.mp3',
      async () => 1.0,
    );
    await archiveCustomSound(custom.id);
    const active = await listCustomSounds();

    // Son du rappel archivé -> repli sur le son par défaut ('chime')
    const fallbackDef = resolveReminderSound(custom.id, 'chime', active);
    expect(fallbackDef.kind).toBe('builtin');
    expect(fallbackDef.id).toBe('chime');
    expect(fallbackDef.fellBack).toBe(true);

    // Son par défaut lui-même inexistant -> repli ultime sur 'bell' (Cloche)
    const fallbackHard = resolveReminderSound('custom_disparu', 'autre_disparu', active);
    expect(fallbackHard.kind).toBe('builtin');
    expect(fallbackHard.id).toBe('bell');
    expect(fallbackHard.fellBack).toBe(true);

    // Limite de taille > 5 Mo rejetée avec message clair
    const oversized = new Blob([new Uint8Array(MAX_CUSTOM_SOUND_BYTES + 1)], {
      type: 'audio/mpeg',
    });
    await expect(saveCustomSound(oversized, 'trop_gros.mp3')).rejects.toThrow(/5 Mo/i);

    // Format non audio rejeté
    const badFormat = new Blob([new Uint8Array([65, 66, 67])], { type: 'text/plain' });
    await expect(saveCustomSound(badFormat, 'notes.txt')).rejects.toThrow(/Format non reconnu/i);
  });
});
