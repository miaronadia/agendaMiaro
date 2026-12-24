import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BarChart3,
  Bell,
  Calendar as CalendarIcon,
  CalendarHeart,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileDown,
  History,
  LayoutGrid,
  Loader2,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  RemindersSection,
  type ActiveAlarmItem,
} from './components/RemindersSection';
import { AutoResizeTextarea } from './components/AutoResizeTextarea';
import { CustomFeaturesSection } from './components/CustomFeaturesSection';
import { DayStoriesSection } from './components/DayStoriesSection';
import { EventsSection } from './components/EventsSection';
import { MalagasyCalendarBadge } from './components/MalagasyCalendarBadge';
import { MoneySection } from './components/MoneySection';
import { PinLockOverlay } from './components/PinLockOverlay';
import { SearchAndPlanningBar } from './components/SearchAndPlanningBar';
import { SecurityModal } from './components/SecurityModal';
import { getPasswordStrengthHint } from './services/cryptoService';
import {
  listArchivedCustomFeatures,
  restoreCustomFeature,
} from './services/customFeatureStore';
import {
  listArchivedEvents,
  listDueEvents,
  markEventTriggered,
  restoreEvent,
} from './services/eventStore';
import {
  getMalagasyCycleDay,
  getYearMoonPhasesMap,
} from './services/malagasyCalendar';
import {
  addDaysIso,
  applyReviewGoalsToNextWeek,
  archiveAgendaPage,
  archiveCustomSound,
  confirmJsonBackupImport,
  createReminder,
  evaluateWeekLocally,
  exportAgendaBackup,
  getAgendaPage,
  getAgendaSettings,
  getAnnualCalendar,
  getMondayIso,
  HOURS_07_21,
  listArchivedItems,
  listCustomSounds,
  listPageVersions,
  listReminders,
  listWeeklyReviews,
  MONTH_NAMES_FR,
  previewJsonBackupImport,
  restoreAgendaPage,
  restoreCustomSound,
  restorePageVersion,
  saveAgendaPage,
  saveCustomSound,
  shouldRemindWeeklyExport,
  toLocalDateTimeStr,
  updateAgendaSettings,
  updateReminderStatus,
  WEEKDAY_NAMES_FR,
} from './services/agendaStore';
import { requestPersistentStorage } from './services/db';
import { generateRemindersIcs } from './services/icsExporter';
import {
  applyAppUpdateAndReload,
  checkForAppUpdate,
  getCurrentAppVersion,
  type UpdateCheckResult,
} from './services/updateService';
import {
  confirmFullZipBackupImport,
  exportFullZipBackup,
  isBackupBlobEncrypted,
  previewFullZipBackupImport,
  type AgendaZipImportPreview,
} from './services/zipBackupService';
import {
  formatBytesFr,
  getAudioPermissionStatus,
  resolveReminderSound,
  startAlarmSoundLoop,
  stopAllAlarmSounds,
  unlockAudio,
  type AudioPermissionStatus,
} from './services/soundService';
import type {
  AgendaCalendarMonth,
  AgendaCustomFeature,
  AgendaCustomSound,
  AgendaDayData,
  AgendaEvent,
  AgendaImportPreview,
  AgendaMonthEvalData,
  AgendaPageRecord,
  AgendaPageType,
  AgendaPageVersion,
  AgendaQuarterEvalData,
  AgendaReminder,
  AgendaSettings,
  AgendaWeekData,
  AgendaWeeklyReview,
  AnyAgendaPageData,
} from './types/agenda';

type AgendaSection = 'annual' | 'week' | 'day' | 'events' | 'money' | 'month_eval' | 'quarter_eval';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const WEEKDAY_SHORT = ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'];

