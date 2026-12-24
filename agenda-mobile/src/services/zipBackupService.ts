import { unzip, zip, type Unzipped, type Zippable } from 'fflate';
import type {
  AgendaCustomFeature,
  AgendaCustomFeatureEntry,
  AgendaCustomSound,
  AgendaEvent,
  AgendaEventImage,
  AgendaPageRecord,
  AgendaPageVersion,
  AgendaReminder,
  AgendaSettings,
  AgendaStoryItem,
  AgendaWeeklyReview,
  MoneyCategory,
  MoneyExpense,
  MoneyIncome,
  MoneyWeeklyBudget,
} from '../types/agenda';
import { getAgendaSettings, normalizePageData, nowIso, updateAgendaSettings } from './agendaStore';
import {
  decryptBackupBytes,
  encryptBackupBytes,
  isEncryptedBackupBytes,
} from './cryptoService';
import { getAgendaDB } from './db';
import { DEFAULT_SOUND_ID, readBlobAsArrayBuffer } from './soundService';

export const ZIP_BACKUP_FORMAT = 'agenda-miaro-zip';
export const ZIP_BACKUP_FORMAT_VERSION = 1;

const MIME_EXT_MAP: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/3gpp': '3gp',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/webm': 'webm',
  'audio/flac': 'flac',
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

export interface AgendaZipSoundMeta extends Omit<AgendaCustomSound, 'blob'> {
  media_path: string;
}

export interface AgendaZipStoryMeta extends Omit<AgendaStoryItem, 'blob'> {
  media_path?: string | null;
}

export interface AgendaZipFeatureEntryMeta extends Omit<AgendaCustomFeatureEntry, 'blob'> {
  media_path?: string | null;
}

export interface AgendaZipEventImageMeta extends Omit<AgendaEventImage, 'blob'> {
  media_path: string;
}

export interface AgendaZipEventMeta
  extends Omit<AgendaEvent, 'images' | 'voice_blob'> {
  images: AgendaZipEventImageMeta[];
  voice_media_path?: string | null;
}

export interface AgendaZipManifest {
  format: typeof ZIP_BACKUP_FORMAT;
  format_version: number;
  exported_at: string;
  app: string;
  theme?: 'light' | 'dark' | null;
  settings?: Partial<AgendaSettings>;
  pages: AgendaPageRecord[];
  versions: AgendaPageVersion[];
  reminders: AgendaReminder[];
  weekly_reviews: AgendaWeeklyReview[];
  sounds: AgendaZipSoundMeta[];
  stories: AgendaZipStoryMeta[];
  custom_features: AgendaCustomFeature[];
  custom_feature_entries: AgendaZipFeatureEntryMeta[];
  events?: AgendaZipEventMeta[];
  money_budgets?: MoneyWeeklyBudget[];
  money_categories?: MoneyCategory[];
  money_expenses?: MoneyExpense[];
  money_income?: MoneyIncome[];
}

export interface AgendaZipImportPreview {
  source_exported_at: string | null;
  theme: 'light' | 'dark' | null;
  pages_total: number;
  pages_new: number;
  pages_updated: number;
  pages_skipped: number;
  versions_new: number;
  reminders_new: number;
  reminders_updated: number;
  reviews_new: number;
  sounds_new: number;
  stories_new: number;
  stories_updated: number;
  stories_media_count: number;
  features_new: number;
  features_updated: number;
  feature_entries_new: number;
  feature_entries_updated: number;
  feature_entries_media_count: number;
  events_new: number;
  events_updated: number;
  events_media_count: number;
  money_budgets_new: number;
  money_budgets_updated: number;
  money_categories_new: number;
  money_categories_updated: number;
  money_expenses_new: number;
  money_expenses_updated: number;
  money_income_new: number;
  money_income_updated: number;
  media_files_count: number;
  media_bytes: number;
  missing_media_count: number;
  manifest: AgendaZipManifest;
  files: Unzipped;
}

export interface AgendaZipImportResult {
  merged_pages: number;
  merged_versions: number;
  merged_reminders: number;
  merged_reviews: number;
  merged_sounds: number;
  merged_stories: number;
  merged_features: number;
  merged_feature_entries: number;
  merged_events: number;
  merged_money_budgets: number;
  merged_money_categories: number;
  merged_money_expenses: number;
  merged_money_income: number;
  restored_media_files: number;
  missing_media_count: number;
  theme_restored: 'light' | 'dark' | null;
}

function sanitizeZipSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'item';
}

function inferExtension(fileName?: string, mimeType?: string): string {
  if (fileName) {
    const clean = fileName.trim();
    const dot = clean.lastIndexOf('.');
    if (dot >= 0 && dot < clean.length - 1) {
      const ext = clean.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (ext && ext.length <= 8) return ext;
    }
  }
  if (mimeType) {
    const baseMime = mimeType.split(';')[0].trim().toLowerCase();
    if (MIME_EXT_MAP[baseMime]) return MIME_EXT_MAP[baseMime];
  }
  return 'bin';
}

