import { useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CalendarPlus,
  Check,
  FileDown,
  Music,
  Play,
  Square,
  Timer,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AgendaCustomSound,
  AgendaReminder,
  AgendaSettings,
  SoundRepeatMaxSec,
} from '../types/agenda';
import {
  BUILTIN_SOUNDS,
  formatBytesFr,
  previewSound,
  REPEAT_DURATION_OPTIONS,
  resolveReminderSound,
  stopActiveAudioPreview,
  type AudioPermissionStatus,
} from '../services/soundService';

export interface ActiveAlarmItem {
  reminder: AgendaReminder;
  soundLabel: string;
}

interface RemindersSectionProps {
  settings: AgendaSettings | null;
  reminders: AgendaReminder[];
  missedReminders: AgendaReminder[];
  nextReminder: AgendaReminder | null;
  activeAlarms: ActiveAlarmItem[];
  alarmSoundPlaying: boolean;
  customSounds: AgendaCustomSound[];
  notifPermission: NotificationPermission | 'unsupported';
  audioStatus: AudioPermissionStatus;
  onUnlockAudio: () => Promise<void>;
  onRequestNotifications: () => Promise<void>;
  onStopAlarms: () => Promise<void>;
  onTestReminder10s: () => Promise<void>;
  onCreateSundayReminder: () => Promise<void>;
  onExportIcs: () => void;
  onTogglePdfBox?: () => void;
  showPdfBox?: boolean;
  onToggleReminderComplete: (uid: string, completed: boolean) => Promise<void>;
  onArchiveReminder: (uid: string) => Promise<void>;
  onAcknowledgeMissed: (rem: AgendaReminder) => Promise<void>;
  // Modal / Form nouveau rappel
  showReminderModal: boolean;
  setShowReminderModal: (open: boolean | ((prev: boolean) => boolean)) => void;
  remTitle: string;
  setRemTitle: (v: string) => void;
  remDateTime: string;
  setRemDateTime: (v: string) => void;
  remMinutesBefore: number;
  setRemMinutesBefore: (v: number) => void;
  remRecurrence: 'none' | 'daily' | 'weekly_sunday';
  setRemRecurrence: (v: 'none' | 'daily' | 'weekly_sunday') => void;
  remRecurrenceTime: string;
  setRemRecurrenceTime: (v: string) => void;
  remSoundId: string;
  setRemSoundId: (v: string) => void;
  onSubmitReminder: (e: React.FormEvent) => Promise<void>;
  onOpenNewReminderForm: () => void;
  // Gestionnaire de sons
  onUpdateSoundSettings: (
    patch: Partial<
      Pick<AgendaSettings, 'default_sound_id' | 'sound_volume' | 'sound_repeat_max_sec'>
    >,
  ) => Promise<void>;
  onUploadCustomSound: (file: File) => Promise<void>;
  onArchiveCustomSound: (soundId: string) => Promise<void>;
}

