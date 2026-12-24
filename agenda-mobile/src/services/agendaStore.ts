import type {
  AgendaBackupPayload,
  AgendaCalendarCell,
  AgendaCalendarMonth,
  AgendaCustomSound,
  AgendaDayData,
  AgendaImportPreview,
  AgendaMonthEvalData,
  AgendaPageRecord,
  AgendaPageType,
  AgendaPageVersion,
  AgendaQuarterEvalData,
  AgendaReminder,
  AgendaSearchResult,
  AgendaSettings,
  AgendaSoundBackupItem,
  AgendaWeekData,
  AgendaWeeklyReview,
  AgendaWeeklyReviewAnalysis,
  AnyAgendaPageData,
  SoundRepeatMaxSec,
} from '../types/agenda';
import { getAgendaDB } from './db';
import {
  base64ToBlob,
  blobToBase64,
  DEFAULT_SOUND_ID,
  MAX_CUSTOM_SOUND_BYTES,
  validateAndMeasureAudioBlob,
} from './soundService';

export const MONTH_NAMES_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

export const WEEKDAY_NAMES_FR = [
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
  'Dimanche',
];

export const HOURS_07_21 = Array.from({ length: 15 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`);

export function nowIso(): string {
  return new Date().toISOString();
}

export function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function getMondayIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = (dt.getUTCDay() + 6) % 7; // 0 = Lundi
  dt.setUTCDate(dt.getUTCDate() - wd);
  return dt.toISOString().slice(0, 10);
}

export function normalizePageKey(pageType: AgendaPageType, pageKey: string): string {
  const clean = pageKey.trim();
  if (pageType === 'week') {
    return getMondayIso(clean);
  }
  return clean;
}

export function defaultPageData(pageType: AgendaPageType, pageKey: string): AnyAgendaPageData {
  if (pageType === 'week') {
    const days: Record<string, string> = {};
    for (let i = 0; i < 7; i++) days[String(i)] = '';
    return { week_start: pageKey, days, notes: '' } satisfies AgendaWeekData;
  }
  if (pageType === 'day') {
    const hours: Record<string, string> = {};
    for (const h of HOURS_07_21) hours[h] = '';
    return {
      date: pageKey,
      priorities: ['', '', ''],
      hours,
      tasks: Array.from({ length: 5 }, () => ({ text: '', done: false })),
      journal: '',
    } satisfies AgendaDayData;
  }
  if (pageType === 'month_eval') {
    return {
      month_key: pageKey,
      rows: Array.from({ length: 31 }, (_, i) => ({ day: i + 1, done: false, comment: '' })),
    } satisfies AgendaMonthEvalData;
  }
  return {
    year: pageKey,
    quarters: {
      T1: { evaluation: '', objectives: '' },
      T2: { evaluation: '', objectives: '' },
      T3: { evaluation: '', objectives: '' },
      T4: { evaluation: '', objectives: '' },
    },
  } satisfies AgendaQuarterEvalData;
}

export function normalizePageData(
  pageType: AgendaPageType,
  pageKey: string,
  raw: Partial<AnyAgendaPageData> | Record<string, unknown>,
): AnyAgendaPageData {
  const base = defaultPageData(pageType, pageKey);
  if (pageType === 'week') {
    const w = base as AgendaWeekData;
    const rawW = raw as Partial<AgendaWeekData>;
    const daysIn = rawW.days || {};
    for (let i = 0; i < 7; i++) {
      w.days[String(i)] = String(daysIn[String(i)] ?? '');
    }
    w.notes = String(rawW.notes ?? '');
    return w;
  }
  if (pageType === 'day') {
    const d = base as AgendaDayData;
    const rawD = raw as Partial<AgendaDayData>;
    const prios = Array.isArray(rawD.priorities) ? rawD.priorities : [];
    d.priorities = [
      String(prios[0] ?? ''),
      String(prios[1] ?? ''),
      String(prios[2] ?? ''),
    ];
    const hoursIn = rawD.hours || {};
    for (const h of HOURS_07_21) {
      d.hours[h] = String(hoursIn[h] ?? '');
    }
    const tasksIn = Array.isArray(rawD.tasks) ? rawD.tasks : [];
    d.tasks = Array.from({ length: 5 }, (_, i) => ({
      text: String(tasksIn[i]?.text ?? ''),
      done: Boolean(tasksIn[i]?.done ?? false),
    }));
    d.journal = String(rawD.journal ?? '');
    return d;
  }
  if (pageType === 'month_eval') {
    const m = base as AgendaMonthEvalData;
    const rawM = raw as Partial<AgendaMonthEvalData>;
    const rowsIn = Array.isArray(rawM.rows) ? rawM.rows : [];
    const byDay = new Map<number, { done?: boolean; comment?: string }>();
    for (const r of rowsIn) {
      if (r && typeof r.day === 'number') byDay.set(r.day, r);
    }
    m.rows = Array.from({ length: 31 }, (_, i) => {
      const src = byDay.get(i + 1);
      return {
        day: i + 1,
        done: Boolean(src?.done ?? false),
        comment: String(src?.comment ?? ''),
      };
    });
    return m;
  }
  const q = base as AgendaQuarterEvalData;
  const rawQ = raw as Partial<AgendaQuarterEvalData>;
  const qIn = rawQ.quarters || ({} as AgendaQuarterEvalData['quarters']);
  for (const key of ['T1', 'T2', 'T3', 'T4'] as const) {
    q.quarters[key] = {
      evaluation: String(qIn[key]?.evaluation ?? ''),
      objectives: String(qIn[key]?.objectives ?? ''),
    };
  }
  return q;
}

export async function getAgendaSettings(): Promise<AgendaSettings> {
  const db = await getAgendaDB();
  const existing = await db.get('settings', 1);
  if (existing) {
    return {
      ...existing,
      default_sound_id: existing.default_sound_id || DEFAULT_SOUND_ID,
      sound_volume: existing.sound_volume ?? 0.8,
      sound_repeat_max_sec: (existing.sound_repeat_max_sec ?? 0) as SoundRepeatMaxSec,
    };
  }
  const initial: AgendaSettings = {
    id: 1,
    default_year: 2027,
    owner_name: '',
    last_export_at: null,
    default_sound_id: DEFAULT_SOUND_ID,
    sound_volume: 0.8,
    sound_repeat_max_sec: 0,
    updated_at: nowIso(),
  };
  await db.put('settings', initial);
  return initial;
}

export async function updateAgendaSettings(
  patch: Partial<
    Pick<
      AgendaSettings,
      | 'default_year'
      | 'owner_name'
      | 'last_export_at'
      | 'default_sound_id'
      | 'sound_volume'
      | 'sound_repeat_max_sec'
      | 'pin_enabled'
      | 'pin_salt'
      | 'pin_hash'
      | 'pin_iterations'
      | 'pin_auto_lock_sec'
    >
  >,
): Promise<AgendaSettings> {
  const db = await getAgendaDB();
  const cur = await getAgendaSettings();
  const next: AgendaSettings = {
    ...cur,
    ...patch,
    default_year: patch.default_year ?? cur.default_year,
    owner_name: patch.owner_name !== undefined ? patch.owner_name.trim() : cur.owner_name,
    default_sound_id: patch.default_sound_id ?? cur.default_sound_id ?? DEFAULT_SOUND_ID,
    sound_volume:
      patch.sound_volume !== undefined
        ? Math.min(1, Math.max(0, Number(patch.sound_volume)))
        : cur.sound_volume ?? 0.8,
    sound_repeat_max_sec:
      patch.sound_repeat_max_sec !== undefined
        ? patch.sound_repeat_max_sec
        : cur.sound_repeat_max_sec ?? 0,
    updated_at: nowIso(),
  };
  await db.put('settings', next);
  return next;
}

export async function shouldRemindWeeklyExport(now = new Date()): Promise<boolean> {
  const settings = await getAgendaSettings();
  if (!settings.last_export_at) {
    const db = await getAgendaDB();
    const pagesCount = await db.count('pages');
    return pagesCount > 0;
  }
  const last = new Date(settings.last_export_at);
  if (Number.isNaN(last.getTime())) return true;
  const diffDays = (now.getTime() - last.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= 7;
}

export async function getAnnualCalendar(year: number): Promise<{
  year: number;
  months: AgendaCalendarMonth[];
  filled_days_count: number;
}> {
  const db = await getAgendaDB();
  const allPages = await db.getAll('pages');
  const filledDays = new Set<string>();

  for (const p of allPages) {
    if (p.page_type !== 'day' || p.is_archived || !p.page_key.startsWith(`${year}-`)) continue;
    const d = p.data as AgendaDayData;
    const hasPrio = d.priorities?.some((x) => x.trim().length > 0);
    const hasHour = Object.values(d.hours || {}).some((x) => x.trim().length > 0);
    const hasTask = d.tasks?.some((t) => t.text.trim().length > 0 || t.done);
    const hasJournal = (d.journal || '').trim().length > 0;
    if (hasPrio || hasHour || hasTask || hasJournal) filledDays.add(p.page_key);
  }

  const months: AgendaCalendarMonth[] = [];
  for (let m = 1; m <= 12; m++) {
    const first = new Date(Date.UTC(year, m - 1, 1));
    const last = new Date(Date.UTC(year, m, 0));
    const startOffset = (first.getUTCDay() + 6) % 7; // 0 = Lundi
    const gridStart = new Date(Date.UTC(year, m - 1, 1 - startOffset));

    const weeks: AgendaCalendarCell[][] = [];
    const cur = new Date(gridStart);
    while (cur <= last || cur.getUTCDay() !== 1) {
      const weekRow: AgendaCalendarCell[] = [];
      for (let i = 0; i < 7; i++) {
        const iso = cur.toISOString().slice(0, 10);
        const inMonth = cur.getUTCMonth() === m - 1;
        weekRow.push({
          date: iso,
          day: cur.getUTCDate(),
          in_month: inMonth,
          is_weekend: i >= 5,
          has_entries: inMonth && filledDays.has(iso),
        });
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      weeks.push(weekRow);
      if (weeks.length >= 6) break;
    }
    months.push({ month: m, name: MONTH_NAMES_FR[m - 1], weeks });
  }

  return { year, months, filled_days_count: filledDays.size };
}

export async function getAgendaPage<T extends AnyAgendaPageData>(
  pageType: AgendaPageType,
  pageKey: string,
): Promise<AgendaPageRecord<T>> {
  const normKey = normalizePageKey(pageType, pageKey);
  const pageId = `${pageType}:${normKey}`;
  const db = await getAgendaDB();
  const row = await db.get('pages', pageId);

  if (!row) {
    const ts = nowIso();
    return {
      id: pageId,
      page_type: pageType,
      page_key: normKey,
      data: defaultPageData(pageType, normKey) as T,
      version: 0,
      is_archived: 0,
      archived_at: null,
      created_at: ts,
      updated_at: ts,
    };
  }
  return {
    ...row,
    data: normalizePageData(pageType, normKey, row.data) as T,
  };
}

export async function saveAgendaPage<T extends AnyAgendaPageData>(
  pageType: AgendaPageType,
  pageKey: string,
  data: T,
  changeSource = 'manual',
): Promise<AgendaPageRecord<T>> {
  const normKey = normalizePageKey(pageType, pageKey);
  const pageId = `${pageType}:${normKey}`;
  const normalized = normalizePageData(pageType, normKey, data);
  const serializedNew = JSON.stringify(normalized);
  const ts = nowIso();

  const db = await getAgendaDB();
  const existing = await db.get('pages', pageId);

  if (existing && JSON.stringify(existing.data) === serializedNew && existing.is_archived === 0) {
    return { ...existing, data: normalized as T };
  }

  const nextVersion = existing ? existing.version + 1 : 1;
  const nextRecord: AgendaPageRecord = {
    id: pageId,
    page_type: pageType,
    page_key: normKey,
    data: normalized,
    version: nextVersion,
    is_archived: 0,
    archived_at: null,
    created_at: existing?.created_at || ts,
    updated_at: ts,
  };

  const versionRecord: AgendaPageVersion = {
    uid: `${pageId}#v${nextVersion}`,
    page_id: pageId,
    version: nextVersion,
    data: normalized,
    change_source: changeSource,
    created_at: ts,
  };

  const tx = db.transaction(['pages', 'versions'], 'readwrite');
  await tx.objectStore('pages').put(nextRecord);
  await tx.objectStore('versions').put(versionRecord);
  await tx.done;

  return nextRecord as AgendaPageRecord<T>;
}