function zipAsync(entries: Zippable): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zip(entries, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

function unzipAsync(data: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    unzip(data, (err, files) => {
      if (err) reject(err);
      else resolve(files);
    });
  });
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function uint8ToBlob(bytes: Uint8Array, mimeType?: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: mimeType || 'application/octet-stream' });
}

function buildReminderDedupKey(rem: Partial<AgendaReminder> & { title: string }): string {
  if (rem.uid) return rem.uid;
  if (rem.id !== undefined && rem.created_at) {
    return `pc_${rem.id}_${rem.created_at.slice(0, 19)}`;
  }
  return `rem_${rem.title.toLowerCase().trim()}_${rem.remind_at || rem.recurrence_time || 'none'}`;
}

export interface ExportZipStats {
  blob: Blob;
  filename: string;
  exported_at: string;
  encrypted: boolean;
  pages_count: number;
  versions_count: number;
  reminders_count: number;
  reviews_count: number;
  sounds_count: number;
  stories_count: number;
  features_count: number;
  feature_entries_count: number;
  events_count: number;
  money_budgets_count: number;
  money_categories_count: number;
  money_expenses_count: number;
  money_income_count: number;
  media_files_count: number;
  media_bytes: number;
  zip_bytes: number;
}

export async function isBackupBlobEncrypted(
  input: Blob | ArrayBuffer | Uint8Array,
): Promise<boolean> {
  if (input instanceof Uint8Array) return isEncryptedBackupBytes(input);
  if (input instanceof ArrayBuffer) return isEncryptedBackupBytes(new Uint8Array(input));
  const slice = input.slice(0, 8);
  const buf = await readBlobAsArrayBuffer(slice);
  return isEncryptedBackupBytes(new Uint8Array(buf));
}

