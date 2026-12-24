import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, describe, expect, it } from 'vitest';

if (structuredClone(new Blob(['ok'])).size === undefined) {
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
}

import {
  createReminder,
  evaluateWeekLocally,
  getAgendaPage,
  getAgendaSettings,
  listArchivedItems,
  listCustomSounds,
  listPageVersions,
  listReminders,
  listWeeklyReviews,
  saveAgendaPage,
  saveCustomSound,
  updateAgendaSettings,
} from '../services/agendaStore';
import {
  addFeatureEntry,
  archiveCustomFeature,
  createCustomFeature,
  listAllActiveFeatureEntries,
  listArchivedCustomFeatures,
  listCustomFeatures,
} from '../services/customFeatureStore';
import { resetAgendaDBCache } from '../services/db';
import {
  addStoryItem,
  archiveStoryItem,
  listArchivedStories,
  listStoriesByDate,
} from '../services/storyStore';
import {
  confirmFullZipBackupImport,
  exportFullZipBackup,
  previewFullZipBackupImport,
} from '../services/zipBackupService';
import type { AgendaDayData } from '../types/agenda';

async function clearDatabase() {
  await resetAgendaDBCache();
  await new Promise<void>((res) => {
    const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
    req.onsuccess = () => res();
    req.onerror = () => res();
    req.onblocked = () => res();
  });
}

async function blobBytes(blob: Blob | null | undefined): Promise<number[]> {
  if (!blob) return [];
  const buf = await blob.arrayBuffer();
  return Array.from(new Uint8Array(buf));
}

