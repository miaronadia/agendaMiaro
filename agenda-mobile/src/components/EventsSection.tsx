import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  BellRing,
  Calendar,
  Columns,
  Edit3,
  FileText,
  Image as ImageIcon,
  Mic,
  Play,
  Plus,
  Search,
  Square,
  Table2,
  Tag,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AgendaCustomSound,
  AgendaEvent,
  AgendaEventImage,
  AgendaEventTable,
  AgendaEventType,
} from '../types/agenda';
import {
  addTableColumn,
  addTableRow,
  archiveEvent,
  createEvent,
  createEventTable,
  deleteTableColumn,
  deleteTableRow,
  isEventDateTimeFuture,
  listActiveEvents,
  parseEventKeywords,
  renameTableColumn,
  searchEvents,
  updateEvent,
  updateTableCell,
} from '../services/eventStore';
import {
  BUILTIN_SOUNDS,
  formatBytesFr,
  resolveReminderSound,
  startAlarmSoundLoop,
  stopAllAlarmSounds,
  unlockAudio,
} from '../services/soundService';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { VoiceRecorderButton } from './VoiceRecorderButton';

interface EventsSectionProps {
  todayIso: string;
  defaultSoundId: string;
  customSounds: AgendaCustomSound[];
  refreshToken?: number;
  onEventsChanged?: () => Promise<void> | void;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}

const MAX_EVENT_IMAGE_BYTES = 15 * 1024 * 1024;

function EventBlobImage({ img, onRemove }: { img: AgendaEventImage; onRemove?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const playable = !img.blob.type && img.mime_type ? new Blob([img.blob], { type: img.mime_type }) : img.blob;
    const objUrl = URL.createObjectURL(playable);
    setUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [img.id, img.blob, img.mime_type]);

  if (!url) return null;
  return (
    <div className="relative overflow-hidden rounded-2xl border border-pink-100 bg-white/80 dark:border-pink-900/40 dark:bg-[#1B0D15]">
      <img
        src={url}
        alt={img.file_name}
        className="h-32 w-full object-cover"
      />
      <div className="flex items-center justify-between gap-1 px-2 py-1 text-[10px] text-[#6E2346] dark:text-pink-200">
        <span className="truncate font-semibold">{img.file_name}</span>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-950/70 dark:text-rose-200"
            title="Retirer cette image"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}

function EventVoicePlayer({ blob, mimeType }: { blob: Blob; mimeType?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const playable = !blob.type && mimeType ? new Blob([blob], { type: mimeType }) : blob;
    const objUrl = URL.createObjectURL(playable);
    setUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [blob, mimeType]);

  if (!url) return null;
  return <audio controls src={url} className="w-full h-9" preload="metadata" />;
}

function TypeBadge({ type }: { type: AgendaEventType }) {
  if (type === 'alarm') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-800 dark:bg-rose-950/70 dark:text-rose-200">
        <BellRing className="h-3 w-3" /> Alarme
      </span>
    );
  }
  if (type === 'alert') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
        <Bell className="h-3 w-3" /> Alerte
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-pink-100 px-2.5 py-0.5 text-[10px] font-extrabold text-[#9D174D] dark:bg-pink-950/70 dark:text-pink-200">
      <FileText className="h-3 w-3" /> Note
    </span>
  );
}

interface PendingConfirm {
  message: string;
  onConfirm: () => void;
}