export async function exportFullZipBackup(
  onProgress?: (label: string) => void,
  options?: { password?: string },
): Promise<ExportZipStats> {
  onProgress?.('Lecture des données locales...');
  const db = await getAgendaDB();
  const [
    settings,
    pages,
    versions,
    reminders,
    weekly_reviews,
    soundsRaw,
    storiesRaw,
    custom_features,
    featureEntriesRaw,
    eventsRaw,
    money_budgets,
    money_categories,
    money_expenses,
    money_income,
  ] = await Promise.all([
    getAgendaSettings(),
    db.getAll('pages'),
    db.getAll('versions'),
    db.getAll('reminders'),
    db.getAll('weekly_reviews'),
    db.getAll('sounds'),
    db.getAll('stories'),
    db.getAll('custom_features'),
    db.getAll('custom_feature_entries'),
    db.getAll('events'),
    db.getAll('money_budgets'),
    db.getAll('money_categories'),
    db.getAll('money_expenses'),
    db.getAll('money_income'),
  ]);

  const zipEntries: Zippable = {};
  let mediaFilesCount = 0;
  let mediaBytes = 0;

  const sounds: AgendaZipSoundMeta[] = [];
  for (let i = 0; i < soundsRaw.length; i++) {
    const s = soundsRaw[i];
    if (!s.blob) continue;
    onProgress?.(`Ajout des sons personnalisés (${i + 1}/${soundsRaw.length})...`);
    const ext = inferExtension(s.name, s.mime_type || s.blob.type);
    const mediaPath = `media/sounds/${sanitizeZipSegment(s.id)}.${ext}`;
    const bytes = new Uint8Array(await readBlobAsArrayBuffer(s.blob));
    zipEntries[mediaPath] = [bytes, { level: 0 }];
    mediaFilesCount += 1;
    mediaBytes += bytes.byteLength;
    const { blob: _blob, ...meta } = s;
    sounds.push({
      ...meta,
      size_bytes: bytes.byteLength,
      media_path: mediaPath,
    });
  }

  const stories: AgendaZipStoryMeta[] = [];
  for (let i = 0; i < storiesRaw.length; i++) {
    const st = storiesRaw[i];
    const { blob, ...meta } = st;
    if (blob) {
      onProgress?.(`Ajout des médias stories (${i + 1}/${storiesRaw.length})...`);
      const ext = inferExtension(st.file_name, st.mime_type || blob.type);
      const mediaPath = `media/stories/${sanitizeZipSegment(st.id)}.${ext}`;
      const bytes = new Uint8Array(await readBlobAsArrayBuffer(blob));
      zipEntries[mediaPath] = [bytes, { level: 0 }];
      mediaFilesCount += 1;
      mediaBytes += bytes.byteLength;
      stories.push({
        ...meta,
        size_bytes: bytes.byteLength,
        media_path: mediaPath,
      });
    } else {
      stories.push({ ...meta, media_path: null });
    }
  }

  const custom_feature_entries: AgendaZipFeatureEntryMeta[] = [];
  for (let i = 0; i < featureEntriesRaw.length; i++) {
    const entry = featureEntriesRaw[i];
    const { blob, ...meta } = entry;
    if (blob) {
      onProgress?.(`Ajout des médias fonctionnalités (${i + 1}/${featureEntriesRaw.length})...`);
      const ext = inferExtension(entry.file_name, entry.mime_type || blob.type);
      const mediaPath = `media/feature_entries/${sanitizeZipSegment(entry.id)}.${ext}`;
      const bytes = new Uint8Array(await readBlobAsArrayBuffer(blob));
      zipEntries[mediaPath] = [bytes, { level: 0 }];
      mediaFilesCount += 1;
      mediaBytes += bytes.byteLength;
      custom_feature_entries.push({
        ...meta,
        size_bytes: bytes.byteLength,
        media_path: mediaPath,
      });
    } else {
      custom_feature_entries.push({ ...meta, media_path: null });
    }
  }

  const events: AgendaZipEventMeta[] = [];
  for (let i = 0; i < eventsRaw.length; i++) {
    const evt = eventsRaw[i];
    onProgress?.(`Ajout des événements (${i + 1}/${eventsRaw.length})...`);
    const safeEvtId = sanitizeZipSegment(evt.id);

    const imgMetas: AgendaZipEventImageMeta[] = [];
    for (const img of evt.images || []) {
      if (!img.blob) continue;
      const ext = inferExtension(img.file_name, img.mime_type || img.blob.type);
      const mediaPath = `media/events/${safeEvtId}/img_${sanitizeZipSegment(img.id)}.${ext}`;
      const bytes = new Uint8Array(await readBlobAsArrayBuffer(img.blob));
      zipEntries[mediaPath] = [bytes, { level: 0 }];
      mediaFilesCount += 1;
      mediaBytes += bytes.byteLength;
      const { blob: _imgBlob, ...imgMeta } = img;
      imgMetas.push({
        ...imgMeta,
        size_bytes: bytes.byteLength,
        media_path: mediaPath,
      });
    }

    let voiceMediaPath: string | null = null;
    if (evt.voice_blob) {
      const ext = inferExtension(undefined, evt.voice_mime_type || evt.voice_blob.type || 'audio/mp4');
      voiceMediaPath = `media/events/${safeEvtId}/voice.${ext}`;
      const bytes = new Uint8Array(await readBlobAsArrayBuffer(evt.voice_blob));
      zipEntries[voiceMediaPath] = [bytes, { level: 0 }];
      mediaFilesCount += 1;
      mediaBytes += bytes.byteLength;
    }

    const { images: _imgs, voice_blob: _vb, ...evtMeta } = evt;
    events.push({
      ...evtMeta,
      images: imgMetas,
      voice_media_path: voiceMediaPath,
    });
  }

  let savedTheme: 'light' | 'dark' | null = null;
  try {
    const t = typeof localStorage !== 'undefined' ? localStorage.getItem('agenda_mobile_theme') : null;
    if (t === 'light' || t === 'dark') savedTheme = t;
  } catch {
    // ignorer si localStorage indisponible
  }

  // Ne jamais exporter le hash/sel du code PIN dans la sauvegarde
  const {
    pin_enabled: _pe,
    pin_hash: _ph,
    pin_salt: _ps,
    pin_iterations: _pi,
    pin_auto_lock_sec: _pa,
    ...safeSettings
  } = settings;

  const exportedAt = nowIso();
  const manifest: AgendaZipManifest = {
    format: ZIP_BACKUP_FORMAT,
    format_version: ZIP_BACKUP_FORMAT_VERSION,
    exported_at: exportedAt,
    app: 'agenda-miaro-mobile',
    theme: savedTheme,
    settings: safeSettings,
    pages,
    versions,
    reminders,
    weekly_reviews,
    sounds,
    stories,
    custom_features,
    custom_feature_entries,
    events,
    money_budgets,
    money_categories,
    money_expenses,
    money_income,
  };

  zipEntries['manifest.json'] = [encodeUtf8(JSON.stringify(manifest)), { level: 6 }];

  onProgress?.('Compression de l’archive ZIP...');
  const rawZipBytes = await zipAsync(zipEntries);

  const password = options?.password?.trim() || '';
  let finalBytes = rawZipBytes;
  let encrypted = false;
  if (password) {
    onProgress?.('Chiffrement fort AES-256-GCM en cours...');
    finalBytes = await encryptBackupBytes(rawZipBytes, password);
    encrypted = true;
  }

  await updateAgendaSettings({ last_export_at: exportedAt });

  const datePart = exportedAt.slice(0, 10);
  const blob = uint8ToBlob(
    finalBytes,
    encrypted ? 'application/octet-stream' : 'application/zip',
  );

  return {
    blob,
    filename: encrypted
      ? `agenda_miaro_chiffre_${datePart}.zip.enc`
      : `agenda_miaro_complet_${datePart}.zip`,
    exported_at: exportedAt,
    encrypted,
    pages_count: pages.length,
    versions_count: versions.length,
    reminders_count: reminders.length,
    reviews_count: weekly_reviews.length,
    sounds_count: sounds.length,
    stories_count: stories.length,
    features_count: custom_features.length,
    feature_entries_count: custom_feature_entries.length,
    events_count: events.length,
    money_budgets_count: money_budgets.length,
    money_categories_count: money_categories.length,
    money_expenses_count: money_expenses.length,
    money_income_count: money_income.length,
    media_files_count: mediaFilesCount,
    media_bytes: mediaBytes,
    zip_bytes: finalBytes.byteLength,
  };
}

