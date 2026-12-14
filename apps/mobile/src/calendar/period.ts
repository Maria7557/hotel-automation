import type { CalendarRange } from "@hotel/contracts";
import { dateToEpochDay, epochDayToDate } from "@hotel/domain";

export type CalendarView = "day" | "week" | "month";
export type Period = CalendarRange & { view: CalendarView; day: string };
export const firstDay = "0100-01-01";
export const lastDay = "9999-12-30"; // The API also needs a representable exclusive end.

export function shiftDate(date: string, days: number) {
  return epochDayToDate(dateToEpochDay(date) + days);
}

function monthStart(date: string) {
  return date.slice(0, 7) + "-01";
}

export function periodFor(view: CalendarView, day: string): Period {
  if (view === "month") {
    const start = monthStart(day);
    const endExclusive = start === "9999-12-01" ? "9999-12-31" : monthStart(shiftDate(start, 31));
    return { view, start, endExclusive, day };
  }
  const start = view === "week" && day > "9999-12-24" ? "9999-12-24" : day;
  return { view, day, start, endExclusive: shiftDate(start, view === "week" ? 7 : 1) };
}

export function adjacentPeriod({ start, endExclusive, view, day }: Period, direction: -1 | 1): Period | null {
  if (direction === 1 ? endExclusive > lastDay : start <= firstDay) return null;
  if (view === "month") {
    const next = periodFor(view, direction === 1 ? endExclusive : shiftDate(start, -1));
    const sameDay = next.start.slice(0, 8) + day.slice(-2);
    const last = shiftDate(next.endExclusive, -1);
    return { ...next, day: sameDay <= last ? sameDay : last };
  }
  const step = direction * (view === "week" ? 7 : 1);
  if (view === "week" && (direction === 1 ? endExclusive > "9999-12-24" : start < "0100-01-08")) return null;
  return { ...periodFor(view, shiftDate(start, step)), day: shiftDate(day, step) };
}

// Monday first, as in the rate calendar. Padding stays outside the API range.
export function monthRows(dates: string[]) {
  const offset = (new Date(dates[0]! + "T00:00:00Z").getUTCDay() + 6) % 7;
  const rows = Math.ceil((offset + dates.length) / 7);
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 7 }, (_, column) => dates[row * 7 + column - offset]));
}
