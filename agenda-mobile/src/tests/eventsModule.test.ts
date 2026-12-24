import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

if (structuredClone(new Blob(['ok'])).size === undefined) {
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
}

import { resetAgendaDBCache } from '../services/db';
import {
  addTableColumn,
  addTableRow,
  archiveEvent,
  createEvent,
  createEventTable,
  deleteTableColumn,
  deleteTableRow,
  listActiveEvents,
  listArchivedEvents,
  listDueEvents,
  markEventTriggered,
  parseEventKeywords,
  renameTableColumn,
  restoreEvent,
  searchEvents,
  updateTableCell,
} from '../services/eventStore';
import {
  confirmFullZipBackupImport,
  exportFullZipBackup,
  previewFullZipBackupImport,
} from '../services/zipBackupService';

async function clearDb() {
  await resetAgendaDBCache();
  await new Promise<void>((res) => {
    const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
    req.onsuccess = () => res();
    req.onerror = () => res();
    req.onblocked = () => res();
  });
}

describe('Module indépendant Événements + tableaux + sauvegarde ZIP', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    await clearDb();
  });

  it('autorise note passée/présente/future mais refuse alerte ou alarme non future', async () => {
    const notePast = await createEvent({
      title: 'Souvenir passé',
      date: '2020-01-10',
      time: '12:00',
      type: 'note',
      description: 'Ancien événement',
    });
    expect(notePast.type).toBe('note');

    await expect(
      createEvent({
        title: 'Alerte passée',
        date: '2020-01-10',
        time: '10:00',
        type: 'alert',
      }),
    ).rejects.toThrow(/futur/i);

    await expect(
      createEvent({
        title: 'Alarme sans heure',
        date: '2035-05-01',
        time: '',
        type: 'alarm',
      }),
    ).rejects.toThrow(/heure/i);

    const futureAlarm = await createEvent({
      title: 'Rendez-vous futur',
      date: '2035-05-01',
      time: '08:30',
      type: 'alarm',
      keywords: parseEventKeywords('santé, Urgent, santé; matin'),
    });
    expect(futureAlarm.keywords).toEqual(['santé', 'Urgent', 'matin']);
  });

  it('crée, modifie et supprime lignes et colonnes d’un tableau intégré', () => {
    let tbl = createEventTable('Budget', ['Article', 'Prix']);
    expect(tbl.columns).toEqual(['Article', 'Prix']);
    expect(tbl.rows).toHaveLength(1);

    tbl = updateTableCell(tbl, 0, 0, 'Gâteau');
    tbl = updateTableCell(tbl, 0, 1, '50000 Ar');
    tbl = addTableRow(tbl);
    tbl = updateTableCell(tbl, 1, 0, 'Boissons');
    tbl = addTableColumn(tbl, 'Note');
    tbl = updateTableCell(tbl, 1, 2, 'Sans sucre');
    tbl = renameTableColumn(tbl, 1, 'Montant');

    expect(tbl.columns).toEqual(['Article', 'Montant', 'Note']);
    expect(tbl.rows[0]).toEqual(['Gâteau', '50000 Ar', '']);
    expect(tbl.rows[1]).toEqual(['Boissons', '', 'Sans sucre']);

    tbl = deleteTableRow(tbl, 0);
    expect(tbl.rows).toHaveLength(1);
    tbl = deleteTableColumn(tbl, 2);
    expect(tbl.columns).toEqual(['Article', 'Montant']);

    // Impossible de supprimer la dernière colonne restante
    const singleCol = deleteTableColumn(tbl, 1);
    expect(() => deleteTableColumn(singleCol, 0)).toThrow(/au moins une colonne/i);
  });

  it('recherche par titre, mot-clé, date (FR/ISO) et contenu de tableau', async () => {
    const tbl = updateTableCell(
      createEventTable('Programme', ['Activité', 'Responsable']),
      0,
      0,
      'Discours ouverture',
    );
    await createEvent({
      title: 'Fête familiale',
      keywords: ['famille', 'Noël'],
      date: '2026-12-25',
      time: '12:00',
      type: 'note',
      tables: [tbl],
    });

    const all = await listActiveEvents();
    expect(searchEvents(all, 'fete', 'all', 'all', '2026-12-24')).toHaveLength(1);
    expect(searchEvents(all, 'noel', 'all', 'all', '2026-12-24')).toHaveLength(1);
    expect(searchEvents(all, '25/12/2026', 'all', 'all', '2026-12-24')).toHaveLength(1);
    expect(searchEvents(all, 'discours ouverture', 'all', 'all', '2026-12-24')).toHaveLength(1);
    expect(searchEvents(all, 'introuvable', 'all', 'all', '2026-12-24')).toHaveLength(0);
    expect(searchEvents(all, '', 'note', 'future', '2026-12-24')).toHaveLength(1);
    expect(searchEvents(all, '', 'alarm', 'all', '2026-12-24')).toHaveLength(0);
  });

  it('archive/restaure un événement et déclenche les alarmes dues puis les arrête', async () => {
    const evt = await createEvent({
      title: 'Alarme test',
      date: '2035-06-15',
      time: '14:00',
      type: 'alarm',
    });

    const due = await listDueEvents(new Date(2035, 5, 15, 14, 0, 10));
    expect(due.due_now.map((e) => e.id)).toEqual([evt.id]);

    await markEventTriggered(evt.id, true);
    const afterStop = await listDueEvents(new Date(2035, 5, 15, 14, 0, 40));
    expect(afterStop.due_now).toHaveLength(0);

    await archiveEvent(evt.id);
    expect(await listActiveEvents()).toHaveLength(0);
    expect((await listArchivedEvents()).map((e) => e.id)).toEqual([evt.id]);

    await restoreEvent(evt.id);
    expect((await listActiveEvents()).map((e) => e.id)).toEqual([evt.id]);
  });

  it('inclut événements, images, vocal et tableaux dans la sauvegarde et restauration ZIP', async () => {
    const imgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const voiceBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 5, 6, 7]);
    const tbl = updateTableCell(
      createEventTable('Checklist', ['Élément', 'Statut']),
      0,
      0,
      'Imprimer badge',
    );

    const created = await createEvent({
      title: 'Soutenance',
      keywords: ['université', 'oral'],
      date: '2035-09-10',
      time: '09:00',
      description: 'Présentation finale',
      type: 'alarm',
      ringtone_volume: 0.55,
      voice_volume: 0.95,
      voice_blob: new Blob([voiceBytes], { type: 'audio/mp4' }),
      voice_mime_type: 'audio/mp4',
      voice_duration_sec: 7,
      images: [
        {
          id: 'img1',
          file_name: 'salle.jpg',
          mime_type: 'image/jpeg',
          size_bytes: imgBytes.byteLength,
          blob: new Blob([imgBytes], { type: 'image/jpeg' }),
        },
      ],
      tables: [tbl],
    });

    const exported = await exportFullZipBackup();
    expect(exported.events_count).toBe(1);
    expect(exported.media_files_count).toBe(2);

    await clearDb();

    const preview = await previewFullZipBackupImport(exported.blob);
    expect(preview.events_new).toBe(1);
    expect(preview.events_media_count).toBe(2);
    expect(preview.missing_media_count).toBe(0);

    const res = await confirmFullZipBackupImport(preview);
    expect(res.merged_events).toBe(1);
    expect(res.restored_media_files).toBe(2);

    const restored = await listActiveEvents();
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe(created.id);
    expect(restored[0].keywords).toEqual(['université', 'oral']);
    expect(restored[0].tables[0].rows[0][0]).toBe('Imprimer badge');
    expect(Array.from(new Uint8Array(await restored[0].images[0].blob.arrayBuffer()))).toEqual(
      Array.from(imgBytes),
    );
    expect(Array.from(new Uint8Array(await restored[0].voice_blob!.arrayBuffer()))).toEqual(
      Array.from(voiceBytes),
    );
    expect(restored[0].ringtone_volume).toBe(0.55);
    expect(restored[0].voice_volume).toBe(0.95);

    // Deuxième import = 0 doublon
    const again = await previewFullZipBackupImport(exported.blob);
    expect(again.events_new).toBe(0);
    expect(again.events_updated).toBe(0);
  });
});
