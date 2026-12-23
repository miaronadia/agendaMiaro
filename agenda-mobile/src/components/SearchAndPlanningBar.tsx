import { useEffect, useState } from 'react';
import { CalendarSearch, Clock, Search, Sparkles, X } from 'lucide-react';
import { listUpcomingPlannedDays, searchAgendaAll } from '../services/agendaStore';
import type { AgendaSearchResult } from '../types/agenda';

interface SearchAndPlanningBarProps {
  todayIso: string;
  refreshToken: number;
  onJumpToDate: (isoDate: string) => void;
}

function formatDateFr(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function SearchAndPlanningBar({
  todayIso,
  refreshToken,
  onJumpToDate,
}: SearchAndPlanningBarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AgendaSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [pickDate, setPickDate] = useState('');
  const [upcoming, setUpcoming] = useState<Array<{ date: string; preview: string; count: number }>>(
    [],
  );

  useEffect(() => {
    let active = true;
    listUpcomingPlannedDays(todayIso, 5)
      .then((rows) => {
        if (active) setUpcoming(rows);
      })
      .catch(() => {
        // ignorer
      });
    return () => {
      active = false;
    };
  }, [todayIso, refreshToken]);

  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      setResults([]);
      setHasSearched(false);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const id = setTimeout(async () => {
      try {
        const res = await searchAgendaAll(clean, todayIso);
        if (!cancelled) {
          setResults(res.results);
          setHasSearched(true);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, todayIso, refreshToken]);

  const relationBadge = (rel: AgendaSearchResult['relation']) => {
    if (rel === 'today') {
      return (
        <span className="rounded-full bg-pink-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
          Aujourd&apos;hui
        </span>
      );
    }
    if (rel === 'future') {
      return (
        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200">
          À venir
        </span>
      );
    }
    return (
      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-700 dark:bg-stone-800 dark:text-stone-200">
        Passé
      </span>
    );
  };

  return (
    <div className="agenda-card p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex min-w-[200px] flex-1 items-center rounded-full border border-pink-200/80 bg-[#FFF8FB] px-3.5 py-1.5 dark:border-pink-900/50 dark:bg-[#1B0D15]">
          <Search className="mr-2 h-4 w-4 shrink-0 text-[#BE185D] dark:text-pink-300" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un mot-clé ou une date (ex : 18/01/2026)..."
            aria-label="Rechercher par date ou mot-clé"
            className="min-h-[32px] w-full min-w-0 bg-transparent text-xs font-semibold text-[#3D1828] placeholder:font-medium placeholder:text-[#A38492] focus:outline-none dark:text-pink-50"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#9D7888] hover:bg-pink-100 dark:hover:bg-pink-950"
              title="Effacer la recherche"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <label className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-pink-200/80 bg-white/90 px-3 py-1 text-xs font-bold text-[#6E2346] dark:border-pink-900/50 dark:bg-[#2C1623] dark:text-pink-100">
          <CalendarSearch className="h-4 w-4 shrink-0 text-[#BE185D] dark:text-pink-300" />
          <span className="hidden sm:inline">Aller à :</span>
          <input
            type="date"
            value={pickDate}
            onChange={(e) => {
              const val = e.target.value;
              setPickDate(val);
              if (val) {
                onJumpToDate(val);
                setPickDate('');
              }
            }}
            aria-label="Choisir une date précise"
            className="bg-transparent text-xs font-extrabold focus:outline-none"
          />
        </label>
      </div>

      {/* Résultats de recherche */}
      {(searching || hasSearched) && (
        <div className="space-y-1.5 rounded-2xl border border-pink-100 bg-[#FFF8FB] p-3 dark:border-pink-900/40 dark:bg-[#1B0D15]">
          {searching ? (
            <p className="text-xs font-semibold text-[#8B6B79] dark:text-pink-200/70">
              Recherche en cours...
            </p>
          ) : results.length === 0 ? (
            <p className="text-xs font-semibold text-[#8B6B79] dark:text-pink-200/70">
              Aucun résultat trouvé pour « {query} ».
            </p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              <p className="text-[11px] font-extrabold text-[#BE185D] dark:text-pink-300">
                {results.length} résultat(s) — clique pour ouvrir le jour :
              </p>
              {results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    onJumpToDate(r.date);
                    setQuery('');
                  }}
                  className="w-full rounded-xl border border-pink-100 bg-white p-2.5 text-left transition hover:border-pink-300 hover:bg-pink-50/60 dark:border-pink-900/40 dark:bg-[#27141F] dark:hover:bg-pink-950/50"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold text-[#831843] dark:text-pink-200">
                      {formatDateFr(r.date)}
                    </span>
                    {relationBadge(r.relation)}
                    <span className="text-[10px] font-bold text-[#8B6B79] dark:text-pink-200/70">
                      • {r.label}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs font-medium text-[#3D1828] dark:text-pink-50">
                    {r.snippet}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Aperçu discret des prochains jours déjà planifiés */}
      {!query && upcoming.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#6D28D9] dark:text-indigo-300">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Prochains jours déjà planifiés :</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {upcoming.map((u) => (
              <button
                key={u.date}
                type="button"
                onClick={() => onJumpToDate(u.date)}
                className="inline-flex max-w-full items-start gap-1.5 rounded-2xl border border-indigo-200/80 bg-indigo-50/80 px-3 py-1.5 text-left text-[11px] font-semibold text-indigo-950 transition hover:bg-indigo-100 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-100"
              >
                <Clock className="mt-0.5 h-3 w-3 shrink-0 text-indigo-500" />
                <span className="break-words [overflow-wrap:anywhere]">
                  <strong>{formatDateFr(u.date)}</strong> : {u.preview}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
