// @vitest-environment node
import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, describe, expect, it } from 'vitest';

if (structuredClone(new Blob(['ok'])).size === undefined) {
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
}

import { saveAgendaPage } from '../services/agendaStore';
import {
  decryptBackupBytes,
  encryptBackupBytes,
  hashPin,
  isEncryptedBackupBytes,
  validatePinFormat,
  verifyPin,
} from '../services/cryptoService';
import { resetAgendaDBCache } from '../services/db';
import { createEvent } from '../services/eventStore';
import {
  confirmFullZipBackupImport,
  exportFullZipBackup,
  isBackupBlobEncrypted,
  previewFullZipBackupImport,
} from '../services/zipBackupService';
import type { AgendaDayData } from '../types/agenda';

async function clearDb() {
  await resetAgendaDBCache();
  await new Promise<void>((res) => {
    const req = indexedDB.deleteDatabase('agenda_miaro_offline_db');
    req.onsuccess = () => res();
    req.onerror = () => res();
    req.onblocked = () => res();
  });
}

describe('Confidentialité : chiffrement ZIP & code PIN', () => {
  beforeEach(async () => {
    await clearDb();
  });

  it('chiffre/déchiffre des octets avec AES-256-GCM et refuse mauvais mot de passe ou altération', async () => {
    const secret = new TextEncoder().encode('Données très privées éèàç');
    const encrypted = await encryptBackupBytes(secret, 'MonMotDePasse!2026', 20_000);
    expect(isEncryptedBackupBytes(encrypted)).toBe(true);
    expect(new TextDecoder().decode(encrypted)).not.toContain('privées');

    const decrypted = await decryptBackupBytes(encrypted, 'MonMotDePasse!2026');
    expect(new TextDecoder().decode(decrypted)).toBe('Données très privées éèàç');

    await expect(decryptBackupBytes(encrypted, 'MauvaisMotDePasse')).rejects.toThrow(
      /Mot de passe incorrect/i,
    );

    // Altérer un octet du ciphertext -> le tag GCM rejette immédiatement
    const tampered = new Uint8Array(encrypted);
    tampered[tampered.length - 1] ^= 0xff;
    await expect(decryptBackupBytes(tampered, 'MonMotDePasse!2026')).rejects.toThrow(
      /incorrect|corrompue|modifiée/i,
    );
  });

  it('exporte une sauvegarde ZIP chiffrée, refuse sans mot de passe, restaure avec mot de passe, et garde les anciens ZIP non chiffrés importables', async () => {
    await saveAgendaPage<AgendaDayData>('day', '2026-12-24', {
      date: '2026-12-24',
      priorities: ['Privé'],
      hours: {},
      tasks: [],
      journal: 'Note confidentielle',
    });
    const imgBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    await createEvent({
      title: 'Événement privé',
      date: '2026-12-24',
      type: 'note',
      images: [
        {
          id: 'p1',
          file_name: 'prive.png',
          mime_type: 'image/png',
          size_bytes: imgBytes.byteLength,
          blob: new Blob([imgBytes], { type: 'image/png' }),
        },
      ],
    });

    // Export chiffré
    const encExport = await exportFullZipBackup(undefined, { password: 'Secret#1234' });
    expect(encExport.encrypted).toBe(true);
    expect(encExport.filename).toMatch(/\.zip\.enc$/);
    expect(await isBackupBlobEncrypted(encExport.blob)).toBe(true);

    // Export non chiffré (simule une ancienne sauvegarde)
    const legacyExport = await exportFullZipBackup();
    expect(legacyExport.encrypted).toBe(false);
    expect(legacyExport.filename).toMatch(/\.zip$/);
    expect(await isBackupBlobEncrypted(legacyExport.blob)).toBe(false);

    // Effacer la base locale
    await clearDb();

    // Sans mot de passe -> refus
    await expect(previewFullZipBackupImport(encExport.blob)).rejects.toThrow(/mot de passe/i);
    // Mauvais mot de passe -> refus
    await expect(
      previewFullZipBackupImport(encExport.blob, { password: 'wrong' }),
    ).rejects.toThrow(/incorrect/i);

    // Bon mot de passe -> restauration complète
    const previewEnc = await previewFullZipBackupImport(encExport.blob, {
      password: 'Secret#1234',
    });
    expect(previewEnc.pages_new).toBe(1);
    expect(previewEnc.events_new).toBe(1);
    expect(previewEnc.events_media_count).toBe(1);
    const resEnc = await confirmFullZipBackupImport(previewEnc);
    expect(resEnc.merged_pages).toBe(1);
    expect(resEnc.merged_events).toBe(1);

    // Ancienne sauvegarde ZIP non chiffrée reste parfaitement importable
    await clearDb();
    const previewLegacy = await previewFullZipBackupImport(legacyExport.blob);
    expect(previewLegacy.pages_new).toBe(1);
    expect(previewLegacy.events_new).toBe(1);
  });

  it('hache et vérifie le code PIN avec sel aléatoire (jamais en clair)', async () => {
    expect(validatePinFormat('123')).toBe(false);
    expect(validatePinFormat('12ab')).toBe(false);
    expect(validatePinFormat('2468')).toBe(true);
    expect(validatePinFormat('12345678')).toBe(true);

    const hashed1 = await hashPin('2468', undefined, 15_000);
    const hashed2 = await hashPin('2468', undefined, 15_000);
    expect(hashed1.hashHex).not.toContain('2468');
    expect(hashed1.saltHex).not.toBe(hashed2.saltHex);
    expect(hashed1.hashHex).not.toBe(hashed2.hashHex);

    expect(await verifyPin('2468', hashed1.saltHex, hashed1.hashHex, 15_000)).toBe(true);
    expect(await verifyPin('2469', hashed1.saltHex, hashed1.hashHex, 15_000)).toBe(false);
  });
});
