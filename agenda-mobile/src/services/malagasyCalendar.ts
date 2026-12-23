import * as Astronomy from 'astronomy-engine';

export interface MalagasyDayCycleEntry {
  index: number;
  name: string;
  quality: string;
  isHaravoana: boolean;
}

export type MalagasyMoonPhaseId =
  | 'new_moon'
  | 'first_quarter'
  | 'full_moon'
  | 'last_quarter';

export interface MalagasyMoonPhaseInfo {
  id: MalagasyMoonPhaseId;
  malagasyName: string;
  frenchName: string;
  symbol: string;
  madagascarTime: string; // HH:MM
  madagascarDate: string; // YYYY-MM-DD
  utcIso: string;
}

export interface MalagasyDayInfo {
  date: string;
  cycle: MalagasyDayCycleEntry;
  moonPhase: MalagasyMoonPhaseInfo | null;
  illuminationPct: number;
  phaseAngleDeg: number;
}

export const MADAGASCAR_TIMEZONE = 'Indian/Antananarivo';

/** Repère officiel du cycle : 18 janvier 2026 = Haravoana */
export const HARAVOANA_ANCHOR_DATE = '2026-01-18';

/** Cycle de 28 jours dans l'ordre exact à partir de Haravoana */
export const MALAGASY_28_DAY_CYCLE: ReadonlyArray<{ name: string; quality: string }> = [
  { name: 'Haravoana', quality: 'Mandravina' },
  { name: 'Soambola', quality: 'Mamoa' },
  { name: 'Alaova', quality: 'Mamoa' },
  { name: 'Alakafaoro', quality: 'Mandravina' },
  { name: 'Adimizana', quality: 'Mandravina' },
  { name: 'Kiadidy', quality: 'Mandravina/Mamody' },
  { name: 'Alakarabo', quality: 'Mamody' },
  { name: 'Fananoreana', quality: 'Mamody' },
  { name: 'Alakaosy', quality: 'Mandravina' },
  { name: 'Sidina', quality: 'Mandravina' },
  { name: 'Beranomasy', quality: 'Mamoa' },
  { name: 'Tratsany', quality: 'Mamoa' },
  { name: 'Sandramody', quality: 'Mamody' },
  { name: 'Adalomanana', quality: 'Mamody' },
  { name: 'Fanadalo', quality: 'Mamody/Mandravina' },
  { name: 'Lohalohotsy', quality: 'Mandravina' },
  { name: 'Fanalohotsy', quality: 'Mandravina' },
  { name: 'Vavalahamady', quality: 'Mamoa' },
  { name: 'Handrony', quality: 'Mamoa' },
  { name: 'Soria', quality: 'Mamoa/Mandravina' },
  { name: 'Adaoro', quality: 'Mandravina' },
  { name: 'Faralahaka', quality: 'Mandravina' },
  { name: 'Raviny', quality: 'Mamody' },
  { name: 'Vavany', quality: 'Mamody' },
  { name: 'Vava asorota', quality: 'Mamelana' },
  { name: 'Hokony', quality: 'Mamelana' },
  { name: 'Hifiny', quality: 'Mamelana/Mandravina' },
  { name: 'Alahasaty', quality: 'Mandravina' },
];

const MOON_PHASE_DEFS: ReadonlyArray<{
  lon: number;
  id: MalagasyMoonPhaseId;
  malagasyName: string;
  frenchName: string;
  symbol: string;
}> = [
  {
    lon: 0,
    id: 'new_moon',
    malagasyName: 'Tsinambolana',
    frenchName: 'Nouvelle lune',
    symbol: '●',
  },
  {
    lon: 90,
    id: 'first_quarter',
    malagasyName: 'Tsinan-kerinandro',
    frenchName: 'Premier quartier',
    symbol: '☾',
  },
  {
    lon: 180,
    id: 'full_moon',
    malagasyName: 'Fenomanana',
    frenchName: 'Pleine lune',
    symbol: '☺',
  },
  {
    lon: 270,
    id: 'last_quarter',
    malagasyName: 'Herinandro sisa dia tsinana',
    frenchName: 'Dernier quartier',
    symbol: '☽',
  },
];

