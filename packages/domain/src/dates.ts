const DAY_MS = 86_400_000;

export function dateToEpochDay(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new Error(`Invalid ISO date: ${date}`);
  }

  const value = Date.UTC(year, month - 1, day) / DAY_MS;
  if (!Number.isInteger(value) || epochDayToDate(value) !== date) {
    throw new Error(`Invalid ISO date: ${date}`);
  }
  return value;
}

export function epochDayToDate(epochDay: number): string {
  return new Date(epochDay * DAY_MS).toISOString().slice(0, 10);
}

export function isWholeWeekStay(checkIn: string, checkOut: string): boolean {
  const nights = dateToEpochDay(checkOut) - dateToEpochDay(checkIn);
  return nights >= 7 && nights % 7 === 0;
}

export function nearestCalendarDay(day: string, spans: Iterable<{ start: string; endInclusive: string }>): string | null {
  const anchor = Date.parse(day);
  let nearest: string | null = null;
  let distance = Infinity;
  for (const { start, endInclusive } of spans) {
    const candidate = day < start ? start : day > endInclusive ? endInclusive : day;
    if (candidate < "0100-01-01" || candidate > "9999-12-30") continue;
    const gap = Math.abs(Date.parse(candidate) - anchor);
    if (gap < distance || (gap === distance && nearest !== null && candidate > nearest)) {
      nearest = candidate;
      distance = gap;
    }
  }
  return nearest;
}

export function enumerateNights(start: string, endExclusive: string): string[] {
  const first = dateToEpochDay(start);
  const end = dateToEpochDay(endExclusive);
  if (first >= end) throw new Error("endExclusive must be later than start");

  return Array.from({ length: end - first }, (_, offset) =>
    epochDayToDate(first + offset),
  );
}