export async function archiveAgendaPage(pageId: string): Promise<AgendaPageRecord> {
  const db = await getAgendaDB();
  const row = await db.get('pages', pageId);
  if (!row) throw new Error('Page agenda introuvable.');
  const ts = nowIso();
  const nextVersion = row.version + 1;
  const updated: AgendaPageRecord = {
    ...row,
    is_archived: 1,
    archived_at: ts,
    version: nextVersion,
    updated_at: ts,
  };
  const ver: AgendaPageVersion = {
    uid: `${pageId}#v${nextVersion}`,
    page_id: pageId,
    version: nextVersion,
    data: row.data,
    change_source: 'archive',
    created_at: ts,
  };
  const tx = db.transaction(['pages', 'versions'], 'readwrite');
  await tx.objectStore('pages').put(updated);
  await tx.objectStore('versions').put(ver);
  await tx.done;
  return updated;
}

export async function restoreAgendaPage(pageId: string): Promise<AgendaPageRecord> {
  const db = await getAgendaDB();
  const row = await db.get('pages', pageId);
  if (!row) throw new Error('Page agenda introuvable.');
  const ts = nowIso();
  const nextVersion = row.version + 1;
  const updated: AgendaPageRecord = {
    ...row,
    is_archived: 0,
    archived_at: null,
    version: nextVersion,
    updated_at: ts,
  };
  const ver: AgendaPageVersion = {
    uid: `${pageId}#v${nextVersion}`,
    page_id: pageId,
    version: nextVersion,
    data: row.data,
    change_source: 'restore',
    created_at: ts,
  };
  const tx = db.transaction(['pages', 'versions'], 'readwrite');
  await tx.objectStore('pages').put(updated);
  await tx.objectStore('versions').put(ver);
  await tx.done;
  return updated;
}

