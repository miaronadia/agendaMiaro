import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, describe, expect, it } from 'vitest';

if (structuredClone(new Blob(['ok'])).size === undefined) {
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
}

import {
  getAgendaPage,
  listUpcomingPlannedDays,
  normalizePageData,
  parseSearchDateQuery,
  saveAgendaPage,
  searchAgendaAll,
} from '../services/agendaStore';
import {
  addFeatureEntry,
  archiveCustomFeature,
  createCustomFeature,
  deleteFeatureEntry,
  listArchivedCustomFeatures,
  listCustomFeatures,
  listFeatureEntries,
  restoreCustomFeature,
  updateCustomFeature,
  updateFeatureEntry,
} from '../services/customFeatureStore';
import { resetAgendaDBCache } from '../services/db';
import {
  getDocumentBadgeMeta,
  isSupportedDocumentFile,
  resolveDocumentMimeType,
} from '../services/documentService';
import {
  getMalagasyCycleDay,
  getMalagasyDayInfo,
  MALAGASY_28_DAY_CYCLE,
} from '../services/malagasyCalendar';
import {
  addStoryItem,
  deleteStoryItem,
  listStoriesByDate,
  updateStoryItem,
} from '../services/storyStore';
import type { AgendaDayData } from '../types/agenda';

describe('Améliorations Mon quotidien', () => {
  beforeEach(async () => {
    await resetAgendaDBCache();
    await new Promise<void>((res) => {
      const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
  });

  describe('Calendrier malgache et phases lunaires (heure de Madagascar)', () => {
    it('contient exactement 28 jours dans l’ordre spécifié', () => {
      expect(MALAGASY_28_DAY_CYCLE).toHaveLength(28);
      expect(MALAGASY_28_DAY_CYCLE[0]).toEqual({ name: 'Haravoana', quality: 'Mandravina' });
      expect(MALAGASY_28_DAY_CYCLE[1]).toEqual({ name: 'Soambola', quality: 'Mamoa' });
      expect(MALAGASY_28_DAY_CYCLE[27]).toEqual({ name: 'Alahasaty', quality: 'Mandravina' });
    });

    it('vérifie les 3 dates tests obligatoires demandées', () => {
      // 3 janvier 2026 = pleine lune (Fenomanana ☺)
      const jan3 = getMalagasyDayInfo('2026-01-03');
      expect(jan3.moonPhase?.id).toBe('full_moon');
      expect(jan3.moonPhase?.malagasyName).toBe('Fenomanana');
      expect(jan3.moonPhase?.symbol).toBe('☺');
      expect(jan3.cycle.name).toBe('Adalomanana');
      expect(jan3.cycle.quality).toBe('Mamody');

      // 18 janvier 2026 = nouvelle lune (Tsinambolana ●) ET Haravoana (Mandravina)
      const jan18 = getMalagasyDayInfo('2026-01-18');
      expect(jan18.cycle.name).toBe('Haravoana');
      expect(jan18.cycle.quality).toBe('Mandravina');
      expect(jan18.cycle.isHaravoana).toBe(true);
      expect(jan18.moonPhase?.id).toBe('new_moon');
      expect(jan18.moonPhase?.malagasyName).toBe('Tsinambolana');
      expect(jan18.moonPhase?.symbol).toBe('●');

      // 7 juin 2026 = Haravoana (Mandravina)
      const jun7 = getMalagasyDayInfo('2026-06-07');
      expect(jun7.cycle.name).toBe('Haravoana');
      expect(jun7.cycle.quality).toBe('Mandravina');
      expect(jun7.cycle.isHaravoana).toBe(true);
    });

    it('correspond aux photos 2026 et tient compte du fuseau Indian/Antananarivo (UTC+3)', () => {
      expect(getMalagasyCycleDay('2026-01-01')).toMatchObject({
        name: 'Tratsany',
        quality: 'Mamoa',
      });
      expect(getMalagasyCycleDay('2026-02-15')).toMatchObject({
        name: 'Haravoana',
        isHaravoana: true,
      });
      expect(getMalagasyDayInfo('2026-01-10').moonPhase?.id).toBe('last_quarter');
      expect(getMalagasyDayInfo('2026-01-10').moonPhase?.symbol).toBe('☽');
      expect(getMalagasyDayInfo('2026-01-26').moonPhase?.id).toBe('first_quarter');
      expect(getMalagasyDayInfo('2026-01-26').moonPhase?.symbol).toBe('☾');

      // Pleine lune du 1er fév 2026 22:09 UTC = 2 fév 2026 01:09 heure de Madagascar !
      expect(getMalagasyDayInfo('2026-02-01').moonPhase).toBeNull();
      const feb2 = getMalagasyDayInfo('2026-02-02');
      expect(feb2.moonPhase?.id).toBe('full_moon');
      expect(feb2.moonPhase?.madagascarDate).toBe('2026-02-02');

      // Vérifications juin 2026 sur photo 2
      expect(getMalagasyDayInfo('2026-06-15').moonPhase?.id).toBe('new_moon');
      expect(getMalagasyDayInfo('2026-06-22').moonPhase?.id).toBe('first_quarter');
      expect(getMalagasyDayInfo('2026-06-30').moonPhase?.id).toBe('full_moon');
    });
  });

  describe('Journal rétrocompatible, Stories multimédias et Recherche passé/futur', () => {
    it('préserve les anciennes pages sans champ journal', () => {
      const legacy = normalizePageData('day', '2026-01-05', {
        date: '2026-01-05',
        priorities: ['Ancienne priorité', '', ''],
        hours: {},
        tasks: [{ text: 'Ancienne tâche', done: true }],
      }) as AgendaDayData;
      expect(legacy.priorities[0]).toBe('Ancienne priorité');
      expect(legacy.tasks[0].done).toBe(true);
      expect(legacy.journal).toBe('');
    });

    it('crée, modifie et supprime des stories texte, image, vidéo, audio et vocal liées à une date', async () => {
      const sText = await addStoryItem({
        date: '2026-12-23',
        kind: 'text',
        text: 'Belle journée à Antananarivo',
      });
      const sImg = await addStoryItem({
        date: '2026-12-23',
        kind: 'image',
        blob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
        file_name: 'photo.png',
        caption: 'Lever de soleil',
      });
      const sVid = await addStoryItem({
        date: '2026-12-23',
        kind: 'video',
        blob: new Blob([new Uint8Array([0, 0, 0, 24])], { type: 'video/mp4' }),
        file_name: 'clip.mp4',
      });
      const sAudio = await addStoryItem({
        date: '2026-12-23',
        kind: 'audio',
        blob: new Blob([new Uint8Array([73, 68, 51])], { type: 'audio/mpeg' }),
        file_name: 'chanson.mp3',
      });
      const sVoice = await addStoryItem({
        date: '2026-12-23',
        kind: 'voice',
        blob: new Blob([new Uint8Array([26, 69, 223, 163])], { type: 'audio/webm' }),
        duration_sec: 12,
        caption: 'Vocal soir',
      });

      const list = await listStoriesByDate('2026-12-23');
      expect(list).toHaveLength(5);
      expect(list.map((x) => x.kind).sort()).toEqual(['audio', 'image', 'text', 'video', 'voice']);

      // Modification
      await updateStoryItem(sText.id, { text: 'Magnifique journée à Tana' });
      await updateStoryItem(sImg.id, { caption: 'Coucher de soleil' });
      const afterEdit = await listStoriesByDate('2026-12-23');
      expect(afterEdit.find((x) => x.id === sText.id)?.text).toBe('Magnifique journée à Tana');
      expect(afterEdit.find((x) => x.id === sImg.id)?.caption).toBe('Coucher de soleil');

      // Suppression
      await deleteStoryItem(sVid.id);
      await deleteStoryItem(sAudio.id);
      await deleteStoryItem(sVoice.id);
      expect(await listStoriesByDate('2026-12-23')).toHaveLength(2);
    });

    it('recherche par date précise ou mot-clé dans le passé comme dans le futur', async () => {
      expect(parseSearchDateQuery('2026-01-18')).toBe('2026-01-18');
      expect(parseSearchDateQuery('18/01/2026')).toBe('2026-01-18');
      expect(parseSearchDateQuery('18 janvier 2026')).toBe('2026-01-18');
      expect(parseSearchDateQuery('réunion')).toBeNull();

      // Passé
      await saveAgendaPage<AgendaDayData>('day', '2026-05-10', {
        date: '2026-05-10',
        priorities: ['Préparer présentation Miaro', '', ''],
        hours: {},
        tasks: [],
        journal: 'Très fier de ce projet.',
      });
      // Futur (planification anticipée)
      await saveAgendaPage<AgendaDayData>('day', '2027-02-14', {
        date: '2027-02-14',
        priorities: ['Présentation finale Miaro', '', ''],
        hours: { '10:00': 'Soutenance' },
        tasks: [{ text: 'Imprimer dossier', done: false }],
        journal: 'Jour important à venir.',
      });
      await addStoryItem({
        date: '2026-06-01',
        kind: 'text',
        text: 'Souvenir de Miaro à Fianarantsoa',
      });

      const kw = await searchAgendaAll('miaro', '2026-12-23');
      expect(kw.results.some((r) => r.date === '2026-05-10' && r.relation === 'past')).toBe(true);
      expect(kw.results.some((r) => r.date === '2027-02-14' && r.relation === 'future')).toBe(true);
      expect(kw.results.some((r) => r.date === '2026-06-01' && r.source === 'story')).toBe(true);

      const exact = await searchAgendaAll('14/02/2027', '2026-12-23');
      expect(exact.exactDate).toBe('2027-02-14');
      expect(exact.results.length).toBeGreaterThanOrEqual(2);

      // Liste des prochains jours planifiés
      const upcoming = await listUpcomingPlannedDays('2026-12-23', 5);
      expect(upcoming).toHaveLength(1);
      expect(upcoming[0].date).toBe('2027-02-14');

      // Vérifie que la page future s'ouvre intacte le jour venu
      const loadedFuture = await getAgendaPage<AgendaDayData>('day', '2027-02-14');
      expect(loadedFuture.data.priorities[0]).toBe('Présentation finale Miaro');
      expect(loadedFuture.data.journal).toBe('Jour important à venir.');
    });
  });

  describe('Mes propres fonctionnalités (sans programmer)', () => {
    it('crée, modifie, utilise, archive et restaure une fonctionnalité personnalisée', async () => {
      const fNote = await createCustomFeature({
        name: 'Lectures',
        description: 'Livres à lire',
        style: 'note',
      });
      const fCheck = await createCustomFeature({
        name: 'Courses',
        description: 'Liste rapide',
        style: 'checklist',
      });
      const fGal = await createCustomFeature({
        name: 'Photos souvenirs',
        description: 'Mes moments',
        style: 'gallery',
      });

      expect((await listCustomFeatures()).map((f) => f.name)).toEqual([
        'Lectures',
        'Courses',
        'Photos souvenirs',
      ]);

      const e1 = await addFeatureEntry({
        feature_id: fCheck.id,
        date: '2026-12-23',
        text: 'Acheter café malgache',
      });
      await updateFeatureEntry(e1.id, { done: true });
      const checkEntries = await listFeatureEntries(fCheck.id);
      expect(checkEntries[0].done).toBe(true);

      await addFeatureEntry({
        feature_id: fGal.id,
        date: '2026-12-23',
        text: 'Sunset',
        media_kind: 'image',
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
        file_name: 'sunset.jpg',
      });
      expect((await listFeatureEntries(fGal.id))[0].blob?.size).toBe(3);

      await updateCustomFeature(fNote.id, { name: 'Lectures 2026', description: 'Romans & essais' });
      await deleteFeatureEntry(e1.id);
      expect(await listFeatureEntries(fCheck.id)).toHaveLength(0);

      await archiveCustomFeature(fNote.id);
      expect((await listCustomFeatures()).some((f) => f.id === fNote.id)).toBe(false);
      expect((await listArchivedCustomFeatures()).some((f) => f.id === fNote.id)).toBe(true);

      await restoreCustomFeature(fNote.id);
      const restored = (await listCustomFeatures()).find((f) => f.id === fNote.id);
      expect(restored?.name).toBe('Lectures 2026');
    });

    it('accepte et stocke les documents PDF, DOC, DOCX, PPTX, CSV et XLSX', async () => {
      for (const name of ['cours.pdf', 'rapport.doc', 'memoire.docx', 'slides.pptx', 'data.csv', 'budget.xlsx']) {
        expect(isSupportedDocumentFile({ name })).toBe(true);
      }
      expect(isSupportedDocumentFile({ name: 'script.exe', type: 'application/x-msdownload' })).toBe(false);
      expect(resolveDocumentMimeType('cours.pdf')).toBe('application/pdf');
      expect(getDocumentBadgeMeta('cours.pdf').canPreviewPdf).toBe(true);
      expect(getDocumentBadgeMeta('data.csv').canPreviewCsv).toBe(true);
      expect(getDocumentBadgeMeta('budget.xlsx').label).toBe('XLSX');

      const docStory = await addStoryItem({
        date: '2026-12-23',
        kind: 'document',
        blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
        file_name: 'planning_2027.pdf',
        mime_type: 'application/pdf',
        caption: 'Mon planning PDF',
      });
      const stories = await listStoriesByDate('2026-12-23');
      expect(stories.some((s) => s.id === docStory.id && s.kind === 'document')).toBe(true);

      const fDoc = await createCustomFeature({
        name: 'Mes cours',
        description: 'Documents de classe',
        style: 'document',
      });
      await addFeatureEntry({
        feature_id: fDoc.id,
        date: '2026-12-23',
        text: 'Tableau CSV',
        media_kind: 'document',
        blob: new Blob(['nom,note\nMiaro,18'], { type: 'text/csv' }),
        file_name: 'notes.csv',
      });
      const docEntries = await listFeatureEntries(fDoc.id);
      expect(docEntries).toHaveLength(1);
      expect(docEntries[0].media_kind).toBe('document');

      const searchPdf = await searchAgendaAll('planning_2027', '2026-12-23');
      expect(searchPdf.results.some((r) => r.source === 'story')).toBe(true);
      const searchCsv = await searchAgendaAll('notes.csv', '2026-12-23');
      expect(searchCsv.results.some((r) => r.source === 'custom_feature')).toBe(true);
    });
  });
});
