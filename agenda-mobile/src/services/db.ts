import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AgendaCustomSound,
  AgendaPageRecord,
  AgendaPageVersion,
  AgendaReminder,
  AgendaSettings,
  AgendaWeeklyReview,
} from '../types/agenda';

interface AgendaDBSchema extends DBSchema {
  settings: {
    key: number;
    value: AgendaSettings;
  };
  pages: {
    key: string;
    value: AgendaPageRecord;
    indexes: { 'by-type': string; 'by-archived': number };
  };
  versions: {
    key: string; // uid = `${page_id}#v${version}`
    value: AgendaPageVersion;
    indexes: { 'by-page': string };
  };
  reminders: {
    key: string; // uid
    value: AgendaReminder;
    indexes: { 'by-archived': number };
  };
  weekly_reviews: {
    key: string; // uid
    value: AgendaWeeklyReview;
    indexes: { 'by-week': string };
  };
  sounds: {
    key: string; // id
    value: AgendaCustomSound;
    indexes: { 'by-archived': number };
  };
}

const DB_NAME = 'agenda_miaro_offline_db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<AgendaDBSchema>> | null = null;

export function getAgendaDB(): Promise<IDBPDatabase<AgendaDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<AgendaDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pages')) {
          const pages = db.createObjectStore('pages', { keyPath: 'id' });
          pages.createIndex('by-type', 'page_type');
          pages.createIndex('by-archived', 'is_archived');
        }
        if (!db.objectStoreNames.contains('versions')) {
          const vers = db.createObjectStore('versions', { keyPath: 'uid' });
          vers.createIndex('by-page', 'page_id');
        }
        if (!db.objectStoreNames.contains('reminders')) {
          const rems = db.createObjectStore('reminders', { keyPath: 'uid' });
          rems.createIndex('by-archived', 'is_archived');
        }
        if (!db.objectStoreNames.contains('weekly_reviews')) {
          const revs = db.createObjectStore('weekly_reviews', { keyPath: 'uid' });
          revs.createIndex('by-week', 'week_start');
        }
        if (!db.objectStoreNames.contains('sounds')) {
          const sounds = db.createObjectStore('sounds', { keyPath: 'id' });
          sounds.createIndex('by-archived', 'is_archived');
        }
      },
    });
  }
  return dbPromise;
}

export async function resetAgendaDBCache(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}

export async function requestPersistentStorage(): Promise<{
  supported: boolean;
  persisted: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return { supported: false, persisted: false };
  }
  try {
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (already) return { supported: true, persisted: true };
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: granted };
  } catch {
    return { supported: true, persisted: false };
  }
}