export async function listPageVersions(pageId: string): Promise<AgendaPageVersion[]> {
  const db = await getAgendaDB();
  const list = await db.getAllFromIndex('versions', 'by-page', pageId);
  return list.sort((a, b) => b.version - a.version);
}

export async function restorePageVersion(
  pageId: string,
  versionNum: number,
): Promise<AgendaPageRecord> {
  const db = await getAgendaDB();
  const page = await db.get('pages', pageId);
  const ver = await db.get('versions', `${pageId}#v${versionNum}`);
  if (!page || !ver) throw new Error('Version introuvable.');
  return saveAgendaPage(page.page_type, page.page_key, ver.data, 'restore');
}

export async function listArchivedItems(): Promise<{
  pages: AgendaPageRecord[];
  reminders: AgendaReminder[];
  sounds: AgendaCustomSound[];
}> {
  const db = await getAgendaDB();
  const [pages, reminders, sounds] = await Promise.all([
    db.getAllFromIndex('pages', 'by-archived', 1),
    db.getAllFromIndex('reminders', 'by-archived', 1),
    db.getAllFromIndex('sounds', 'by-archived', 1),
  ]);
  return {
    pages: pages.sort((a, b) => (b.archived_at || '').localeCompare(a.archived_at || '')),
    reminders: reminders.sort((a, b) => (b.archived_at || '').localeCompare(a.archived_at || '')),
    sounds: sounds.sort((a, b) => (b.archived_at || '').localeCompare(a.archived_at || '')),
  };
}

