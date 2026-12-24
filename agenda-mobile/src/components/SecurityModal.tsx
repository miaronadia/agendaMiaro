import { useState } from 'react';
import { Lock, ShieldCheck, ShieldOff, X } from 'lucide-react';
import type { AgendaSettings } from '../types/agenda';
import { hashPin, validatePinFormat, verifyPin } from '../services/cryptoService';

interface SecurityModalProps {
  settings: AgendaSettings;
  onUpdateSettings: (patch: Partial<AgendaSettings>) => Promise<void>;
  onLockNow: () => void;
  onClose: () => void;
  onStatus: (msg: string) => void;
}

const AUTO_LOCK_OPTIONS: Array<{ value: 0 | 60 | 300 | -1; label: string }> = [
  { value: 0, label: 'Immédiatement en quittant l’app' },
  { value: 60, label: 'Après 1 minute en arrière-plan' },
  { value: 300, label: 'Après 5 minutes en arrière-plan' },
  { value: -1, label: 'Manuel uniquement' },
];

export function SecurityModal({
  settings,
  onUpdateSettings,
  onLockNow,
  onClose,
  onStatus,
}: SecurityModalProps) {
  const pinEnabled = Boolean(settings.pin_enabled && settings.pin_hash && settings.pin_salt);
  const autoLockSec = (settings.pin_auto_lock_sec ?? 0) as 0 | 60 | 300 | -1;

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [mode, setMode] = useState<'idle' | 'enable' | 'change' | 'disable'>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetFields = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setError(null);
    setMode('idle');
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validatePinFormat(newPin)) {
      setError('Le code PIN doit contenir entre 4 et 8 chiffres.');
      return;
    }
    if (newPin !== confirmPin) {
      setError('Les deux codes PIN ne correspondent pas.');
      return;
    }
    setBusy(true);
    try {
      const { hashHex, saltHex, iterations } = await hashPin(newPin);
      await onUpdateSettings({
        pin_enabled: true,
        pin_hash: hashHex,
        pin_salt: saltHex,
        pin_iterations: iterations,
        pin_auto_lock_sec: autoLockSec,
      });
      resetFields();
      onStatus('Verrouillage par code PIN activé.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur activation PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const ok = await verifyPin(
        currentPin,
        settings.pin_salt || '',
        settings.pin_hash || '',
        settings.pin_iterations || undefined,
      );
      if (!ok) {
        setError('Code PIN actuel incorrect.');
        return;
      }
      if (!validatePinFormat(newPin)) {
        setError('Le nouveau code PIN doit contenir entre 4 et 8 chiffres.');
        return;
      }
      if (newPin !== confirmPin) {
        setError('Les deux nouveaux codes PIN ne correspondent pas.');
        return;
      }
      const { hashHex, saltHex, iterations } = await hashPin(newPin);
      await onUpdateSettings({
        pin_enabled: true,
        pin_hash: hashHex,
        pin_salt: saltHex,
        pin_iterations: iterations,
      });
      resetFields();
      onStatus('Code PIN modifié.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const ok = await verifyPin(
        currentPin,
        settings.pin_salt || '',
        settings.pin_hash || '',
        settings.pin_iterations || undefined,
      );
      if (!ok) {
        setError('Code PIN actuel incorrect.');
        return;
      }
      await onUpdateSettings({
        pin_enabled: false,
        pin_hash: null,
        pin_salt: null,
        pin_iterations: null,
      });
      resetFields();
      onStatus('Verrouillage par code PIN désactivé.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="agenda-card max-h-[90vh] w-full max-w-md overflow-y-auto p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FFE4F0] text-[#BE185D] dark:bg-pink-950/70 dark:text-pink-200">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <h4 className="text-base font-extrabold text-[#3D1828] dark:text-pink-100">
              Confidentialité &amp; Code PIN
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-pink-50 text-[#831843] dark:bg-pink-950/60 dark:text-pink-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Statut actuel */}
        <div className="agenda-subcard p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-[#3D1828] dark:text-pink-100">
              Verrouillage par PIN
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                pinEnabled
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {pinEnabled ? 'Activé' : 'Désactivé'}
            </span>
          </div>

          {pinEnabled && (
            <label className="block space-y-1">
              <span className="font-bold text-[#6E2346] dark:text-pink-200">
                Verrouillage automatique
              </span>
              <select
                value={autoLockSec}
                onChange={(e) =>
                  void onUpdateSettings({
                    pin_auto_lock_sec: Number(e.target.value) as 0 | 60 | 300 | -1,
                  })
                }
                className="min-h-[40px] w-full rounded-xl border border-pink-200/80 bg-white px-3 py-1.5 text-xs font-semibold text-[#3D1828] dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
              >
                {AUTO_LOCK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {mode === 'idle' && (
            <div className="flex flex-wrap gap-2 pt-1">
              {!pinEnabled ? (
                <button
                  type="button"
                  onClick={() => setMode('enable')}
                  className="agenda-pill-btn min-h-[38px]"
                >
                  <Lock className="h-3.5 w-3.5" /> Activer un code PIN
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLockNow();
                    }}
                    className="agenda-pill-btn min-h-[38px]"
                  >
                    <Lock className="h-3.5 w-3.5" /> Verrouiller maintenant
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('change')}
                    className="agenda-soft-pill min-h-[38px]"
                  >
                    Changer le PIN
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('disable')}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                  >
                    <ShieldOff className="h-3.5 w-3.5" /> Désactiver
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Formulaire activer */}
        {mode === 'enable' && (
          <form onSubmit={handleEnable} className="agenda-subcard p-3.5 space-y-2.5 text-xs">
            <p className="font-extrabold text-[#3D1828] dark:text-pink-100">
              Nouveau code PIN (4 à 8 chiffres)
            </p>
            <input
              type="password"
              inputMode="numeric"
              pattern="\d*"
              maxLength={8}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Code PIN"
              required
              className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-bold tracking-widest dark:border-pink-900 dark:bg-[#1B0D15]"
            />
            <input
              type="password"
              inputMode="numeric"
              pattern="\d*"
              maxLength={8}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Confirmer le code PIN"
              required
              className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-bold tracking-widest dark:border-pink-900 dark:bg-[#1B0D15]"
            />
            {error && <p className="font-bold text-rose-700 dark:text-rose-300">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={resetFields} className="agenda-soft-pill min-h-[36px]">
                Annuler
              </button>
              <button type="submit" disabled={busy} className="agenda-pill-btn min-h-[36px]">
                {busy ? 'Enregistrement...' : 'Activer'}
              </button>
            </div>
          </form>
        )}

        {/* Formulaire changer */}
        {mode === 'change' && (
          <form onSubmit={handleChange} className="agenda-subcard p-3.5 space-y-2.5 text-xs">
            <p className="font-extrabold text-[#3D1828] dark:text-pink-100">Changer le code PIN</p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
              placeholder="PIN actuel"
              required
              className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-bold tracking-widest dark:border-pink-900 dark:bg-[#1B0D15]"
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Nouveau PIN (4 à 8 chiffres)"
              required
              className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-bold tracking-widest dark:border-pink-900 dark:bg-[#1B0D15]"
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Confirmer nouveau PIN"
              required
              className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-bold tracking-widest dark:border-pink-900 dark:bg-[#1B0D15]"
            />
            {error && <p className="font-bold text-rose-700 dark:text-rose-300">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={resetFields} className="agenda-soft-pill min-h-[36px]">
                Annuler
              </button>
              <button type="submit" disabled={busy} className="agenda-pill-btn min-h-[36px]">
                {busy ? 'Mise à jour...' : 'Modifier'}
              </button>
            </div>
          </form>
        )}

        {/* Formulaire désactiver */}
        {mode === 'disable' && (
          <form onSubmit={handleDisable} className="agenda-subcard p-3.5 space-y-2.5 text-xs">
            <p className="font-extrabold text-[#3D1828] dark:text-pink-100">
              Confirmer la désactivation
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
              placeholder="PIN actuel"
              required
              className="min-h-[42px] w-full rounded-xl border border-pink-200 bg-white px-3 text-sm font-bold tracking-widest dark:border-pink-900 dark:bg-[#1B0D15]"
            />
            {error && <p className="font-bold text-rose-700 dark:text-rose-300">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={resetFields} className="agenda-soft-pill min-h-[36px]">
                Annuler
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[36px] rounded-full bg-rose-600 px-4 py-1.5 text-xs font-bold text-white"
              >
                Désactiver
              </button>
            </div>
          </form>
        )}

        {/* Explication honnête de sécurité */}
        <div className="space-y-2 rounded-2xl border border-pink-200/80 bg-[#FFF8FB] p-3.5 text-[11px] leading-relaxed text-[#4A192C] dark:border-pink-900/50 dark:bg-[#1B0D15] dark:text-pink-100">
          <p className="font-extrabold text-[#831843] dark:text-pink-200">
            Ce que le code PIN protège :
          </p>
          <ul className="list-disc pl-4 space-y-0.5">
            <li>L&apos;ouverture et l&apos;affichage de tes notes, photos, vidéos, vocaux et événements si quelqu&apos;un prend ton téléphone déverrouillé.</li>
            <li>Le code est haché localement (PBKDF2-SHA256) : il n&apos;est jamais enregistré en clair.</li>
            <li>Une alarme qui sonne reste arrêtable sans afficher le contenu privé.</li>
          </ul>
          <p className="pt-1 font-extrabold text-amber-800 dark:text-amber-300">
            Ce qu&apos;il ne protège pas :
          </p>
          <ul className="list-disc pl-4 space-y-0.5">
            <li>Les données brutes dans le navigateur/système face à un accès avancé (outils développeur, téléphone rooté) — le PIN est un écran de verrouillage, pas un chiffrement de toute la base IndexedDB.</li>
            <li>Une sauvegarde <strong>non chiffrée</strong> : utilise toujours un mot de passe pour chiffrer tes sauvegardes ZIP (AES-256-GCM).</li>
            <li>Aucun envoi en ligne : si tu oublies ton PIN, il n&apos;y a pas de réinitialisation par e-mail.</li>
          </ul>
          <p className="pt-1 text-[#6E2346] dark:text-pink-200/80">
            Stockage privé : aucune image, vidéo ni aucun vocal n&apos;est copié automatiquement dans
            la galerie ou le stockage partagé du téléphone.
          </p>
        </div>
      </div>
    </div>
  );
}
