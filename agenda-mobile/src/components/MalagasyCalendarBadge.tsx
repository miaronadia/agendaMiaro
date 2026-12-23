import { useMemo } from 'react';
import { Sparkles, Moon } from 'lucide-react';
import { getMalagasyDayInfo } from '../services/malagasyCalendar';

interface MalagasyCalendarBadgeProps {
  isoDate: string;
}

function getQualityBadgeClasses(quality: string, isHaravoana: boolean): string {
  if (isHaravoana) {
    return 'bg-white/90 text-[#9D174D] border-amber-300/80 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-500/60';
  }
  const q = quality.toLowerCase();
  if (q.includes('mamelana')) {
    return 'bg-violet-50 text-violet-800 border-violet-200/80 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-800/50';
  }
  if (q.includes('mamoa')) {
    return 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800/50';
  }
  if (q.includes('mamody')) {
    return 'bg-sky-50 text-sky-800 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800/50';
  }
  return 'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800/50';
}

export function MalagasyCalendarBadge({ isoDate }: MalagasyCalendarBadgeProps) {
  const info = useMemo(() => getMalagasyDayInfo(isoDate), [isoDate]);
  const { cycle, moonPhase, illuminationPct } = info;

  return (
    <div
      className={`rounded-[20px] p-3.5 transition border ${
        cycle.isHaravoana
          ? 'bg-gradient-to-r from-[#FFF7DB] via-[#FFE8F1] to-[#FFF1C2] border-amber-300 shadow-[0_8px_22px_-8px_rgba(217,119,6,0.35)] ring-2 ring-amber-300/70 dark:from-[#4A2D12]/80 dark:via-[#4A1731]/80 dark:to-[#3D250F]/80 dark:border-amber-500/60 dark:ring-amber-500/40'
          : 'bg-[#FFF8FB]/95 border-pink-100/80 dark:bg-[#2D1724]/90 dark:border-pink-900/35'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#9D174D] dark:text-pink-300">
              Tonon&apos;andro Malagasy
            </span>
            {cycle.isHaravoana && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
                <Sparkles className="h-3 w-3" /> Haravoana
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-sm font-extrabold break-words ${
                cycle.isHaravoana
                  ? 'text-[#92400E] dark:text-amber-200'
                  : 'text-[#3D1828] dark:text-pink-50'
              }`}
            >
              {cycle.name}
            </span>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold break-words ${getQualityBadgeClasses(
                cycle.quality,
                cycle.isHaravoana,
              )}`}
            >
              {cycle.quality}
            </span>
            <span className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/70">
              Jour {cycle.index + 1}/28
            </span>
          </div>
        </div>

        {/* Phase de lune (calcul astronomique à l'heure de Madagascar) */}
        <div className="min-w-0 shrink-0">
          {moonPhase ? (
            <div className="inline-flex items-center gap-2 rounded-2xl border border-indigo-200/80 bg-indigo-50/95 px-3 py-2 text-indigo-950 shadow-sm dark:border-indigo-700/60 dark:bg-indigo-950/70 dark:text-indigo-100">
              <span className="text-xl leading-none" aria-label={moonPhase.frenchName}>
                {moonPhase.symbol}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold leading-tight break-words">
                  {moonPhase.malagasyName}
                </p>
                <p className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-200/80">
                  {moonPhase.frenchName} • {moonPhase.madagascarTime} (Madagascar)
                </p>
              </div>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-pink-100 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-[#7A5164] dark:border-pink-900/40 dark:bg-[#1E0F18] dark:text-pink-200/80">
              <Moon className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
              <span>Lune : {illuminationPct} % éclairée</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