export async function listCustomSounds(): Promise<AgendaCustomSound[]> {
  const db = await getAgendaDB();
  const active = await db.getAllFromIndex('sounds', 'by-archived', 0);
  return active.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function saveCustomSound(
  blob: Blob,
  fileName: string,
  customDecoder?: (buf: ArrayBuffer) => Promise<number>,
): Promise<AgendaCustomSound> {
  const { durationSec, mimeType } = await validateAndMeasureAudioBlob(blob, fileName, customDecoder);
  const ts = nowIso();
  const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const record: AgendaCustomSound = {
    id,
    name: fileName.trim() || 'Son personnalisé',
    mime_type: mimeType,
    size_bytes: blob.size,
    duration_sec: durationSec,
    blob,
    is_archived: 0,
    archived_at: null,
    created_at: ts,
  };
  const db = await getAgendaDB();
  await db.put('sounds', record);
  return record;
}

export async function archiveCustomSound(soundId: string): Promise<AgendaCustomSound> {
  const db = await getAgendaDB();
  const existing = await db.get('sounds', soundId);
  if (!existing) throw new Error('Son personnalisé introuvable.');
  const updated: AgendaCustomSound = {
    ...existing,
    is_archived: 1,
    archived_at: nowIso(),
  };
  await db.put('sounds', updated);
  return updated;
}

export async function restoreCustomSound(soundId: string): Promise<AgendaCustomSound> {
  const db = await getAgendaDB();
  const existing = await db.get('sounds', soundId);
  if (!existing) throw new Error('Son personnalisé introuvable.');
  const updated: AgendaCustomSound = {
    ...existing,
    is_archived: 0,
    archived_at: null,
  };
  await db.put('sounds', updated);
  return updated;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toLocalDateTimeStr(d: Date, includeSeconds = false): string {
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours(),
  )}:${pad2(d.getMinutes())}`;
  return includeSeconds ? `${base}:${pad2(d.getSeconds())}` : base;
}

export function parseLocalDateTimeMs(isoLocal: string | null | undefined): number | null {
  if (!isoLocal) return null;
  const clean = isoLocal.trim();
  const [dPart, tPart] = clean.split('T');
  if (!dPart || !tPart) return null;
  const [y, m, d] = dPart.split('-').map(Number);
  const timeParts = tPart.slice(0, 8).split(':').map(Number);
  const hh = timeParts[0] ?? 0;
  const mm = timeParts[1] ?? 0;
  const ss = timeParts[2] ?? 0;
  if ([y, m, d, hh, mm, ss].some((v) => Number.isNaN(v))) return null;
  return new Date(y, m - 1, d, hh, mm, ss, 0).getTime();
}

export const REMINDER_MISSED_THRESHOLD_MS = 5 * 60 * 1000;

export type ReminderTimingStatus = 'upcoming' | 'on_time' | 'late' | 'missed';

export function getReminderTimingStatus(
  remindAt: string | null | undefined,
  nowMs = Date.now(),
): ReminderTimingStatus {
  const targetMs = parseLocalDateTimeMs(remindAt);
  if (targetMs === null) return 'upcoming';
  const diffMs = nowMs - targetMs;
  if (diffMs < 0) return 'upcoming';
  if (diffMs < 60_000) return 'on_time';
  if (diffMs <= REMINDER_MISSED_THRESHOLD_MS) return 'late';
  return 'missed';
}

export function computeEffectiveRemindAt(params: {
  remind_at?: string | null;
  minutes_before?: number;
  recurrence: 'none' | 'daily' | 'weekly_sunday';
  recurrence_time?: string | null;
  now?: Date;
}): string | null {
  const cur = params.now || new Date();
  if (params.recurrence === 'none') {
    if (!params.remind_at) return null;
    const raw = params.remind_at.trim();
    const hasSeconds = raw.length >= 19;
    const [dPart, tPart] = raw.split('T');
    if (!dPart || !tPart) return raw;
    const [y, m, d] = dPart.split('-').map(Number);
    const tNums = tPart.slice(0, 8).split(':').map(Number);
    const hh = tNums[0] ?? 0;
    const mm = tNums[1] ?? 0;
    const ss = hasSeconds ? (tNums[2] ?? 0) : 0;
    const dt = new Date(y, m - 1, d, hh, mm, ss);
    const minsBefore = Math.max(0, Number(params.minutes_before || 0));
    if (minsBefore > 0) {
      dt.setMinutes(dt.getMinutes() - minsBefore);
    }
    return toLocalDateTimeStr(dt, hasSeconds);
  }

  const [hh, mm] = (params.recurrence_time || '19:00').split(':').map((x) => Number(x) || 0);
  if (params.recurrence === 'daily') {
    const candidate = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), hh, mm, 0);
    if (candidate <= cur) candidate.setDate(candidate.getDate() + 1);
    return toLocalDateTimeStr(candidate);
  }

  const daysUntilSun = (7 - cur.getDay()) % 7;
  const candidate = new Date(
    cur.getFullYear(),
    cur.getMonth(),
    cur.getDate() + daysUntilSun,
    hh,
    mm,
    0,
  );
  if (candidate <= cur) candidate.setDate(candidate.getDate() + 7);
  return toLocalDateTimeStr(candidate);
}

export async function listReminders(refNow = new Date()): Promise<{
  reminders: AgendaReminder[];
  due_now: AgendaReminder[];
  missed: AgendaReminder[];
  overdue: AgendaReminder[];
  next_reminder: AgendaReminder | null;
}> {
  const db = await getAgendaDB();
  const active = await db.getAllFromIndex('reminders', 'by-archived', 0);
  active.sort((a, b) => {
    if (a.is_completed !== b.is_completed) return a.is_completed - b.is_completed;
    return (a.remind_at || '').localeCompare(b.remind_at || '');
  });

  const nowMs = refNow.getTime();
  const due_now: AgendaReminder[] = [];
  const missed: AgendaReminder[] = [];
  const upcoming: AgendaReminder[] = [];

  for (const rem of active) {
    if (rem.is_completed) continue;
    const targetMs = parseLocalDateTimeMs(rem.remind_at);
    if (targetMs === null) continue;

    if (nowMs >= targetMs) {
      const ltMs = parseLocalDateTimeMs(rem.last_triggered_at);
      if (ltMs !== null && ltMs >= targetMs) continue;
      const status = getReminderTimingStatus(rem.remind_at, nowMs);
      if (status === 'missed') {
        missed.push(rem);
      } else {
        due_now.push(rem);
      }
    } else {
      upcoming.push(rem);
    }
  }

  const next_reminder =
    upcoming.length > 0
      ? upcoming.reduce((best, r) => ((r.remind_at || '') < (best.remind_at || '') ? r : best))
      : null;

  return {
    reminders: active,
    due_now,
    missed,
    overdue: [...due_now, ...missed],
    next_reminder,
  };
}

export async function createReminder(input: {
  title: string;
  remind_at?: string | null;
  minutes_before?: number;
  recurrence?: 'none' | 'daily' | 'weekly_sunday';
  recurrence_time?: string | null;
  sound_id?: string | null;
  page_id?: string | null;
  slot_key?: string | null;
}): Promise<AgendaReminder> {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) throw new Error('Le titre du rappel est obligatoire.');
  const recurrence = input.recurrence || 'none';
  const effectiveAt = computeEffectiveRemindAt({
    remind_at: input.remind_at,
    minutes_before: input.minutes_before,
    recurrence,
    recurrence_time: input.recurrence_time,
  });
  const ts = nowIso();
  const uid = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const record: AgendaReminder = {
    uid,
    title: cleanTitle,
    page_id: input.page_id ?? null,
    slot_key: input.slot_key ?? null,
    remind_at: effectiveAt,
    minutes_before: Math.max(0, Number(input.minutes_before || 0)),
    recurrence,
    recurrence_time: input.recurrence_time ?? null,
    sound_id: input.sound_id && input.sound_id !== 'default' ? input.sound_id : null,
    is_completed: 0,
    last_triggered_at: null,
    is_archived: 0,
    archived_at: null,
    created_at: ts,
    updated_at: ts,
  };
  const db = await getAgendaDB();
  await db.put('reminders', record);
  return record;
}

export async function updateReminderStatus(
  uid: string,
  patch: { is_completed?: boolean; mark_triggered?: boolean; archive?: boolean },
): Promise<AgendaReminder> {
  const db = await getAgendaDB();
  const rem = await db.get('reminders', uid);
  if (!rem) throw new Error('Rappel introuvable.');
  const ts = nowIso();
  const localNow = new Date();

  let nextCompleted = patch.is_completed !== undefined ? (patch.is_completed ? 1 : 0) : rem.is_completed;
  const nextArchived = patch.archive !== undefined ? (patch.archive ? 1 : 0) : rem.is_archived;
  const nextArchivedAt =
    patch.archive === true ? ts : patch.archive === false ? null : rem.archived_at;
  const nextTriggered = patch.mark_triggered
    ? toLocalDateTimeStr(localNow, true)
    : rem.last_triggered_at;
  let nextRemindAt = rem.remind_at;

  if (patch.mark_triggered && (rem.recurrence === 'daily' || rem.recurrence === 'weekly_sunday')) {
    const plusOneMin = new Date(localNow.getTime() + 60_000);
    nextRemindAt = computeEffectiveRemindAt({
      recurrence: rem.recurrence,
      recurrence_time: rem.recurrence_time,
      now: plusOneMin,
    });
    nextCompleted = 0;
  }

  const updated: AgendaReminder = {
    ...rem,
    is_completed: nextCompleted,
    is_archived: nextArchived,
    archived_at: nextArchivedAt,
    last_triggered_at: nextTriggered,
    remind_at: nextRemindAt,
    updated_at: ts,
  };
  await db.put('reminders', updated);
  return updated;
}

export async function evaluateWeekLocally(weekStartInput: string): Promise<{
  review: AgendaWeeklyReview;
  history: AgendaWeeklyReview[];
}> {
  const weekStart = getMondayIso(weekStartInput);
  const weekPage = await getAgendaPage<AgendaWeekData>('week', weekStart);

  let tasksTotal = 0;
  let tasksDone = 0;
  let prioritiesTotal = 0;
  let activeDays = 0;
  let plannedHoursCount = 0;

  for (let i = 0; i < 7; i++) {
    const dIso = addDaysIso(weekStart, i);
    const dayPage = await getAgendaPage<AgendaDayData>('day', dIso);
    const prios = dayPage.data.priorities.filter((p) => p.trim().length > 0);
    const hours = Object.values(dayPage.data.hours).filter((v) => v.trim().length > 0);
    const tasks = dayPage.data.tasks.filter((t) => t.text.trim().length > 0 || t.done);

    prioritiesTotal += prios.length;
    plannedHoursCount += hours.length;
    tasksTotal += tasks.length;
    tasksDone += tasks.filter((t) => t.done).length;

    const weekTxt = (weekPage.data.days[String(i)] || '').trim();
    if (prios.length > 0 || hours.length > 0 || tasks.length > 0 || weekTxt.length > 0) {
      activeDays += 1;
    }
  }

  const sundayIso = addDaysIso(weekStart, 6);
  const db = await getAgendaDB();
  const allRem = await db.getAllFromIndex('reminders', 'by-archived', 0);
  const nowStr = toLocalDateTimeStr(new Date());
  const weekRems = allRem.filter(
    (r) => r.remind_at && r.remind_at >= `${weekStart}T00:00` && r.remind_at <= `${sundayIso}T23:59`,
  );
  const remOverdue = weekRems.filter((r) => !r.is_completed && (r.remind_at || '') < nowStr).length;

  let score = 0;
  if (tasksTotal > 0) {
    const taskRate = tasksDone / tasksTotal;
    const regRate = activeDays / 7;
    const punctuality = weekRems.length > 0 ? 1 - remOverdue / weekRems.length : 1;
    score = Math.round(Math.min(100, Math.max(0, taskRate * 70 + regRate * 20 + punctuality * 10)));
  } else if (activeDays > 0) {
    score = Math.round(Math.min(100, (activeDays / 7) * 60 + (plannedHoursCount > 0 ? 10 : 0)));
  }

  const strengths: string[] = [];
  if (tasksTotal > 0 && tasksDone / tasksTotal >= 0.7) {
    strengths.push(`Très bon taux de réalisation (${tasksDone}/${tasksTotal} tâches).`);
  }
  if (activeDays >= 4) {
    strengths.push(`Belle régularité : ${activeDays}/7 jours renseignés.`);
  }
  if (prioritiesTotal >= 3) {
    strengths.push('Priorités quotidiennes clairement posées.');
  }
  if (strengths.length === 0) {
    strengths.push('Tu as pris le temps de faire le point sur ta semaine.');
  }

  const weaknesses: string[] = [];
  if (tasksTotal > 0 && tasksDone < tasksTotal) {
    weaknesses.push(`${tasksTotal - tasksDone} tâche(s) restante(s) à reporter ou ajuster.`);
  }
  if (activeDays < 5) {
    weaknesses.push(`Régularité améliorable (${activeDays}/7 jours remplis).`);
  }
  if (remOverdue > 0) {
    weaknesses.push(`${remOverdue} rappel(s) en retard cette semaine.`);
  }
  if (weaknesses.length === 0) {
    weaknesses.push('Pense à écrire une ligne chaque soir dans l’évaluation mensuelle.');
  }

  const analysis: AgendaWeeklyReviewAnalysis = {
    discipline_score: score,
    summary: `Score local sur la semaine du ${weekStart} : ${score}/100 (${tasksDone}/${tasksTotal} tâches cochées, ${activeDays}/7 jours actifs).`,
    strengths,
    weaknesses,
    concrete_tips: [
      'Chaque dimanche à 19h, écris les grandes lignes de ta semaine.',
      'Limite chaque journée à 3 priorités réalisables avant midi.',
      'Exporte tes rappels en .ics si tu veux des alertes fiables téléphone éteint/fermé.',
    ],
    next_week_objectives: [
      'Renseigner au moins 5 jours sur 7 dans la semaine.',
      'Atteindre au moins 80 % de tâches cochées.',
      'Faire une sauvegarde JSON en fin de semaine.',
    ],
  };

  const ts = nowIso();
  const review: AgendaWeeklyReview = {
    uid: `rev_${weekStart}_${Date.now()}`,
    week_start: weekStart,
    discipline_score: score,
    analysis,
    provider: 'local',
    is_archived: 0,
    created_at: ts,
  };
  await db.put('weekly_reviews', review);

  return { review, history: await listWeeklyReviews() };
}

export async function listWeeklyReviews(): Promise<AgendaWeeklyReview[]> {
  const db = await getAgendaDB();
  const rows = await db.getAll('weekly_reviews');
  return rows
    .filter((r) => !r.is_archived)
    .sort((a, b) => a.week_start.localeCompare(b.week_start) || a.created_at.localeCompare(b.created_at));
}

export async function applyReviewGoalsToNextWeek(reviewUid: string): Promise<{
  next_week_start: string;
  added_count: number;
  week_page: AgendaPageRecord<AgendaWeekData>;
}> {
  const db = await getAgendaDB();
  const rev = await db.get('weekly_reviews', reviewUid);
  if (!rev) throw new Error('Évaluation introuvable.');
  const objectives = rev.analysis.next_week_objectives.filter((o) => o.trim().length > 0);
  if (objectives.length === 0) throw new Error('Aucun objectif à ajouter.');

  const nextMonday = addDaysIso(rev.week_start, 7);
  const nextPage = await getAgendaPage<AgendaWeekData>('week', nextMonday);
  const block = `Objectifs semaine :\n${objectives.map((o) => `- ${o}`).join('\n')}`;

  const data: AgendaWeekData = {
    ...nextPage.data,
    days: {
      ...nextPage.data.days,
      '0': nextPage.data.days['0']?.trim()
        ? `${nextPage.data.days['0'].trim()}\n\n${block}`
        : block,
    },
    notes: nextPage.data.notes?.trim() ? `${nextPage.data.notes.trim()}\n\n${block}` : block,
  };
  const saved = await saveAgendaPage('week', nextMonday, data, 'local_goal');
  return { next_week_start: nextMonday, added_count: objectives.length, week_page: saved };
}

export async function exportAgendaBackup(): Promise<AgendaBackupPayload> {
  const db = await getAgendaDB();
  const [settings, pages, versions, reminders, reviews, customSounds] = await Promise.all([
    getAgendaSettings(),
    db.getAll('pages'),
    db.getAll('versions'),
    db.getAll('reminders'),
    db.getAll('weekly_reviews'),
    db.getAll('sounds'),
  ]);

  const sounds: AgendaSoundBackupItem[] = await Promise.all(
    customSounds.map(async (s) => ({
      id: s.id,
      name: s.name,
      mime_type: s.mime_type,
      size_bytes: s.size_bytes,
      duration_sec: s.duration_sec,
      data_base64: await blobToBase64(s.blob),
      is_archived: s.is_archived,
      archived_at: s.archived_at,
      created_at: s.created_at,
    })),
  );

  const exportedAt = nowIso();
  await updateAgendaSettings({ last_export_at: exportedAt });

  return {
    exported_at: exportedAt,
    app: 'agenda-miaro-mobile',
    settings,
    pages,
    versions,
    reminders,
    weekly_reviews: reviews,
    sounds,
  };
}

function buildReminderDedupKey(rem: Partial<AgendaReminder> & { title: string }): string {
  if (rem.uid) return rem.uid;
  if (rem.id !== undefined && rem.created_at) {
    return `pc_${rem.id}_${rem.created_at.slice(0, 19)}`;
  }
  return `rem_${rem.title.toLowerCase().trim()}_${rem.remind_at || rem.recurrence_time || 'none'}`;
}

export async function previewJsonBackupImport(rawJson: string): Promise<AgendaImportPreview> {
  let parsed: AgendaBackupPayload;
  try {
    parsed = JSON.parse(rawJson) as AgendaBackupPayload;
  } catch {
    throw new Error('Fichier JSON invalide.');
  }
  if (!parsed || !Array.isArray(parsed.pages) || !Array.isArray(parsed.versions)) {
    throw new Error('Structure JSON non reconnue (pages ou versions manquantes).');
  }

  const db = await getAgendaDB();
  const [existingPages, existingVersions, existingReminders, existingReviews, existingSounds] =
    await Promise.all([
      db.getAll('pages'),
      db.getAll('versions'),
      db.getAll('reminders'),
      db.getAll('weekly_reviews'),
      db.getAll('sounds'),
    ]);

  const pageMap = new Map(existingPages.map((p) => [p.id, p]));
  const versionSet = new Set(existingVersions.map((v) => v.uid));
  const reminderSet = new Set(existingReminders.map((r) => r.uid));
  const reviewSet = new Set(existingReviews.map((rv) => rv.uid));
  const soundSet = new Set(existingSounds.map((s) => s.id));

  let pages_new = 0;
  let pages_updated = 0;
  let pages_skipped_older_or_same = 0;
  for (const p of parsed.pages) {
    const cur = pageMap.get(p.id);
    if (!cur) {
      pages_new += 1;
    } else if ((p.version || 0) > cur.version || (p.updated_at || '') > cur.updated_at) {
      pages_updated += 1;
    } else {
      pages_skipped_older_or_same += 1;
    }
  }

  let versions_new = 0;
  for (const v of parsed.versions) {
    const uid = v.uid || `${v.page_id}#v${v.version}`;
    if (!versionSet.has(uid)) versions_new += 1;
  }

  let reminders_new = 0;
  for (const r of parsed.reminders || []) {
    if (!reminderSet.has(buildReminderDedupKey(r))) reminders_new += 1;
  }

  let reviews_new = 0;
  for (const rv of parsed.weekly_reviews || []) {
    const uid = rv.uid || `pc_rev_${rv.week_start}_${rv.created_at || ''}`;
    if (!reviewSet.has(uid)) reviews_new += 1;
  }

  let sounds_new = 0;
  let sounds_bytes = 0;
  for (const s of parsed.sounds || []) {
    if (!s?.id || !s?.data_base64) continue;
    sounds_bytes += Number(s.size_bytes || Math.floor((s.data_base64.length * 3) / 4));
    if (!soundSet.has(s.id)) sounds_new += 1;
  }

  return {
    source_exported_at: parsed.exported_at || null,
    pages_total: parsed.pages.length,
    pages_new,
    pages_updated,
    pages_skipped_older_or_same,
    versions_new,
    reminders_new,
    reviews_new,
    sounds_new,
    sounds_bytes,
    sounds_size_warning: sounds_bytes > 500 * 1024,
    payload: parsed,
  };
}

