import type { AgendaReminder } from '../types/agenda';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function escapeIcsText(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function formatIcsLocalDateTime(isoLocal: string): string {
  // Attend 'YYYY-MM-DDTHH:MM' -> 'YYYYMMDDTHHMMSS'
  const clean = isoLocal.replace(/[^0-9]/g, '');
  if (clean.length >= 12) {
    return `${clean.slice(0, 8)}T${clean.slice(8, 12)}00`;
  }
  const now = new Date();
  return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}T${pad2(
    now.getHours(),
  )}${pad2(now.getMinutes())}00`;
}

function formatIcsUtcStamp(isoOrNow?: string): string {
  const dt = isoOrNow ? new Date(isoOrNow) : new Date();
  const safe = Number.isNaN(dt.getTime()) ? new Date() : dt;
  return (
    `${safe.getUTCFullYear()}${pad2(safe.getUTCMonth() + 1)}${pad2(safe.getUTCDate())}` +
    `T${pad2(safe.getUTCHours())}${pad2(safe.getUTCMinutes())}${pad2(safe.getUTCSeconds())}Z`
  );
}

function computeNextSundayDate(timeStr: string): string {
  const now = new Date();
  const [hh, mm] = (timeStr || '19:00').split(':').map((x) => Number(x) || 0);
  const daysToSun = (7 - now.getDay()) % 7;
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysToSun, hh, mm, 0);
  if (target <= now) {
    target.setDate(target.getDate() + 7);
  }
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}T${pad2(
    hh,
  )}:${pad2(mm)}`;
}

function computeNextDailyDate(timeStr: string): string {
  const now = new Date();
  const [hh, mm] = (timeStr || '09:00').split(':').map((x) => Number(x) || 0);
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
  if (target <= now) {
    target.setDate(target.getDate() + 1);
  }
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}T${pad2(
    hh,
  )}:${pad2(mm)}`;
}

export function generateRemindersIcs(
  reminders: AgendaReminder[],
  calendarName = 'Mon Agenda MIARO',
): string {
  const active = reminders.filter((r) => !r.is_archived);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Agenda MIARO//Offline PWA//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const rem of active) {
    const uid = `${rem.uid}@agenda-miaro.local`;
    let dtStartRaw = rem.remind_at;
    if (rem.recurrence === 'weekly_sunday') {
      dtStartRaw = rem.remind_at || computeNextSundayDate(rem.recurrence_time || '19:00');
    } else if (rem.recurrence === 'daily') {
      dtStartRaw = rem.remind_at || computeNextDailyDate(rem.recurrence_time || '09:00');
    }
    if (!dtStartRaw) continue;

    const dtStart = formatIcsLocalDateTime(dtStartRaw);
    const dtStamp = formatIcsUtcStamp(rem.created_at);
    const triggerMin = Math.max(0, Number(rem.minutes_before || 0));
    const triggerSpec = triggerMin > 0 ? `-PT${triggerMin}M` : '-PT0M';

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART:${dtStart}`);
    lines.push('DURATION:PT15M');
    lines.push(`SUMMARY:${escapeIcsText(rem.title)}`);

    if (rem.recurrence === 'daily') {
      lines.push('RRULE:FREQ=DAILY');
    } else if (rem.recurrence === 'weekly_sunday') {
      lines.push('RRULE:FREQ=WEEKLY;BYDAY=SU');
    }

    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsText(rem.title)}`);
    lines.push(`TRIGGER:${triggerSpec}`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
