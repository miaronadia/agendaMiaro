import type {
  AgendaCustomFeature,
  AgendaCustomFeatureEntry,
  CustomFeatureStyle,
} from '../types/agenda';
import { getAgendaDB } from './db';

let lastTimestampMs = 0;

function nowIso(): string {
  const now = Date.now();
  const safeMs = now <= lastTimestampMs ? lastTimestampMs + 1 : now;
  lastTimestampMs = safeMs;
  return new Date(safeMs).toISOString();
}

export const CUSTOM_FEATURE_STYLE_OPTIONS: ReadonlyArray<{
  id: CustomFeatureStyle;
  label: string;
  description: string;
}> = [
  { id: 'note', label: 'Note', description: 'Écrire des notes libres et idées qui reviennent à la ligne' },
  { id: 'checklist', label: 'Liste à cocher', description: 'Suivre des éléments à cocher jour après jour' },
  { id: 'reminder', label: 'Rappel', description: 'Créer des rappels liés à cette fonctionnalité' },
  { id: 'gallery', label: 'Galerie', description: 'Conserver des photos et vidéos localement' },
  { id: 'audio', label: 'Audio', description: 'Importer des chansons ou enregistrer un vocal' },
  {
    id: 'document',
    label: 'Documents',
    description: 'Classer des fichiers PDF, DOC, PPTX, CSV et XLSX',
  },
];

export async function listCustomFeatures(): Promise<AgendaCustomFeature[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('custom_features', 'by-archived', 0);
  return rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function listArchivedCustomFeatures(): Promise<AgendaCustomFeature[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('custom_features', 'by-archived', 1);
  return rows.sort((a, b) => (b.archived_at || '').localeCompare(a.archived_at || ''));
}

export async function createCustomFeature(input: {
  name: string;
  description: string;
  style: CustomFeatureStyle;
}): Promise<AgendaCustomFeature> {
  const name = input.name.trim();
  if (!name) throw new Error('Le nom de la fonctionnalité est obligatoire.');
  const ts = nowIso();
  const record: AgendaCustomFeature = {
    id: `feat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    description: input.description.trim(),
    style: input.style,
    is_archived: 0,
    archived_at: null,
    created_at: ts,
    updated_at: ts,
  };
  const db = await getAgendaDB();
  await db.put('custom_features', record);
  return record;
}

export async function updateCustomFeature(
  id: string,
  patch: Partial<Pick<AgendaCustomFeature, 'name' | 'description' | 'style'>>,
): Promise<AgendaCustomFeature> {
  const db = await getAgendaDB();
  const existing = await db.get('custom_features', id);
  if (!existing) throw new Error('Fonctionnalité introuvable.');
  const updated: AgendaCustomFeature = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    description:
      patch.description !== undefined ? patch.description.trim() : existing.description,
    style: patch.style ?? existing.style,
    updated_at: nowIso(),
  };
  await db.put('custom_features', updated);
  return updated;
}

export async function archiveCustomFeature(id: string): Promise<AgendaCustomFeature> {
  const db = await getAgendaDB();
  const existing = await db.get('custom_features', id);
  if (!existing) throw new Error('Fonctionnalité introuvable.');
  const updated: AgendaCustomFeature = {
    ...existing,
    is_archived: 1,
    archived_at: nowIso(),
    updated_at: nowIso(),
  };
  await db.put('custom_features', updated);
  return updated;
}

export async function restoreCustomFeature(id: string): Promise<AgendaCustomFeature> {
  const db = await getAgendaDB();
  const existing = await db.get('custom_features', id);
  if (!existing) throw new Error('Fonctionnalité introuvable.');
  const updated: AgendaCustomFeature = {
    ...existing,
    is_archived: 0,
    archived_at: null,
    updated_at: nowIso(),
  };
  await db.put('custom_features', updated);
  return updated;
}

export async function listFeatureEntries(
  featureId: string,
): Promise<AgendaCustomFeatureEntry[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('custom_feature_entries', 'by-feature', featureId);
  return rows
    .filter((r) => !r.is_archived)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function listAllActiveFeatureEntries(): Promise<AgendaCustomFeatureEntry[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('custom_feature_entries', 'by-archived', 0);
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function addFeatureEntry(input: {
  feature_id: string;
  date: string;
  text?: string;
  done?: boolean;
  remind_at?: string | null;
  linked_reminder_uid?: string | null;
  media_kind?: 'image' | 'video' | 'audio' | 'voice' | 'document' | null;
  file_name?: string;
  mime_type?: string;
  duration_sec?: number | null;
  blob?: Blob | null;
}): Promise<AgendaCustomFeatureEntry> {
  const ts = nowIso();
  const entry: AgendaCustomFeatureEntry = {
    id: `fent_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    feature_id: input.feature_id,
    date: input.date,
    text: (input.text ?? '').trim(),
    done: Boolean(input.done),
    remind_at: input.remind_at ?? null,
    linked_reminder_uid: input.linked_reminder_uid ?? null,
    media_kind: input.media_kind ?? null,
    file_name: input.file_name,
    mime_type: input.mime_type || input.blob?.type,
    size_bytes: input.blob ? input.blob.size : undefined,
    duration_sec: input.duration_sec ?? null,
    blob: input.blob ?? null,
    is_archived: 0,
    archived_at: null,
    created_at: ts,
    updated_at: ts,
  };
  const db = await getAgendaDB();
  await db.put('custom_feature_entries', entry);
  return entry;
}

export async function updateFeatureEntry(
  id: string,
  patch: Partial<Pick<AgendaCustomFeatureEntry, 'text' | 'done' | 'date' | 'remind_at'>>,
): Promise<AgendaCustomFeatureEntry> {
  const db = await getAgendaDB();
  const existing = await db.get('custom_feature_entries', id);
  if (!existing) throw new Error('Élément introuvable.');
  const updated: AgendaCustomFeatureEntry = {
    ...existing,
    text: patch.text !== undefined ? patch.text : existing.text,
    done: patch.done !== undefined ? patch.done : existing.done,
    date: patch.date !== undefined ? patch.date : existing.date,
    remind_at: patch.remind_at !== undefined ? patch.remind_at : existing.remind_at,
    updated_at: nowIso(),
  };
  await db.put('custom_feature_entries', updated);
  return updated;
}

export async function deleteFeatureEntry(id: string): Promise<void> {
  const db = await getAgendaDB();
  await db.delete('custom_feature_entries', id);
}