export async function previewFullZipBackupImport(
  input: Blob | ArrayBuffer | Uint8Array,
  options?: { password?: string },
): Promise<AgendaZipImportPreview> {
  const inputBytes =
    input instanceof Uint8Array
      ? input
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(await readBlobAsArrayBuffer(input));

  if (inputBytes.byteLength === 0) {
    throw new Error('Le fichier ZIP est vide.');
  }

  const bytes = isEncryptedBackupBytes(inputBytes)
    ? await decryptBackupBytes(inputBytes, options?.password || '')
    : inputBytes;

  let files: Unzipped;
  try {
    files = await unzipAsync(bytes);
  } catch {
    throw new Error('Archive ZIP invalide ou corrompue.');
  }

  const manifestEntry = files['manifest.json'];
  if (!manifestEntry) {
    throw new Error('Archive ZIP non reconnue : manifest.json manquant.');
  }

  let manifest: AgendaZipManifest;
  try {
    manifest = JSON.parse(decodeUtf8(manifestEntry)) as AgendaZipManifest;
  } catch {
    throw new Error('Le fichier manifest.json de l’archive ZIP est illisible.');
  }

  if (
    !manifest ||
    manifest.format !== ZIP_BACKUP_FORMAT ||
    !Array.isArray(manifest.pages) ||
    !Array.isArray(manifest.versions)
  ) {
    throw new Error('Format de sauvegarde ZIP non reconnu.');
  }

  const db = await getAgendaDB();
  const [
    existingPages,
    existingVersions,
    existingReminders,
    existingReviews,
    existingSounds,
    existingStories,
    existingFeatures,
    existingEntries,
    existingEvents,
    existingBudgets,
    existingCategories,
    existingExpenses,
    existingIncome,
  ] = await Promise.all([
    db.getAll('pages'),
    db.getAll('versions'),
    db.getAll('reminders'),
    db.getAll('weekly_reviews'),
    db.getAll('sounds'),
    db.getAll('stories'),
    db.getAll('custom_features'),
    db.getAll('custom_feature_entries'),
    db.getAll('events'),
    db.getAll('money_budgets'),
    db.getAll('money_categories'),
    db.getAll('money_expenses'),
    db.getAll('money_income'),
  ]);

  const pageMap = new Map(existingPages.map((p) => [p.id, p]));
  const versionSet = new Set(existingVersions.map((v) => v.uid));
  const reminderMap = new Map(existingReminders.map((r) => [r.uid, r]));
  const reviewSet = new Set(existingReviews.map((rv) => rv.uid));
  const soundSet = new Set(existingSounds.map((s) => s.id));
  const storyMap = new Map(existingStories.map((st) => [st.id, st]));
  const featureMap = new Map(existingFeatures.map((f) => [f.id, f]));
  const entryMap = new Map(existingEntries.map((e) => [e.id, e]));
  const eventMap = new Map(existingEvents.map((ev) => [ev.id, ev]));
  const budgetMap = new Map(existingBudgets.map((b) => [b.week_start, b]));
  const categoryMap = new Map(existingCategories.map((c) => [c.id, c]));
  const expenseMap = new Map(existingExpenses.map((e) => [e.id, e]));
  const incomeMap = new Map(existingIncome.map((i) => [i.id, i]));

  let pages_new = 0;
  let pages_updated = 0;
  let pages_skipped = 0;
  for (const p of manifest.pages) {
    const cur = pageMap.get(p.id);
    if (!cur) pages_new += 1;
    else if ((p.version || 0) > cur.version || (p.updated_at || '') > cur.updated_at) pages_updated += 1;
    else pages_skipped += 1;
  }

  let versions_new = 0;
  for (const v of manifest.versions) {
    const uid = v.uid || `${v.page_id}#v${v.version}`;
    if (!versionSet.has(uid)) versions_new += 1;
  }

  let reminders_new = 0;
  let reminders_updated = 0;
  for (const r of manifest.reminders || []) {
    const uid = buildReminderDedupKey(r);
    const cur = reminderMap.get(uid);
    if (!cur) reminders_new += 1;
    else if ((r.updated_at || '') > (cur.updated_at || '')) reminders_updated += 1;
  }

  let reviews_new = 0;
  for (const rv of manifest.weekly_reviews || []) {
    if (!reviewSet.has(rv.uid)) reviews_new += 1;
  }

  let media_files_count = 0;
  let media_bytes = 0;
  let missing_media_count = 0;

  let sounds_new = 0;
  for (const s of manifest.sounds || []) {
    if (!s?.id) continue;
    const fileData = s.media_path ? files[s.media_path] : undefined;
    if (fileData) {
      media_files_count += 1;
      media_bytes += fileData.byteLength;
    } else if (s.media_path) {
      missing_media_count += 1;
    }
    if (!soundSet.has(s.id) && fileData) sounds_new += 1;
  }

  let stories_new = 0;
  let stories_updated = 0;
  let stories_media_count = 0;
  for (const st of manifest.stories || []) {
    if (!st?.id) continue;
    if (st.media_path) {
      const fileData = files[st.media_path];
      if (fileData) {
        media_files_count += 1;
        media_bytes += fileData.byteLength;
        stories_media_count += 1;
      } else {
        missing_media_count += 1;
      }
    }
    const cur = storyMap.get(st.id);
    if (!cur) stories_new += 1;
    else if ((st.updated_at || '') > (cur.updated_at || '')) stories_updated += 1;
  }

  let features_new = 0;
  let features_updated = 0;
  for (const f of manifest.custom_features || []) {
    if (!f?.id) continue;
    const cur = featureMap.get(f.id);
    if (!cur) features_new += 1;
    else if ((f.updated_at || '') > (cur.updated_at || '')) features_updated += 1;
  }

  let feature_entries_new = 0;
  let feature_entries_updated = 0;
  let feature_entries_media_count = 0;
  for (const entry of manifest.custom_feature_entries || []) {
    if (!entry?.id) continue;
    if (entry.media_path) {
      const fileData = files[entry.media_path];
      if (fileData) {
        media_files_count += 1;
        media_bytes += fileData.byteLength;
        feature_entries_media_count += 1;
      } else {
        missing_media_count += 1;
      }
    }
    const cur = entryMap.get(entry.id);
    if (!cur) feature_entries_new += 1;
    else if ((entry.updated_at || '') > (cur.updated_at || '')) feature_entries_updated += 1;
  }

  let events_new = 0;
  let events_updated = 0;
  let events_media_count = 0;
  for (const evt of manifest.events || []) {
    if (!evt?.id) continue;
    for (const img of evt.images || []) {
      const fileData = img.media_path ? files[img.media_path] : undefined;
      if (fileData) {
        media_files_count += 1;
        media_bytes += fileData.byteLength;
        events_media_count += 1;
      } else if (img.media_path) {
        missing_media_count += 1;
      }
    }
    if (evt.voice_media_path) {
      const fileData = files[evt.voice_media_path];
      if (fileData) {
        media_files_count += 1;
        media_bytes += fileData.byteLength;
        events_media_count += 1;
      } else {
        missing_media_count += 1;
      }
    }
    const cur = eventMap.get(evt.id);
    if (!cur) events_new += 1;
    else if ((evt.updated_at || '') > (cur.updated_at || '')) events_updated += 1;
  }

  let money_budgets_new = 0;
  let money_budgets_updated = 0;
  for (const b of manifest.money_budgets || []) {
    if (!b?.week_start) continue;
    const cur = budgetMap.get(b.week_start);
    if (!cur) money_budgets_new += 1;
    else if ((b.updated_at || '') > (cur.updated_at || '')) money_budgets_updated += 1;
  }

  let money_categories_new = 0;
  let money_categories_updated = 0;
  for (const c of manifest.money_categories || []) {
    if (!c?.id) continue;
    const cur = categoryMap.get(c.id);
    if (!cur) money_categories_new += 1;
    else if ((c.updated_at || '') > (cur.updated_at || '')) money_categories_updated += 1;
  }

  let money_expenses_new = 0;
  let money_expenses_updated = 0;
  for (const e of manifest.money_expenses || []) {
    if (!e?.id) continue;
    const cur = expenseMap.get(e.id);
    if (!cur) money_expenses_new += 1;
    else if ((e.updated_at || '') > (cur.updated_at || '')) money_expenses_updated += 1;
  }

  let money_income_new = 0;
  let money_income_updated = 0;
  for (const i of manifest.money_income || []) {
    if (!i?.id) continue;
    const cur = incomeMap.get(i.id);
    if (!cur) money_income_new += 1;
    else if ((i.updated_at || '') > (cur.updated_at || '')) money_income_updated += 1;
  }

  const theme =
    manifest.theme === 'light' || manifest.theme === 'dark' ? manifest.theme : null;

  return {
    source_exported_at: manifest.exported_at || null,
    theme,
    pages_total: manifest.pages.length,
    pages_new,
    pages_updated,
    pages_skipped,
    versions_new,
    reminders_new,
    reminders_updated,
    reviews_new,
    sounds_new,
    stories_new,
    stories_updated,
    stories_media_count,
    features_new,
    features_updated,
    feature_entries_new,
    feature_entries_updated,
    feature_entries_media_count,
    events_new,
    events_updated,
    events_media_count,
    money_budgets_new,
    money_budgets_updated,
    money_categories_new,
    money_categories_updated,
    money_expenses_new,
    money_expenses_updated,
    money_income_new,
    money_income_updated,
    media_files_count,
    media_bytes,
    missing_media_count,
    manifest,
    files,
  };
}