export function RemindersSection({
  settings,
  reminders,
  missedReminders,
  nextReminder,
  activeAlarms,
  alarmSoundPlaying,
  customSounds,
  notifPermission,
  audioStatus,
  onUnlockAudio,
  onRequestNotifications,
  onStopAlarms,
  onTestReminder10s,
  onCreateSundayReminder,
  onExportIcs,
  onTogglePdfBox,
  showPdfBox,
  onToggleReminderComplete,
  onArchiveReminder,
  onAcknowledgeMissed,
  showReminderModal,
  setShowReminderModal,
  remTitle,
  setRemTitle,
  remDateTime,
  setRemDateTime,
  remMinutesBefore,
  setRemMinutesBefore,
  remRecurrence,
  setRemRecurrence,
  remRecurrenceTime,
  setRemRecurrenceTime,
  remSoundId,
  setRemSoundId,
  onSubmitReminder,
  onOpenNewReminderForm,
  onUpdateSoundSettings,
  onUploadCustomSound,
  onArchiveCustomSound,
}: RemindersSectionProps) {
  const [showSoundManager, setShowSoundManager] = useState(false);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [confirmRemoveSoundId, setConfirmRemoveSoundId] = useState<string | null>(null);
  const [uploadingSound, setUploadingSound] = useState(false);
  const soundFileInputRef = useRef<HTMLInputElement | null>(null);

  const defaultSoundId = settings?.default_sound_id || 'bell';
  const volume = settings?.sound_volume ?? 0.8;
  const repeatMaxSec = (settings?.sound_repeat_max_sec ?? 0) as SoundRepeatMaxSec;
  const defaultResolved = resolveReminderSound(null, defaultSoundId, customSounds);

  const handleTogglePreview = async (soundId: string) => {
    if (previewingId === soundId) {
      stopActiveAudioPreview();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(soundId);
    await onUnlockAudio();
    await previewSound(soundId, defaultSoundId, customSounds, volume);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSound(true);
    try {
      await onUploadCustomSound(file);
    } finally {
      setUploadingSound(false);
    }
  };

  const notifLabel =
    notifPermission === 'granted'
      ? 'Notifs : accordées'
      : notifPermission === 'denied'
        ? 'Notifs : bloquées'
        : notifPermission === 'unsupported'
          ? 'Notifs : non supportées'
          : 'Notifs : à autoriser';

  const audioLabel =
    audioStatus === 'active'
      ? 'Son : actif'
      : audioStatus === 'blocked'
        ? 'Son : bloqué (cliquer)'
        : 'Son : non supporté';

  const activeRemCount = reminders.filter((r) => !r.is_completed).length;

  return (
    <div className="space-y-4">
      {/* BANNIÈRE ALARME ACTIVE AVEC BOUTON ARRÊTER */}
      {activeAlarms.length > 0 && (
        <div
          role="alert"
          className="rounded-[24px] bg-gradient-to-r from-[#E11D74] via-[#DB2777] to-[#BE185D] p-5 text-white shadow-[0_18px_40px_-10px_rgba(219,39,119,0.55)] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/20">
                <BellRing className="h-5 w-5" />
              </div>
              <div>
                <p className="text-base font-extrabold tracking-tight">
                  Rappel à l&apos;heure ! ({activeAlarms.length})
                </p>
                <p className="text-xs text-pink-100">
                  {alarmSoundPlaying
                    ? 'Sonnerie en boucle active jusqu’à arrêt.'
                    : 'Rappel en attente de confirmation.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onStopAlarms}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-extrabold text-[#BE185D] shadow-md transition hover:bg-pink-50 active:scale-[0.98]"
            >
              <Square className="h-3.5 w-3.5 fill-[#BE185D]" />
              Arrêter
            </button>
          </div>
          <div className="space-y-1.5">
            {activeAlarms.map(({ reminder, soundLabel }) => (
              <div
                key={reminder.uid}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-black/15 px-3.5 py-2 text-xs"
              >
                <span className="font-bold">🔔 {reminder.title}</span>
                <span className="text-[11px] text-pink-100">
                  {reminder.remind_at?.replace('T', ' ')} • Son : {soundLabel}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RANGÉE DE BOUTONS D'ACTION RONDS (STYLE MOBILE COMPACT) */}
      <div className="agenda-card px-4 py-4">
        <div className="grid grid-cols-4 gap-2 text-center">
          <button
            type="button"
            onClick={onOpenNewReminderForm}
            className="group flex flex-col items-center gap-1.5 rounded-2xl py-1 transition focus:outline-none"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#FF6B9E] to-[#DB2777] text-white shadow-[0_8px_18px_-6px_rgba(219,39,119,0.55)] transition group-hover:scale-105">
              <Bell className="h-5 w-5" />
            </span>
            <span className="text-[11px] font-bold text-[#4A192C] dark:text-pink-100">
              Nouveau rappel
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowSoundManager((v) => !v)}
            className="group flex flex-col items-center gap-1.5 rounded-2xl py-1 transition focus:outline-none"
          >
            <span
              className={`flex h-12 w-12 items-center justify-center rounded-full shadow-sm transition group-hover:scale-105 ${
                showSoundManager
                  ? 'bg-gradient-to-br from-[#FF6B9E] to-[#DB2777] text-white shadow-[0_8px_18px_-6px_rgba(219,39,119,0.55)]'
                  : 'bg-[#FFE5F0] text-[#BE185D] dark:bg-pink-950/70 dark:text-pink-300'
              }`}
            >
              <Music className="h-5 w-5" />
            </span>
            <span className="text-[11px] font-bold text-[#4A192C] dark:text-pink-100 truncate max-w-full">
              Sons ({defaultResolved.label})
            </span>
          </button>

          <button
            type="button"
            onClick={onExportIcs}
            className="group flex flex-col items-center gap-1.5 rounded-2xl py-1 transition focus:outline-none"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EFE7FF] text-[#6D28D9] shadow-sm transition group-hover:scale-105 dark:bg-violet-950/60 dark:text-violet-300">
              <CalendarPlus className="h-5 w-5" />
            </span>
            <span className="text-[11px] font-bold text-[#4A192C] dark:text-pink-100">
              Export .ics
            </span>
          </button>

          {onTogglePdfBox ? (
            <button
              type="button"
              onClick={onTogglePdfBox}
              className="group flex flex-col items-center gap-1.5 rounded-2xl py-1 transition focus:outline-none"
            >
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-full shadow-sm transition group-hover:scale-105 ${
                  showPdfBox
                    ? 'bg-gradient-to-br from-[#FF6B9E] to-[#DB2777] text-white'
                    : 'bg-[#FFF0DB] text-[#B45309] dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                <FileDown className="h-5 w-5" />
              </span>
              <span className="text-[11px] font-bold text-[#4A192C] dark:text-pink-100">PDF</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onCreateSundayReminder}
              className="group flex flex-col items-center gap-1.5 rounded-2xl py-1 transition focus:outline-none"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FFE5F0] text-[#BE185D] shadow-sm">
                <BellRing className="h-5 w-5" />
              </span>
              <span className="text-[11px] font-bold text-[#4A192C] dark:text-pink-100">
                Dimanche 19h
              </span>
            </button>
          )}
        </div>
      </div>

      {/* BLOC RAPPELS & GESTIONNAIRE DE SONS */}
      <div className="agenda-card p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-50">
              Rappels &amp; Alertes ({activeRemCount})
            </h2>
            {nextReminder ? (
              <p className="text-xs font-semibold text-[#8B6B79] dark:text-pink-200/75">
                Prochain : <strong className="text-[#BE185D] dark:text-pink-300">{nextReminder.title}</strong> ({nextReminder.remind_at?.replace('T', ' ')})
              </p>
            ) : (
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                Aucun rappel à venir pour le moment.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCreateSundayReminder}
              className="agenda-soft-pill"
            >
              + Dimanche 19h
            </button>
            <button
              type="button"
              onClick={onTestReminder10s}
              className="agenda-pill-btn"
            >
              <Timer className="h-4 w-4" />
              Tester un rappel dans 10 secondes
            </button>
          </div>
        </div>

        {/* État des permissions */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onRequestNotifications}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 py-2 font-bold transition ${
              notifPermission === 'granted'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/50'
                : notifPermission === 'denied'
                  ? 'bg-rose-50 text-rose-800 border border-rose-200/80 dark:bg-rose-950/60 dark:text-rose-200'
                  : 'bg-[#FFEAF2] text-[#831843] border border-pink-200 dark:bg-pink-950/60 dark:text-pink-200'
            }`}
          >
            <BellRing className="h-3.5 w-3.5" />
            {notifLabel}
          </button>

          <button
            type="button"
            onClick={onUnlockAudio}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 py-2 font-bold transition ${
              audioStatus === 'active'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/50'
                : 'bg-amber-50 text-amber-900 border border-amber-200/90 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800/50'
            }`}
          >
            {audioStatus === 'active' ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            {audioLabel}
          </button>
        </div>

        <p className="rounded-2xl bg-[#FFF4F8] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#7A5164] dark:bg-[#2C1623] dark:text-pink-200/80">
          Information honnête : les notifications et le son choisi ne jouent que si l&apos;application
          est ouverte ; fermée, c&apos;est le son du calendrier du téléphone (réglable dans Google
          Calendar) via <strong>Exporter mes rappels en .ics</strong>.
        </p>

        {/* GESTIONNAIRE DE SONS */}
        {showSoundManager && (
          <div className="agenda-subcard p-4 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
                Gestionnaire de sons (hors ligne)
              </p>
              <div>
                <input
                  ref={soundFileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingSound}
                  onClick={() => soundFileInputRef.current?.click()}
                  className="agenda-pill-btn"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingSound ? 'Analyse...' : 'Choisir un son depuis mon appareil'}
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="rounded-2xl bg-white/90 p-3 flex flex-col gap-1.5 dark:bg-[#23121C]">
                <span className="font-bold text-[#4A192C] dark:text-pink-100">
                  Volume : {Math.round(volume * 100)} %
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) =>
                    onUpdateSoundSettings({ sound_volume: Number(e.target.value) })
                  }
                  className="accent-pink-600 h-6"
                />
              </label>

              <label className="rounded-2xl bg-white/90 p-3 flex flex-col gap-1.5 dark:bg-[#23121C]">
                <span className="font-bold text-[#4A192C] dark:text-pink-100">
                  Durée maximale de répétition
                </span>
                <select
                  value={repeatMaxSec}
                  onChange={(e) =>
                    onUpdateSoundSettings({
                      sound_repeat_max_sec: Number(e.target.value) as SoundRepeatMaxSec,
                    })
                  }
                  className="min-h-[40px] rounded-xl border border-pink-200/80 bg-[#FFF8FB] px-3 py-1.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-100"
                >
                  {REPEAT_DURATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Sons intégrés (Web Audio) */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
                Sons intégrés (Web Audio, sans fichier externe)
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {BUILTIN_SOUNDS.map((s) => {
                  const isDefault = defaultSoundId === s.id;
                  const isPreviewing = previewingId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center justify-between gap-2 rounded-2xl p-3 transition ${
                        isDefault
                          ? 'bg-[#FFE7F1] ring-2 ring-[#EC4899]/50 dark:bg-pink-950/50 dark:ring-pink-500/40'
                          : 'bg-white/90 dark:bg-[#23121C]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] dark:bg-pink-900/50 dark:text-pink-300">
                          <Music className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-extrabold text-[#3D1828] dark:text-pink-50 truncate">
                            {s.name}
                          </p>
                          <p className="text-[11px] text-[#8B6B79] dark:text-pink-200/70 truncate">
                            {s.description}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTogglePreview(s.id)}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-full border border-pink-200 bg-white px-3 py-1 text-[11px] font-bold text-[#831843] dark:border-pink-800 dark:bg-[#1B0D15] dark:text-pink-200"
                        >
                          {isPreviewing ? (
                            <>
                              <Square className="h-3 w-3" /> Stop
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3" /> Écouter
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isDefault}
                          onClick={() => onUpdateSoundSettings({ default_sound_id: s.id })}
                          className={`min-h-[40px] rounded-full px-3 py-1 text-[11px] font-bold transition ${
                            isDefault
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#FFE4F0] text-[#831843] hover:bg-pink-200 dark:bg-pink-900/50 dark:text-pink-100'
                          }`}
                        >
                          {isDefault ? (
                            <span className="inline-flex items-center gap-0.5">
                              <Check className="h-3 w-3" /> Par défaut
                            </span>
                          ) : (
                            'Définir par défaut'
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sons personnalisés stockés dans IndexedDB */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
                Mes sons personnalisés (max 5 Mo, conservés dans IndexedDB)
              </p>
              {customSounds.length === 0 ? (
                <p className="text-xs text-[#8B6B79] dark:text-pink-200/70">
                  Aucun son personnalisé enregistré pour l&apos;instant.
                </p>
              ) : (
                <div className="space-y-2">
                  {customSounds.map((cs) => {
                    const isDefault = defaultSoundId === cs.id;
                    const isPreviewing = previewingId === cs.id;
                    return (
                      <div
                        key={cs.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/95 p-3 shadow-sm dark:bg-[#23121C]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] dark:bg-pink-900/50 dark:text-pink-300">
                            <Volume2 className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-extrabold text-[#3D1828] dark:text-pink-50 truncate">
                              {cs.name}
                            </p>
                            <p className="text-[11px] text-[#8B6B79] dark:text-pink-200/70">
                              {formatBytesFr(cs.size_bytes)}
                              {cs.duration_sec ? ` • ${cs.duration_sec}s` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleTogglePreview(cs.id)}
                            className="inline-flex min-h-[40px] items-center gap-1 rounded-full border border-pink-200 bg-white px-3 py-1 text-[11px] font-bold text-[#831843] dark:border-pink-800 dark:bg-[#1B0D15] dark:text-pink-200"
                          >
                            {isPreviewing ? (
                              <>
                                <Square className="h-3 w-3" /> Stop
                              </>
                            ) : (
                              <>
                                <Play className="h-3 w-3" /> Écouter
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isDefault}
                            onClick={() => onUpdateSoundSettings({ default_sound_id: cs.id })}
                            className={`min-h-[40px] rounded-full px-3 py-1 text-[11px] font-bold ${
                              isDefault
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#FFE4F0] text-[#831843] hover:bg-pink-200 dark:bg-pink-900/50 dark:text-pink-100'
                            }`}
                          >
                            {isDefault ? 'Par défaut' : 'Définir par défaut'}
                          </button>
                          {confirmRemoveSoundId === cs.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onArchiveCustomSound(cs.id);
                                  setConfirmRemoveSoundId(null);
                                }}
                                className="min-h-[40px] rounded-full bg-rose-600 px-3 py-1 text-[11px] font-bold text-white"
                              >
                                Confirmer retirer
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveSoundId(null)}
                                className="min-h-[40px] rounded-full border border-pink-200 px-3 py-1 text-[11px] font-semibold"
                              >
                                Annuler
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveSoundId(cs.id)}
                              className="min-h-[40px] rounded-full border border-rose-200 px-3 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-800/60 dark:text-rose-300"
                            >
                              Retirer
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* RAPPELS MANQUÉS (> 5 MINUTES DE RETARD UNIQUEMENT) */}
        {missedReminders.length > 0 && (
          <div className="rounded-[20px] bg-rose-50/95 p-3.5 text-xs text-rose-950 space-y-2 border border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-100 dark:border-rose-900/50">
            <p className="font-extrabold">
              Rappels manqués rattrapés (&gt; 5 min de retard) ({missedReminders.length}) :
            </p>
            {missedReminders.map((r) => (
              <div key={r.uid} className="flex items-center justify-between gap-2 rounded-2xl bg-white/80 px-3 py-2 dark:bg-black/25">
                <span>
                  🔔 <strong>{r.title}</strong>{' '}
                  <span className="text-[#8B6B79] dark:text-rose-200/80">
                    ({r.remind_at?.replace('T', ' ')})
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onAcknowledgeMissed(r)}
                  className="min-h-[36px] rounded-full bg-rose-600 px-3.5 py-1 text-[11px] font-bold text-white"
                >
                  Vu
                </button>
              </div>
            ))}
          </div>
        )}

        {/* LISTE DES RAPPELS EN CARTES ARRONDIES */}
        {reminders.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {reminders.map((r) => {
              const resolved = r.sound_id
                ? resolveReminderSound(r.sound_id, defaultSoundId, customSounds)
                : null;
              return (
                <div
                  key={r.uid}
                  className={`agenda-subcard flex items-center justify-between gap-2.5 px-3.5 py-2.5 transition ${
                    r.is_completed ? 'opacity-65' : ''
                  }`}
                >
                  <label className="flex flex-1 min-w-0 items-center gap-3 cursor-pointer min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={Boolean(r.is_completed)}
                      onChange={(e) => onToggleReminderComplete(r.uid, e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded-full accent-pink-600"
                    />
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] dark:bg-pink-900/50 dark:text-pink-300">
                      <Bell className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-extrabold whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                          r.is_completed
                            ? 'line-through text-slate-400'
                            : 'text-[#3D1828] dark:text-pink-50'
                        }`}
                      >
                        {r.title}
                      </p>
                      <p className="text-[11px] font-medium text-[#8B6B79] dark:text-pink-200/70 break-words">
                        {r.recurrence === 'weekly_sunday'
                          ? `Dimanche ${r.recurrence_time}`
                          : r.recurrence === 'daily'
                            ? `Quotidien ${r.recurrence_time}`
                            : r.remind_at?.replace('T', ' ')}
                        {resolved ? ` • 🔊 ${resolved.label}` : ''}
                      </p>
                    </div>
                  </label>
                  <button
                    type="button"
                    onClick={() => onArchiveReminder(r.uid)}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#9D7888] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                    title="Archiver ce rappel"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* FORMULAIRE NOUVEAU RAPPEL AVEC CHOIX DU SON */}
      {showReminderModal && (
        <form
          onSubmit={onSubmitReminder}
          className="agenda-card p-5 space-y-4 ring-2 ring-pink-300/60 dark:ring-pink-700/50"
        >
          <p className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
            Nouveau rappel
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <input
              type="text"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Titre..."
              required
              className="min-h-[44px] rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] focus:border-pink-500 focus:bg-white focus:outline-none dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
            />
            <select
              value={remRecurrence}
              onChange={(e) =>
                setRemRecurrence(e.target.value as 'none' | 'daily' | 'weekly_sunday')
              }
              className="min-h-[44px] rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
            >
              <option value="none">Ponctuel</option>
              <option value="daily">Quotidien</option>
              <option value="weekly_sunday">Chaque dimanche</option>
            </select>
            {remRecurrence === 'none' ? (
              <>
                <input
                  type="datetime-local"
                  value={remDateTime}
                  onChange={(e) => setRemDateTime(e.target.value)}
                  required
                  className="min-h-[44px] rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                />
                <div className="flex items-center gap-2 rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3 py-1 dark:border-pink-900 dark:bg-[#1B0D15]">
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={remMinutesBefore}
                    onChange={(e) => setRemMinutesBefore(Math.max(0, Number(e.target.value) || 0))}
                    className="w-16 bg-transparent text-xs font-bold text-[#3D1828] focus:outline-none dark:text-pink-50"
                  />
                  <span className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/75">
                    min avant
                  </span>
                </div>
              </>
            ) : (
              <input
                type="time"
                value={remRecurrenceTime}
                onChange={(e) => setRemRecurrenceTime(e.target.value)}
                required
                className="min-h-[44px] rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              />
            )}

            <select
              value={remSoundId}
              onChange={(e) => setRemSoundId(e.target.value)}
              aria-label="Son du rappel"
              className="min-h-[44px] rounded-2xl border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-2 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
            >
              <option value="default">Son par défaut ({defaultResolved.label})</option>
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
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowReminderModal(false)}
              className="agenda-soft-pill"
            >
              Annuler
            </button>
            <button type="submit" className="agenda-pill-btn">
              Enregistrer
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
