import { useEffect, useState } from 'react';
import { BellRing, Delete, Lock, Square } from 'lucide-react';
import { verifyPin } from '../services/cryptoService';

interface PinLockOverlayProps {
  pinSalt: string;
  pinHash: string;
  pinIterations: number;
  hasActiveAlarm: boolean;
  onStopAlarms: () => Promise<void>;
  onUnlocked: () => void;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;

export function PinLockOverlay({
  pinSalt,
  pinHash,
  pinIterations,
  hasActiveAlarm,
  onStopAlarms,
  onUnlocked,
}: PinLockOverlayProps) {
  const [digits, setDigits] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = setTimeout(() => setCooldownLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldownLeft]);

  const handleDigit = (d: string) => {
    if (checking || cooldownLeft > 0) return;
    setError(null);
    setDigits((prev) => (prev.length < 8 ? prev + d : prev));
  };

  const handleBackspace = () => {
    if (checking || cooldownLeft > 0) return;
    setError(null);
    setDigits((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async () => {
    if (checking || cooldownLeft > 0) return;
    if (digits.length < 4) {
      setError('Saisis au moins 4 chiffres.');
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const ok = await verifyPin(digits, pinSalt, pinHash, pinIterations);
      if (ok) {
        setDigits('');
        setAttempts(0);
        onUnlocked();
      } else {
        const nextAttempts = attempts + 1;
        setDigits('');
        if (nextAttempts >= MAX_ATTEMPTS) {
          setAttempts(0);
          setCooldownLeft(COOLDOWN_SECONDS);
          setError(`Trop d’essais. Patiente ${COOLDOWN_SECONDS} secondes.`);
        } else {
          setAttempts(nextAttempts);
          setError(`Code PIN incorrect (${nextAttempts}/${MAX_ATTEMPTS}).`);
        }
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Application verrouillée"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-gradient-to-br from-[#2B1020] via-[#1B0B14] to-[#12070E] p-4 text-pink-50"
    >
      {/* Alarme active : toujours arrêtable sans exposer le contenu privé */}
      {hasActiveAlarm && (
        <div className="mb-5 flex w-full max-w-xs items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#E11D64] to-[#9F1239] p-3.5 text-white shadow-xl">
          <div className="flex items-center gap-2 min-w-0">
            <BellRing className="h-5 w-5 shrink-0" />
            <span className="text-xs font-extrabold truncate">Une alarme sonne</span>
          </div>
          <button
            type="button"
            onClick={() => void onStopAlarms()}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-extrabold text-[#9F1239]"
          >
            <Square className="h-3.5 w-3.5 fill-[#9F1239]" /> Arrêter
          </button>
        </div>
      )}

      <div className="w-full max-w-xs rounded-[28px] border border-pink-500/25 bg-[#24111C]/95 p-6 shadow-2xl space-y-5 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-pink-500/20 text-pink-300">
          <Lock className="h-7 w-7" />
        </div>

        <div>
          <h1 className="text-lg font-extrabold tracking-tight text-white">Agenda MIARO</h1>
          <p className="mt-0.5 text-xs text-pink-200/80">
            Entre ton code PIN pour déverrouiller
          </p>
        </div>

        {/* Points masqués */}
        <div className="flex min-h-[28px] items-center justify-center gap-2.5">
          {Array.from({ length: Math.max(4, digits.length) }).map((_, idx) => (
            <span
              key={idx}
              className={`h-3.5 w-3.5 rounded-full transition ${
                idx < digits.length ? 'bg-pink-400 scale-110' : 'border-2 border-pink-300/40'
              }`}
            />
          ))}
        </div>

        {error && (
          <p className="rounded-xl bg-rose-500/20 px-3 py-2 text-xs font-bold text-rose-200">
            {error}
          </p>
        )}
        {cooldownLeft > 0 && (
          <p className="text-xs font-bold text-amber-300">
            Nouvel essai possible dans {cooldownLeft}s
          </p>
        )}

        {/* Pavé numérique tactile */}
        <div className="grid grid-cols-3 gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={checking || cooldownLeft > 0}
              onClick={() => handleDigit(d)}
              className="flex h-14 items-center justify-center rounded-2xl bg-white/10 text-lg font-extrabold text-white transition hover:bg-white/20 active:scale-95 disabled:opacity-40"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={checking || cooldownLeft > 0 || digits.length === 0}
            onClick={handleBackspace}
            aria-label="Effacer"
            className="flex h-14 items-center justify-center rounded-2xl bg-white/5 text-pink-200 transition hover:bg-white/15 active:scale-95 disabled:opacity-30"
          >
            <Delete className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={checking || cooldownLeft > 0}
            onClick={() => handleDigit('0')}
            className="flex h-14 items-center justify-center rounded-2xl bg-white/10 text-lg font-extrabold text-white transition hover:bg-white/20 active:scale-95 disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            disabled={checking || cooldownLeft > 0 || digits.length < 4}
            onClick={() => void handleSubmit()}
            className="flex h-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F04F8B] to-[#C81D63] text-xs font-extrabold text-white shadow-md transition active:scale-95 disabled:opacity-40"
          >
            {checking ? '...' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}