export async function confirmFullZipBackupImport(
  preview: AgendaZipImportPreview,
): Promise<AgendaZipImportResult> {
  const { manifest, files } = preview;
  const db = await getAgendaDB();
  const ts = nowIso();

  let merged_pages = 0;
  let merged_versions = 0;
  let merged_reminders = 0;
  let merged_reviews = 0;
  let merged_sounds = 0;
  let merged_stories = 0;
  let merged_features = 0;
  let merged_feature_entries = 0;
  let merged_events = 0;
  let merged_money_budgets = 0;
  let merged_money_categories = 0;
  let merged_money_expenses = 0;
  let merged_money_income = 0;
  let restored_media_files = 0;
  let missing_media_count = 0;

  if (manifest.settings) {
    const existingSettingsRow = await db.get('settings', 1);
    const curSettings = await getAgendaSettings();
    const incoming = manifest.settings;
    const isFreshLocal = !existingSettingsRow;
    const incomingNewer =
      isFreshLocal ||
      (Boolean(incoming.updated_at) &&
        (!curSettings.updated_at || incoming.updated_at! > curSettings.updated_at));
    const patch: Partial<AgendaSettings> = {};
    if (incoming.owner_name && (!curSettings.owner_name || incomingNewer)) {
      patch.owner_name = incoming.owner_name;
    }
    if (incoming.default_year && incomingNewer) {
      patch.default_year = incoming.default_year;
    }
    if (
      incoming.default_sound_id &&
      (!curSettings.default_sound_id ||
        curSettings.default_sound_id === DEFAULT_SOUND_ID ||
        incomingNewer)
    ) {
      patch.default_sound_id = incoming.default_sound_id;
    }
    if (incoming.sound_volume !== undefined && incomingNewer) {
      patch.sound_volume = incoming.sound_volume;
    }
    if (incoming.sound_repeat_max_sec !== undefined && incomingNewer) {
      patch.sound_repeat_max_sec = incoming.sound_repeat_max_sec;
    }
    if (Object.keys(patch).length > 0) {
      await updateAgendaSettings(patch);
    }
  }

  const tx = db.transaction(
    [
      'pages',
      'versions',
      'reminders',
      'weekly_reviews',
      'sounds',
      'stories',
      'custom_features',
      'custom_feature_entries',
      'events',
      'money_budgets',
      'money_categories',
      'money_expenses',
      'money_income',
    ],
    'readwrite',
  );
  const pageStore = tx.objectStore('pages');
  const verStore = tx.objectStore('versions');
  const remStore = tx.objectStore('reminders');
  const revStore = tx.objectStore('weekly_reviews');
  const soundStore = tx.objectStore('sounds');
  const storyStore = tx.objectStore('stories');
  const featStore = tx.objectStore('custom_features');
  const entryStore = tx.objectStore('custom_feature_entries');
  const eventStore = tx.objectStore('events');
  const moneyBudgetStore = tx.objectStore('money_budgets');
  const moneyCategoryStore = tx.objectStore('money_categories');
  const moneyExpenseStore = tx.objectStore('money_expenses');
  const moneyIncomeStore = tx.objectStore('money_income');

  for (const p of manifest.pages) {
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

  for (const v of manifest.versions) {
    const uid = v.uid || `${v.page_id}#v${v.version}`;
    const exists = await verStore.get(uid);
    if (!exists) {
      await verStore.put({
        uid,
        page_id: v.page_id,
        version: Number(v.version),
        data: v.data,
        change_source: v.change_source || 'zip_import',
        created_at: v.created_at || ts,
      });
      merged_versions += 1;
    }
  }

  for (const r of manifest.reminders || []) {
    const uid = buildReminderDedupKey(r);
    const cur = await remStore.get(uid);
    const shouldWrite = !cur || (r.updated_at || '') > (cur.updated_at || '');
    if (shouldWrite) {
      await remStore.put({
        ...r,
        uid,
        title: r.title,
        page_id: r.page_id ?? null,
        slot_key: r.slot_key ?? null,
        remind_at: r.remind_at ?? null,
        minutes_before: Number(r.minutes_before || 0),
        recurrence: r.recurrence || 'none',
        recurrence_time: r.recurrence_time ?? null,
        sound_id: r.sound_id ?? null,
        is_completed: r.is_completed ? 1 : 0,
        last_triggered_at: r.last_triggered_at ?? null,
        is_archived: r.is_archived ? 1 : 0,
        archived_at: r.archived_at ?? null,
        created_at: r.created_at || cur?.created_at || ts,
        updated_at: r.updated_at || ts,
      });
      merged_reminders += 1;
    }
  }

  for (const rv of manifest.weekly_reviews || []) {
    if (!rv?.uid || !rv.analysis) continue;
    const exists = await revStore.get(rv.uid);
    if (!exists) {
      await revStore.put({
        uid: rv.uid,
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

  for (const s of manifest.sounds || []) {
    if (!s?.id) continue;
    const exists = await soundStore.get(s.id);
    if (exists) continue;
    const rawBytes = s.media_path ? files[s.media_path] : undefined;
    if (!rawBytes) {
      missing_media_count += 1;
      continue;
    }
    const { media_path: _mp, ...meta } = s;
    const blob = uint8ToBlob(rawBytes, s.mime_type || 'audio/mpeg');
    await soundStore.put({
      ...meta,
      size_bytes: rawBytes.byteLength,
      blob,
      is_archived: s.is_archived ? 1 : 0,
      archived_at: s.archived_at ?? null,
      created_at: s.created_at || ts,
    });
    merged_sounds += 1;
    restored_media_files += 1;
  }

  for (const st of manifest.stories || []) {
    if (!st?.id) continue;
    const cur = await storyStore.get(st.id);
    const shouldWrite = !cur || (st.updated_at || '') > (cur.updated_at || '');
    if (!shouldWrite) continue;

    let blob: Blob | null = cur?.blob ?? null;
    if (st.media_path) {
      const rawBytes = files[st.media_path];
      if (rawBytes) {
        blob = uint8ToBlob(rawBytes, st.mime_type || 'application/octet-stream');
        restored_media_files += 1;
      } else {
        missing_media_count += 1;
      }
    }

    const { media_path: _mp, ...meta } = st;
    await storyStore.put({
      ...meta,
      size_bytes: blob ? blob.size : meta.size_bytes,
      blob,
      is_archived: st.is_archived ? 1 : 0,
      archived_at: st.archived_at ?? null,
      created_at: st.created_at || cur?.created_at || ts,
      updated_at: st.updated_at || ts,
    });
    merged_stories += 1;
  }

  for (const f of manifest.custom_features || []) {
    if (!f?.id) continue;
    const cur = await featStore.get(f.id);
    const shouldWrite = !cur || (f.updated_at || '') > (cur.updated_at || '');
    if (shouldWrite) {
      await featStore.put({
        ...f,
        is_archived: f.is_archived ? 1 : 0,
        archived_at: f.archived_at ?? null,
        created_at: f.created_at || cur?.created_at || ts,
        updated_at: f.updated_at || ts,
      });
      merged_features += 1;
    }
  }

  for (const entry of manifest.custom_feature_entries || []) {
    if (!entry?.id) continue;
    const cur = await entryStore.get(entry.id);
    const shouldWrite = !cur || (entry.updated_at || '') > (cur.updated_at || '');
    if (!shouldWrite) continue;

    let blob: Blob | null = cur?.blob ?? null;
    if (entry.media_path) {
      const rawBytes = files[entry.media_path];
      if (rawBytes) {
        blob = uint8ToBlob(rawBytes, entry.mime_type || 'application/octet-stream');
        restored_media_files += 1;
      } else {
        missing_media_count += 1;
      }
    }

    const { media_path: _mp, ...meta } = entry;
    await entryStore.put({
      ...meta,
      size_bytes: blob ? blob.size : meta.size_bytes,
      blob,
      is_archived: entry.is_archived ? 1 : 0,
      archived_at: entry.archived_at ?? null,
      created_at: entry.created_at || cur?.created_at || ts,
      updated_at: entry.updated_at || ts,
    });
    merged_feature_entries += 1;
  }

  for (const evt of manifest.events || []) {
    if (!evt?.id) continue;
    const cur = await eventStore.get(evt.id);
    const shouldWrite = !cur || (evt.updated_at || '') > (cur.updated_at || '');
    if (!shouldWrite) continue;

    const restoredImages: AgendaEventImage[] = [];
    for (const img of evt.images || []) {
      const rawBytes = img.media_path ? files[img.media_path] : undefined;
      if (rawBytes) {
        const blob = uint8ToBlob(rawBytes, img.mime_type || 'image/jpeg');
        restoredImages.push({
          id: img.id,
          file_name: img.file_name || 'image.jpg',
          mime_type: img.mime_type || 'image/jpeg',
          size_bytes: rawBytes.byteLength,
          blob,
        });
        restored_media_files += 1;
      } else if (img.media_path) {
        missing_media_count += 1;
      }
    }

    let voiceBlob: Blob | null = cur?.voice_blob ?? null;
    if (evt.voice_media_path) {
      const rawBytes = files[evt.voice_media_path];
      if (rawBytes) {
        voiceBlob = uint8ToBlob(rawBytes, evt.voice_mime_type || 'audio/mp4');
        restored_media_files += 1;
      } else {
        missing_media_count += 1;
      }
    }

    const { images: _imgs, voice_media_path: _vmp, ...evtMeta } = evt;
    await eventStore.put({
      ...evtMeta,
      keywords: Array.isArray(evt.keywords) ? evt.keywords : [],
      tables: Array.isArray(evt.tables) ? evt.tables : [],
      images: restoredImages,
      voice_blob: voiceBlob,
      is_completed: evt.is_completed ? 1 : 0,
      is_archived: evt.is_archived ? 1 : 0,
      archived_at: evt.archived_at ?? null,
      created_at: evt.created_at || cur?.created_at || ts,
      updated_at: evt.updated_at || ts,
    });
    merged_events += 1;
  }

  for (const b of manifest.money_budgets || []) {
    if (!b?.week_start) continue;
    const cur = await moneyBudgetStore.get(b.week_start);
    const shouldWrite = !cur || (b.updated_at || '') > (cur.updated_at || '');
    if (shouldWrite) {
      await moneyBudgetStore.put({
        week_start: b.week_start,
        amount_ar: Math.round(Number(b.amount_ar || 0)),
        created_at: b.created_at || cur?.created_at || ts,
        updated_at: b.updated_at || ts,
      });
      merged_money_budgets += 1;
    }
  }

  for (const c of manifest.money_categories || []) {
    if (!c?.id) continue;
    const cur = await moneyCategoryStore.get(c.id);
    const shouldWrite = !cur || (c.updated_at || '') > (cur.updated_at || '');
    if (shouldWrite) {
      await moneyCategoryStore.put({
        id: c.id,
        name: c.name || 'Choix',
        is_hidden: c.is_hidden ? 1 : 0,
        created_at: c.created_at || cur?.created_at || ts,
        updated_at: c.updated_at || ts,
      });
      merged_money_categories += 1;
    }
  }

  for (const e of manifest.money_expenses || []) {
    if (!e?.id) continue;
    const cur = await moneyExpenseStore.get(e.id);
    const shouldWrite = !cur || (e.updated_at || '') > (cur.updated_at || '');
    if (shouldWrite) {
      await moneyExpenseStore.put({
        id: e.id,
        amount_ar: Math.round(Number(e.amount_ar || 0)),
        date: e.date,
        category_id: e.category_id,
        note: e.note || '',
        created_at: e.created_at || cur?.created_at || ts,
        updated_at: e.updated_at || ts,
      });
      merged_money_expenses += 1;
    }
  }

  for (const i of manifest.money_income || []) {
    if (!i?.id) continue;
    const cur = await moneyIncomeStore.get(i.id);
    const shouldWrite = !cur || (i.updated_at || '') > (cur.updated_at || '');
    if (shouldWrite) {
      await moneyIncomeStore.put({
        id: i.id,
        amount_ar: Math.round(Number(i.amount_ar || 0)),
        date: i.date,
        description: i.description || '',
        created_at: i.created_at || cur?.created_at || ts,
        updated_at: i.updated_at || ts,
      });
      merged_money_income += 1;
    }
  }

  await tx.done;

  let theme_restored: 'light' | 'dark' | null = null;
  if (preview.theme) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('agenda_mobile_theme', preview.theme);
        theme_restored = preview.theme;
      }
    } catch {
      // ignorer
    }
  }

  return {
    merged_pages,
    merged_versions,
    merged_reminders,
    merged_reviews,
    merged_sounds,
    merged_stories,
    merged_features,
    merged_feature_entries,
    merged_events,
    merged_money_budgets,
    merged_money_categories,
    merged_money_expenses,
    merged_money_income,
    restored_media_files,
    missing_media_count,
    theme_restored,
  };
}
