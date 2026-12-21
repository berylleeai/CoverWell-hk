// Makes a calendar file (.ics). The phone or computer then gives the alert, so the app needs no server for it.

export interface CalendarEvent {
  title: string;
  text: string;
  /** YYYY-MM-DD and HH:MM, in Hong Kong time. */
  date: string;
  time: string;
  id: string;
}

export function calendarFile({ title, text, date, time, id }: CalendarEvent, now: Date): string {
  const start = new Date(`${date}T${time}:00+08:00`);
  const end = new Date(start.getTime() + 15 * 60_000);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CoverWell HK//Reminder//EN',
    'BEGIN:VEVENT',
    `UID:${id}@coverwell.example`,
    `DTSTAMP:${utc(now)}`,
    `DTSTART:${utc(start)}`,
    `DTEND:${utc(end)}`,
    `SUMMARY:${escape(title)}`,
    `DESCRIPTION:${escape(text)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escape(title)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map(fold)
    .join('\r\n')
    .concat('\r\n');
}

function utc(date: Date): string {
  return date.toISOString().replace(/[-:]|\.\d{3}/g, '');
}

function escape(text: string): string {
  return text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
}

/** A line may hold 75 bytes, and a Chinese character takes three. The rest continues on the next line. */
function fold(line: string): string {
  const parts = [''];
  let bytes = 0;
  for (const ch of line) {
    const size = new TextEncoder().encode(ch).length;
    if (bytes + size > 73) {
      parts.push('');
      bytes = 0;
    }
    parts[parts.length - 1] += ch;
    bytes += size;
  }
  return parts.join('\r\n ');
}
