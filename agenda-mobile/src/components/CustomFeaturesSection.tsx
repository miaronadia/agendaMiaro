import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  Check,
  CheckSquare,
  FileArchive,
  FileText,
  Image as ImageIcon,
  Music,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  DOCUMENT_ACCEPT_ATTR,
  isSupportedDocumentFile,
  resolveDocumentMimeType,
} from '../services/documentService';
import {
  addFeatureEntry,
  archiveCustomFeature,
  createCustomFeature,
  CUSTOM_FEATURE_STYLE_OPTIONS,
  deleteFeatureEntry,
  listCustomFeatures,
  listFeatureEntries,
  updateCustomFeature,
  updateFeatureEntry,
} from '../services/customFeatureStore';
import { createReminder } from '../services/agendaStore';
import { formatBytesFr } from '../services/soundService';
import type {
  AgendaCustomFeature,
  AgendaCustomFeatureEntry,
  CustomFeatureStyle,
} from '../types/agenda';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { DocumentBlobPreview } from './DocumentBlobPreview';
import { VoiceRecorderButton } from './VoiceRecorderButton';

interface CustomFeaturesSectionProps {
  selectedDate: string;
  refreshToken?: number;
  onRemindersChanged?: () => Promise<void> | void;
  onSearchRefresh?: () => void;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}

function StyleIcon({ style }: { style: CustomFeatureStyle }) {
  switch (style) {
    case 'note':
      return <FileText className="h-4 w-4" />;
    case 'checklist':
      return <CheckSquare className="h-4 w-4" />;
    case 'reminder':
      return <Bell className="h-4 w-4" />;
    case 'gallery':
      return <ImageIcon className="h-4 w-4" />;
    case 'audio':
      return <Music className="h-4 w-4" />;
    case 'document':
      return <FileArchive className="h-4 w-4" />;
  }
}

function EntryBlobPreview({ entry }: { entry: AgendaCustomFeatureEntry }) {
  const [url, setUrl] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const blobRef = useRef<Blob | null | undefined>(entry.blob);
  blobRef.current = entry.blob;

  useEffect(() => {
    setMediaError(null);
    const rawBlob = blobRef.current;
    if (!rawBlob) {
      setUrl(null);
      return;
    }
    const playableBlob =
      !rawBlob.type && entry.mime_type
        ? new Blob([rawBlob], { type: entry.mime_type })
        : rawBlob;
    const objUrl = URL.createObjectURL(playableBlob);
    setUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [entry.id, entry.size_bytes, entry.mime_type]);

  if (!url) return null;
  if (mediaError) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-[11px] font-semibold text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200 break-words">
        {mediaError}
      </div>
    );
  }
  if (entry.media_kind === 'document') {
    return (
      <DocumentBlobPreview
        id={entry.id}
        blob={entry.blob}
        fileName={entry.file_name}
        mimeType={entry.mime_type}
        sizeBytes={entry.size_bytes}
      />
    );
  }
  if (entry.media_kind === 'image') {
    return (
      <img
        src={url}
        alt={entry.text || entry.file_name || 'Média'}
        onError={() => setMediaError("Impossible d'afficher cette image.")}
        className="max-h-72 w-full rounded-xl object-contain bg-pink-50/60 dark:bg-[#160A11]"
      />
    );
  }
  if (entry.media_kind === 'video') {
    return (
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        onError={() => setMediaError("Format vidéo non pris en charge par ce navigateur.")}
        className="max-h-72 w-full rounded-xl bg-black"
      />
    );
  }
  return (
    <audio
      src={url}
      controls
      preload="metadata"
      onError={() => setMediaError("Format audio non pris en charge par ce navigateur.")}
      className="w-full max-w-full"
    />
  );
}