function EventTableEditor({
  table,
  onChange,
  onDeleteTable,
}: {
  table: AgendaEventTable;
  onChange: (next: AgendaEventTable) => void;
  onDeleteTable: () => void;
}) {
  const [newColName, setNewColName] = useState('');
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);

  return (
    <div className="agenda-subcard p-3 space-y-2.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="text"
          value={table.title}
          onChange={(e) => onChange({ ...table, title: e.target.value })}
          aria-label="Titre du tableau"
          className="min-w-0 flex-1 rounded-xl border border-pink-200/70 bg-white/90 px-2.5 py-1.5 text-xs font-extrabold text-[#3D1828] dark:border-pink-900/50 dark:bg-[#1B0D15] dark:text-pink-50"
        />
        <button
          type="button"
          onClick={() =>
            setConfirmState({
              message: `Supprimer définitivement le tableau « ${table.title} » ?`,
              onConfirm: () => {
                setConfirmState(null);
                onDeleteTable();
              },
            })
          }
          className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <Trash2 className="h-3 w-3" /> Suppr. tableau
        </button>
      </div>

      {confirmState && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-900 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-100">
          <span>{confirmState.message}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmState(null)}
              className="rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[10px] font-bold text-rose-800"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={confirmState.onConfirm}
              className="rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white"
            >
              Confirmer
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-pink-100/90 dark:border-pink-900/40">
        <table className="w-full min-w-[340px] border-collapse text-xs">
          <thead>
            <tr className="bg-[#FFEAF2] dark:bg-pink-950/60">
              {table.columns.map((col, colIdx) => (
                <th key={colIdx} className="border border-pink-200/60 p-1.5 text-left align-top dark:border-pink-900/50">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={col}
                      onChange={(e) => onChange(renameTableColumn(table, colIdx, e.target.value))}
                      aria-label={`Nom colonne ${colIdx + 1}`}
                      className="w-full min-w-[80px] bg-transparent text-[11px] font-extrabold text-[#6E2346] focus:outline-none dark:text-pink-100"
                    />
                    {table.columns.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            message: `Supprimer la colonne « ${col} » et toutes ses cellules ?`,
                            onConfirm: () => {
                              setConfirmState(null);
                              onChange(deleteTableColumn(table, colIdx));
                            },
                          })
                        }
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-rose-600 hover:bg-rose-100 dark:text-rose-300"
                        title={`Supprimer colonne ${col}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="w-9 border border-pink-200/60 p-1 text-center text-[10px] font-bold text-[#8B6B79] dark:border-pink-900/50">
                —
              </th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIdx) => (
              <tr key={rowIdx} className="bg-white/90 dark:bg-[#23121C]">
                {table.columns.map((_, colIdx) => (
                  <td key={colIdx} className="border border-pink-100/80 p-1 align-top dark:border-pink-900/40">
                    <AutoResizeTextarea
                      minRows={1}
                      value={row[colIdx] || ''}
                      onChange={(e) =>
                        onChange(updateTableCell(table, rowIdx, colIdx, e.target.value))
                      }
                      placeholder="..."
                      className="w-full min-w-[80px] bg-transparent px-1 py-0.5 text-xs font-medium text-[#3D1828] focus:outline-none dark:text-pink-50"
                    />
                  </td>
                ))}
                <td className="border border-pink-100/80 p-1 text-center align-middle dark:border-pink-900/40">
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        message: `Supprimer la ligne ${rowIdx + 1} de « ${table.title} » ?`,
                        onConfirm: () => {
                          setConfirmState(null);
                          onChange(deleteTableRow(table, rowIdx));
                        },
                      })
                    }
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#9D7888] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                    title={`Supprimer ligne ${rowIdx + 1}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(addTableRow(table))}
          className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#FFE4F0] px-3 py-1 text-[11px] font-bold text-[#831843] hover:bg-pink-200 dark:bg-pink-950/60 dark:text-pink-200"
        >
          <Plus className="h-3.5 w-3.5" /> Ajouter ligne
        </button>
        <div className="flex flex-1 min-w-[180px] items-center gap-1.5">
          <input
            type="text"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Nom nouvelle colonne..."
            className="min-h-[34px] flex-1 min-w-0 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1 text-[11px] font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
          />
          <button
            type="button"
            onClick={() => {
              onChange(addTableColumn(table, newColName));
              setNewColName('');
            }}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-pink-200 bg-white px-3 py-1 text-[11px] font-bold text-[#6E2346] dark:border-pink-800 dark:bg-[#2C1623] dark:text-pink-100"
          >
            <Columns className="h-3.5 w-3.5" /> + Col.
          </button>
        </div>
      </div>
    </div>
  );
}

function formatDateFr(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return d && m && y ? `${d}/${m}/${y}` : isoDate;
}

export function EventsSection({
  todayIso,
  defaultSoundId,
  customSounds,
  refreshToken = 0,
  onEventsChanged,
  onStatus,
  onError,
}: EventsSectionProps) {
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [loading, setLoading] = useState(true);

  // Recherche & filtres
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | AgendaEventType>('all');
  const [filterTime, setFilterTime] = useState<'all' | 'past' | 'today' | 'future'>('all');

  // Formulaire création / modification
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [date, setDate] = useState(todayIso);
  const [time, setTime] = useState('09:00');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<AgendaEventType>('note');
  const [soundId, setSoundId] = useState<string>('default');
  const [ringtoneVolume, setRingtoneVolume] = useState<number>(0.8);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voiceMimeType, setVoiceMimeType] = useState<string | undefined>(undefined);
  const [voiceDurationSec, setVoiceDurationSec] = useState<number | null>(null);
  const [voiceVolume, setVoiceVolume] = useState<number>(1);
  const [images, setImages] = useState<AgendaEventImage[]>([]);
  const [tables, setTables] = useState<AgendaEventTable[]>([]);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  // Créateur rapide de tableau intégré
  const [showTableBuilder, setShowTableBuilder] = useState(false);
  const [tblTitle, setTblTitle] = useState('');
  const [tblColCount, setTblColCount] = useState(3);
  const [tblColNames, setTblColNames] = useState<string[]>(['Colonne 1', 'Colonne 2', 'Colonne 3']);

  // Confirmation suppression événement
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const voiceFileInputRef = useRef<HTMLInputElement | null>(null);

  const defaultResolved = useMemo(
    () => resolveReminderSound(null, defaultSoundId, customSounds),
    [defaultSoundId, customSounds],
  );

  const loadEvents = useCallback(async () => {
    try {
      const list = await listActiveEvents();
      setEvents(list);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur chargement événements.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents, refreshToken]);

  const filteredEvents = useMemo(
    () => searchEvents(events, searchQuery, filterType, filterTime, todayIso),
    [events, searchQuery, filterType, filterTime, todayIso],
  );

  const resetForm = () => {
    stopAllAlarmSounds();
    setPreviewPlaying(false);
    setEditingId(null);
    setTitle('');
    setKeywordsText('');
    setDate(todayIso);
    setTime('09:00');
    setDescription('');
    setType('note');
    setSoundId('default');
    setRingtoneVolume(0.8);
    setVoiceBlob(null);
    setVoiceMimeType(undefined);
    setVoiceDurationSec(null);
    setVoiceVolume(1);
    setImages([]);
    setTables([]);
    setShowTableBuilder(false);
    setTblTitle('');
    setTblColCount(3);
    setTblColNames(['Colonne 1', 'Colonne 2', 'Colonne 3']);
  };

  const openNewForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (evt: AgendaEvent) => {
    stopAllAlarmSounds();
    setPreviewPlaying(false);
    setEditingId(evt.id);
    setTitle(evt.title);
    setKeywordsText((evt.keywords || []).join(', '));
    setDate(evt.date);
    setTime(evt.time || '09:00');
    setDescription(evt.description || '');
    setType(evt.type);
    setSoundId(evt.sound_id || 'default');
    setRingtoneVolume(evt.ringtone_volume ?? 0.8);
    setVoiceBlob(evt.voice_blob ?? null);
    setVoiceMimeType(evt.voice_mime_type);
    setVoiceDurationSec(evt.voice_duration_sec ?? null);
    setVoiceVolume(evt.voice_volume ?? 1);
    setImages(evt.images || []);
    setTables(evt.tables || []);
    setShowTableBuilder(false);
    setShowForm(true);
  };

  const handleColCountChange = (count: number) => {
    const safe = Math.min(12, Math.max(1, count));
    setTblColCount(safe);
    setTblColNames((prev) =>
      Array.from({ length: safe }, (_, i) => prev[i] || `Colonne ${i + 1}`),
    );
  };

  const handleAddTable = () => {
    try {
      const created = createEventTable(tblTitle || 'Tableau', tblColNames.slice(0, tblColCount));
      setTables((prev) => [...prev, created]);
      setTblTitle('');
      setShowTableBuilder(false);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur création tableau.');
    }
  };

  const handleAddImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const added: AgendaEventImage[] = [];
    for (const file of files) {
      if (file.size > MAX_EVENT_IMAGE_BYTES) {
        onError?.(`L'image "${file.name}" dépasse 15 Mo.`);
        continue;
      }
      added.push({
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file_name: file.name,
        mime_type: file.type || 'image/jpeg',
        size_bytes: file.size,
        blob: file,
      });
    }
    if (added.length > 0) setImages((prev) => [...prev, ...added]);
  };

  const handlePickVoiceFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVoiceBlob(file);
    setVoiceMimeType(file.type || 'audio/mp4');
    setVoiceDurationSec(null);
  };

  const handlePreviewMix = async () => {
    if (previewPlaying) {
      stopAllAlarmSounds();
      setPreviewPlaying(false);
      return;
    }
    await unlockAudio();
    setPreviewPlaying(true);
    startAlarmSoundLoop({
      soundId: soundId === 'default' ? null : soundId,
      defaultSoundId,
      customSounds,
      volume: ringtoneVolume,
      maxDurationSec: 30,
      voiceBlob,
      voiceMimeType,
      voiceVolume,
      voiceDurationSec,
      enableVibration: false,
      onAutoStop: () => setPreviewPlaying(false),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title,
        keywords: parseEventKeywords(keywordsText),
        date,
        time: type === 'note' ? time.trim() : time,
        description,
        type,
        sound_id: type === 'note' ? null : soundId === 'default' ? null : soundId,
        ringtone_volume: ringtoneVolume,
        voice_blob: voiceBlob,
        voice_mime_type: voiceBlob ? voiceMimeType : undefined,
        voice_duration_sec: voiceBlob ? voiceDurationSec : null,
        voice_volume: voiceVolume,
        images,
        tables,
      };

      if (editingId) {
        await updateEvent(editingId, payload);
        onStatus?.(`Événement « ${title.trim()} » mis à jour.`);
      } else {
        await createEvent(payload);
        onStatus?.(`Événement « ${title.trim()} » enregistré hors ligne.`);
      }

      stopAllAlarmSounds();
      setPreviewPlaying(false);
      setShowForm(false);
      resetForm();
      await loadEvents();
      await onEventsChanged?.();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Erreur sauvegarde événement.');
    }
  };

  const futureWarning =
    (type === 'alert' || type === 'alarm') &&
    date &&
    time &&
    !isEventDateTimeFuture(date, time);

  return (
    <section className="space-y-4">
      {/* En-tête & recherche */}
      <div className="agenda-card p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#3D1828] dark:text-pink-50">
              Événements ({events.length})
            </h2>
            <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
              Module indépendant : notes, alertes, alarmes, images, vocaux et tableaux intégrés.
            </p>
          </div>
          <button
            type="button"
            onClick={() => (showForm ? (setShowForm(false), resetForm()) : openNewForm())}
            className="agenda-pill-btn"
          >
            {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showForm ? 'Fermer' : 'Nouvel événement'}
          </button>
        </div>

        {/* Barre de recherche */}
        <div className="flex items-center gap-2 rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 dark:border-pink-900/50 dark:bg-[#1B0D15]">
          <Search className="h-4 w-4 shrink-0 text-[#BE185D] dark:text-pink-300" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher par titre, mot-clé, date (ex: 24/12/2026) ou contenu de tableau..."
            className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[#3D1828] placeholder:text-[#A38492] focus:outline-none dark:text-pink-50"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-pink-100 text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Filtres rapides */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {(
            [
              { id: 'all', label: 'Tous types' },
              { id: 'note', label: 'Notes' },
              { id: 'alert', label: 'Alertes' },
              { id: 'alarm', label: 'Alarmes' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterType(f.id)}
              className={`min-h-[34px] rounded-full px-3 py-1 font-bold transition ${
                filterType === f.id
                  ? 'bg-[#DB2777] text-white'
                  : 'bg-[#FFEAF2] text-[#6E2346] dark:bg-[#2C1623] dark:text-pink-200'
              }`}
            >
              {f.label}
            </button>
          ))}
          <span className="mx-1 text-pink-300">|</span>
          {(
            [
              { id: 'all', label: 'Toutes dates' },
              { id: 'past', label: 'Passés' },
              { id: 'today', label: "Aujourd'hui" },
              { id: 'future', label: 'Futurs' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTime(t.id)}
              className={`min-h-[34px] rounded-full px-3 py-1 font-bold transition ${
                filterTime === t.id
                  ? 'bg-[#831843] text-white'
                  : 'border border-pink-200/70 bg-white/80 text-[#6E2346] dark:border-pink-900/50 dark:bg-[#23121C] dark:text-pink-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Formulaire création / modification */}
      {showForm && (
        <form onSubmit={handleSubmit} className="agenda-card p-4 sm:p-5 space-y-4 ring-2 ring-pink-300/60 dark:ring-pink-700/50">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
              {editingId ? 'Modifier l’événement' : 'Créer un événement'}
            </h3>
            <TypeBadge type={type} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">Titre *</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex : Réunion projet, Anniversaire, Rendez-vous..."
                className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">
                Mots-clés (séparés par des virgules)
              </span>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="travail, important, famille..."
                className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">Type</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as AgendaEventType)}
                className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-bold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              >
                <option value="note">Simple note (passé / jour / futur)</option>
                <option value="alert">Alerte (futur uniquement)</option>
                <option value="alarm">Alarme (futur uniquement)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">Date *</span>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">
                Heure {type === 'note' ? '(optionnelle)' : '*'}
              </span>
              <input
                type="time"
                required={type !== 'note'}
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="min-h-[44px] w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            </label>
          </div>

          {futureWarning && (
            <p className="rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              Pour une {type === 'alarm' ? 'alarme' : 'alerte'}, choisis une date et une heure
              strictement futures. Pour un événement passé ou actuel, sélectionne « Simple note ».
            </p>
          )}

          <label className="block space-y-1 text-xs">
            <span className="font-bold text-[#6E2346] dark:text-pink-200">Description</span>
            <AutoResizeTextarea
              minRows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Détails, contexte, objectifs, liste libre..."
              className="w-full rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[#3D1828] focus:outline-none dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
            />
          </label>

          {/* Sonnerie (si Alerte ou Alarme) + Vocal (optionnel pour tous types) */}
          <div className="agenda-subcard p-3.5 space-y-3">
            <p className="text-xs font-extrabold text-[#831843] dark:text-pink-200 flex items-center gap-1.5">
              <Volume2 className="h-4 w-4" /> Audio {type === 'note' ? '(vocal optionnel)' : '(sonnerie + vocal optionnel)'}
            </p>

            {type !== 'note' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-bold text-[#6E2346] dark:text-pink-200">Sonnerie (1 seul son)</span>
                  <select
                    value={soundId}
                    onChange={(e) => setSoundId(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-pink-200/80 bg-white px-3 py-1.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                  >
                    <option value="default">Par défaut ({defaultResolved.label})</option>
                    <optgroup label="Sons intégrés">
                      {BUILTIN_SOUNDS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </optgroup>
                    {customSounds.length > 0 && (
                      <optgroup label="Mes sons personnalisés">
                        {customSounds.map((cs) => (
                          <option key={cs.id} value={cs.id}>
                            {cs.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-bold text-[#6E2346] dark:text-pink-200">
                    Volume sonnerie : {Math.round(ringtoneVolume * 100)} %
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={ringtoneVolume}
                    onChange={(e) => setRingtoneVolume(Number(e.target.value))}
                    className="w-full accent-pink-600 h-8"
                  />
                </label>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <VoiceRecorderButton
                  compact
                  label={voiceBlob ? 'Ré-enregistrer le vocal' : 'Enregistrer un vocal'}
                  onRecorded={(blob, durationSec, mimeType) => {
                    setVoiceBlob(blob);
                    setVoiceMimeType(mimeType);
                    setVoiceDurationSec(durationSec);
                  }}
                />
                <input
                  ref={voiceFileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handlePickVoiceFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => voiceFileInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200 bg-white px-3 py-1.5 text-[11px] font-bold text-[#6E2346] dark:border-pink-800 dark:bg-[#23121C] dark:text-pink-100"
                >
                  <Mic className="h-3.5 w-3.5" /> Importer audio
                </button>
                {voiceBlob && (
                  <button
                    type="button"
                    onClick={() => {
                      stopAllAlarmSounds();
                      setPreviewPlaying(false);
                      setVoiceBlob(null);
                      setVoiceMimeType(undefined);
                      setVoiceDurationSec(null);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Supprimer vocal
                  </button>
                )}
              </div>

              {voiceBlob && (
                <div className="space-y-2 rounded-2xl bg-white/80 p-2.5 dark:bg-[#1B0D15]">
                  <p className="text-[11px] font-semibold text-[#6E2346] dark:text-pink-200">
                    Vocal attaché ({formatBytesFr(voiceBlob.size)}
                    {voiceDurationSec ? ` • ${voiceDurationSec}s` : ''})
                    {type !== 'note' ? ' — sera joué en même temps que la sonnerie.' : ''}
                  </p>
                  <EventVoicePlayer blob={voiceBlob} mimeType={voiceMimeType} />
                  {type !== 'note' && (
                    <label className="block text-[11px] font-bold text-[#6E2346] dark:text-pink-200">
                      Volume vocal : {Math.round(voiceVolume * 100)} %
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={voiceVolume}
                        onChange={(e) => setVoiceVolume(Number(e.target.value))}
                        className="mt-1 w-full accent-pink-600 h-6"
                      />
                    </label>
                  )}
                </div>
              )}

              {type !== 'note' && (
                <button
                  type="button"
                  onClick={handlePreviewMix}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#FFE4F0] px-3.5 py-1.5 text-[11px] font-bold text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
                >
                  {previewPlaying ? (
                    <>
                      <Square className="h-3 w-3" /> Arrêter l&apos;aperçu
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" /> Tester sonnerie{voiceBlob ? ' + vocal' : ''}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Images */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#6E2346] dark:text-pink-200 flex items-center gap-1.5">
                <ImageIcon className="h-4 w-4" /> Images ({images.length})
              </span>
              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleAddImages}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => imgInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-pink-200 bg-[#FFF8FB] px-3.5 py-1.5 text-[11px] font-bold text-[#831843] dark:border-pink-800 dark:bg-[#23121C] dark:text-pink-200"
              >
                <Plus className="h-3.5 w-3.5" /> Ajouter image(s)
              </button>
            </div>
            {images.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {images.map((img) => (
                  <EventBlobImage
                    key={img.id}
                    img={img}
                    onRemove={() => setImages((prev) => prev.filter((x) => x.id !== img.id))}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Tableaux intégrés dans l'application */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#6E2346] dark:text-pink-200 flex items-center gap-1.5">
                <Table2 className="h-4 w-4" /> Tableaux intégrés ({tables.length})
              </span>
              <button
                type="button"
                onClick={() => setShowTableBuilder((v) => !v)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#EFE7FF] px-3.5 py-1.5 text-[11px] font-bold text-[#6D28D9] dark:bg-violet-950/60 dark:text-violet-200"
              >
                <Plus className="h-3.5 w-3.5" /> Créer un tableau
              </button>
            </div>

            {showTableBuilder && (
              <div className="agenda-subcard p-3.5 space-y-2.5 text-xs">
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={tblTitle}
                    onChange={(e) => setTblTitle(e.target.value)}
                    placeholder="Titre du tableau (ex: Budget, Invités...)"
                    className="min-h-[38px] rounded-xl border border-pink-200/80 bg-white px-3 py-1.5 font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                  />
                  <label className="flex items-center gap-2 font-bold text-[#6E2346] dark:text-pink-200">
                    Nb colonnes :
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={tblColCount}
                      onChange={(e) => handleColCountChange(Number(e.target.value) || 1)}
                      className="min-h-[38px] w-16 rounded-xl border border-pink-200/80 bg-white px-2 text-center font-extrabold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                    />
                  </label>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {tblColNames.slice(0, tblColCount).map((colName, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={colName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTblColNames((prev) => prev.map((c, i) => (i === idx ? val : c)));
                      }}
                      placeholder={`Colonne ${idx + 1}`}
                      className="min-h-[36px] rounded-xl border border-pink-200/80 bg-white px-3 py-1 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                    />
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTableBuilder(false)}
                    className="agenda-soft-pill min-h-[36px]"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleAddTable}
                    className="agenda-pill-btn min-h-[36px]"
                  >
                    Insérer le tableau
                  </button>
                </div>
              </div>
            )}

            {tables.map((tbl, idx) => (
              <EventTableEditor
                key={tbl.id}
                table={tbl}
                onChange={(next) =>
                  setTables((prev) => prev.map((t, i) => (i === idx ? next : t)))
                }
                onDeleteTable={() => setTables((prev) => prev.filter((_, i) => i !== idx))}
              />
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="agenda-soft-pill"
            >
              Annuler
            </button>
            <button type="submit" disabled={Boolean(futureWarning)} className="agenda-pill-btn">
              {editingId ? 'Enregistrer les modifications' : 'Créer l’événement'}
            </button>
          </div>
        </form>
      )}

      {/* Liste des événements */}
      {loading ? (
        <div className="agenda-card p-6 text-center text-xs font-semibold text-[#8B6B79]">
          Chargement des événements...
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="agenda-card p-6 text-center space-y-2">
          <p className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
            {events.length === 0 ? 'Aucun événement enregistré' : 'Aucun résultat pour cette recherche'}
          </p>
          <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
            {events.length === 0
              ? 'Crée une simple note, une alerte, une alarme ou un événement avec tableau intégré.'
              : 'Essaie un autre titre, mot-clé, date ou contenu de tableau.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredEvents.map((evt) => {
            const rel = evt.date === todayIso ? 'today' : evt.date < todayIso ? 'past' : 'future';
            const soundLabel =
              evt.type !== 'note'
                ? resolveReminderSound(evt.sound_id, defaultSoundId, customSounds).label
                : null;
            return (
              <article key={evt.id} className="agenda-card p-4 sm:p-5 space-y-3 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TypeBadge type={evt.type} />
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          rel === 'today'
                            ? 'bg-pink-600 text-white'
                            : rel === 'future'
                              ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {rel === 'today' ? "Aujourd'hui" : rel === 'future' ? 'Futur' : 'Passé'}
                      </span>
                      {evt.is_completed === 1 && evt.type !== 'note' && (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200">
                          Déclenchée
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-extrabold text-[#3D1828] dark:text-pink-50 break-words">
                      {evt.title}
                    </h3>
                    <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#8B6B79] dark:text-pink-200/75">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" /> {formatDateFr(evt.date)}
                        {evt.time ? ` à ${evt.time}` : ''}
                      </span>
                      {soundLabel && <span>• 🔊 {soundLabel}</span>}
                      {evt.voice_blob && <span>• 🎙️ Vocal</span>}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditForm(evt)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[#FFE4F0] px-3 py-1.5 text-[11px] font-bold text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Modifier
                    </button>
                    {confirmArchiveId === evt.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await archiveEvent(evt.id);
                            setConfirmArchiveId(null);
                            await loadEvents();
                            await onEventsChanged?.();
                            onStatus?.(`Événement « ${evt.title} » archivé (restaurable dans Archives).`);
                          }}
                          className="min-h-[38px] rounded-full bg-rose-600 px-3 py-1 text-[11px] font-bold text-white"
                        >
                          Confirmer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmArchiveId(null)}
                          className="min-h-[38px] rounded-full border border-pink-200 px-2.5 py-1 text-[11px] font-bold"
                        >
                          Non
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmArchiveId(evt.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-pink-200/80 text-[#9D7888] hover:bg-rose-50 hover:text-rose-600 dark:border-pink-900 dark:hover:bg-rose-950/50"
                        title="Archiver cet événement"
                      >
                        <Archive className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {evt.keywords && evt.keywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {evt.keywords.map((kw, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 rounded-full bg-[#FFF0F6] px-2.5 py-0.5 text-[10px] font-bold text-[#9D174D] dark:bg-pink-950/50 dark:text-pink-200"
                      >
                        <Tag className="h-2.5 w-2.5" /> {kw}
                      </span>
                    ))}
                  </div>
                )}

                {evt.description && (
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[#4A192C] dark:text-pink-100">
                    {evt.description}
                  </p>
                )}

                {evt.voice_blob && (
                  <div className="agenda-subcard p-2.5">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
                      Vocal {evt.voice_duration_sec ? `(${evt.voice_duration_sec}s)` : ''}
                    </p>
                    <EventVoicePlayer blob={evt.voice_blob} mimeType={evt.voice_mime_type} />
                  </div>
                )}

                {evt.images && evt.images.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {evt.images.map((img) => (
                      <EventBlobImage key={img.id} img={img} />
                    ))}
                  </div>
                )}

                {evt.tables && evt.tables.length > 0 && (
                  <div className="space-y-2.5">
                    {evt.tables.map((tbl, tIdx) => (
                      <EventTableEditor
                        key={tbl.id}
                        table={tbl}
                        onChange={async (nextTbl) => {
                          const nextTables = evt.tables.map((t, i) => (i === tIdx ? nextTbl : t));
                          await updateEvent(evt.id, { tables: nextTables }, { skipFutureCheck: true });
                          await loadEvents();
                        }}
                        onDeleteTable={async () => {
                          const nextTables = evt.tables.filter((_, i) => i !== tIdx);
                          await updateEvent(evt.id, { tables: nextTables }, { skipFutureCheck: true });
                          await loadEvents();
                          onStatus?.(`Tableau « ${tbl.title} » supprimé.`);
                        }}
                      />
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