export async function confirmJsonBackupImport(preview: AgendaImportPreview): Promise<{
  merged_pages: number;
  merged_versions: number;
  merged_reminders: number;
  merged_reviews: number;
  merged_sounds: number;
}> {
  const payload = preview.payload;
  const db = await getAgendaDB();
  const ts = nowIso();

  let merged_pages = 0;
  let merged_versions = 0;
  let merged_reminders = 0;
  let merged_reviews = 0;
  let merged_sounds = 0;

  // Fusion des réglages uniquement s'ils sont vides localement
  if (payload.settings) {
    const curSettings = await getAgendaSettings();
    const settingsPatch: Partial<AgendaSettings> = {};
    if (!curSettings.owner_name && payload.settings.owner_name) {
      settingsPatch.owner_name = payload.settings.owner_name;
    }
    if (
      (!curSettings.default_sound_id || curSettings.default_sound_id === DEFAULT_SOUND_ID) &&
      payload.settings.default_sound_id
    ) {
      settingsPatch.default_sound_id = payload.settings.default_sound_id;
    }
    if (Object.keys(settingsPatch).length > 0) {
      await updateAgendaSettings(settingsPatch);
    }
  }

  const tx = db.transaction(
    ['pages', 'versions', 'reminders', 'weekly_reviews', 'sounds'],
    'readwrite',
  );
  const pageStore = tx.objectStore('pages');
  const verStore = tx.objectStore('versions');
  const remStore = tx.objectStore('reminders');
  const revStore = tx.objectStore('weekly_reviews');
  const soundStore = tx.objectStore('sounds');

  for (const p of payload.pages) {
    const cur = await pageStore.get(p.id);
    const shouldWrite =
      !cur || (p.version || 0) > cur.version || (p.updated_at || '') > cur.updated_at;
    if (shouldWrite) {
      const normalized = normalizePageData(p.page_type, p.page_key, p.data);
      await pageStore.put({
        id: p.id,
        page_type: p.page_type,
        page_key: p.page_key,
        data: normalized,
        version: Number(p.version || 1),
        is_archived: p.is_archived ? 1 : 0,
        archived_at: p.archived_at ?? null,
        created_at: p.created_at || cur?.created_at || ts,
        updated_at: p.updated_at || ts,
      });
      merged_pages += 1;
    }
  }

  for (const v of payload.versions) {
    const uid = v.uid || `${v.page_id}#v${v.version}`;
    const exists = await verStore.get(uid);
    if (!exists) {
      await verStore.put({
        uid,
        page_id: v.page_id,
        version: Number(v.version),
        data: v.data,
        change_source: v.change_source || 'json_import',
        created_at: v.created_at || ts,
      });
      merged_versions += 1;
    }
  }

  for (const r of payload.reminders || []) {
    const uid = buildReminderDedupKey(r);
    const exists = await remStore.get(uid);
    if (!exists) {
      await remStore.put({
        uid,
        title: r.title,
        page_id: r.page_id ?? null,
        slot_key: r.slot_key ?? null,
        remind_at: r.remind_at ?? null,
        minutes_before: Number(r.minutes_before || 0),
        recurrence: (r.recurrence as AgendaReminder['recurrence']) || 'none',
        recurrence_time: r.recurrence_time ?? null,
        sound_id: r.sound_id ?? null,
        is_completed: r.is_completed ? 1 : 0,
        last_triggered_at: r.last_triggered_at ?? null,
        is_archived: r.is_archived ? 1 : 0,
        archived_at: r.archived_at ?? null,
        created_at: r.created_at || ts,
        updated_at: r.updated_at || ts,
      });
      merged_reminders += 1;
    }
  }

  for (const rv of payload.weekly_reviews || []) {
    const uid = rv.uid || `pc_rev_${rv.week_start}_${rv.created_at || ''}`;
    const exists = await revStore.get(uid);
    if (!exists && rv.analysis) {
      await revStore.put({
        uid,
        week_start: rv.week_start,
        discipline_score: Number(rv.discipline_score || 0),
        analysis: rv.analysis,
        provider: rv.provider || 'local',
        is_archived: rv.is_archived ? 1 : 0,
        created_at: rv.created_at || ts,
      });
      merged_reviews += 1;
    }
  }

  for (const s of payload.sounds || []) {
    if (!s?.id || !s?.data_base64) continue;
    const exists = await soundStore.get(s.id);
    if (!exists) {
      const blob = base64ToBlob(s.data_base64, s.mime_type || 'audio/mpeg');
      if (blob.size <= MAX_CUSTOM_SOUND_BYTES) {
        await soundStore.put({
          id: s.id,
          name: s.name || 'Son importé',
          mime_type: s.mime_type || 'audio/mpeg',
          size_bytes: blob.size,
          duration_sec: s.duration_sec ?? null,
          blob,
          is_archived: s.is_archived ? 1 : 0,
          archived_at: s.archived_at ?? null,
          created_at: s.created_at || ts,
        });
        merged_sounds += 1;
      }
    }
  }

  await tx.done;
  return { merged_pages, merged_versions, merged_reminders, merged_reviews, merged_sounds };
}

function normalizeForSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const FR_MONTH_LOOKUP: Record<string, number> = {
  janvier: 1,
  janv: 1,
  fevrier: 2,
  fevr: 2,
  mars: 3,
  avril: 4,
  avr: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  juil: 7,
  aout: 8,
  septembre: 9,
  sept: 9,
  octobre: 10,
  oct: 10,
  novembre: 11,
  nov: 11,
  decembre: 12,
  dec: 12,
};

function isValidIsoDate(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Détecte si la requête est une date précise :
 * - YYYY-MM-DD (ex: 2026-01-18)
 * - DD/MM/YYYY ou DD-MM-YYYY (ex: 18/01/2026)
 * - JJ mois AAAA en français (ex: 18 janvier 2026)
 */
export function parseSearchDateQuery(query: string): string | null {
  const clean = query.trim();
  if (!clean) return null;

  const isoMatch = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    return isValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const frNumMatch = clean.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (frNumMatch) {
    return isValidIsoDate(Number(frNumMatch[3]), Number(frNumMatch[2]), Number(frNumMatch[1]));
  }

  const norm = normalizeForSearch(clean).replace(/\./g, '');
  const frTextMatch = norm.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (frTextMatch) {
    const month = FR_MONTH_LOOKUP[frTextMatch[2]];
    if (month) {
      return isValidIsoDate(Number(frTextMatch[3]), month, Number(frTextMatch[1]));
    }
  }

  return null;
}

function getDateRelation(isoDate: string, todayIso: string): 'past' | 'today' | 'future' {
  if (isoDate === todayIso) return 'today';
  return isoDate > todayIso ? 'future' : 'past';
}

export async function searchAgendaAll(
  query: string,
  todayIso: string,
): Promise<{ exactDate: string | null; results: AgendaSearchResult[] }> {
  const clean = query.trim();
  if (!clean) return { exactDate: null, results: [] };

  const exactDate = parseSearchDateQuery(clean);
  const needle = normalizeForSearch(clean);
  const results: AgendaSearchResult[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: AgendaSearchResult) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    results.push(item);
  };

  if (exactDate) {
    pushUnique({
      id: `exact:${exactDate}`,
      date: exactDate,
      source: 'day',
      label: 'Accès direct à cette date',
      snippet: exactDate,
      relation: getDateRelation(exactDate, todayIso),
    });
  }

  const db = await getAgendaDB();
  const [pages, stories, features, featEntries] = await Promise.all([
    db.getAllFromIndex('pages', 'by-archived', 0),
    db.getAllFromIndex('stories', 'by-archived', 0),
    db.getAllFromIndex('custom_features', 'by-archived', 0),
    db.getAllFromIndex('custom_feature_entries', 'by-archived', 0),
  ]);

  const featureNameById = new Map(features.map((f) => [f.id, f.name]));

  for (const p of pages) {
    if (p.page_type === 'day') {
      const d = p.data as AgendaDayData;
      const dateMatch = exactDate !== null && p.page_key === exactDate;

      const prios = d.priorities || [];
      for (let i = 0; i < prios.length; i++) {
        const txt = (prios[i] || '').trim();
        if (txt && (dateMatch || normalizeForSearch(txt).includes(needle))) {
          pushUnique({
            id: `day_prio:${p.page_key}:${i}`,
            date: p.page_key,
            source: 'day',
            label: `Priorité ${i + 1}`,
            snippet: txt,
            relation: getDateRelation(p.page_key, todayIso),
          });
        }
      }

      const tasks = d.tasks || [];
      for (let i = 0; i < tasks.length; i++) {
        const txt = (tasks[i]?.text || '').trim();
        if (txt && (dateMatch || normalizeForSearch(txt).includes(needle))) {
          pushUnique({
            id: `day_task:${p.page_key}:${i}`,
            date: p.page_key,
            source: 'day',
            label: `Tâche ${i + 1}`,
            snippet: txt,
            relation: getDateRelation(p.page_key, todayIso),
          });
        }
      }

      for (const [hr, val] of Object.entries(d.hours || {})) {
        const txt = (val || '').trim();
        if (txt && (dateMatch || normalizeForSearch(txt).includes(needle))) {
          pushUnique({
            id: `day_hr:${p.page_key}:${hr}`,
            date: p.page_key,
            source: 'day',
            label: `Créneau ${hr}`,
            snippet: txt,
            relation: getDateRelation(p.page_key, todayIso),
          });
        }
      }

      const journal = (d.journal || '').trim();
      if (journal && (dateMatch || normalizeForSearch(journal).includes(needle))) {
        pushUnique({
          id: `day_journal:${p.page_key}`,
          date: p.page_key,
          source: 'journal',
          label: 'Journal',
          snippet: journal,
          relation: getDateRelation(p.page_key, todayIso),
        });
      }
    } else if (p.page_type === 'week') {
      const w = p.data as AgendaWeekData;
      for (const [idxStr, txtRaw] of Object.entries(w.days || {})) {
        const txt = (txtRaw || '').trim();
        const dayIso = addDaysIso(w.week_start, Number(idxStr) || 0);
        if (
          txt &&
          ((exactDate !== null && dayIso === exactDate) ||
            normalizeForSearch(txt).includes(needle))
        ) {
          pushUnique({
            id: `week_day:${dayIso}`,
            date: dayIso,
            source: 'week',
            label: 'Planning semaine',
            snippet: txt,
            relation: getDateRelation(dayIso, todayIso),
          });
        }
      }
    }
  }

  for (const st of stories) {
    const combined = `${st.text || ''} ${st.caption || ''} ${st.file_name || ''}`.trim();
    if (
      (exactDate !== null && st.date === exactDate) ||
      (combined && normalizeForSearch(combined).includes(needle))
    ) {
      pushUnique({
        id: `story:${st.id}`,
        date: st.date,
        source: 'story',
        label: `Story (${st.kind})`,
        snippet: st.caption || st.text || st.file_name || 'Média enregistré',
        relation: getDateRelation(st.date, todayIso),
      });
    }
  }

  for (const entry of featEntries) {
    const fname = featureNameById.get(entry.feature_id) || 'Fonctionnalité perso';
    const combined = `${entry.text || ''} ${entry.file_name || ''} ${fname}`.trim();
    if (
      (exactDate !== null && entry.date === exactDate) ||
      (combined && normalizeForSearch(combined).includes(needle))
    ) {
      pushUnique({
        id: `feat:${entry.id}`,
        date: entry.date,
        source: 'custom_feature',
        label: fname,
        snippet: entry.text || entry.file_name || 'Élément enregistré',
        relation: getDateRelation(entry.date, todayIso),
      });
    }
  }

  results.sort((a, b) => {
    if (a.id.startsWith('exact:')) return -1;
    if (b.id.startsWith('exact:')) return 1;
    return b.date.localeCompare(a.date);
  });

  return { exactDate, results };
}