function CustomFeatureCard({
  feature,
  selectedDate,
  refreshToken = 0,
  onFeatureChanged,
  onRemindersChanged,
  onSearchRefresh,
  onStatus,
  onError,
}: {
  feature: AgendaCustomFeature;
  selectedDate: string;
  refreshToken?: number;
  onFeatureChanged: () => void;
  onRemindersChanged?: () => Promise<void> | void;
  onSearchRefresh?: () => void;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}) {
  const [entries, setEntries] = useState<AgendaCustomFeatureEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [remindAt, setRemindAt] = useState(`${selectedDate}T09:00`);
  const [editingMeta, setEditingMeta] = useState(false);
  const [nameDraft, setNameDraft] = useState(feature.name);
  const [descDraft, setDescDraft] = useState(feature.description);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDeleteEntryId, setConfirmDeleteEntryId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRemindAt(`${selectedDate}T09:00`);
  }, [selectedDate]);

  const loadEntries = useCallback(async () => {
    const list = await listFeatureEntries(feature.id);
    setEntries(list);
  }, [feature.id]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries, refreshToken]);

  const handleAddTextOrCheckOrReminder = async () => {
    const clean = draft.trim();
    if (!clean) return;
    try {
      let linkedReminderUid: string | null = null;
      if (feature.style === 'reminder') {
        const rem = await createReminder({
          title: `[${feature.name}] ${clean}`,
          remind_at: remindAt,
          recurrence: 'none',
        });
        linkedReminderUid = rem.uid;
        await onRemindersChanged?.();
      }
      await addFeatureEntry({
        feature_id: feature.id,
        date: selectedDate,
        text: clean,
        done: false,
        remind_at: feature.style === 'reminder' ? remindAt : null,
        linked_reminder_uid: linkedReminderUid,
      });
      setDraft('');
      await loadEntries();
      onSearchRefresh?.();
      onStatus?.(
        feature.style === 'reminder'
          ? `Rappel ajouté dans « ${feature.name} ».`
          : `Ajouté à « ${feature.name} ».`,
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur ajout.');
    }
  };

  const handleUploadMedia = async (file: File | undefined) => {
    if (!file) return;
    if (feature.style === 'document' && !isSupportedDocumentFile(file)) {
      onError?.(
        'Format non pris en charge. Utilise un fichier PDF, DOC, DOCX, PPT, PPTX, CSV, XLS ou XLSX.',
      );
      return;
    }
    try {
      const mediaKind: 'image' | 'video' | 'audio' | 'document' =
        feature.style === 'document'
          ? 'document'
          : file.type.startsWith('video/')
            ? 'video'
            : file.type.startsWith('audio/')
              ? 'audio'
              : 'image';
      const mimeType =
        mediaKind === 'document' ? resolveDocumentMimeType(file.name, file.type) : file.type;
      await addFeatureEntry({
        feature_id: feature.id,
        date: selectedDate,
        text: draft.trim() || file.name.replace(/\.[^.]+$/, ''),
        media_kind: mediaKind,
        blob: file,
        file_name: file.name,
        mime_type: mimeType,
      });
      setDraft('');
      await loadEntries();
      onSearchRefresh?.();
      onStatus?.(`Fichier ajouté à « ${feature.name} ».`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur ajout média.');
    }
  };

  const handleVoiceRecorded = async (blob: Blob, durationSec: number, mimeType: string) => {
    try {
      await addFeatureEntry({
        feature_id: feature.id,
        date: selectedDate,
        text: draft.trim() || `Vocal (${durationSec}s)`,
        media_kind: 'voice',
        blob,
        mime_type: mimeType,
        duration_sec: durationSec,
      });
      setDraft('');
      await loadEntries();
      onSearchRefresh?.();
      onStatus?.(`Message vocal ajouté à « ${feature.name} ».`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur vocal.');
    }
  };

  const styleMeta = CUSTOM_FEATURE_STYLE_OPTIONS.find((s) => s.id === feature.style);

  return (
    <div className="agenda-subcard p-4 space-y-3 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] dark:bg-pink-950/70 dark:text-pink-200">
            <StyleIcon style={feature.style} />
          </span>
          <div className="min-w-0 flex-1">
            {editingMeta ? (
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="w-full rounded-xl border border-pink-200 bg-white px-2.5 py-1 text-xs font-extrabold text-[#3D1828] dark:border-pink-800 dark:bg-[#1B0D15] dark:text-pink-50"
                />
                <AutoResizeTextarea
                  minRows={1}
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  placeholder="Description..."
                  className="w-full rounded-xl border border-pink-200 bg-white px-2.5 py-1 text-xs text-[#4A192C] dark:border-pink-800 dark:bg-[#1B0D15] dark:text-pink-100"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await updateCustomFeature(feature.id, {
                        name: nameDraft,
                        description: descDraft,
                      });
                      setEditingMeta(false);
                      onFeatureChanged();
                    }}
                    className="rounded-full bg-emerald-600 px-3 py-1 text-[10px] font-bold text-white"
                  >
                    Enregistrer
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingMeta(false)}
                    className="rounded-full border border-pink-200 px-2.5 py-1 text-[10px] font-bold text-[#6E2346] dark:border-pink-800 dark:text-pink-200"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-50 break-words [overflow-wrap:anywhere]">
                    {feature.name}
                  </h4>
                  <span className="rounded-full bg-white/90 border border-pink-200/80 px-2 py-0.5 text-[10px] font-bold text-[#9D174D] dark:bg-pink-950/60 dark:border-pink-800 dark:text-pink-200">
                    {styleMeta?.label || feature.style}
                  </span>
                </div>
                {feature.description && (
                  <p className="mt-0.5 text-xs text-[#7A5164] dark:text-pink-200/80 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                    {feature.description}
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!editingMeta && (
            <button
              type="button"
              onClick={() => {
                setNameDraft(feature.name);
                setDescDraft(feature.description);
                setEditingMeta(true);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#831843] hover:bg-pink-100 dark:text-pink-200 dark:hover:bg-pink-950"
              title="Modifier nom / description"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {confirmArchive ? (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={async () => {
                  await archiveCustomFeature(feature.id);
                  setConfirmArchive(false);
                  onFeatureChanged();
                  onStatus?.(`« ${feature.name} » archivée (restaurable dans Archives).`);
                }}
                className="rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white"
              >
                Archiver
              </button>
              <button
                type="button"
                onClick={() => setConfirmArchive(false)}
                className="rounded-full border border-pink-200 px-2 py-1 text-[10px] font-bold"
              >
                Non
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmArchive(true)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#9D7888] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
              title="Archiver cette fonctionnalité"
            >
              <Archive className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Contrôles d'ajout selon le style prédéfini */}
      <div className="space-y-2 rounded-2xl bg-white/80 p-3 border border-pink-100/80 dark:bg-[#1E0F18] dark:border-pink-900/40">
        <AutoResizeTextarea
          minRows={feature.style === 'note' ? 2 : 1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            feature.style === 'note'
              ? 'Écrire une note...'
              : feature.style === 'checklist'
                ? 'Nouvel élément à cocher...'
                : feature.style === 'reminder'
                  ? 'Texte du rappel...'
                  : 'Titre ou légende optionnelle...'
          }
          className="w-full rounded-xl border border-pink-200/80 bg-white px-3 py-1.5 text-xs font-medium text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900 dark:bg-[#14090F] dark:text-pink-50"
        />

        <div className="flex flex-wrap items-center gap-2">
          {feature.style === 'reminder' && (
            <input
              type="datetime-local"
              value={remindAt}
              onChange={(e) => setRemindAt(e.target.value)}
              className="min-h-[38px] rounded-full border border-pink-200/80 bg-[#FFF8FB] px-3 py-1 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#14090F] dark:text-pink-50"
            />
          )}

          {(feature.style === 'note' ||
            feature.style === 'checklist' ||
            feature.style === 'reminder') && (
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={handleAddTextOrCheckOrReminder}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter
            </button>
          )}

          {(feature.style === 'gallery' ||
            feature.style === 'audio' ||
            feature.style === 'document') && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept={
                  feature.style === 'document'
                    ? DOCUMENT_ACCEPT_ATTR
                    : feature.style === 'gallery'
                      ? 'image/*,video/*'
                      : 'audio/*'
                }
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handleUploadMedia(f);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm"
              >
                <Plus className="h-3.5 w-3.5" />
                {feature.style === 'document'
                  ? 'Ajouter PDF / DOC / PPTX / CSV / XLSX'
                  : feature.style === 'gallery'
                    ? 'Ajouter photo / vidéo'
                    : 'Importer un audio'}
              </button>
              {feature.style === 'audio' && (
                <VoiceRecorderButton onRecorded={handleVoiceRecorded} compact label="Vocal micro" />
              )}
            </>
          )}
        </div>
      </div>

      {/* Entrées */}
      {entries.length === 0 ? (
        <p className="text-[11px] font-medium text-[#8B6B79] dark:text-pink-200/70">
          Aucun élément pour l&apos;instant.
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-2xl border border-pink-100 bg-white/95 p-2.5 space-y-2 dark:border-pink-900/40 dark:bg-[#23121C]"
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="flex flex-1 min-w-0 items-start gap-2">
                  {feature.style === 'checklist' && (
                    <input
                      type="checkbox"
                      checked={Boolean(entry.done)}
                      onChange={async (e) => {
                        await updateFeatureEntry(entry.id, { done: e.target.checked });
                        await loadEntries();
                      }}
                      className="mt-1 h-4 w-4 shrink-0 rounded accent-pink-600"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    {feature.style === 'note' || feature.style === 'checklist' ? (
                      <AutoResizeTextarea
                        minRows={1}
                        value={entry.text}
                        onChange={async (e) => {
                          const val = e.target.value;
                          setEntries((prev) =>
                            prev.map((it) => (it.id === entry.id ? { ...it, text: val } : it)),
                          );
                          await updateFeatureEntry(entry.id, { text: val });
                        }}
                        className={`w-full bg-transparent text-xs font-medium focus:outline-none ${
                          entry.done
                            ? 'line-through text-[#A38492]'
                            : 'text-[#3D1828] dark:text-pink-50'
                        }`}
                      />
                    ) : (
                      <p className="text-xs font-bold text-[#3D1828] dark:text-pink-50 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {entry.text}
                      </p>
                    )}
                    <p className="text-[10px] font-semibold text-[#8B6B79] dark:text-pink-200/70">
                      {entry.date}
                      {entry.remind_at ? ` • Rappel : ${entry.remind_at.replace('T', ' ')}` : ''}
                      {entry.size_bytes ? ` • ${formatBytesFr(entry.size_bytes)}` : ''}
                      {entry.duration_sec ? ` • ${entry.duration_sec}s` : ''}
                    </p>
                  </div>
                </div>
                {confirmDeleteEntryId === entry.id ? (
                  <span className="inline-flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteFeatureEntry(entry.id);
                        setConfirmDeleteEntryId(null);
                        await loadEntries();
                        onSearchRefresh?.();
                      }}
                      className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"
                    >
                      Suppr.
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteEntryId(null)}
                      className="rounded-full border border-pink-200 px-1.5 py-0.5 text-[10px]"
                    >
                      Non
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteEntryId(entry.id)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#9D7888] hover:bg-rose-50 hover:text-rose-600"
                    title="Supprimer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <EntryBlobPreview entry={entry} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CustomFeaturesSection({
  selectedDate,
  refreshToken = 0,
  onRemindersChanged,
  onSearchRefresh,
  onStatus,
  onError,
}: CustomFeaturesSectionProps) {
  const [features, setFeatures] = useState<AgendaCustomFeature[]>([]);
  const [showCreator, setShowCreator] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [style, setStyle] = useState<CustomFeatureStyle>('note');

  const loadFeatures = useCallback(async () => {
    const list = await listCustomFeatures();
    setFeatures(list);
  }, []);

  useEffect(() => {
    void loadFeatures();
  }, [loadFeatures, refreshToken]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await createCustomFeature({ name, description, style });
      setName('');
      setDescription('');
      setStyle('note');
      setShowCreator(false);
      await loadFeatures();
      onStatus?.(`Nouvelle fonctionnalité « ${created.name} » ajoutée à l'application !`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur création fonctionnalité.');
    }
  };

  return (
    <section className="agenda-card p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-50">
            Mes propres fonctionnalités ({features.length})
          </h3>
          <p className="text-xs text-[#8B6B79] dark:text-pink-200/75 break-words">
            Ajoute tes propres modules sans programmer (note, liste à cocher, rappel, galerie, audio, documents).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreator((v) => !v)}
          className="agenda-pill-btn"
        >
          {showCreator ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          Nouvelle fonctionnalité
        </button>
      </div>

      {showCreator && (
        <form
          onSubmit={handleCreate}
          className="agenda-subcard p-4 space-y-3 ring-2 ring-pink-300/70 dark:ring-pink-700/60"
        >
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
            Créer une fonctionnalité personnalisée
          </p>
          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#4A192C] dark:text-pink-100">Nom</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex : Idées de cadeaux, Lectures, Recettes, Prières..."
                className="min-h-[42px] w-full rounded-2xl border border-pink-200/80 bg-white px-3.5 py-2 text-xs font-semibold text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#4A192C] dark:text-pink-100">
                Description
              </span>
              <AutoResizeTextarea
                minRows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explique brièvement à quoi sert cette fonctionnalité..."
                className="w-full rounded-2xl border border-pink-200/80 bg-white px-3.5 py-2 text-xs font-medium text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-xs font-bold text-[#4A192C] dark:text-pink-100">
                Style prédéfini
              </span>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {CUSTOM_FEATURE_STYLE_OPTIONS.map((opt) => {
                  const active = style === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStyle(opt.id)}
                      className={`flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition ${
                        active
                          ? 'border-[#DB2777] bg-[#FFE8F1] text-[#831843] ring-2 ring-pink-300/70 dark:bg-pink-950/70 dark:text-pink-100 dark:border-pink-500'
                          : 'border-pink-200/70 bg-white/90 text-[#4A192C] hover:bg-pink-50 dark:border-pink-900/50 dark:bg-[#23121C] dark:text-pink-100'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                        <StyleIcon style={opt.id} />
                        {opt.label}
                      </span>
                      <span className="text-[10px] leading-snug text-[#7A5164] dark:text-pink-200/75 break-words">
                        {opt.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreator(false)}
              className="agenda-soft-pill min-h-[40px]"
            >
              Annuler
            </button>
            <button type="submit" className="agenda-pill-btn min-h-[40px]">
              <Check className="h-4 w-4" /> Créer et afficher
            </button>
          </div>
        </form>
      )}

      {features.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {features.map((feat) => (
            <CustomFeatureCard
              key={feat.id}
              feature={feat}
              selectedDate={selectedDate}
              refreshToken={refreshToken}
              onFeatureChanged={loadFeatures}
              onRemindersChanged={onRemindersChanged}
              onSearchRefresh={onSearchRefresh}
              onStatus={onStatus}
              onError={onError}
            />
          ))}
        </div>
      )}
    </section>
  );
}
