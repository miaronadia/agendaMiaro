import type {
  AgendaEvent,
  AgendaEventImage,
  AgendaEventTable,
  AgendaEventType,
} from '../types/agenda';
import {
  getReminderTimingStatus,
  nowIso,
  parseLocalDateTimeMs,
  parseSearchDateQuery,
  toLocalDateTimeStr,
} from './agendaStore';
import { getAgendaDB } from './db';

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function parseEventKeywords(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = normalizeText(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function getEventDateTimeStr(event: Pick<AgendaEvent, 'date' | 'time'>): string | null {
  if (!event.date) return null;
  if (!event.time) return null;
  return `${event.date}T${event.time.slice(0, 5)}`;
}

export function isEventDateTimeFuture(
  date: string,
  time: string,
  nowMs = Date.now(),
): boolean {
  if (!date || !time) return false;
  const targetMs = parseLocalDateTimeMs(`${date}T${time.slice(0, 5)}`);
  if (targetMs === null) return false;
  return targetMs > nowMs;
}

export function validateEventInput(
  input: {
    title: string;
    date: string;
    time?: string;
    type: AgendaEventType;
  },
  nowMs = Date.now(),
): void {
  if (!input.title.trim()) {
    throw new Error('Le titre de l’événement est obligatoire.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test((input.date || '').trim())) {
    throw new Error('La date de l’événement est obligatoire.');
  }
  if (input.type === 'alert' || input.type === 'alarm') {
    const cleanTime = (input.time || '').trim();
    if (!/^\d{2}:\d{2}/.test(cleanTime)) {
      throw new Error(
        `L’heure est obligatoire pour ${input.type === 'alarm' ? 'une alarme' : 'une alerte'}.`,
      );
    }
    if (!isEventDateTimeFuture(input.date.trim(), cleanTime, nowMs)) {
      throw new Error(
        `${input.type === 'alarm' ? 'Une alarme' : 'Une alerte'} doit être programmée à une date et une heure futures. Utilise « Simple note » pour un événement passé ou actuel.`,
      );
    }
  }
}

// --- Utilitaires purs pour les tableaux intégrés ---

export function createEventTable(title: string, rawColumns: string[]): AgendaEventTable {
  const columns = rawColumns.map((c, i) => c.trim() || `Colonne ${i + 1}`);
  if (columns.length === 0) {
    throw new Error('Le tableau doit contenir au moins une colonne.');
  }
  return {
    id: `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim() || 'Tableau',
    columns,
    rows: [columns.map(() => '')],
  };
}

export function addTableRow(table: AgendaEventTable): AgendaEventTable {
  return {
    ...table,
    rows: [...table.rows, table.columns.map(() => '')],
  };
}

export function updateTableCell(
  table: AgendaEventTable,
  rowIdx: number,
  colIdx: number,
  value: string,
): AgendaEventTable {
  return {
    ...table,
    rows: table.rows.map((row, r) =>
      r === rowIdx ? row.map((cell, c) => (c === colIdx ? value : cell)) : row,
    ),
  };
}

export function deleteTableRow(table: AgendaEventTable, rowIdx: number): AgendaEventTable {
  return {
    ...table,
    rows: table.rows.filter((_, r) => r !== rowIdx),
  };
}

export function addTableColumn(table: AgendaEventTable, colName: string): AgendaEventTable {
  const name = colName.trim() || `Colonne ${table.columns.length + 1}`;
  return {
    ...table,
    columns: [...table.columns, name],
    rows: table.rows.map((row) => [...row, '']),
  };
}

export function renameTableColumn(
  table: AgendaEventTable,
  colIdx: number,
  newName: string,
): AgendaEventTable {
  return {
    ...table,
    columns: table.columns.map((col, c) => (c === colIdx ? newName : col)),
  };
}

export function deleteTableColumn(table: AgendaEventTable, colIdx: number): AgendaEventTable {
  if (table.columns.length <= 1) {
    throw new Error('Un tableau doit conserver au moins une colonne.');
  }
  return {
    ...table,
    columns: table.columns.filter((_, c) => c !== colIdx),
    rows: table.rows.map((row) => row.filter((_, c) => c !== colIdx)),
  };
}

// --- CRUD IndexedDB ---

export async function listActiveEvents(): Promise<AgendaEvent[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('events', 'by-archived', 0);
  return rows.sort((a, b) => {
    const ka = `${a.date}T${a.time || '00:00'}`;
    const kb = `${b.date}T${b.time || '00:00'}`;
    return kb.localeCompare(ka);
  });
}

export async function listArchivedEvents(): Promise<AgendaEvent[]> {
  const db = await getAgendaDB();
  const rows = await db.getAllFromIndex('events', 'by-archived', 1);
  return rows.sort((a, b) => (b.archived_at || '').localeCompare(a.archived_at || ''));
}

export interface CreateEventInput {
  title: string;
  keywords?: string[];
  date: string;
  time?: string;
  description?: string;
  type: AgendaEventType;
  sound_id?: string | null;
  ringtone_volume?: number;
  voice_blob?: Blob | null;
  voice_mime_type?: string;
  voice_duration_sec?: number | null;
  voice_volume?: number;
  images?: AgendaEventImage[];
  tables?: AgendaEventTable[];
}

export async function createEvent(input: CreateEventInput): Promise<AgendaEvent> {
  validateEventInput({
    title: input.title,
    date: input.date,
    time: input.time,
    type: input.type,
  });
  const ts = nowIso();
  const record: AgendaEvent = {
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: input.title.trim(),
    keywords: input.keywords || [],
    date: input.date.trim(),
    time: (input.time || '').trim().slice(0, 5),
    description: (input.description || '').trim(),
    type: input.type,
    sound_id: input.sound_id && input.sound_id !== 'default' ? input.sound_id : null,
    ringtone_volume: input.ringtone_volume ?? 0.8,
    voice_blob: input.voice_blob ?? null,
    voice_mime_type: input.voice_mime_type,
    voice_duration_sec: input.voice_duration_sec ?? null,
    voice_volume: input.voice_volume ?? 1,
    images: input.images || [],
    tables: input.tables || [],
    is_completed: 0,
    last_triggered_at: null,
    is_archived: 0,
    archived_at: null,
    created_at: ts,
    updated_at: ts,
  };
  const db = await getAgendaDB();
  await db.put('events', record);
  return record;
}

export async function updateEvent(
  id: string,
  patch: Partial<CreateEventInput>,
  options?: { skipFutureCheck?: boolean },
): Promise<AgendaEvent> {
  const db = await getAgendaDB();
  const existing = await db.get('events', id);
  if (!existing) throw new Error('Événement introuvable.');

  const nextType = patch.type ?? existing.type;
  const nextDate = patch.date !== undefined ? patch.date.trim() : existing.date;
  const nextTime = patch.time !== undefined ? patch.time.trim().slice(0, 5) : existing.time;
  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;

  const scheduleChanged =
    nextType !== existing.type || nextDate !== existing.date || nextTime !== existing.time;

  if (!options?.skipFutureCheck && (scheduleChanged || (nextType !== 'note' && !existing.is_completed))) {
    validateEventInput({ title: nextTitle, date: nextDate, time: nextTime, type: nextType });
  } else if (!nextTitle) {
    throw new Error('Le titre de l’événement est obligatoire.');
  }

  const updated: AgendaEvent = {
    ...existing,
    title: nextTitle,
    keywords: patch.keywords !== undefined ? patch.keywords : existing.keywords,
    date: nextDate,
    time: nextTime,
    description: patch.description !== undefined ? patch.description.trim() : existing.description,
    type: nextType,
    sound_id:
      patch.sound_id !== undefined
        ? patch.sound_id && patch.sound_id !== 'default'
          ? patch.sound_id
          : null
        : existing.sound_id,
    ringtone_volume:
      patch.ringtone_volume !== undefined ? patch.ringtone_volume : (existing.ringtone_volume ?? 0.8),
    voice_blob: patch.voice_blob !== undefined ? patch.voice_blob : existing.voice_blob,
    voice_mime_type:
      patch.voice_mime_type !== undefined ? patch.voice_mime_type : existing.voice_mime_type,
    voice_duration_sec:
      patch.voice_duration_sec !== undefined
        ? patch.voice_duration_sec
        : existing.voice_duration_sec,
    voice_volume:
      patch.voice_volume !== undefined ? patch.voice_volume : (existing.voice_volume ?? 1),
    images: patch.images !== undefined ? patch.images : existing.images,
    tables: patch.tables !== undefined ? patch.tables : existing.tables,
    is_completed: scheduleChanged ? 0 : existing.is_completed,
    last_triggered_at: scheduleChanged ? null : existing.last_triggered_at,
    updated_at: nowIso(),
  };

  await db.put('events', updated);
  return updated;
}

export async function archiveEvent(id: string): Promise<AgendaEvent> {
  const db = await getAgendaDB();
  const existing = await db.get('events', id);
  if (!existing) throw new Error('Événement introuvable.');
  const ts = nowIso();
  const updated: AgendaEvent = {
    ...existing,
    is_archived: 1,
    archived_at: ts,
    updated_at: ts,
  };
  await db.put('events', updated);
  return updated;
}

export async function restoreEvent(id: string): Promise<AgendaEvent> {
  const db = await getAgendaDB();
  const existing = await db.get('events', id);
  if (!existing) throw new Error('Événement introuvable.');
  const updated: AgendaEvent = {
    ...existing,
    is_archived: 0,
    archived_at: null,
    updated_at: nowIso(),
  };
  await db.put('events', updated);
  return updated;
}

export async function markEventTriggered(id: string, completed = true): Promise<AgendaEvent> {
  const db = await getAgendaDB();
  const existing = await db.get('events', id);
  if (!existing) throw new Error('Événement introuvable.');
  const ts = nowIso();
  const updated: AgendaEvent = {
    ...existing,
    is_completed: completed ? 1 : existing.is_completed,
    last_triggered_at: toLocalDateTimeStr(new Date(), true),
    updated_at: ts,
  };
  await db.put('events', updated);
  return updated;
}

export async function listDueEvents(refNow = new Date()): Promise<{
  due_now: AgendaEvent[];
  missed: AgendaEvent[];
}> {
  const active = await listActiveEvents();
  const nowMs = refNow.getTime();
  const due_now: AgendaEvent[] = [];
  const missed: AgendaEvent[] = [];

  for (const evt of active) {
    if (evt.type === 'note' || evt.is_completed) continue;
    const dtStr = getEventDateTimeStr(evt);
    if (!dtStr) continue;
    const targetMs = parseLocalDateTimeMs(dtStr);
    if (targetMs === null || nowMs < targetMs) continue;
    const ltMs = parseLocalDateTimeMs(evt.last_triggered_at);
    if (ltMs !== null && ltMs >= targetMs) continue;

    const status = getReminderTimingStatus(dtStr, nowMs);
    if (status === 'missed') missed.push(evt);
    else due_now.push(evt);
  }
  return { due_now, missed };
}

export function searchEvents(
  events: AgendaEvent[],
  query: string,
  filterType: 'all' | AgendaEventType = 'all',
  filterTime: 'all' | 'past' | 'today' | 'future' = 'all',
  todayIso = toLocalDateTimeStr(new Date()).slice(0, 10),
): AgendaEvent[] {
  const clean = query.trim();
  const exactDate = clean ? parseSearchDateQuery(clean) : null;
  const needle = clean ? normalizeText(clean) : '';

  return events.filter((evt) => {
    if (filterType !== 'all' && evt.type !== filterType) return false;
    if (filterTime !== 'all') {
      const rel = evt.date === todayIso ? 'today' : evt.date < todayIso ? 'past' : 'future';
      if (rel !== filterTime) return false;
    }
    if (!clean) return true;
    if (exactDate && evt.date === exactDate) return true;

    if (normalizeText(evt.title).includes(needle)) return true;
    if (normalizeText(evt.date).includes(needle)) return true;
    if (normalizeText(evt.description || '').includes(needle)) return true;
    if ((evt.keywords || []).some((kw) => normalizeText(kw).includes(needle))) return true;

    for (const tbl of evt.tables || []) {
      if (normalizeText(tbl.title || '').includes(needle)) return true;
      if (tbl.columns.some((col) => normalizeText(col).includes(needle))) return true;
      for (const row of tbl.rows) {
        if (row.some((cell) => normalizeText(cell).includes(needle))) return true;
      }
    }

    return false;
  });
}
