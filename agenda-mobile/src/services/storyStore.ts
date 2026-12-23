import type { AgendaStoryItem, StoryMediaKind } from '../types/agenda';
import { getAgendaDB } from './db';

function nowIso(): string {
  return new Date().toISOString();
}

export const MAX_STORY_MEDIA_BYTES = 50 * 1024 * 1024; // 50 Mo (images/vidéos/audio locaux)

export async function listStoriesByDate(dateIso: string): Promise<AgendaStoryItem[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('stories', 'by-date', dateIso);
  return rows
    .filter((r) => !r.is_archived)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function listAllActiveStories(): Promise<AgendaStoryItem[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('stories', 'by-archived', 0);
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
}

export async function listArchivedStories(): Promise<AgendaStoryItem[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('stories', 'by-archived', 1);
  return rows.sort((a, b) => (b.archived_at || '').localeCompare(a.archived_at || ''));
}

export async function addStoryItem(input: {
  date: string;
  kind: StoryMediaKind;
  text?: string;
  caption?: string;
  blob?: Blob | null;
  file_name?: string;
  mime_type?: string;
  duration_sec?: number | null;
}): Promise<AgendaStoryItem> {
  if (input.blob && input.blob.size > MAX_STORY_MEDIA_BYTES) {
    throw new Error('Ce fichier dépasse la limite locale de 50 Mo.');
  }
  const cleanText = (input.text ?? '').trim();
  if (input.kind === 'text' && !cleanText) {
    throw new Error('Le texte de la story ne peut pas être vide.');
  }
  if (input.kind !== 'text' && !input.blob) {
    throw new Error('Aucun média fourni pour cette story.');
  }

  const ts = nowIso();
  const record: AgendaStoryItem = {
    id: `story_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    date: input.date,
    kind: input.kind,
    text: cleanText,
    caption: (input.caption ?? '').trim(),
    file_name: input.file_name?.trim() || undefined,
    mime_type: input.mime_type || input.blob?.type || undefined,
    size_bytes: input.blob ? input.blob.size : undefined,
    duration_sec: input.duration_sec ?? null,
    blob: input.blob ?? null,
    is_archived: 0,
    archived_at: null,
    created_at: ts,
    updated_at: ts,
  };

  const db = await getAgendaDB();
  await db.put('stories', record);
  return record;
}

export async function updateStoryItem(
  id: string,
  patch: { text?: string; caption?: string; date?: string },
): Promise<AgendaStoryItem> {
  const db = await getAgendaDB();
  const existing = await db.get('stories', id);
  if (!existing) throw new Error('Story introuvable.');
  const updated: AgendaStoryItem = {
    ...existing,
    text: patch.text !== undefined ? patch.text : existing.text,
    caption: patch.caption !== undefined ? patch.caption : existing.caption,
    date: patch.date !== undefined ? patch.date : existing.date,
    updated_at: nowIso(),
  };
  await db.put('stories', updated);
  return updated;
}

export async function deleteStoryItem(id: string): Promise<void> {
  const db = await getAgendaDB();
  await db.delete('stories', id);
}

export async function archiveStoryItem(id: string): Promise<AgendaStoryItem> {
  const db = await getAgendaDB();
  const existing = await db.get('stories', id);
  if (!existing) throw new Error('Story introuvable.');
  const updated: AgendaStoryItem = {
    ...existing,
    is_archived: 1,
    archived_at: nowIso(),
    updated_at: nowIso(),
  };
  await db.put('stories', updated);
  return updated;
}

export async function restoreStoryItem(id: string): Promise<AgendaStoryItem> {
  const db = await getAgendaDB();
  const existing = await db.get('stories', id);
  if (!existing) throw new Error('Story introuvable.');
  const updated: AgendaStoryItem = {
    ...existing,
    is_archived: 0,
    archived_at: null,
    updated_at: nowIso(),
  };
  await db.put('stories', updated);
  return updated;
}