export async function listUpcomingPlannedDays(
  todayIso: string,
  limit = 6,
): Promise<Array<{ date: string; preview: string; count: number }>> {
  const db = await getAgendaDB();
  const [pages, stories] = await Promise.all([
    db.getAllFromIndex('pages', 'by-archived', 0),
    db.getAllFromIndex('stories', 'by-archived', 0),
  ]);

  const byDate = new Map<string, { items: string[]; count: number }>();
  const addItem = (date: string, text: string) => {
    if (date <= todayIso) return;
    const cur = byDate.get(date) || { items: [], count: 0 };
    cur.count += 1;
    if (text.trim() && cur.items.length < 2) cur.items.push(text.trim());
    byDate.set(date, cur);
  };

  for (const p of pages) {
    if (p.page_type !== 'day' || p.page_key <= todayIso) continue;
    const d = p.data as AgendaDayData;
    for (const pr of d.priorities || []) if (pr.trim()) addItem(p.page_key, pr);
    for (const t of d.tasks || []) if (t.text.trim()) addItem(p.page_key, t.text);
    for (const v of Object.values(d.hours || {})) if (v.trim()) addItem(p.page_key, v);
    if ((d.journal || '').trim()) addItem(p.page_key, d.journal!);
  }

  for (const s of stories) {
    if (s.date <= todayIso) continue;
    addItem(s.date, s.caption || s.text || s.file_name || `Story ${s.kind}`);
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, limit)
    .map(([date, info]) => ({
      date,
      preview: info.items.join(' • ') || 'Contenu prévu',
      count: info.count,
    }));
}