describe('Sauvegarde et restauration ZIP complète', () => {
  beforeEach(async () => {
    await clearDatabase();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('exporte et restaure fidèlement textes, images, vidéos, vocaux, documents, sons, rappels, fonctionnalités et archives', async () => {
    // 1. Préparer des réglages et le thème
    await updateAgendaSettings({
      owner_name: 'Miaro',
      default_year: 2027,
      sound_volume: 0.65,
      sound_repeat_max_sec: 60,
    });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('agenda_mobile_theme', 'dark');
    }

    // 2. Pages + versions
    await saveAgendaPage<AgendaDayData>('day', '2026-12-24', {
      date: '2026-12-24',
      priorities: ['Préparer APK', 'Exporter sauvegarde', 'Tester Infinix'],
      hours: { '08:00': 'Code Capacitor', '14:00': 'Test alarme' },
      tasks: [
        { text: 'Sauvegarder ZIP', done: true },
        { text: 'Vérifier vidéos', done: false },
      ],
      journal: 'Journée complète avec accents éèàç et souvenir précieux.',
    });
    await saveAgendaPage<AgendaDayData>('day', '2026-12-24', {
      date: '2026-12-24',
      priorities: ['Préparer APK', 'Exporter sauvegarde', 'Tester Infinix v2'],
      hours: { '08:00': 'Code Capacitor', '14:00': 'Test alarme' },
      tasks: [
        { text: 'Sauvegarder ZIP', done: true },
        { text: 'Vérifier vidéos', done: true },
      ],
      journal: 'Journée mise à jour avec accents éèàç.',
    });

    // 3. Son personnalisé + rappel lié
    const customSoundBytes = new Uint8Array([1, 2, 3, 4, 5, 9, 8, 7]);
    const savedSound = await saveCustomSound(
      new Blob([customSoundBytes], { type: 'audio/mpeg' }),
      'sonnerie_pers.mp3',
      async () => 2.5,
    );
    await updateAgendaSettings({ default_sound_id: savedSound.id });

    await createReminder({
      title: 'Réveil matin avec vocal',
      remind_at: '2026-12-25T07:00',
      recurrence: 'daily',
      recurrence_time: '07:00',
      sound_id: savedSound.id,
    });

    // 4. Évaluation hebdomadaire
    await evaluateWeekLocally('2026-12-21');

    // 5. Stories multimédias (texte, image, vidéo, vocal, document, + une archivée)
    const imgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 10, 20, 30, 40]);
    const vidBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 99, 100]);
    const voiceBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 11, 22, 33, 44, 55]);
    const docBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

    await addStoryItem({
      date: '2026-12-24',
      kind: 'text',
      text: 'Ma story texte du jour',
    });
    const imgStory = await addStoryItem({
      date: '2026-12-24',
      kind: 'image',
      caption: 'Photo souvenir',
      file_name: 'souvenir.jpg',
      mime_type: 'image/jpeg',
      blob: new Blob([imgBytes], { type: 'image/jpeg' }),
    });
    const vidStory = await addStoryItem({
      date: '2026-12-24',
      kind: 'video',
      caption: 'Courte vidéo',
      file_name: 'clip.mp4',
      mime_type: 'video/mp4',
      blob: new Blob([vidBytes], { type: 'video/mp4' }),
    });
    const voiceStory = await addStoryItem({
      date: '2026-12-24',
      kind: 'voice',
      caption: 'Mon vocal du soir',
      file_name: 'vocal.m4a',
      mime_type: 'audio/mp4',
      duration_sec: 12,
      blob: new Blob([voiceBytes], { type: 'audio/mp4' }),
    });
    const docStory = await addStoryItem({
      date: '2026-12-24',
      kind: 'document',
      caption: 'Notes PDF',
      file_name: 'notes.pdf',
      mime_type: 'application/pdf',
      blob: new Blob([docBytes], { type: 'application/pdf' }),
    });
    const archivedStory = await addStoryItem({
      date: '2026-12-24',
      kind: 'text',
      text: 'Story archivée à garder',
    });
    await archiveStoryItem(archivedStory.id);

    // 6. Fonctionnalités personnalisées (active + archivée) et entrées texte/média
    const galleryFeat = await createCustomFeature({
      name: 'Souvenirs famille',
      description: 'Photos, vidéos et notes',
      style: 'gallery',
    });
    const featImgBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 42]);
    const featVoiceBytes = new Uint8Array([77, 88, 99, 11, 22]);
    await addFeatureEntry({
      feature_id: galleryFeat.id,
      date: '2026-12-24',
      text: 'Photo de Noël',
      media_kind: 'image',
      file_name: 'noel.png',
      mime_type: 'image/png',
      blob: new Blob([featImgBytes], { type: 'image/png' }),
    });
    await addFeatureEntry({
      feature_id: galleryFeat.id,
      date: '2026-12-24',
      text: 'Vocal lié',
      media_kind: 'voice',
      file_name: 'note.m4a',
      mime_type: 'audio/mp4',
      duration_sec: 4,
      blob: new Blob([featVoiceBytes], { type: 'audio/mp4' }),
    });
    const archivedFeat = await createCustomFeature({
      name: 'Ancienne rubrique',
      description: 'Archivée',
      style: 'note',
    });
    await archiveCustomFeature(archivedFeat.id);

    // 7. Export ZIP complet
    const exported = await exportFullZipBackup();
    expect(exported.filename).toMatch(/^agenda_miaro_complet_\d{4}-\d{2}-\d{2}\.zip$/);
    expect(exported.zip_bytes).toBeGreaterThan(0);
    expect(exported.pages_count).toBe(1);
    expect(exported.versions_count).toBe(2);
    expect(exported.reminders_count).toBe(1);
    expect(exported.reviews_count).toBe(1);
    expect(exported.sounds_count).toBe(1);
    expect(exported.stories_count).toBe(6);
    expect(exported.features_count).toBe(2);
    expect(exported.feature_entries_count).toBe(2);
    expect(exported.media_files_count).toBe(7); // 1 sound + 4 story media + 2 feature media

    // 8. Tout effacer pour simuler une nouvelle installation APK vierge
    await clearDatabase();
    if (typeof localStorage !== 'undefined') localStorage.clear();

    // 9. Aperçu puis restauration
    const preview = await previewFullZipBackupImport(exported.blob);
    expect(preview.pages_new).toBe(1);
    expect(preview.versions_new).toBe(2);
    expect(preview.reminders_new).toBe(1);
    expect(preview.reviews_new).toBe(1);
    expect(preview.sounds_new).toBe(1);
    expect(preview.stories_new).toBe(6);
    expect(preview.stories_media_count).toBe(4);
    expect(preview.features_new).toBe(2);
    expect(preview.feature_entries_new).toBe(2);
    expect(preview.feature_entries_media_count).toBe(2);
    expect(preview.media_files_count).toBe(7);
    expect(preview.missing_media_count).toBe(0);
    expect(preview.theme).toBe('dark');

    const res = await confirmFullZipBackupImport(preview);
    expect(res.missing_media_count).toBe(0);
    expect(res.restored_media_files).toBe(7);
    expect(res.theme_restored).toBe('dark');

    // 10. Vérifier chaque donnée restaurée octet par octet
    const settings = await getAgendaSettings();
    expect(settings.owner_name).toBe('Miaro');
    expect(settings.default_year).toBe(2027);
    expect(settings.sound_volume).toBe(0.65);
    expect(settings.sound_repeat_max_sec).toBe(60);
    expect(settings.default_sound_id).toBe(savedSound.id);

    const dayPage = await getAgendaPage<AgendaDayData>('day', '2026-12-24');
    expect(dayPage.version).toBe(2);
    expect(dayPage.data.journal).toBe('Journée mise à jour avec accents éèàç.');
    expect(dayPage.data.priorities[2]).toBe('Tester Infinix v2');
    const versions = await listPageVersions('day:2026-12-24');
    expect(versions.map((v) => v.version)).toEqual([2, 1]);

    const rems = await listReminders(new Date('2026-12-24T12:00:00'));
    expect(rems.reminders).toHaveLength(1);
    expect(rems.reminders[0].title).toBe('Réveil matin avec vocal');
    expect(rems.reminders[0].sound_id).toBe(savedSound.id);

    const reviews = await listWeeklyReviews();
    expect(reviews).toHaveLength(1);

    const sounds = await listCustomSounds();
    expect(sounds).toHaveLength(1);
    expect(await blobBytes(sounds[0].blob)).toEqual(Array.from(customSoundBytes));

    const stories = await listStoriesByDate('2026-12-24');
    expect(stories).toHaveLength(5);
    expect(stories.find((s) => s.kind === 'text')?.text).toBe('Ma story texte du jour');
    expect(await blobBytes(stories.find((s) => s.id === imgStory.id)?.blob)).toEqual(
      Array.from(imgBytes),
    );
    expect(await blobBytes(stories.find((s) => s.id === vidStory.id)?.blob)).toEqual(
      Array.from(vidBytes),
    );
    expect(await blobBytes(stories.find((s) => s.id === voiceStory.id)?.blob)).toEqual(
      Array.from(voiceBytes),
    );
    expect(await blobBytes(stories.find((s) => s.id === docStory.id)?.blob)).toEqual(
      Array.from(docBytes),
    );

    const archivedStories = await listArchivedStories();
    expect(archivedStories.some((s) => s.id === archivedStory.id)).toBe(true);

    const features = await listCustomFeatures();
    expect(features.map((f) => f.name)).toEqual(['Souvenirs famille']);
    const archFeats = await listArchivedCustomFeatures();
    expect(archFeats.map((f) => f.name)).toEqual(['Ancienne rubrique']);

    const featEntries = await listAllActiveFeatureEntries();
    expect(featEntries).toHaveLength(2);
    expect(await blobBytes(featEntries.find((e) => e.media_kind === 'image')?.blob)).toEqual(
      Array.from(featImgBytes),
    );
    expect(await blobBytes(featEntries.find((e) => e.media_kind === 'voice')?.blob)).toEqual(
      Array.from(featVoiceBytes),
    );

    // 11. Réimporter le même ZIP ne crée AUCUN doublon
    const previewAgain = await previewFullZipBackupImport(exported.blob);
    expect(previewAgain.pages_new).toBe(0);
    expect(previewAgain.pages_updated).toBe(0);
    expect(previewAgain.versions_new).toBe(0);
    expect(previewAgain.reminders_new).toBe(0);
    expect(previewAgain.reminders_updated).toBe(0);
    expect(previewAgain.reviews_new).toBe(0);
    expect(previewAgain.sounds_new).toBe(0);
    expect(previewAgain.stories_new).toBe(0);
    expect(previewAgain.stories_updated).toBe(0);
    expect(previewAgain.features_new).toBe(0);
    expect(previewAgain.feature_entries_new).toBe(0);

    await confirmFullZipBackupImport(previewAgain);
    expect((await listStoriesByDate('2026-12-24')).length).toBe(5);
    expect((await listAllActiveFeatureEntries()).length).toBe(2);
    expect((await listArchivedItems()).pages.length).toBe(0);
  });

  it('rejette proprement une archive ZIP invalide', async () => {
    await expect(previewFullZipBackupImport(new Blob(['pas un zip']))).rejects.toThrow(/ZIP/);
  });
});
