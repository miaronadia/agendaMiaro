export type AgendaPageType = 'week' | 'day' | 'month_eval' | 'quarter_eval';

export type BuiltinSoundId = 'bell' | 'soft_beep' | 'alarm' | 'chime' | 'wake_up';
export type SoundRepeatMaxSec = 30 | 60 | 300 | 0; // 0 = jusqu'à Arrêter

export interface AgendaCustomSound {
  id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  duration_sec: number | null;
  blob: Blob;
  is_archived: number;
  archived_at: string | null;
  created_at: string;
}

export interface AgendaSoundBackupItem {
  id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  duration_sec: number | null;
  data_base64: string;
  is_archived?: number | boolean;
  archived_at?: string | null;
  created_at?: string;
}

export interface AgendaSettings {
  id: number;
  default_year: number;
  owner_name: string;
  last_export_at?: string | null;
  default_sound_id?: string;
  sound_volume?: number; // 0..1
  sound_repeat_max_sec?: SoundRepeatMaxSec;
  pin_enabled?: boolean;
  pin_salt?: string | null;
  pin_hash?: string | null;
  pin_iterations?: number | null;
  pin_auto_lock_sec?: 0 | 60 | 300 | -1; // 0 = immédiat en arrière-plan, -1 = manuel uniquement
  updated_at: string;
}

export interface AgendaWeekData {
  week_start: string;
  days: Record<string, string>;
  notes: string;
}

export interface AgendaDayTask {
  text: string;
  done: boolean;
}

export interface AgendaDayData {
  date: string;
  priorities: [string, string, string];
  hours: Record<string, string>;
  tasks: AgendaDayTask[];
  journal?: string;
}

export type StoryMediaKind = 'text' | 'image' | 'video' | 'audio' | 'voice' | 'document';