const dateFmtMada = new Intl.DateTimeFormat('en-CA', {
  timeZone: MADAGASCAR_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const timeFmtMada = new Intl.DateTimeFormat('fr-FR', {
  timeZone: MADAGASCAR_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function parseIsoDateUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

const ANCHOR_UTC_MS = parseIsoDateUtcMs(HARAVOANA_ANCHOR_DATE);
const MS_PER_DAY = 86_400_000;

export function getMadagascarDateIso(date: Date): string {
  return dateFmtMada.format(date);
}

export function getMadagascarTimeStr(date: Date): string {
  return timeFmtMada.format(date);
}

/**
 * Calcule le jour du cycle malgache de 28 jours pour une date ISO (YYYY-MM-DD).
 * Repère exact : 2026-01-18 = Haravoana (Mandravina).
 */
export function getMalagasyCycleDay(isoDate: string): MalagasyDayCycleEntry {
  const diffDays = Math.round((parseIsoDateUtcMs(isoDate) - ANCHOR_UTC_MS) / MS_PER_DAY);
  const idx = ((diffDays % 28) + 28) % 28;
  const item = MALAGASY_28_DAY_CYCLE[idx];
  return {
    index: idx,
    name: item.name,
    quality: item.quality,
    isHaravoana: idx === 0,
  };
}

/**
 * Calcule si une des 4 phases principales de la lune tombe ce jour-là
 * à l'heure locale de Madagascar (Indian/Antananarivo, UTC+3).
 */
export function getMadagascarMoonPhaseForDate(isoDate: string): MalagasyMoonPhaseInfo | null {
  const [y, m, d] = isoDate.split('-').map(Number);
  // Début et fin du jour en heure de Madagascar (UTC+3 : 00:00 EAT = 21:00 UTC la veille)
  // On cherche dans une fenêtre élargie de 2 jours pour ne rien manquer
  const searchStart = new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0));

  for (const def of MOON_PHASE_DEFS) {
    const result = Astronomy.SearchMoonPhase(def.lon, searchStart, 3);
    if (!result) continue;
    const madaDate = getMadagascarDateIso(result.date);
    if (madaDate === isoDate) {
      return {
        id: def.id,
        malagasyName: def.malagasyName,
        frenchName: def.frenchName,
        symbol: def.symbol,
        madagascarTime: getMadagascarTimeStr(result.date),
        madagascarDate: madaDate,
        utcIso: result.date.toISOString(),
      };
    }
  }
  return null;
}

/**
 * Cache annuel des phases lunaires pour rendre l'affichage du calendrier annuel instantané.
 */
const yearMoonCache = new Map<number, Map<string, MalagasyMoonPhaseInfo>>();

export function getYearMoonPhasesMap(year: number): Map<string, MalagasyMoonPhaseInfo> {
  const cached = yearMoonCache.get(year);
  if (cached) return cached;

  const map = new Map<string, MalagasyMoonPhaseInfo>();
  const startBase = new Date(Date.UTC(year - 1, 11, 20, 0, 0, 0));
  const endMs = Date.UTC(year + 1, 0, 5, 0, 0, 0);

  for (const def of MOON_PHASE_DEFS) {
    let cursor = startBase;
    for (let i = 0; i < 16; i++) {
      const res = Astronomy.SearchMoonPhase(def.lon, cursor, 40);
      if (!res) break;
      const ms = res.date.getTime();
      if (ms > endMs) break;
      const madaDate = getMadagascarDateIso(res.date);
      if (madaDate.startsWith(`${year}-`)) {
        map.set(madaDate, {
          id: def.id,
          malagasyName: def.malagasyName,
          frenchName: def.frenchName,
          symbol: def.symbol,
          madagascarTime: getMadagascarTimeStr(res.date),
          madagascarDate: madaDate,
          utcIso: res.date.toISOString(),
        });
      }
      cursor = new Date(ms + 15 * MS_PER_DAY);
    }
  }

  yearMoonCache.set(year, map);
  return map;
}

/**
 * Informations complètes du calendrier malgache pour une date ISO donnée (YYYY-MM-DD).
 */
export function getMalagasyDayInfo(isoDate: string): MalagasyDayInfo {
  const cycle = getMalagasyCycleDay(isoDate);
  const yearNum = Number(isoDate.slice(0, 4));
  const moonPhase = Number.isFinite(yearNum)
    ? getYearMoonPhasesMap(yearNum).get(isoDate) ?? null
    : getMadagascarMoonPhaseForDate(isoDate);

  // Illumination et angle à midi heure de Madagascar (09:00 UTC)
  const [y, m, d] = isoDate.split('-').map(Number);
  const noonMada = new Date(Date.UTC(y, m - 1, d, 9, 0, 0));
  const phaseAngleDeg = Astronomy.MoonPhase(noonMada);
  const illum = Astronomy.Illumination(Astronomy.Body.Moon, noonMada);

  return {
    date: isoDate,
    cycle,
    moonPhase,
    illuminationPct: Math.round(illum.phase_fraction * 100),
    phaseAngleDeg,
  };
}
