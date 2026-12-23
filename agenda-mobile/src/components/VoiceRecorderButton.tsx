import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

interface VoiceRecorderButtonProps {
  onRecorded: (blob: Blob, durationSec: number, mimeType: string) => Promise<void> | void;
  label?: string;
  compact?: boolean;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function VoiceRecorderButton({
  onRecorded,
  label = 'Enregistrer un vocal',
  compact = false,
}: VoiceRecorderButtonProps) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startMsRef = useRef<number>(0);

  const cleanup = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, []);

  const startRecording = async () => {
    setError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError("L'enregistrement micro n'est pas disponible sur cet appareil ou ce navigateur.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenType = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
      const recorder = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || chosenType || 'audio/webm';
        const durationSec = Math.max(1, Math.round((Date.now() - startMsRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        cleanup();
        setRecording(false);
        setElapsedSec(0);
        if (blob.size > 0) {
          try {
            await onRecorded(blob, durationSec, mimeType);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Erreur sauvegarde du vocal.');
          }
        }
      };

      recorderRef.current = recorder;
      startMsRef.current = Date.now();
      setElapsedSec(0);
      setRecording(true);
      recorder.start();
      timerRef.current = setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startMsRef.current) / 1000));
      }, 250);
    } catch {
      cleanup();
      setRecording(false);
      setError("Accès au microphone refusé ou indisponible. Vérifie les permissions du navigateur.");
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      cleanup();
      setRecording(false);
      setElapsedSec(0);
    }
  };

  return (
    <div className="space-y-1">
      {recording ? (
        <button
          type="button"
          onClick={stopRecording}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:bg-rose-700"
        >
          <Square className="h-3.5 w-3.5 fill-white" />
          Stop • {formatTimer(elapsedSec)}
        </button>
      ) : (
        <button
          type="button"
          onClick={startRecording}
          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200 bg-[#FFE8F1] font-bold text-[#9D174D] hover:bg-pink-200/80 dark:border-pink-800 dark:bg-pink-950/60 dark:text-pink-200 ${
            compact ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-1.5 text-xs'
          }`}
        >
          <Mic className="h-3.5 w-3.5 shrink-0" />
          {label}
        </button>
      )}
      {error && (
        <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 break-words">
          {error}
        </p>
      )}
    </div>
  );
}