export interface AgendaStoryItem {
  id: string;
  date: string; // YYYY-MM-DD
  kind: StoryMediaKind;
  text: string;
  caption?: string;
  file_name?: string;
  mime_type?: string;
  size_bytes?: number;
  duration_sec?: number | null;
  blob?: Blob | null;
  is_archived: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaStoryBackupItem {
  id: string;
  date: string;
  kind: StoryMediaKind;
  text: string;
  caption?: string;
  file_name?: string;
  mime_type?: string;
  size_bytes?: number;
  duration_sec?: number | null;
  data_base64?: string | null;
  is_archived?: number | boolean;
  archived_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type CustomFeatureStyle =
  | 'note'
  | 'checklist'
  | 'reminder'
  | 'gallery'
  | 'audio'
  | 'document';

export interface AgendaCustomFeature {
  id: string;
  name: string;
  description: string;
  style: CustomFeatureStyle;
  is_archived: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaCustomFeatureEntry {
  id: string;
  feature_id: string;
  date: string; // YYYY-MM-DD
  text: string;
  done?: boolean;
  remind_at?: string | null;
  linked_reminder_uid?: string | null;
  media_kind?: 'image' | 'video' | 'audio' | 'voice' | 'document' | null;
  file_name?: string;
  mime_type?: string;
  size_bytes?: number;
  duration_sec?: number | null;
  blob?: Blob | null;
  is_archived: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaSearchResult {
  id: string;
  date: string;
  source: 'day' | 'journal' | 'story' | 'week' | 'custom_feature';
  label: string;
  snippet: string;
  relation: 'past' | 'today' | 'future';
}

export interface AgendaMonthEvalRow {
  day: number;
  done: boolean;
  comment: string;
}

export interface AgendaMonthEvalData {
  month_key: string;
  rows: AgendaMonthEvalRow[];
}

export interface AgendaQuarterBlock {
  evaluation: string;
  objectives: string;
}

export interface AgendaQuarterEvalData {
  year: string;
  quarters: Record<'T1' | 'T2' | 'T3' | 'T4', AgendaQuarterBlock>;
}

export type AnyAgendaPageData =
  | AgendaWeekData
  | AgendaDayData
  | AgendaMonthEvalData
  | AgendaQuarterEvalData;

export interface AgendaPageRecord<T = AnyAgendaPageData> {
  id: string;
  page_type: AgendaPageType;
  page_key: string;
  data: T;
  version: number;
  is_archived: number; // 0 ou 1 (compatible export PC)
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaPageVersion {
  id?: number;
  uid: string; // clé unique `${page_id}#v${version}` pour déduplication sans doublons
  page_id: string;
  version: number;
  data: AnyAgendaPageData;
  change_source: string;
  created_at: string;
}

export interface AgendaReminder {
  id?: number;
  uid: string; // identifiant unique stable pour fusion JSON et .ics
  title: string;
  page_id: string | null;
  slot_key: string | null;
  remind_at: string | null; // YYYY-MM-DDTHH:MM
  minutes_before: number;
  recurrence: 'none' | 'daily' | 'weekly_sunday';
  recurrence_time: string | null; // HH:MM
  sound_id?: string | null; // null/undefined = son par défaut
  is_completed: number;
  last_triggered_at: string | null;
  is_archived: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaWeeklyReviewAnalysis {
  discipline_score: number;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  concrete_tips: string[];
  next_week_objectives: string[];
}

export interface AgendaWeeklyReview {
  id?: number;
  uid: string;
  week_start: string;
  discipline_score: number;
  analysis: AgendaWeeklyReviewAnalysis;
  provider: 'local' | 'gemini' | 'local_fallback';
  is_archived: number;
  created_at: string;
}

export interface AgendaBackupPayload {
  exported_at: string;
  app?: string;
  settings?: Partial<AgendaSettings>;
  pages: Array<{
    id: string;
    page_type: AgendaPageType;
    page_key: string;
    data: AnyAgendaPageData;
    version: number;
    is_archived?: number | boolean;
    archived_at?: string | null;
    created_at?: string;
    updated_at?: string;
  }>;
  versions: Array<{
    id?: number;
    uid?: string;
    page_id: string;
    version: number;
    data: AnyAgendaPageData;
    change_source?: string;
    created_at: string;
  }>;
  reminders: Array<Partial<AgendaReminder> & { title: string }>;
  weekly_reviews?: Array<Partial<AgendaWeeklyReview> & { week_start: string; discipline_score: number }>;
  sounds?: AgendaSoundBackupItem[];
}

export interface AgendaImportPreview {
  source_exported_at: string | null;
  pages_total: number;
  pages_new: number;
  pages_updated: number;
  pages_skipped_older_or_same: number;
  versions_new: number;
  reminders_new: number;
  reviews_new: number;
  sounds_new: number;
  sounds_bytes: number;
  sounds_size_warning: boolean;
  payload: AgendaBackupPayload;
}

export type AgendaEventType = 'note' | 'alert' | 'alarm';

export interface AgendaEventImage {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  blob: Blob;
}

export interface AgendaEventTable {
  id: string;
  title: string;
  columns: string[];
  rows: string[][];
}

export interface AgendaEvent {
  id: string;
  title: string;
  keywords: string[];
  date: string; // YYYY-MM-DD
  time: string; // HH:MM ou ''
  description: string;
  type: AgendaEventType;
  sound_id?: string | null;
  ringtone_volume?: number; // 0..1
  voice_blob?: Blob | null;
  voice_mime_type?: string;
  voice_duration_sec?: number | null;
  voice_volume?: number; // 0..1
  images: AgendaEventImage[];
  tables: AgendaEventTable[];
  is_completed: number;
  last_triggered_at: string | null;
  is_archived: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MoneyWeeklyBudget {
  week_start: string; // YYYY-MM-DD (lundi)
  amount_ar: number; // entier en Ariary (>= 0)
  created_at: string;
  updated_at: string;
}

export interface MoneyCategory {
  id: string;
  name: string;
  is_hidden: number; // 0 ou 1
  created_at: string;
  updated_at: string;
}

export interface MoneyExpense {
  id: string;
  amount_ar: number; // entier en Ariary (> 0)
  date: string; // YYYY-MM-DD
  category_id: string;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface MoneyIncome {
  id: string;
  amount_ar: number; // entier en Ariary (> 0)
  date: string; // YYYY-MM-DD
  description: string;
  created_at: string;
  updated_at: string;
}

export interface AgendaCalendarCell {
  date: string;
  day: number;
  in_month: boolean;
  is_weekend: boolean;
  has_entries: boolean;
}

export interface AgendaCalendarMonth {
  month: number;
  name: string;
  weeks: AgendaCalendarCell[][];
}