function formatDateFr(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function getLocalTodayIso(): string {
  return toLocalDateTimeStr(new Date()).slice(0, 10);
}

function formatTodayLongFr(date = new Date()): string {
  return date.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function CircularProgressRing({
  percent,
  size = 64,
  stroke = 6,
  label,
  trackClass = 'stroke-white/25',
  progressClass = 'stroke-white',
  textClass = 'text-white',
  labelClass = 'text-pink-100',
}: {
  percent: number;
  size?: number;
  stroke?: number;
  label?: string;
  trackClass?: string;
  progressClass?: string;
  textClass?: string;
  labelClass?: string;
}) {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            className={trackClass}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={`${progressClass} transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none`}
          />
        </svg>
        <span className={`absolute text-xs font-extrabold tabular-nums ${textClass}`}>
          {clamped}%
        </span>
      </div>
      {label && <span className={`text-[10px] font-bold ${labelClass}`}>{label}</span>}
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('agenda_mobile_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignorer
    }
    return 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('agenda_mobile_theme', theme);
    } catch {
      // ignorer
    }
  }, [theme]);

  const initialTodayRef = useRef<string>(getLocalTodayIso());
  const [todayIso, setTodayIso] = useState<string>(initialTodayRef.current);
  const [todayLongFr, setTodayLongFr] = useState<string>(() => formatTodayLongFr());

  const [settings, setSettings] = useState<AgendaSettings | null>(null);
  const [year, setYear] = useState<number>(() => Number(initialTodayRef.current.slice(0, 4)));
  const [ownerDraft, setOwnerDraft] = useState<string>('');
  const [section, setSection] = useState<AgendaSection>('day');

  const [selectedDay, setSelectedDay] = useState<string>(initialTodayRef.current);
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>(() =>
    getMondayIso(initialTodayRef.current),
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(() =>
    Number(initialTodayRef.current.slice(5, 7)),
  );
  const [searchRefreshToken, setSearchRefreshToken] = useState<number>(0);

  const selectedDayRef = useRef<string>(selectedDay);
  const todayIsoRef = useRef<string>(todayIso);
  useEffect(() => {
    selectedDayRef.current = selectedDay;
  }, [selectedDay]);
  useEffect(() => {
    todayIsoRef.current = todayIso;
  }, [todayIso]);

  const [annualMonths, setAnnualMonths] = useState<AgendaCalendarMonth[]>([]);
  const [weekPage, setWeekPage] = useState<AgendaPageRecord<AgendaWeekData> | null>(null);
  const [dayPageA, setDayPageA] = useState<AgendaPageRecord<AgendaDayData> | null>(null);
  const [dayPageB, setDayPageB] = useState<AgendaPageRecord<AgendaDayData> | null>(null);
  const [monthEvalPage, setMonthEvalPage] = useState<AgendaPageRecord<AgendaMonthEvalData> | null>(null);
  const [quarterEvalPage, setQuarterEvalPage] = useState<AgendaPageRecord<AgendaQuarterEvalData> | null>(null);

  const [loading, setLoading] = useState(true);
  const [savingLabel, setSavingLabel] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Stockage persistant + rappel sauvegarde hebdo + installation PWA
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [weeklyBackupDue, setWeeklyBackupDue] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallHint, setShowInstallHint] = useState(false);

  // Horloge + Rappels + Sons
  const [clockText, setClockText] = useState<string>(() =>
    new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  );
  const [reminders, setReminders] = useState<AgendaReminder[]>([]);
  const [missedReminders, setMissedReminders] = useState<AgendaReminder[]>([]);
  const [nextReminder, setNextReminder] = useState<AgendaReminder | null>(null);
  const [activeAlarms, setActiveAlarms] = useState<ActiveAlarmItem[]>([]);
  const [activeEventAlarms, setActiveEventAlarms] = useState<AgendaEvent[]>([]);
  const [alarmSoundPlaying, setAlarmSoundPlaying] = useState(false);
  const [customSounds, setCustomSounds] = useState<AgendaCustomSound[]>([]);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const [audioStatus, setAudioStatus] = useState<AudioPermissionStatus>(() =>
    getAudioPermissionStatus(),
  );
  const triggeredOccurrencesRef = useRef<Set<string>>(new Set());
  const stoppedOccurrencesRef = useRef<Set<string>>(new Set());
  const missedNotifiedRef = useRef<Set<string>>(new Set());
  const activeNotificationsRef = useRef<Notification[]>([]);
  const activeAlarmStopRef = useRef<(() => void) | null>(null);
  const checkingRemindersRef = useRef<boolean>(false);
  const settingsRef = useRef<AgendaSettings | null>(null);
  const customSoundsRef = useRef<AgendaCustomSound[]>([]);

  const [showReminderModal, setShowReminderModal] = useState(false);
  const [remTitle, setRemTitle] = useState('');
  const [remDateTime, setRemDateTime] = useState(`${initialTodayRef.current}T09:00`);
  const [remMinutesBefore, setRemMinutesBefore] = useState<number>(0);
  const [remRecurrence, setRemRecurrence] = useState<'none' | 'daily' | 'weekly_sunday'>('none');
  const [remRecurrenceTime, setRemRecurrenceTime] = useState('19:00');
  const [remSoundId, setRemSoundId] = useState<string>('default');
  const [remPageId, setRemPageId] = useState<string | null>(null);
  const [remSlotKey, setRemSlotKey] = useState<string | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    customSoundsRef.current = customSounds;
  }, [customSounds]);

  // PDF navigateur
  const [showPdfBox, setShowPdfBox] = useState(false);
  const [pdfScope, setPdfScope] = useState<'year' | 'month' | 'week' | 'day'>('day');
  const [pdfBlank, setPdfBlank] = useState(false);
  const [pdfGenerating, setPdfGenerating] = useState(false);

  // Évaluation hebdomadaire locale + Graphique
  const [reviews, setReviews] = useState<AgendaWeeklyReview[]>([]);
  const [activeReview, setActiveReview] = useState<AgendaWeeklyReview | null>(null);
  const [confirmGoalsReview, setConfirmGoalsReview] = useState<AgendaWeeklyReview | null>(null);

  // Historique versions, Archives, Import JSON avec aperçu
  const [versionsModal, setVersionsModal] = useState<{
    pageId: string;
    versions: AgendaPageVersion[];
  } | null>(null);
  const [archivesModal, setArchivesModal] = useState<{
    pages: AgendaPageRecord[];
    reminders: AgendaReminder[];
    sounds: AgendaCustomSound[];
    features: AgendaCustomFeature[];
    events: AgendaEvent[];
  } | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<AgendaImportPreview | null>(null);
  const [zipImportPreview, setZipImportPreview] = useState<AgendaZipImportPreview | null>(null);
  const [zipBusyLabel, setZipBusyLabel] = useState<string | null>(null);
  const [dataRefreshToken, setDataRefreshToken] = useState<number>(0);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const currentAppVersion = useMemo(() => getCurrentAppVersion(), []);

  // Confidentialité : Verrouillage PIN & chiffrement ZIP
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const hiddenAtMsRef = useRef<number | null>(null);
  const [showZipExportModal, setShowZipExportModal] = useState(false);
  const [zipExportPassword, setZipExportPassword] = useState('');
  const [zipExportPasswordConfirm, setZipExportPasswordConfirm] = useState('');
  const [zipExportUnencrypted, setZipExportUnencrypted] = useState(false);
  const [zipExportError, setZipExportError] = useState<string | null>(null);
  const [pendingEncryptedZipFile, setPendingEncryptedZipFile] = useState<File | null>(null);
  const [zipDecryptPassword, setZipDecryptPassword] = useState('');
  const [zipDecryptError, setZipDecryptError] = useState<string | null>(null);

  const autoSaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const secondDay = useMemo(() => addDaysIso(selectedDay, 1), [selectedDay]);
  const monthKey = useMemo(
    () => `${year}-${String(selectedMonth).padStart(2, '0')}`,
    [year, selectedMonth],
  );
  const yearMoonPhases = useMemo(() => getYearMoonPhasesMap(year), [year]);

  const jumpToDate = useCallback((isoDate: string) => {
    const [yStr, mStr] = isoDate.split('-');
    const yNum = Number(yStr);
    const mNum = Number(mStr);
    if (Number.isFinite(yNum)) setYear(yNum);
    if (Number.isFinite(mNum)) setSelectedMonth(mNum);
    setSelectedDay(isoDate);
    setSelectedWeekStart(getMondayIso(isoDate));
    setSection('day');
  }, []);

  const handleGoToday = useCallback(() => {
    const nowToday = getLocalTodayIso();
    setTodayIso(nowToday);
    setTodayLongFr(formatTodayLongFr());
    jumpToDate(nowToday);
  }, [jumpToDate]);

  const syncLocalDayRollover = useCallback(() => {
    const now = new Date();
    const nowIso = toLocalDateTimeStr(now).slice(0, 10);
    if (nowIso !== todayIsoRef.current) {
      const prevToday = todayIsoRef.current;
      todayIsoRef.current = nowIso;
      setTodayIso(nowIso);
      setTodayLongFr(formatTodayLongFr(now));
      // Si l'utilisateur était sur la journée précédente d'aujourd'hui, on bascule automatiquement
      if (selectedDayRef.current === prevToday) {
        const [yStr, mStr] = nowIso.split('-');
        setYear(Number(yStr));
        setSelectedMonth(Number(mStr));
        setSelectedDay(nowIso);
        setSelectedWeekStart(getMondayIso(nowIso));
      }
    }
  }, []);

  // Données dérivées purement visuelles (style, anneaux SVG, pastilles calendrier)
  const reminderDates = useMemo(() => {
    const dates = new Set<string>();
    for (const r of reminders) {
      if (!r.is_archived && r.remind_at) {
        dates.add(r.remind_at.slice(0, 10));
      }
    }
    return dates;
  }, [reminders]);
  const dayTasksSummary = useMemo(() => {
    const tasks = dayPageA?.data.tasks || [];
    const filled = tasks.filter((t) => t.text.trim().length > 0 || t.done);
    const total = filled.length > 0 ? filled.length : tasks.length;
    const done = filled.filter((t) => t.done).length;
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    return { done, total, percent };
  }, [dayPageA]);

  const closeAllActiveNotifications = useCallback(async () => {
    for (const n of activeNotificationsRef.current) {
      try {
        n.close();
      } catch {
        // ignorer
      }
    }
    activeNotificationsRef.current = [];
    try {
      const reg = await navigator.serviceWorker?.ready;
      if (reg?.getNotifications) {
        const list = await reg.getNotifications();
        for (const n of list) {
          try {
            n.close();
          } catch {
            // ignorer
          }
        }
      }
    } catch {
      // ignorer
    }
  }, []);

  const showBrowserNotification = useCallback(async (title: string, body: string, tag: string) => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      const reg = await navigator.serviceWorker?.ready;
      if (reg?.showNotification) {
        // silent: true empêche le son système de se superposer au son choisi par l'application
        await reg.showNotification(title, {
          body,
          tag,
          icon: `${import.meta.env.BASE_URL}icons/icon-192.png`,
          requireInteraction: true,
          silent: true,
        } as NotificationOptions);
      } else {
        const notif = new Notification(title, {
          body,
          tag,
          requireInteraction: true,
          silent: true,
        });
        activeNotificationsRef.current.push(notif);
      }
    } catch {
      // ignorer
    }
  }, []);

  const refreshReminders = useCallback(async () => {
    if (checkingRemindersRef.current) return;
    checkingRemindersRef.current = true;
    try {
      const res = await listReminders(new Date());
      setReminders(res.reminders);
      setNextReminder(res.next_reminder);

      // Ne pas classer dans "manqués" un rappel déjà affiché dans la bannière active
      const activeUids = new Set(
        Array.from(triggeredOccurrencesRef.current).map((k) => k.split('|')[0]),
      );
      const trueMissed = res.missed.filter((r) => !activeUids.has(r.uid));
      setMissedReminders(trueMissed);

      // Rattrapage silencieux/notification unique des rappels manqués (> 5 min de retard)
      for (const rem of trueMissed) {
        const occKey = `${rem.uid}|${rem.remind_at || 'missed'}`;
        if (!missedNotifiedRef.current.has(occKey)) {
          missedNotifiedRef.current.add(occKey);
          await showBrowserNotification(
            'Rappel manqué — Agenda MIARO',
            `${rem.title} (${rem.remind_at?.replace('T', ' ') || ''})`,
            `missed-${rem.uid}-${rem.remind_at || 'now'}`,
          );
        }
      }

      // Déclenchement immédiat (à l'heure ou <= 5 min de retard)
      const curSettings = settingsRef.current;
      const curSounds = customSoundsRef.current;
      const newlyTriggered: ActiveAlarmItem[] = [];

      for (const rem of res.due_now) {
        const occKey = `${rem.uid}|${rem.remind_at || 'now'}`;
        if (
          triggeredOccurrencesRef.current.has(occKey) ||
          stoppedOccurrencesRef.current.has(occKey)
        ) {
          continue;
        }
        triggeredOccurrencesRef.current.add(occKey);

        const resolved = resolveReminderSound(
          rem.sound_id,
          curSettings?.default_sound_id,
          curSounds,
        );
        newlyTriggered.push({ reminder: rem, soundLabel: resolved.label });

        await showBrowserNotification(
          'Rappel Agenda MIARO',
          rem.title,
          `rem-${rem.uid}-${rem.remind_at || 'now'}`,
        );
      }

      if (newlyTriggered.length > 0) {
        setActiveAlarms((prev) => {
          const seen = new Set(prev.map((a) => a.reminder.uid));
          return [...prev, ...newlyTriggered.filter((a) => !seen.has(a.reminder.uid))];
        });

        // Démarrer ou relancer la boucle sonore avec le son du dernier rappel déclenché
        if (activeAlarmStopRef.current) activeAlarmStopRef.current();
        const latestRem = newlyTriggered[newlyTriggered.length - 1].reminder;
        const loop = startAlarmSoundLoop({
          soundId: latestRem.sound_id,
          defaultSoundId: curSettings?.default_sound_id,
          customSounds: curSounds,
          volume: curSettings?.sound_volume ?? 0.8,
          maxDurationSec: curSettings?.sound_repeat_max_sec ?? 0,
          onAutoStop: () => setAlarmSoundPlaying(false),
        });
        activeAlarmStopRef.current = loop.stop;
        setAlarmSoundPlaying(true);
        setAudioStatus(getAudioPermissionStatus());
      }

      // Vérifier également les alertes et alarmes du module indépendant « Événements »
      const evtRes = await listDueEvents(new Date());
      const newDueEvents: AgendaEvent[] = [];
      for (const evt of evtRes.due_now) {
        const occKey = `evt:${evt.id}|${evt.date}T${evt.time}`;
        if (
          triggeredOccurrencesRef.current.has(occKey) ||
          stoppedOccurrencesRef.current.has(occKey)
        ) {
          continue;
        }
        triggeredOccurrencesRef.current.add(occKey);
        newDueEvents.push(evt);
        await showBrowserNotification(
          evt.type === 'alarm' ? 'Alarme Événement — Agenda MIARO' : 'Alerte Événement — Agenda MIARO',
          evt.title,
          `evt-${evt.id}-${evt.date}-${evt.time}`,
        );
      }
      if (newDueEvents.length > 0) {
        setActiveEventAlarms((prev) => {
          const seen = new Set(prev.map((e) => e.id));
          return [...prev, ...newDueEvents.filter((e) => !seen.has(e.id))];
        });
        const latestEvt = newDueEvents[newDueEvents.length - 1];
        if (activeAlarmStopRef.current) activeAlarmStopRef.current();
        const loop = startAlarmSoundLoop({
          soundId: latestEvt.sound_id,
          defaultSoundId: curSettings?.default_sound_id,
          customSounds: curSounds,
          volume: latestEvt.ringtone_volume ?? curSettings?.sound_volume ?? 0.8,
          voiceBlob: latestEvt.voice_blob ?? null,
          voiceMimeType: latestEvt.voice_mime_type,
          voiceVolume: latestEvt.voice_volume ?? 1,
          voiceDurationSec: latestEvt.voice_duration_sec ?? null,
          maxDurationSec: curSettings?.sound_repeat_max_sec ?? 0,
          onAutoStop: () => setAlarmSoundPlaying(false),
        });
        activeAlarmStopRef.current = loop.stop;
        setAlarmSoundPlaying(true);
        setAudioStatus(getAudioPermissionStatus());
      }
    } catch {
      // ignorer
    } finally {
      checkingRemindersRef.current = false;
    }
  }, [showBrowserNotification]);

  // Titre d'onglet clignotant tant qu'un rappel sonne / attend Arrêter
  useEffect(() => {
    const baseTitle = 'Agenda MIARO — Hors ligne (PWA)';
    if (activeAlarms.length === 0) {
      document.title = baseTitle;
      return;
    }
    const alertTitle = `🔔 RAPPEL : ${activeAlarms[0].reminder.title}`;
    let toggle = true;
    document.title = alertTitle;
    const blinkId = setInterval(() => {
      toggle = !toggle;
      document.title = toggle ? alertTitle : '⏰ Agenda MIARO';
    }, 800);
    return () => {
      clearInterval(blinkId);
      document.title = baseTitle;
    };
  }, [activeAlarms]);

  // Initialisation PWA, stockage persistant, horloge & vérification chaque seconde (Date.now() + focus/visibilitychange)
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    (async () => {
      try {
        const [s, persistRes, backupDue, revs, sounds] = await Promise.all([
          getAgendaSettings(),
          requestPersistentStorage(),
          shouldRemindWeeklyExport(),
          listWeeklyReviews(),
          listCustomSounds(),
        ]);
        settingsRef.current = s;
        customSoundsRef.current = sounds;
        setSettings(s);
        if (s.pin_enabled && s.pin_hash && s.pin_salt) {
          setIsLocked(true);
        }
        setCustomSounds(sounds);
        setOwnerDraft(s.owner_name || '');
        // Aujourd'hui par défaut (date locale), sans avancer ni reculer
        const localToday = getLocalTodayIso();
        setTodayIso(localToday);
        setTodayLongFr(formatTodayLongFr());
        setYear(Number(localToday.slice(0, 4)));
        setSelectedMonth(Number(localToday.slice(5, 7)));
        setSelectedDay(localToday);
        setSelectedWeekStart(getMondayIso(localToday));
        setStoragePersisted(persistRes.persisted);
        setWeeklyBackupDue(backupDue);
        setReviews(revs);
        if (revs.length > 0) setActiveReview(revs[revs.length - 1]);
        await refreshReminders();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Erreur IndexedDB.');
      } finally {
        setLoading(false);
      }
    })();

    const tickId = setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      );
      setAudioStatus(getAudioPermissionStatus());
      syncLocalDayRollover();
      void refreshReminders();
    }, 1000);

    const onVisibilityOrFocus = () => {
      const curSettings = settingsRef.current;
      const pinOn = Boolean(
        curSettings?.pin_enabled && curSettings.pin_hash && curSettings.pin_salt,
      );
      if (document.visibilityState === 'hidden') {
        hiddenAtMsRef.current = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        if (pinOn && hiddenAtMsRef.current !== null) {
          const autoLockSec = curSettings?.pin_auto_lock_sec ?? 0;
          if (
            autoLockSec === 0 ||
            (autoLockSec > 0 && Date.now() - hiddenAtMsRef.current >= autoLockSec * 1000)
          ) {
            setIsLocked(true);
          }
          hiddenAtMsRef.current = null;
        }
        syncLocalDayRollover();
        void refreshReminders();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      clearInterval(tickId);
      stopAllAlarmSounds();
      activeAlarmStopRef.current = null;
    };
  }, [refreshReminders, syncLocalDayRollover]);

  const loadActiveSection = useCallback(async () => {
    try {
      if (section === 'annual') {
        const cal = await getAnnualCalendar(year);
        setAnnualMonths(cal.months);
      } else if (section === 'week') {
        setWeekPage(await getAgendaPage<AgendaWeekData>('week', selectedWeekStart));
      } else if (section === 'day') {
        const [pA, pB] = await Promise.all([
          getAgendaPage<AgendaDayData>('day', selectedDay),
          getAgendaPage<AgendaDayData>('day', secondDay),
        ]);
        setDayPageA(pA);
        setDayPageB(pB);
      } else if (section === 'month_eval') {
        setMonthEvalPage(await getAgendaPage<AgendaMonthEvalData>('month_eval', monthKey));
      } else if (section === 'quarter_eval') {
        setQuarterEvalPage(await getAgendaPage<AgendaQuarterEvalData>('quarter_eval', String(year)));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur chargement page.');
    }
  }, [section, year, selectedWeekStart, selectedDay, secondDay, monthKey]);

  useEffect(() => {
    if (!loading) loadActiveSection();
  }, [loading, loadActiveSection]);

  const scheduleAutoSave = <T extends AnyAgendaPageData>(
    pageType: AgendaPageType,
    pageKey: string,
    nextData: T,
    onSaved: (saved: AgendaPageRecord<T>) => void,
  ) => {
    const key = `${pageType}:${pageKey}`;
    if (autoSaveTimersRef.current[key]) clearTimeout(autoSaveTimersRef.current[key]);
    setSavingLabel('Modifications...');
    autoSaveTimersRef.current[key] = setTimeout(async () => {
      try {
        const saved = await saveAgendaPage<T>(pageType, pageKey, nextData, 'manual');
        onSaved(saved);
        setSavingLabel(`Sauvegardé (v${saved.version})`);
        setSearchRefreshToken((t) => t + 1);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Erreur sauvegarde.');
      }
    }, 500);
  };

  const handleSaveNow = async <T extends AnyAgendaPageData>(
    pageType: AgendaPageType,
    pageKey: string,
    data: T,
    onSaved: (saved: AgendaPageRecord<T>) => void,
  ) => {
    const key = `${pageType}:${pageKey}`;
    if (autoSaveTimersRef.current[key]) clearTimeout(autoSaveTimersRef.current[key]);
    const saved = await saveAgendaPage<T>(pageType, pageKey, data, 'manual');
    onSaved(saved);
    setSavingLabel(`Enregistré (v${saved.version})`);
    setSearchRefreshToken((t) => t + 1);
  };

  const handleCheckUpdate = async () => {
    setErrorMsg(null);
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdate(import.meta.env.BASE_URL);
      setUpdateResult(result);
      if (result.status === 'up_to_date') {
        setStatusMsg(result.message);
      } else if (result.status === 'offline' || result.status === 'error') {
        setErrorMsg(result.message);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallPwa = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPrompt(null);
        setStatusMsg('Application Agenda MIARO installée sur ton appareil.');
      }
    } else {
      setShowInstallHint((v) => !v);
    }
  };

  const handleOpenZipExportModal = () => {
    setZipExportError(null);
    setZipExportPassword('');
    setZipExportPasswordConfirm('');
    setZipExportUnencrypted(false);
    setShowZipExportModal(true);
  };

  const handleConfirmZipExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setZipExportError(null);
    setErrorMsg(null);
    if (!zipExportUnencrypted) {
      if (zipExportPassword.length < 4) {
        setZipExportError('Choisis un mot de passe d’au moins 4 caractères (8+ recommandé).');
        return;
      }
      if (zipExportPassword !== zipExportPasswordConfirm) {
        setZipExportError('Les deux mots de passe ne correspondent pas.');
        return;
      }
    }
    setShowZipExportModal(false);
    setZipBusyLabel('Préparation ZIP...');
    try {
      const stats = await exportFullZipBackup(
        (msg) => setZipBusyLabel(msg),
        zipExportUnencrypted ? undefined : { password: zipExportPassword },
      );
      downloadBlob(stats.blob, stats.filename);
      setWeeklyBackupDue(false);
      setStatusMsg(
        `Sauvegarde ZIP ${stats.encrypted ? 'chiffrée (AES-256-GCM)' : 'non chiffrée'} créée (${formatBytesFr(stats.zip_bytes)}) : ${stats.pages_count} page(s), ${stats.reminders_count} rappel(s), ${stats.stories_count} story(s), ${stats.features_count} fonctionnalité(s), ${stats.events_count} événement(s), ${stats.money_expenses_count} dépense(s), ${stats.money_income_count} entrée(s) d'argent, ${stats.media_files_count} média(s) (${formatBytesFr(stats.media_bytes)}).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur création sauvegarde ZIP.');
    } finally {
      setZipBusyLabel(null);
      setZipExportPassword('');
      setZipExportPasswordConfirm('');
    }
  };

  const handleExportZip = handleOpenZipExportModal;

  const handlePickZipImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setZipBusyLabel('Analyse du fichier...');
    try {
      const isEnc = await isBackupBlobEncrypted(file);
      if (isEnc) {
        setPendingEncryptedZipFile(file);
        setZipDecryptPassword('');
        setZipDecryptError(null);
        return;
      }
      const prev = await previewFullZipBackupImport(file);
      setZipImportPreview(prev);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lecture archive ZIP.');
    } finally {
      setZipBusyLabel(null);
    }
  };

  const handleDecryptAndPreviewZip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEncryptedZipFile) return;
    setZipDecryptError(null);
    setZipBusyLabel('Déchiffrement...');
    try {
      const prev = await previewFullZipBackupImport(pendingEncryptedZipFile, {
        password: zipDecryptPassword,
      });
      setPendingEncryptedZipFile(null);
      setZipDecryptPassword('');
      setZipImportPreview(prev);
    } catch (err) {
      setZipDecryptError(
        err instanceof Error ? err.message : 'Mot de passe incorrect ou archive corrompue.',
      );
    } finally {
      setZipBusyLabel(null);
    }
  };

  const handleConfirmZipImport = async () => {
    if (!zipImportPreview) return;
    setErrorMsg(null);
    setZipBusyLabel('Restauration en cours...');
    try {
      const res = await confirmFullZipBackupImport(zipImportPreview);
      setZipImportPreview(null);
      if (res.theme_restored) {
        setTheme(res.theme_restored);
      }
      const [sounds, updatedSettings] = await Promise.all([
        listCustomSounds(),
        getAgendaSettings(),
      ]);
      customSoundsRef.current = sounds;
      settingsRef.current = updatedSettings;
      setCustomSounds(sounds);
      setSettings(updatedSettings);
      setOwnerDraft(updatedSettings.owner_name || '');
      setDataRefreshToken((t) => t + 1);
      setSearchRefreshToken((t) => t + 1);
      await Promise.all([
        loadActiveSection(),
        refreshReminders(),
        listWeeklyReviews().then(setReviews),
      ]);
      setStatusMsg(
        `Restauration ZIP réussie : ${res.merged_pages} page(s), ${res.merged_versions} version(s), ${res.merged_reminders} rappel(s), ${res.merged_stories} story(s), ${res.merged_features} fonctionnalité(s), ${res.merged_feature_entries} élément(s), ${res.merged_events} événement(s), ${res.merged_money_budgets} budget(s), ${res.merged_money_categories} choix, ${res.merged_money_expenses} dépense(s), ${res.merged_money_income} entrée(s) d'argent, ${res.restored_media_files} média(s) restauré(s)${
          res.missing_media_count > 0 ? ` (${res.missing_media_count} média(s) manquant(s))` : ''
        }.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur restauration ZIP.');
    } finally {
      setZipBusyLabel(null);
    }
  };

  const handleExportJson = async () => {
    const backup = await exportAgendaBackup();
    const soundsBytes = (backup.sounds || []).reduce(
      (acc, s) => acc + Number(s.size_bytes || 0),
      0,
    );
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `agenda_miaro_backup_${new Date().toISOString().slice(0, 10)}.json`);
    setWeeklyBackupDue(false);
    if (backup.sounds && backup.sounds.length > 0) {
      setStatusMsg(
        `Sauvegarde JSON téléchargée (${backup.sounds.length} son(s) personnalisé(s) inclus en base64 : ${formatBytesFr(soundsBytes)}).`,
      );
    } else {
      setStatusMsg('Sauvegarde JSON complète téléchargée.');
    }
  };

  const handlePickJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const prev = await previewJsonBackupImport(text);
      setImportPreview(prev);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lecture JSON.');
    }
  };

  const handleConfirmJsonImport = async () => {
    if (!importPreview) return;
    setErrorMsg(null);
    try {
      const res = await confirmJsonBackupImport(importPreview);
      setImportPreview(null);
      const [sounds, updatedSettings] = await Promise.all([
        listCustomSounds(),
        getAgendaSettings(),
      ]);
      setCustomSounds(sounds);
      setSettings(updatedSettings);
      await Promise.all([loadActiveSection(), refreshReminders(), listWeeklyReviews().then(setReviews)]);
      setStatusMsg(
        `Fusion réussie sans doublons : ${res.merged_pages} page(s), ${res.merged_versions} version(s), ${res.merged_reminders} rappel(s), ${res.merged_sounds} son(s).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur fusion JSON.');
    }
  };

  const handleExportIcs = () => {
    const ics = generateRemindersIcs(reminders, `Mon Agenda MIARO ${year}`);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    downloadBlob(blob, `agenda_miaro_rappels_${year}.ics`);
    setStatusMsg('Fichier .ics généré avec alarmes et récurrences pour ton calendrier.');
  };

  const handleGeneratePdf = async () => {
    setPdfGenerating(true);
    setErrorMsg(null);
    try {
      const { generateAgendaPdfBytes } = await import('./services/pdfExporter');
      const bytes = await generateAgendaPdfBytes({
        scope: pdfScope,
        year,
        month: selectedMonth,
        weekStart: selectedWeekStart,
        dayDate: selectedDay,
        blank: pdfBlank,
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const suffix = pdfBlank ? 'vierge' : 'rempli';
      downloadBlob(blob, `Mon_Agenda_${year}_${pdfScope}_${suffix}.pdf`);
      setStatusMsg('PDF généré localement dans ton navigateur.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur génération PDF.');
    } finally {
      setPdfGenerating(false);
    }
  };

  const handleEvaluateWeek = async (weekStartIso: string) => {
    const res = await evaluateWeekLocally(weekStartIso);
    setActiveReview(res.review);
    setReviews(res.history);
    setStatusMsg(`Score de discipline calculé localement : ${res.review.discipline_score}/100.`);
  };

  const handleConfirmApplyGoals = async () => {
    if (!confirmGoalsReview?.uid) return;
    const res = await applyReviewGoalsToNextWeek(confirmGoalsReview.uid);
    setConfirmGoalsReview(null);
    setSelectedWeekStart(res.next_week_start);
    setWeekPage(res.week_page);
    setSection('week');
    setStatusMsg(
      `${res.added_count} objectif(s) ajouté(s) à la semaine du ${formatDateFr(res.next_week_start)}.`,
    );
  };

  const handleUnlockAudio = async () => {
    const st = await unlockAudio();
    setAudioStatus(st);
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotifPermission('unsupported');
      return;
    }
    await handleUnlockAudio();
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      await showBrowserNotification('Agenda MIARO', 'Notifications activées.', `perm-${Date.now()}`);
    }
  };

  const handleStopAlarms = async () => {
    stopAllAlarmSounds();
    if (activeAlarmStopRef.current) {
      activeAlarmStopRef.current();
      activeAlarmStopRef.current = null;
    }
    setAlarmSoundPlaying(false);
    const toStop = [...activeAlarms];
    const eventsToStop = [...activeEventAlarms];
    // Marquer immédiatement les occurrences comme arrêtées pour éviter toute reprise pendant l'écriture DB
    for (const item of toStop) {
      const occKey = `${item.reminder.uid}|${item.reminder.remind_at || 'now'}`;
      stoppedOccurrencesRef.current.add(occKey);
      triggeredOccurrencesRef.current.add(occKey);
    }
    for (const evt of eventsToStop) {
      const occKey = `evt:${evt.id}|${evt.date}T${evt.time}`;
      stoppedOccurrencesRef.current.add(occKey);
      triggeredOccurrencesRef.current.add(occKey);
    }
    setActiveAlarms([]);
    setActiveEventAlarms([]);
    await closeAllActiveNotifications();
    for (const item of toStop) {
      await updateReminderStatus(item.reminder.uid, {
        is_completed: item.reminder.recurrence === 'none',
        mark_triggered: true,
      });
    }
    for (const evt of eventsToStop) {
      await markEventTriggered(evt.id, true);
    }
    if (eventsToStop.length > 0) {
      setDataRefreshToken((t) => t + 1);
    }
    await refreshReminders();
  };

  const handleTestReminder10s = async () => {
    setErrorMsg(null);
    await handleUnlockAudio();
    const target = new Date(Date.now() + 10_000);
    const remindAtStr = toLocalDateTimeStr(target, true);
    await createReminder({
      title: 'Test de rappel (10 s)',
      remind_at: remindAtStr,
      recurrence: 'none',
      sound_id: remSoundId === 'default' ? null : remSoundId,
    });
    await refreshReminders();
    setStatusMsg(`Rappel de test programmé dans 10 secondes (à ${remindAtStr.slice(11)}).`);
  };

  const handleUpdateSoundSettings = async (
    patch: Partial<Pick<AgendaSettings, 'default_sound_id' | 'sound_volume' | 'sound_repeat_max_sec'>>,
  ) => {
    const updated = await updateAgendaSettings(patch);
    settingsRef.current = updated;
    setSettings(updated);
  };

  const handleUploadCustomSound = async (file: File) => {
    setErrorMsg(null);
    await handleUnlockAudio();
    try {
      const saved = await saveCustomSound(file, file.name);
      const updatedList = await listCustomSounds();
      customSoundsRef.current = updatedList;
      setCustomSounds(updatedList);
      setStatusMsg(
        `Son personnalisé "${saved.name}" enregistré hors ligne (${formatBytesFr(saved.size_bytes)}).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de charger ce fichier audio.');
    }
  };

  const handleArchiveCustomSound = async (soundId: string) => {
    await archiveCustomSound(soundId);
    const updatedList = await listCustomSounds();
    customSoundsRef.current = updatedList;
    setCustomSounds(updatedList);
    if (settings?.default_sound_id === soundId) {
      await handleUpdateSoundSettings({ default_sound_id: 'bell' });
    }
    setStatusMsg('Son personnalisé retiré (restaurable dans Archives).');
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleUnlockAudio();
    try {
      await createReminder({
        title: remTitle,
        remind_at: remRecurrence === 'none' ? remDateTime : null,
        minutes_before: remMinutesBefore,
        recurrence: remRecurrence,
        recurrence_time: remRecurrence === 'none' ? null : remRecurrenceTime,
        sound_id: remSoundId === 'default' ? null : remSoundId,
        page_id: remPageId,
        slot_key: remSlotKey,
      });
      setShowReminderModal(false);
      setRemTitle('');
      setRemSoundId('default');
      await refreshReminders();
      setStatusMsg('Rappel enregistré hors ligne.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur création rappel.');
    }
  };

  const openReminderForSlot = (
    title: string,
    dayIso: string,
    slotKey: string,
    defaultHour = '09:00',
  ) => {
    setRemTitle(title || 'Rappel Agenda');
    setRemDateTime(`${dayIso}T${defaultHour}`);
    setRemMinutesBefore(0);
    setRemRecurrence('none');
    setRemSoundId('default');
    setRemPageId(`day:${dayIso}`);
    setRemSlotKey(slotKey);
    setShowReminderModal(true);
  };

  const renderDayColumn = (
    page: AgendaPageRecord<AgendaDayData> | null,
    setPage: (p: AgendaPageRecord<AgendaDayData>) => void,
    dayIso: string,
  ) => {
    if (!page) return null;
    const [y, m, d] = dayIso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const wdIdx = (dt.getUTCDay() + 6) % 7;
    const isWeekend = wdIdx >= 5;

    const updateDay = (mutator: (prev: AgendaDayData) => AgendaDayData) => {
      const nextData = mutator(page.data);
      setPage({ ...page, data: nextData });
      scheduleAutoSave('day', dayIso, nextData, setPage);
    };

    const tasksFilled = page.data.tasks.filter((t) => t.text.trim().length > 0 || t.done);
    const tasksDenom = tasksFilled.length > 0 ? tasksFilled.length : page.data.tasks.length;
    const tasksDone = tasksFilled.filter((t) => t.done).length;
    const tasksPct = tasksDenom > 0 ? Math.round((tasksDone / tasksDenom) * 100) : 0;

    return (
      <div className="agenda-card p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-100/80 pb-3 dark:border-pink-900/40">
          <div className="flex items-center gap-3 min-w-0">
            <CircularProgressRing
              percent={tasksPct}
              size={52}
              stroke={5}
              trackClass="stroke-pink-100 dark:stroke-pink-950"
              progressClass="stroke-[#EC4899]"
              textClass="text-[#9D174D] dark:text-pink-200 text-[11px]"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className={`text-base font-extrabold break-words ${isWeekend ? 'text-[#DB2777] dark:text-pink-400' : 'text-[#3D1828] dark:text-pink-50'}`}>
                  {WEEKDAY_NAMES_FR[wdIdx]} {formatDateFr(dayIso)}
                </p>
                {dayIso === todayIso && (
                  <span className="rounded-full bg-pink-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                    Aujourd&apos;hui
                  </span>
                )}
                {dayIso > todayIso && (
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200">
                    Jour à venir
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-[#8B6B79] dark:text-pink-200/70">
                {page.version > 0 ? `Version v${page.version}` : 'Nouvelle page'} • {tasksDone}/{tasksDenom} tâche(s)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSaveNow('day', dayIso, page.data, setPage)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] px-4 py-1.5 text-xs font-bold text-white shadow-sm hover:brightness-105"
            >
              <Save className="h-3.5 w-3.5" /> Sauver
            </button>
            <button
              type="button"
              onClick={async () => {
                setVersionsModal({ pageId: page.id, versions: await listPageVersions(page.id) });
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#831843] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
              title="Historique des versions"
            >
              <History className="h-4 w-4" />
            </button>
            {page.version > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await archiveAgendaPage(page.id);
                  setStatusMsg('Page archivée (restaurable dans Archives).');
                  await loadActiveSection();
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#8B6B79] hover:text-rose-700 dark:border-pink-900 dark:bg-[#1B0D15]"
                title="Archiver (suppression douce)"
              >
                <Archive className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Bandeau de planification anticipée sur les jours futurs */}
        {dayIso > todayIso && (
          <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/90 px-3.5 py-2 text-xs font-semibold text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-100 break-words">
            Planification anticipée : tout ce que tu écris ici s&apos;affichera automatiquement le{' '}
            <strong>{formatDateFr(dayIso)}</strong> dans « Mon quotidien ».
          </div>
        )}

        {/* Calendrier malgache (cycle 28 jours + phase de lune astronomique à Madagascar) */}
        <MalagasyCalendarBadge isoDate={dayIso} />

        {/* 3 Priorités */}
        <div className="space-y-2">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
            Top 3 Priorités
          </p>
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="agenda-subcard flex items-start gap-3 px-3 py-2 min-w-0">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#FF639B] to-[#DB2777] text-xs font-extrabold text-white shadow-sm">
                {idx + 1}
              </span>
              <AutoResizeTextarea
                minRows={1}
                value={page.data.priorities[idx] || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  updateDay((prev) => {
                    const nextP: [string, string, string] = [...prev.priorities] as [string, string, string];
                    nextP[idx] = val;
                    return { ...prev, priorities: nextP };
                  });
                }}
                placeholder={`Priorité ${idx + 1}...`}
                className="min-h-[36px] min-w-0 flex-1 bg-transparent py-1.5 text-xs font-bold leading-relaxed text-[#3D1828] placeholder:font-medium placeholder:text-[#A38492] focus:outline-none dark:text-pink-50"
              />
            </div>
          ))}
        </div>

        {/* 5 Tâches */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
              Tâches (5)
            </p>
            <span className="text-[11px] font-bold text-[#8B6B79] dark:text-pink-200/75">
              {tasksPct}% accomplies
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-pink-100 dark:bg-pink-950/70">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] transition-[width] duration-500 motion-reduce:transition-none"
              style={{ width: `${tasksPct}%` }}
            />
          </div>
          {page.data.tasks.map((task, idx) => (
            <div key={idx} className="agenda-subcard flex items-start gap-2.5 px-3 py-2 min-w-0">
              <input
                type="checkbox"
                checked={task.done}
                onChange={(e) => {
                  const checked = e.target.checked;
                  updateDay((prev) => ({
                    ...prev,
                    tasks: prev.tasks.map((t, i) => (i === idx ? { ...t, done: checked } : t)),
                  }));
                }}
                className="mt-2 h-5 w-5 shrink-0 rounded-full accent-pink-600"
              />
              <AutoResizeTextarea
                minRows={1}
                value={task.text}
                onChange={(e) => {
                  const val = e.target.value;
                  updateDay((prev) => ({
                    ...prev,
                    tasks: prev.tasks.map((t, i) => (i === idx ? { ...t, text: val } : t)),
                  }));
                }}
                placeholder={`Tâche ${idx + 1}...`}
                className={`min-h-[36px] min-w-0 flex-1 bg-transparent py-1.5 text-xs font-bold leading-relaxed focus:outline-none ${
                  task.done
                    ? 'line-through text-[#A38492]'
                    : 'text-[#3D1828] dark:text-pink-50'
                }`}
              />
              <button
                type="button"
                onClick={() => openReminderForSlot(task.text || `Tâche ${idx + 1}`, dayIso, `task_${idx + 1}`)}
                className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] hover:bg-pink-200 dark:bg-pink-900/50 dark:text-pink-200"
                title="Rappel pour cette tâche"
              >
                <Bell className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        {/* Journal du jour (texte libre) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
              Journal libre
            </p>
            <span className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/70">
              Lié au {formatDateFr(dayIso)}
            </span>
          </div>
          <div className="agenda-subcard p-3">
            <AutoResizeTextarea
              minRows={3}
              value={page.data.journal || ''}
              onChange={(e) => {
                const val = e.target.value;
                updateDay((prev) => ({ ...prev, journal: val }));
              }}
              placeholder="Écris librement sur ta journée, tes pensées, ce qui est prévu ou tes souvenirs..."
              className="w-full min-w-0 bg-transparent text-xs font-medium leading-relaxed text-[#3D1828] placeholder:text-[#A38492] focus:outline-none dark:text-pink-50"
            />
          </div>
        </div>

        {/* Stories multimédias (texte, images, vidéos, chansons/audio, vocaux micro) */}
        <DayStoriesSection
          dateIso={dayIso}
          refreshToken={dataRefreshToken}
          onChanged={() => setSearchRefreshToken((t) => t + 1)}
          onError={(msg) => setErrorMsg(msg)}
          onStatus={(msg) => setStatusMsg(msg)}
        />

        {/* Créneaux 07h - 21h */}
        <div className="space-y-1.5">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
            Créneaux 07h – 21h
          </p>
          {HOURS_07_21.map((hr) => (
            <div key={hr} className="flex items-start gap-2 rounded-2xl bg-[#FFF8FB] px-3 py-1.5 border border-pink-100/70 dark:bg-[#2D1724]/80 dark:border-pink-900/30 min-w-0">
              <span className="mt-2 w-12 shrink-0 text-xs font-extrabold text-[#DB2777] dark:text-pink-300">{hr}</span>
              <AutoResizeTextarea
                minRows={1}
                value={page.data.hours[hr] || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  updateDay((prev) => ({ ...prev, hours: { ...prev.hours, [hr]: val } }));
                }}
                placeholder="..."
                className="min-h-[34px] min-w-0 flex-1 bg-transparent py-1.5 text-xs font-semibold leading-relaxed text-[#3D1828] placeholder:text-[#B494A3] focus:outline-none dark:text-pink-50"
              />
              <button
                type="button"
                onClick={() =>
                  openReminderForSlot(page.data.hours[hr] || `Créneau ${hr}`, dayIso, `hour_${hr}`, hr)
                }
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#BE185D] hover:bg-pink-100 dark:text-pink-300 dark:hover:bg-pink-950/60"
                title={`Rappel à ${hr}`}
              >
                <Clock className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (loading && !settings) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="agenda-card flex items-center gap-3 px-6 py-4">
          <Loader2 className="h-6 w-6 animate-spin text-pink-600" />
          <span className="text-sm font-bold text-[#6E2346] dark:text-pink-200">
            Chargement hors ligne...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col pb-24 lg:pb-8 overflow-x-hidden">
      {/* Décorations floues douces en arrière-plan */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden -z-10">
        <div className="agenda-blob absolute -top-24 -right-20 h-72 w-72 rounded-full bg-pink-300/35 blur-3xl dark:bg-pink-700/20" />
        <div className="agenda-blob absolute bottom-16 -left-24 h-80 w-80 rounded-full bg-rose-200/45 blur-3xl dark:bg-fuchsia-900/20" />
      </div>

      <input
        ref={jsonInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handlePickJsonImport}
        className="hidden"
      />
      <input
        ref={zipInputRef}
        type="file"
        accept="application/zip,.zip,.enc,application/octet-stream"
        onChange={handlePickZipImport}
        className="hidden"
      />

      {/* En-tête épuré mobile-first */}
      <header className="sticky top-0 z-30 border-b border-pink-100/80 bg-[#FFF5F9]/85 px-3 py-2.5 backdrop-blur-xl dark:border-pink-900/40 dark:bg-[#190C14]/85">
        <div className="mx-auto max-w-6xl space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-base font-extrabold tracking-tight text-[#831843] dark:text-pink-200">
                Agenda MIARO {year}
              </span>
              <span className="rounded-full bg-pink-100/90 px-2 py-0.5 text-[10px] font-extrabold text-[#9D174D] dark:bg-pink-950/70 dark:text-pink-200">
                v{currentAppVersion}
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50/90 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/50">
                <ShieldCheck className="h-3 w-3" />
                {storagePersisted ? 'Stockage protégé' : '100% Hors ligne'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSecurityModal(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1.5 text-xs font-bold text-[#6E2346] shadow-sm hover:bg-pink-50 dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
                title="Code PIN et confidentialité"
              >
                <Lock className="h-3.5 w-3.5" />
                {settings?.pin_enabled ? 'PIN actif' : 'PIN'}
              </button>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={handleCheckUpdate}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1.5 text-xs font-bold text-[#6E2346] shadow-sm hover:bg-pink-50 disabled:opacity-60 dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
                title="Vérifier s'il existe une nouvelle version sans perte de données"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                {checkingUpdate ? 'Vérif...' : 'Mettre à jour'}
              </button>
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:brightness-105"
              >
                <Smartphone className="h-3.5 w-3.5" />
                Installer l&apos;app
              </button>
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200/80 bg-white/90 px-3.5 py-1.5 text-xs font-bold text-[#6E2346] shadow-sm dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
              >
                {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5 text-amber-400" />}
                {theme === 'light' ? 'Sombre' : 'Clair'}
              </button>
            </div>
          </div>

          {/* Barre outils & navigation desktop */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="number"
                min={1970}
                max={2100}
                value={year}
                onChange={async (e) => {
                  const y = Number(e.target.value) || 2027;
                  setYear(y);
                  const m = getMondayIso(`${y}-01-04`);
                  setSelectedDay(m);
                  setSelectedWeekStart(m);
                  await updateAgendaSettings({ default_year: y });
                }}
                className="min-h-[38px] w-20 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1 text-center text-xs font-extrabold text-[#831843] dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
              />
              <input
                type="text"
                value={ownerDraft}
                onChange={(e) => setOwnerDraft(e.target.value)}
                onBlur={() => updateAgendaSettings({ owner_name: ownerDraft })}
                placeholder="Nom (PDF)"
                className="min-h-[38px] w-32 rounded-full border border-pink-200/80 bg-white/90 px-3.5 py-1 text-xs font-bold text-[#3D1828] dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
              />
              {savingLabel && (
                <span className="rounded-full bg-[#FFE7F1] px-2.5 py-1 text-[11px] font-bold text-[#831843] dark:bg-pink-950/60 dark:text-pink-200">
                  {savingLabel}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowPdfBox((v) => !v)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[#FFE4F0] px-3 py-1 font-bold text-[#831843] hover:bg-pink-200 dark:bg-pink-950/60 dark:text-pink-200"
              >
                <FileDown className="h-3.5 w-3.5" /> PDF
              </button>
              <button
                type="button"
                disabled={Boolean(zipBusyLabel)}
                onClick={handleExportZip}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] px-3 py-1 font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-60"
                title="Exporte TOUT : textes, images, vidéos, vocaux, documents, fonctionnalités et alarmes"
              >
                {zipBusyLabel ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {zipBusyLabel || 'Sauvegarde ZIP'}
              </button>
              <button
                type="button"
                disabled={Boolean(zipBusyLabel)}
                onClick={() => zipInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-pink-300 bg-[#FFE8F1] px-3 py-1 font-bold text-[#9D174D] hover:bg-pink-200/80 disabled:opacity-60 dark:border-pink-800 dark:bg-pink-950/60 dark:text-pink-200"
                title="Restaure une sauvegarde ZIP complète sans doublons"
              >
                <Upload className="h-3.5 w-3.5" /> Restaurer ZIP
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1 font-bold text-[#6E2346] dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
              >
                <Download className="h-3.5 w-3.5" /> Export JSON
              </button>
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1 font-bold text-[#6E2346] dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
              >
                <Upload className="h-3.5 w-3.5" /> Importer JSON
              </button>
              <button
                type="button"
                onClick={async () => {
                  const [base, features, events] = await Promise.all([
                    listArchivedItems(),
                    listArchivedCustomFeatures(),
                    listArchivedEvents(),
                  ]);
                  setArchivesModal({ ...base, features, events });
                }}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1 font-bold text-[#6E2346] dark:border-pink-800/50 dark:bg-[#2C1623] dark:text-pink-100"
              >
                <Archive className="h-3.5 w-3.5" /> Archives
              </button>
            </div>
          </div>

          {/* Onglets principaux desktop */}
          <div className="hidden lg:flex flex-wrap gap-2 pt-1">
            {(
              [
                { id: 'annual', label: 'Calendrier annuel', icon: LayoutGrid },
                { id: 'week', label: 'Semaine (Dimanche)', icon: CalendarIcon },
                { id: 'day', label: 'Mon quotidien', icon: Clock },
                { id: 'events', label: 'Événements', icon: CalendarHeart },
                { id: 'money', label: 'Mon argent', icon: Wallet },
                { id: 'month_eval', label: 'Éval. mensuelle', icon: Check },
                { id: 'quarter_eval', label: 'Éval. trimestrielle', icon: Save },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSection(t.id)}
                  className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-extrabold transition ${
                    section === t.id
                      ? 'bg-gradient-to-r from-[#FF639B] to-[#DB2777] text-white shadow-[0_8px_18px_-6px_rgba(219,39,119,0.5)]'
                      : 'border border-pink-200/80 bg-white/85 text-[#6E2346] hover:bg-pink-50 dark:border-pink-900/50 dark:bg-[#2C1623] dark:text-pink-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-4 p-3.5 sm:p-5">
        {/* CARTE PRINCIPALE HERO ROSE/MAGENTA AVEC MOTIF FILIGRANE & ANNEAUX SVG */}
        <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FF75A8] via-[#EC4899] to-[#BE185D] p-5 sm:p-6 text-white shadow-[0_20px_44px_-12px_rgba(219,39,119,0.5)] dark:from-[#9D174D] dark:via-[#831843] dark:to-[#500724]">
          {/* Motif décoratif discret */}
          <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 h-44 w-44 rounded-full bg-white/15" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-12 right-16 h-32 w-32 rounded-full bg-pink-200/15" />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-5 bottom-2 select-none text-7xl font-black tracking-tighter text-white/10"
          >
            %
          </span>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-pink-100 capitalize">
                {todayLongFr}
              </p>
              <p className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums">
                {clockText}
              </p>
              <p className="text-sm font-semibold text-pink-100">
                {ownerDraft ? `Bonjour, ${ownerDraft} ✨` : `Mon Agenda ${year} ✨`}
              </p>
            </div>

            <div className="flex items-center gap-4 rounded-[22px] bg-white/15 px-4 py-3 backdrop-blur-sm">
              <CircularProgressRing
                percent={activeReview ? activeReview.discipline_score : 0}
                size={68}
                stroke={6}
                label="Discipline"
              />
              <CircularProgressRing
                percent={dayTasksSummary.percent}
                size={68}
                stroke={6}
                label={dayPageA ? `Tâches (${dayTasksSummary.done}/${dayTasksSummary.total})` : 'Tâches jour'}
              />
            </div>
          </div>
        </section>

        {updateResult?.status === 'update_available' && (
          <div className="agenda-card flex flex-wrap items-center justify-between gap-2 border-indigo-200/90 bg-indigo-50/95 px-4 py-3 text-xs text-indigo-950 dark:border-indigo-800/60 dark:bg-indigo-950/60 dark:text-indigo-100">
            <span>
              <strong>{updateResult.message}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setUpdateResult(null)}
                className="min-h-[36px] rounded-full border border-indigo-200 bg-white px-3 py-1 font-bold text-indigo-800"
              >
                Plus tard
              </button>
              <button
                type="button"
                onClick={() => void applyAppUpdateAndReload()}
                className="min-h-[36px] rounded-full bg-indigo-600 px-4 py-1 font-bold text-white shadow-sm hover:bg-indigo-700"
              >
                Recharger maintenant
              </button>
            </div>
          </div>
        )}

        {showInstallHint && (
          <div className="agenda-card flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-[#6E2346] dark:text-pink-100">
            <span>
              📱 Sur iPhone/iPad (Safari) : appuie sur <strong>Partager</strong> puis{' '}
              <strong>« Sur l&apos;écran d&apos;accueil »</strong>. Sur Android (Chrome) : menu{' '}
              <strong>⋮ → Installer l&apos;application</strong>.
            </span>
            <button type="button" onClick={() => setShowInstallHint(false)} className="agenda-pill-btn min-h-[36px] px-4 py-1">
              OK
            </button>
          </div>
        )}

        {weeklyBackupDue && (
          <div className="agenda-card flex flex-wrap items-center justify-between gap-2 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
            <span>
              💾 Rappel hebdomadaire : pense à faire une <strong>sauvegarde ZIP complète</strong> pour
              protéger tes textes, images, vidéos, vocaux et alarmes hors ligne.
            </span>
            <button
              type="button"
              disabled={Boolean(zipBusyLabel)}
              onClick={handleExportZip}
              className="min-h-[40px] rounded-full bg-amber-600 px-4 py-1.5 font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-60"
            >
              Sauvegarder en ZIP
            </button>
          </div>
        )}

        {statusMsg && (
          <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/95 px-4 py-2.5 text-xs font-bold text-emerald-900 shadow-sm dark:bg-emerald-950/60 dark:text-emerald-100 dark:border-emerald-800/50">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-2xl border border-rose-200/80 bg-rose-50/95 px-4 py-2.5 text-xs font-bold text-rose-900 shadow-sm dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-800/50">
            {errorMsg}
          </div>
        )}

        {/* Panneau PDF dans le navigateur */}
        {showPdfBox && (
          <div className="agenda-card p-4 sm:p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-extrabold text-[#3D1828] dark:text-pink-100">
                Export PDF (généré hors ligne dans le navigateur) :
              </span>
              {(
                [
                  { id: 'year', label: `Année (${year})` },
                  { id: 'month', label: `Mois (${MONTH_NAMES_FR[selectedMonth - 1]})` },
                  { id: 'week', label: `Semaine (${formatDateFr(selectedWeekStart)})` },
                  { id: 'day', label: `Jour (${formatDateFr(selectedDay)})` },
                ] as const
              ).map((opt) => (
                <label key={opt.id} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#FFF4F8] px-3 py-1 font-bold text-[#6E2346] cursor-pointer dark:bg-[#2C1623] dark:text-pink-100">
                  <input
                    type="radio"
                    name="pdfScope"
                    checked={pdfScope === opt.id}
                    onChange={() => setPdfScope(opt.id)}
                    className="accent-pink-600"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
              <label className="inline-flex min-h-[36px] items-center gap-1.5 font-bold text-[#6E2346] cursor-pointer dark:text-pink-100">
                <input
                  type="checkbox"
                  checked={pdfBlank}
                  onChange={(e) => setPdfBlank(e.target.checked)}
                  className="h-4 w-4 rounded accent-pink-600"
                />
                Version vierge imprimable
              </label>
              <button
                type="button"
                disabled={pdfGenerating}
                onClick={handleGeneratePdf}
                className="agenda-pill-btn ml-auto"
              >
                {pdfGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                Télécharger PDF
              </button>
            </div>
          </div>
        )}

        {/* BANNIÈRE D'ALARME / ALERTE ÉVÉNEMENT ACTIVE */}
        {activeEventAlarms.length > 0 && (
          <div
            role="alert"
            className="rounded-[24px] bg-gradient-to-r from-[#BE185D] via-[#DB2777] to-[#9D174D] p-4 sm:p-5 text-white shadow-[0_18px_40px_-10px_rgba(190,24,93,0.55)] space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-base font-extrabold">
                  Événement à l&apos;heure ! ({activeEventAlarms.length})
                </p>
                <p className="text-xs text-pink-100">
                  {activeEventAlarms.map((e) => e.title).join(' • ')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleStopAlarms}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-extrabold text-[#BE185D] shadow-md hover:bg-pink-50"
              >
                Arrêter
              </button>
            </div>
          </div>
        )}

        {/* Rappels, Sons & Export .ics */}
        <RemindersSection
          settings={settings}
          reminders={reminders}
          missedReminders={missedReminders}
          nextReminder={nextReminder}
          activeAlarms={activeAlarms}
          alarmSoundPlaying={alarmSoundPlaying}
          customSounds={customSounds}
          notifPermission={notifPermission}
          audioStatus={audioStatus}
          onUnlockAudio={handleUnlockAudio}
          onRequestNotifications={handleRequestNotifications}
          onStopAlarms={handleStopAlarms}
          onTestReminder10s={handleTestReminder10s}
          onCreateSundayReminder={async () => {
            await handleUnlockAudio();
            await createReminder({
              title: 'Chaque dimanche 19h : écrire ma semaine',
              recurrence: 'weekly_sunday',
              recurrence_time: '19:00',
            });
            await refreshReminders();
            setStatusMsg('Rappel « Chaque dimanche 19h : écrire ma semaine » ajouté.');
          }}
          onExportIcs={handleExportIcs}
          onTogglePdfBox={() => setShowPdfBox((v) => !v)}
          showPdfBox={showPdfBox}
          onToggleReminderComplete={async (uid, completed) => {
            await updateReminderStatus(uid, { is_completed: completed });
            await refreshReminders();
          }}
          onArchiveReminder={async (uid) => {
            await updateReminderStatus(uid, { archive: true });
            await refreshReminders();
          }}
          onAcknowledgeMissed={async (r) => {
            await updateReminderStatus(r.uid, {
              is_completed: r.recurrence === 'none',
              mark_triggered: true,
            });
            await refreshReminders();
          }}
          showReminderModal={showReminderModal}
          setShowReminderModal={setShowReminderModal}
          remTitle={remTitle}
          setRemTitle={setRemTitle}
          remDateTime={remDateTime}
          setRemDateTime={setRemDateTime}
          remMinutesBefore={remMinutesBefore}
          setRemMinutesBefore={setRemMinutesBefore}
          remRecurrence={remRecurrence}
          setRemRecurrence={setRemRecurrence}
          remRecurrenceTime={remRecurrenceTime}
          setRemRecurrenceTime={setRemRecurrenceTime}
          remSoundId={remSoundId}
          setRemSoundId={setRemSoundId}
          onSubmitReminder={handleCreateReminder}
          onOpenNewReminderForm={() => {
            setRemTitle('');
            setRemDateTime(`${selectedDay}T09:00`);
            setRemSoundId('default');
            setShowReminderModal((v) => !v);
          }}
          onUpdateSoundSettings={handleUpdateSoundSettings}
          onUploadCustomSound={handleUploadCustomSound}
          onArchiveCustomSound={handleArchiveCustomSound}
        />

        {/* 1. CALENDRIER ANNUEL 3x4 */}
        {section === 'annual' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {annualMonths.map((m) => (
              <div
                key={m.month}
                className="agenda-card p-4"
              >
                <div className="mb-3 flex items-center justify-between rounded-2xl bg-[#FFE8F1] px-3.5 py-2 dark:bg-pink-950/60">
                  <span className="text-sm font-extrabold text-[#831843] dark:text-pink-100">{m.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMonth(m.month);
                      setSection('month_eval');
                    }}
                    className="rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#BE185D] hover:bg-white dark:bg-black/25 dark:text-pink-200"
                  >
                    Éval. mois →
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-extrabold">
                  {WEEKDAY_SHORT.map((wd, idx) => (
                    <div key={wd} className={`py-1 ${idx >= 5 ? 'text-[#DB2777] dark:text-pink-400' : 'text-[#8B6B79] dark:text-pink-200/70'}`}>
                      {wd}
                    </div>
                  ))}
                  {m.weeks.flatMap((wk, wIdx) =>
                    wk.map((cell, dIdx) => {
                      const isToday = cell.in_month && cell.date === todayIso;
                      const hasReminder = cell.in_month && reminderDates.has(cell.date);
                      const mgCycle = cell.in_month ? getMalagasyCycleDay(cell.date) : null;
                      const moon = cell.in_month ? yearMoonPhases.get(cell.date) ?? null : null;
                      const tip = mgCycle
                        ? `${mgCycle.name} (${mgCycle.quality})${
                            moon ? ` • ${moon.malagasyName} ${moon.symbol} (${moon.madagascarTime})` : ''
                          }`
                        : undefined;
                      return (
                        <button
                          key={`${wIdx}-${dIdx}`}
                          type="button"
                          disabled={!cell.in_month}
                          title={tip}
                          onClick={() => jumpToDate(cell.date)}
                          className={`relative flex min-h-[38px] flex-col items-center justify-center rounded-full text-xs transition ${
                            !cell.in_month
                              ? 'opacity-0 pointer-events-none'
                              : isToday
                                ? 'bg-gradient-to-br from-[#FF5C93] to-[#DB2777] font-extrabold text-white shadow-[0_6px_14px_-4px_rgba(219,39,119,0.65)]'
                                : mgCycle?.isHaravoana
                                  ? 'bg-amber-100/90 font-extrabold text-amber-900 ring-1 ring-amber-400 hover:bg-amber-200/80 dark:bg-amber-950/60 dark:text-amber-200 dark:ring-amber-500/70'
                                  : cell.is_weekend
                                    ? 'font-extrabold text-[#DB2777] hover:bg-[#FFE8F1] dark:text-pink-400 dark:hover:bg-pink-950/60'
                                    : 'font-bold text-[#3D1828] hover:bg-[#FFE8F1] dark:text-pink-100 dark:hover:bg-pink-950/60'
                          }`}
                        >
                          <span className="leading-none">{cell.day}</span>
                          {moon && cell.in_month && (
                            <span className="text-[9px] leading-none mt-0.5">{moon.symbol}</span>
                          )}
                          {(hasReminder || cell.has_entries) && cell.in_month && !moon && (
                            <span
                              className={`absolute bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${
                                isToday
                                  ? 'bg-white'
                                  : hasReminder
                                    ? 'bg-[#DB2777] ring-2 ring-pink-200 dark:ring-pink-900'
                                    : 'bg-pink-400'
                              }`}
                            />
                          )}
                        </button>
                      );
                    }),
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 2. PAGE DE LA SEMAINE */}
        {section === 'week' && weekPage && (
          <div className="agenda-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedWeekStart(addDaysIso(selectedWeekStart, -7))}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
                  Semaine du {formatDateFr(selectedWeekStart)} au{' '}
                  {formatDateFr(addDaysIso(selectedWeekStart, 6))}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedWeekStart(addDaysIso(selectedWeekStart, 7))}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveNow('week', selectedWeekStart, weekPage.data, setWeekPage)}
                  className="agenda-pill-btn"
                >
                  <Save className="h-4 w-4" /> Sauver
                </button>
                <button
                  type="button"
                  onClick={async () =>
                    setVersionsModal({ pageId: weekPage.id, versions: await listPageVersions(weekPage.id) })
                  }
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#831843] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                >
                  <History className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {WEEKDAY_NAMES_FR.map((wdName, idx) => {
                const dIso = addDaysIso(selectedWeekStart, idx);
                const isWeekend = idx >= 5;
                return (
                  <div
                    key={idx}
                    className={`rounded-[20px] p-3.5 transition ${
                      isWeekend
                        ? 'bg-[#FFEAF2]/80 border border-pink-200/80 dark:bg-pink-950/35 dark:border-pink-900/40'
                        : 'agenda-subcard'
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className={`text-xs font-extrabold ${isWeekend ? 'text-[#DB2777] dark:text-pink-400' : 'text-[#3D1828] dark:text-pink-50'}`}>
                        {wdName} {formatDateFr(dIso)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDay(dIso);
                          setSection('day');
                        }}
                        className="rounded-full bg-white/90 px-3 py-1 text-[11px] font-bold text-[#BE185D] hover:bg-white dark:bg-black/25 dark:text-pink-200"
                      >
                        Ouvrir le jour →
                      </button>
                    </div>
                    <AutoResizeTextarea
                      minRows={3}
                      value={weekPage.data.days[String(idx)] || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextData: AgendaWeekData = {
                          ...weekPage.data,
                          days: { ...weekPage.data.days, [String(idx)]: val },
                        };
                        setWeekPage({ ...weekPage, data: nextData });
                        scheduleAutoSave('week', selectedWeekStart, nextData, setWeekPage);
                      }}
                      placeholder={`Planification pour ${wdName.toLowerCase()}...`}
                      className="w-full rounded-2xl border border-pink-200/80 bg-white/95 p-3 text-xs font-medium leading-relaxed text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900/50 dark:bg-[#1B0D15] dark:text-pink-50"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. MON QUOTIDIEN (1 jour mobile, 2 côte à côte sur grand écran) */}
        {section === 'day' && (
          <div className="space-y-4">
            <div className="agenda-card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => jumpToDate(addDaysIso(selectedDay, -1))}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  aria-label="Jour précédent"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <input
                  type="date"
                  value={selectedDay}
                  onChange={(e) => e.target.value && jumpToDate(e.target.value)}
                  className="min-h-[42px] rounded-full border border-pink-200/80 bg-[#FFF8FB] px-4 py-1 text-xs font-extrabold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                />
                <button
                  type="button"
                  onClick={() => jumpToDate(addDaysIso(selectedDay, 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  aria-label="Jour suivant"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleGoToday}
                  className={selectedDay === todayIso ? 'agenda-soft-pill min-h-[42px]' : 'agenda-pill-btn min-h-[42px]'}
                >
                  Aujourd&apos;hui
                </button>
              </div>
              <span className="text-xs font-semibold text-[#8B6B79] dark:text-pink-200/75">
                1 jour sur mobile • 2 jours sur grand écran
              </span>
            </div>

            {/* Barre de recherche (date précise / mot-clé passé & futur) + aperçu planification */}
            <SearchAndPlanningBar
              todayIso={todayIso}
              refreshToken={searchRefreshToken}
              onJumpToDate={jumpToDate}
            />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {renderDayColumn(dayPageA, setDayPageA, selectedDay)}
              <div className="hidden lg:block min-w-0">
                {renderDayColumn(dayPageB, setDayPageB, secondDay)}
              </div>
            </div>

            {/* Mes propres fonctionnalités sans programmer */}
            <CustomFeaturesSection
              selectedDate={selectedDay}
              refreshToken={dataRefreshToken}
              onRemindersChanged={refreshReminders}
              onSearchRefresh={() => setSearchRefreshToken((t) => t + 1)}
              onStatus={(msg) => setStatusMsg(msg)}
              onError={(msg) => setErrorMsg(msg)}
            />
          </div>
        )}

        {/* 4. ÉVALUATION MENSUELLE (31 lignes) */}
        {section === 'month_eval' && monthEvalPage && (() => {
          const doneDaysCount = monthEvalPage.data.rows.filter((r) => r.done).length;
          const monthPct = Math.round((doneDaysCount / 31) * 100);
          return (
            <div className="agenda-card p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedMonth((m) => (m > 1 ? m - 1 : 12))}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div>
                    <span className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
                      Évaluation Mensuelle — {MONTH_NAMES_FR[selectedMonth - 1]} {year}
                    </span>
                    <p className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/75">
                      {doneDaysCount}/31 jours validés ({monthPct}%)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedMonth((m) => (m < 12 ? m + 1 : 1))}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-pink-200/80 bg-[#FFF8FB] text-[#BE185D] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-200"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => handleSaveNow('month_eval', monthKey, monthEvalPage.data, setMonthEvalPage)}
                  className="agenda-pill-btn"
                >
                  <Save className="h-4 w-4" /> Sauver
                </button>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-pink-100 dark:bg-pink-950/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] transition-[width] duration-500 motion-reduce:transition-none"
                  style={{ width: `${monthPct}%` }}
                />
              </div>
              <div className="space-y-2">
                {monthEvalPage.data.rows.map((rowObj, idx) => (
                  <div
                    key={rowObj.day}
                    className="agenda-subcard flex items-center gap-2.5 px-3.5 py-2"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFE4F0] text-[11px] font-extrabold text-[#BE185D] dark:bg-pink-900/50 dark:text-pink-200">
                      J{String(rowObj.day).padStart(2, '0')}
                    </span>
                    <input
                      type="checkbox"
                      checked={rowObj.done}
                      onChange={(e) => {
                        const nextData: AgendaMonthEvalData = {
                          ...monthEvalPage.data,
                          rows: monthEvalPage.data.rows.map((r, i) =>
                            i === idx ? { ...r, done: e.target.checked } : r,
                          ),
                        };
                        setMonthEvalPage({ ...monthEvalPage, data: nextData });
                        scheduleAutoSave('month_eval', monthKey, nextData, setMonthEvalPage);
                      }}
                      className="h-5 w-5 shrink-0 rounded-full accent-pink-600"
                    />
                    <AutoResizeTextarea
                      minRows={1}
                      value={rowObj.comment}
                      onChange={(e) => {
                        const nextData: AgendaMonthEvalData = {
                          ...monthEvalPage.data,
                          rows: monthEvalPage.data.rows.map((r, i) =>
                            i === idx ? { ...r, comment: e.target.value } : r,
                          ),
                        };
                        setMonthEvalPage({ ...monthEvalPage, data: nextData });
                        scheduleAutoSave('month_eval', monthKey, nextData, setMonthEvalPage);
                      }}
                      placeholder="Commentaire..."
                      className="min-h-[36px] min-w-0 flex-1 rounded-xl bg-white/90 px-3 py-1.5 text-xs font-medium leading-relaxed text-[#3D1828] focus:outline-none dark:bg-[#1B0D15] dark:text-pink-50"
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* MODULE INDÉPENDANT : ÉVÉNEMENTS */}
        {section === 'events' && (
          <EventsSection
            todayIso={todayIso}
            defaultSoundId={settings?.default_sound_id || 'bell'}
            customSounds={customSounds}
            refreshToken={dataRefreshToken}
            onEventsChanged={refreshReminders}
            onStatus={(msg) => setStatusMsg(msg)}
            onError={(msg) => setErrorMsg(msg)}
          />
        )}

        {/* 5. ÉVALUATION TRIMESTRIELLE T1-T4 */}
        {section === 'quarter_eval' && quarterEvalPage && (
          <div className="agenda-card p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#3D1828] dark:text-pink-100">
                Évaluation Trimestrielle {year} — T1 à T4
              </h3>
              <button
                type="button"
                onClick={() =>
                  handleSaveNow('quarter_eval', String(year), quarterEvalPage.data, setQuarterEvalPage)
                }
                className="agenda-pill-btn"
              >
                <Save className="h-4 w-4" /> Sauver
              </button>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {(['T1', 'T2', 'T3', 'T4'] as const).map((q) => (
                <div
                  key={q}
                  className="agenda-subcard p-4 space-y-2.5"
                >
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
                    {q} — Évaluation &amp; Objectifs
                  </p>
                  <AutoResizeTextarea
                    minRows={3}
                    value={quarterEvalPage.data.quarters[q]?.evaluation || ''}
                    onChange={(e) => {
                      const nextData: AgendaQuarterEvalData = {
                        ...quarterEvalPage.data,
                        quarters: {
                          ...quarterEvalPage.data.quarters,
                          [q]: { ...quarterEvalPage.data.quarters[q], evaluation: e.target.value },
                        },
                      };
                      setQuarterEvalPage({ ...quarterEvalPage, data: nextData });
                      scheduleAutoSave('quarter_eval', String(year), nextData, setQuarterEvalPage);
                    }}
                    placeholder={`Évaluation ${q}...`}
                    className="w-full rounded-2xl border border-pink-200/80 bg-white/95 p-3 text-xs font-medium leading-relaxed text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900/50 dark:bg-[#1B0D15] dark:text-pink-50"
                  />
                  <AutoResizeTextarea
                    minRows={3}
                    value={quarterEvalPage.data.quarters[q]?.objectives || ''}
                    onChange={(e) => {
                      const nextData: AgendaQuarterEvalData = {
                        ...quarterEvalPage.data,
                        quarters: {
                          ...quarterEvalPage.data.quarters,
                          [q]: { ...quarterEvalPage.data.quarters[q], objectives: e.target.value },
                        },
                      };
                      setQuarterEvalPage({ ...quarterEvalPage, data: nextData });
                      scheduleAutoSave('quarter_eval', String(year), nextData, setQuarterEvalPage);
                    }}
                    placeholder={`Objectifs ${q}...`}
                    className="w-full rounded-2xl border border-pink-200/80 bg-white/95 p-3 text-xs font-medium leading-relaxed text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900/50 dark:bg-[#1B0D15] dark:text-pink-50"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MODULE INDÉPENDANT : MON ARGENT (AR) */}
        {section === 'money' && (
          <MoneySection
            todayIso={todayIso}
            refreshToken={dataRefreshToken}
            onStatus={(msg) => setStatusMsg(msg)}
            onError={(msg) => setErrorMsg(msg)}
          />
        )}

        {/* ÉVALUATION HEBDOMADAIRE LOCALE + ANNEAU SVG + GRAPHIQUE */}
        <div className="agenda-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] dark:bg-pink-900/50 dark:text-pink-200">
                <BarChart3 className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
                  Évaluation hebdomadaire locale &amp; Discipline
                </h3>
                <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">
                  Suivi 100 % local semaine par semaine
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleEvaluateWeek(selectedWeekStart)}
              className="agenda-pill-btn"
            >
              <Sparkles className="h-4 w-4" />
              Évaluer la semaine du {formatDateFr(selectedWeekStart)}
            </button>
          </div>

          {reviews.length > 0 && (
            <div className="agenda-subcard overflow-x-auto p-3.5">
              {(() => {
                const w = Math.max(300, reviews.length * 72);
                const h = 110;
                const px = 28;
                const py = 16;
                const pw = w - px * 2;
                const ph = h - py * 2;
                const pts = reviews.map((rev, idx) => ({
                  x: reviews.length === 1 ? px + pw / 2 : px + (idx / (reviews.length - 1)) * pw,
                  y: py + (1 - Math.min(100, Math.max(0, rev.discipline_score)) / 100) * ph,
                  rev,
                }));
                return (
                  <svg width={w} height={h + 20}>
                    <line x1={px} y1={py + ph} x2={w - px} y2={py + ph} stroke="#F9A8D4" />
                    {pts.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="#EC4899"
                        strokeWidth={3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
                      />
                    )}
                    {pts.map((p) => (
                      <g
                        key={p.rev.uid}
                        className="cursor-pointer"
                        onClick={() => setActiveReview(p.rev)}
                      >
                        <circle cx={p.x} cy={p.y} r={6} fill="#DB2777" stroke="#FFFFFF" strokeWidth={2} />
                        <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="11" fontWeight="bold" fill="#BE185D">
                          {Math.round(p.rev.discipline_score)}
                        </text>
                        <text x={p.x} y={h + 10} textAnchor="middle" fontSize="10" fill="#8B6B79">
                          {p.rev.week_start.slice(5)}
                        </text>
                      </g>
                    ))}
                  </svg>
                );
              })()}
            </div>
          )}

          {confirmGoalsReview && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[#FFE8F1] p-4 text-xs ring-2 ring-pink-300 dark:bg-pink-950/50 dark:ring-pink-700">
              <span className="font-bold text-[#6E2346] dark:text-pink-100">
                Ajouter ces {confirmGoalsReview.analysis.next_week_objectives.length} objectif(s) à la semaine suivante ?
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmGoalsReview(null)}
                  className="agenda-soft-pill min-h-[38px]"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApplyGoals}
                  className="agenda-pill-btn min-h-[38px]"
                >
                  Confirmer
                </button>
              </div>
            </div>
          )}

          {activeReview && (
            <div className="agenda-subcard p-4 text-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CircularProgressRing
                    percent={activeReview.discipline_score}
                    size={62}
                    stroke={6}
                    trackClass="stroke-pink-100 dark:stroke-pink-950"
                    progressClass="stroke-[#DB2777]"
                    textClass="text-[#9D174D] dark:text-pink-100 text-xs"
                  />
                  <div>
                    <p className="text-base font-extrabold text-[#3D1828] dark:text-pink-50">
                      {Math.round(activeReview.discipline_score)} / 100
                    </p>
                    <p className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/75">
                      Score de discipline hebdomadaire
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmGoalsReview(activeReview)}
                  className="inline-flex min-h-[42px] items-center rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  Ajouter objectifs à la semaine suivante
                </button>
              </div>
              <p className="text-xs leading-relaxed text-[#4A192C] dark:text-pink-100">
                {activeReview.analysis.summary}
              </p>
            </div>
          )}
        </div>
      </main>

      {/* Navigation basse mobile flottante & arrondie */}
      <nav className="fixed bottom-3 left-2 right-2 z-40 flex gap-1 overflow-x-auto rounded-[28px] border border-pink-100/90 bg-white/95 p-1.5 shadow-[0_14px_36px_-8px_rgba(219,39,119,0.28)] backdrop-blur-xl dark:border-pink-900/40 dark:bg-[#24111C]/95 lg:hidden">
        {(
          [
            { id: 'annual', label: 'Année', icon: LayoutGrid },
            { id: 'week', label: 'Sem.', icon: CalendarIcon },
            { id: 'day', label: 'Jour', icon: Clock },
            { id: 'events', label: 'Évén.', icon: CalendarHeart },
            { id: 'money', label: 'Argent', icon: Wallet },
            { id: 'month_eval', label: 'Mois', icon: Check },
            { id: 'quarter_eval', label: 'Trim.', icon: Save },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`flex min-h-[48px] min-w-[46px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[22px] px-1 py-1.5 text-[10px] font-extrabold transition ${
                active
                  ? 'bg-gradient-to-r from-[#FF639B] to-[#DB2777] text-white shadow-[0_6px_16px_-4px_rgba(219,39,119,0.55)]'
                  : 'text-[#8B6B79] hover:text-[#BE185D] dark:text-pink-200/75 dark:hover:text-pink-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate max-w-full">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Écran de verrouillage par code PIN */}
      {isLocked && settings?.pin_enabled && settings.pin_salt && settings.pin_hash && (
        <PinLockOverlay
          pinSalt={settings.pin_salt}
          pinHash={settings.pin_hash}
          pinIterations={settings.pin_iterations || 150_000}
          hasActiveAlarm={activeAlarms.length > 0 || activeEventAlarms.length > 0}
          onStopAlarms={handleStopAlarms}
          onUnlocked={() => setIsLocked(false)}
        />
      )}

      {/* Modale Confidentialité & Code PIN */}
      {showSecurityModal && settings && (
        <SecurityModal
          settings={settings}
          onUpdateSettings={async (patch) => {
            const updated = await updateAgendaSettings(patch);
            settingsRef.current = updated;
            setSettings(updated);
          }}
          onLockNow={() => setIsLocked(true)}
          onClose={() => setShowSecurityModal(false)}
          onStatus={(msg) => setStatusMsg(msg)}
        />
      )}

      {/* Modale Export ZIP chiffré (mot de passe) */}
      {showZipExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form onSubmit={handleConfirmZipExport} className="agenda-card w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-base font-extrabold text-[#3D1828] dark:text-pink-100">
                Sauvegarde ZIP sécurisée
              </h4>
              <button
                type="button"
                onClick={() => setShowZipExportModal(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-pink-50 text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#6E2346] dark:text-pink-200/85">
              Protège ta sauvegarde (textes, images, vidéos, vocaux, événements et alarmes) par
              chiffrement fort <strong>AES-256-GCM</strong> (PBKDF2-SHA256). Garde bien ce mot de
              passe : sans lui, la sauvegarde est irrécupérable.
            </p>
            {!zipExportUnencrypted && (
              <div className="space-y-2.5 text-xs">
                <label className="block space-y-1">
                  <span className="font-bold text-[#6E2346] dark:text-pink-200">
                    Mot de passe de chiffrement
                  </span>
                  <input
                    type="password"
                    value={zipExportPassword}
                    onChange={(e) => setZipExportPassword(e.target.value)}
                    placeholder="Au moins 8 caractères recommandés"
                    className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-semibold dark:border-pink-900 dark:bg-[#1B0D15]"
                  />
                  {(() => {
                    const hint = getPasswordStrengthHint(zipExportPassword);
                    const color =
                      hint.score === 3
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : hint.score === 2
                          ? 'text-indigo-700 dark:text-indigo-300'
                          : 'text-amber-700 dark:text-amber-300';
                    return <span className={`block text-[11px] font-bold ${color}`}>{hint.label}</span>;
                  })()}
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-[#6E2346] dark:text-pink-200">
                    Confirmer le mot de passe
                  </span>
                  <input
                    type="password"
                    value={zipExportPasswordConfirm}
                    onChange={(e) => setZipExportPasswordConfirm(e.target.value)}
                    placeholder="Répète le mot de passe"
                    className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-semibold dark:border-pink-900 dark:bg-[#1B0D15]"
                  />
                </label>
              </div>
            )}
            <label className="flex items-start gap-2 rounded-2xl bg-[#FFF8FB] p-3 text-[11px] text-[#6E2346] dark:bg-[#1B0D15] dark:text-pink-200">
              <input
                type="checkbox"
                checked={zipExportUnencrypted}
                onChange={(e) => setZipExportUnencrypted(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-pink-600"
              />
              <span>
                Exporter sans mot de passe (déconseillé : toute personne ouvrant le fichier pourra
                lire tes données).
              </span>
            </label>
            {zipExportError && (
              <p className="text-xs font-bold text-rose-700 dark:text-rose-300">{zipExportError}</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowZipExportModal(false)}
                className="agenda-soft-pill"
              >
                Annuler
              </button>
              <button type="submit" className="agenda-pill-btn">
                {zipExportUnencrypted ? 'Exporter non chiffré' : 'Chiffrer et sauvegarder'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modale mot de passe pour restaurer un ZIP chiffré */}
      {pendingEncryptedZipFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleDecryptAndPreviewZip}
            className="agenda-card w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-base font-extrabold text-[#3D1828] dark:text-pink-100">
                Sauvegarde chiffrée détectée
              </h4>
              <button
                type="button"
                onClick={() => {
                  setPendingEncryptedZipFile(null);
                  setZipDecryptPassword('');
                  setZipDecryptError(null);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-pink-50 text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#6E2346] dark:text-pink-200/85 break-words">
              Entre le mot de passe choisi lors de la création de{' '}
              <strong>{pendingEncryptedZipFile.name}</strong>.
            </p>
            <input
              type="password"
              required
              autoFocus
              value={zipDecryptPassword}
              onChange={(e) => setZipDecryptPassword(e.target.value)}
              placeholder="Mot de passe de la sauvegarde"
              className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-semibold dark:border-pink-900 dark:bg-[#1B0D15]"
            />
            {zipDecryptError && (
              <p className="text-xs font-bold text-rose-700 dark:text-rose-300">{zipDecryptError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingEncryptedZipFile(null);
                  setZipDecryptPassword('');
                  setZipDecryptError(null);
                }}
                className="agenda-soft-pill"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={Boolean(zipBusyLabel)}
                className="agenda-pill-btn disabled:opacity-60"
              >
                {zipBusyLabel || 'Déchiffrer et vérifier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Aperçu Import ZIP complet avant fusion */}
      {zipImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="agenda-card w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-[#3D1828] dark:text-pink-100">
                Aperçu avant restauration ZIP
              </h4>
              <button
                type="button"
                onClick={() => setZipImportPreview(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-pink-50 text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs text-[#4A192C] dark:text-pink-100">
              {zipImportPreview.source_exported_at && (
                <p className="text-[11px] text-[#8B6B79] dark:text-pink-200/75">
                  Exporté le : <strong>{zipImportPreview.source_exported_at.replace('T', ' ').slice(0, 19)}</strong>
                </p>
              )}
              <p>
                Pages : <strong>{zipImportPreview.pages_new}</strong> nouvelle(s),{' '}
                <strong>{zipImportPreview.pages_updated}</strong> mise(s) à jour,{' '}
                <strong>{zipImportPreview.pages_skipped}</strong> inchangée(s)
              </p>
              <p>Versions d&apos;historique nouvelles : <strong>{zipImportPreview.versions_new}</strong></p>
              <p>
                Rappels : <strong>{zipImportPreview.reminders_new}</strong> nouveau(x),{' '}
                <strong>{zipImportPreview.reminders_updated}</strong> mis à jour
              </p>
              <p>Évaluations hebdomadaires nouvelles : <strong>{zipImportPreview.reviews_new}</strong></p>
              <p>Sons personnalisés nouveaux : <strong>{zipImportPreview.sounds_new}</strong></p>
              <p>
                Stories : <strong>{zipImportPreview.stories_new}</strong> nouvelle(s),{' '}
                <strong>{zipImportPreview.stories_updated}</strong> mise(s) à jour (
                {zipImportPreview.stories_media_count} média(s))
              </p>
              <p>
                Fonctionnalités perso : <strong>{zipImportPreview.features_new}</strong> nouvelle(s),{' '}
                <strong>{zipImportPreview.features_updated}</strong> mise(s) à jour
              </p>
              <p>
                Éléments de fonctionnalités :{' '}
                <strong>{zipImportPreview.feature_entries_new}</strong> nouveau(x),{' '}
                <strong>{zipImportPreview.feature_entries_updated}</strong> mis à jour (
                {zipImportPreview.feature_entries_media_count} média(s))
              </p>
              <p>
                Événements : <strong>{zipImportPreview.events_new}</strong> nouveau(x),{' '}
                <strong>{zipImportPreview.events_updated}</strong> mis à jour (
                {zipImportPreview.events_media_count} média(s))
              </p>
              <p>
                Mon argent : <strong>{zipImportPreview.money_budgets_new}</strong> budget(s),{' '}
                <strong>{zipImportPreview.money_categories_new}</strong> choix,{' '}
                <strong>{zipImportPreview.money_expenses_new}</strong> dépense(s),{' '}
                <strong>{zipImportPreview.money_income_new}</strong> entrée(s) d&apos;argent
              </p>
              <p className="mt-2 rounded-2xl border border-pink-200 bg-pink-50 px-3 py-2 text-[11px] font-semibold text-[#831843] dark:border-pink-800 dark:bg-pink-950/60 dark:text-pink-200">
                📦 Fichiers médias inclus : <strong>{zipImportPreview.media_files_count}</strong> (
                {formatBytesFr(zipImportPreview.media_bytes)}) — images, vidéos, vocaux, sons et
                documents.
              </p>
              {zipImportPreview.missing_media_count > 0 && (
                <p className="rounded-2xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                  ⚠️ {zipImportPreview.missing_media_count} fichier(s) média référencé(s) sont
                  absents de cette archive.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setZipImportPreview(null)}
                className="agenda-soft-pill"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={Boolean(zipBusyLabel)}
                onClick={handleConfirmZipImport}
                className="agenda-pill-btn disabled:opacity-60"
              >
                {zipBusyLabel || 'Confirmer la restauration'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Aperçu Import JSON avant fusion */}
      {importPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="agenda-card w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-[#3D1828] dark:text-pink-100">
                Aperçu avant fusion JSON (sans doublons)
              </h4>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-pink-50 text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs text-[#4A192C] dark:text-pink-100">
              <p>Nouvelles pages : <strong>{importPreview.pages_new}</strong></p>
              <p>Pages plus récentes mises à jour : <strong>{importPreview.pages_updated}</strong></p>
              <p>Pages ignorées (identiques ou plus anciennes) : <strong>{importPreview.pages_skipped_older_or_same}</strong></p>
              <p>Nouvelles versions d&apos;historique : <strong>{importPreview.versions_new}</strong></p>
              <p>Nouveaux rappels : <strong>{importPreview.reminders_new}</strong></p>
              <p>Nouvelles évaluations : <strong>{importPreview.reviews_new}</strong></p>
              <p>
                Nouveaux sons personnalisés : <strong>{importPreview.sounds_new}</strong>
                {importPreview.sounds_bytes > 0 && ` (${formatBytesFr(importPreview.sounds_bytes)})`}
              </p>
              {importPreview.sounds_bytes > 0 && (
                <p
                  className={`mt-2 rounded-2xl border px-3 py-2 text-[11px] font-semibold ${
                    importPreview.sounds_size_warning
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-pink-200 bg-pink-50 text-[#831843]'
                  }`}
                >
                  🔊 Ce fichier contient {formatBytesFr(importPreview.sounds_bytes)} de sons audio
                  encodés en base64, qui seront restaurés localement dans IndexedDB.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="agenda-soft-pill"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmJsonImport}
                className="agenda-pill-btn"
              >
                Confirmer la fusion
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Versions */}
      {versionsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="agenda-card max-h-[80vh] w-full max-w-md overflow-y-auto p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-[#3D1828] dark:text-pink-100">
                Versions — {versionsModal.pageId}
              </h4>
              <button
                type="button"
                onClick={() => setVersionsModal(null)}
                className="rounded-full bg-pink-50 px-3 py-1 text-xs font-bold text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
              >
                Fermer
              </button>
            </div>
            {versionsModal.versions.map((v) => (
              <div key={v.uid} className="agenda-subcard flex items-center justify-between p-3 text-xs">
                <div>
                  <p className="font-extrabold text-[#3D1828] dark:text-pink-50">v{v.version} ({v.change_source})</p>
                  <p className="text-[11px] text-[#8B6B79] dark:text-pink-200/70">{v.created_at}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await restorePageVersion(versionsModal.pageId, v.version);
                    setVersionsModal(null);
                    await loadActiveSection();
                    setStatusMsg(`Version v${v.version} restaurée.`);
                  }}
                  className="agenda-pill-btn min-h-[38px] px-3.5 py-1 text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" /> Restaurer
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal Archives */}
      {archivesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="agenda-card max-h-[80vh] w-full max-w-md overflow-y-auto p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-[#3D1828] dark:text-pink-100">Archives</h4>
              <button
                type="button"
                onClick={() => setArchivesModal(null)}
                className="rounded-full bg-pink-50 px-3 py-1 text-xs font-bold text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
              >
                Fermer
              </button>
            </div>
            {archivesModal.pages.length === 0 &&
            archivesModal.reminders.length === 0 &&
            archivesModal.sounds.length === 0 &&
            archivesModal.features.length === 0 &&
            archivesModal.events.length === 0 ? (
              <p className="text-xs text-[#8B6B79] dark:text-pink-200/75">Aucun élément archivé.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {archivesModal.events.map((ev) => (
                  <div key={ev.id} className="agenda-subcard flex items-center justify-between gap-2 p-3">
                    <span className="font-bold break-words">📅 {ev.title} ({ev.date})</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await restoreEvent(ev.id);
                        setArchivesModal(null);
                        setDataRefreshToken((t) => t + 1);
                        setStatusMsg(`Événement « ${ev.title} » restauré.`);
                      }}
                      className="agenda-pill-btn min-h-[36px] px-3.5 py-1 text-[11px]"
                    >
                      Restaurer
                    </button>
                  </div>
                ))}
                {archivesModal.features.map((f) => (
                  <div key={f.id} className="agenda-subcard flex items-center justify-between gap-2 p-3">
                    <span className="font-bold break-words">✨ {f.name} ({f.style})</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await restoreCustomFeature(f.id);
                        setArchivesModal(null);
                        setStatusMsg(`Fonctionnalité « ${f.name} » restaurée.`);
                        await loadActiveSection();
                      }}
                      className="agenda-pill-btn min-h-[36px] px-3.5 py-1 text-[11px]"
                    >
                      Restaurer
                    </button>
                  </div>
                ))}
                {archivesModal.pages.map((p) => (
                  <div key={p.id} className="agenda-subcard flex items-center justify-between p-3">
                    <span className="font-bold">{p.id}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await restoreAgendaPage(p.id);
                        setArchivesModal(null);
                        await loadActiveSection();
                      }}
                      className="agenda-pill-btn min-h-[36px] px-3.5 py-1 text-[11px]"
                    >
                      Restaurer
                    </button>
                  </div>
                ))}
                {archivesModal.reminders.map((r) => (
                  <div key={r.uid} className="agenda-subcard flex items-center justify-between p-3">
                    <span className="font-bold">{r.title}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateReminderStatus(r.uid, { archive: false });
                        setArchivesModal(null);
                        await refreshReminders();
                      }}
                      className="agenda-pill-btn min-h-[36px] px-3.5 py-1 text-[11px]"
                    >
                      Restaurer
                    </button>
                  </div>
                ))}
                {archivesModal.sounds.map((s) => (
                  <div key={s.id} className="agenda-subcard flex items-center justify-between p-3">
                    <span className="font-bold">🔊 {s.name} ({formatBytesFr(s.size_bytes)})</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await restoreCustomSound(s.id);
                        setArchivesModal(null);
                        const sounds = await listCustomSounds();
                        customSoundsRef.current = sounds;
                        setCustomSounds(sounds);
                      }}
                      className="agenda-pill-btn min-h-[36px] px-3.5 py-1 text-[11px]"
                    >
                      Restaurer
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
