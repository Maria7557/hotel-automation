import type { CalendarRange } from "@hotel/contracts";
import { firstPickerDay as firstDay, lastPickerDay as lastDay, movePicker } from "@hotel/design";
import { dateToEpochDay, epochDayToDate } from "@hotel/domain";

export type CalendarView = "day" | "week" | "twoWeeks" | "month" | "fourMonths";
export type Period = CalendarRange & { view: CalendarView; day: string };
export { firstDay, lastDay };

export function isWeeklyView(view: CalendarView) {
  return view === "week" || view === "twoWeeks";
}

export function shiftDate(date: string, days: number) {
  return epochDayToDate(dateToEpochDay(date) + days);
}

function monthStart(date: string) {
  return date.slice(0, 7) + "-01";
}

function monthPeriod(view: "month" | "fourMonths", start: string, day: string): Period {
  const months = view === "fourMonths" ? 4 : 1;
  const endExclusive = movePicker(start, "month", months);
  // Keep the entire last page visible even when the picker is in December 9999.
  if (endExclusive === lastDay) {
    return { view, start: monthStart(movePicker(lastDay, "month", 1 - months)), endExclusive: shiftDate(lastDay, 1), day };
  }
  return { view, start, endExclusive, day };
}

export function periodFor(view: CalendarView, day: string): Period {
  if (view === "month" || view === "fourMonths") return monthPeriod(view, monthStart(day), day);
  if (view === "day") return { view, day, start: day, endExclusive: shiftDate(day, 1) };
  // Week views start on Sunday and are clipped at the date picker limits.
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  const start = movePicker(day, "day", -weekday);
  const saturday = movePicker(day, "day", (view === "twoWeeks" ? 13 : 6) - weekday);
  return { view, day, start, endExclusive: shiftDate(saturday, 1) };
}

export function adjacentPeriod({ start, endExclusive, view, day }: Period, direction: -1 | 1): Period | null {
  if (view === "twoWeeks") {
    if (direction === -1 && start <= firstDay) return null;
    // At the earliest date the grid can start midweek. Step from its Sunday.
    const weekday = new Date(start + "T00:00:00Z").getUTCDay();
    const sunday = dateToEpochDay(start) + direction * 7 - weekday;
    if (sunday > dateToEpochDay(lastDay)) return null;
    const target = periodFor(view, epochDayToDate(Math.max(sunday, dateToEpochDay(firstDay))));
    return { ...target, day: movePicker(day, "day", direction * 7) };
  }
  if (direction === 1 ? endExclusive > lastDay : start <= firstDay) return null;
  if (view === "month" || view === "fourMonths") {
    const months = direction * (view === "fourMonths" ? 4 : 1);
    return monthPeriod(view, movePicker(start, "month", months), movePicker(day, "month", months));
  }
  return periodFor(view, movePicker(day, "day", direction * (view === "week" ? 7 : 1)));
}

// Each grid counts from day one, but the room nights span the entire period.
export function calendarMonths(dates: string[]) {
  const months: { offset: number; dates: string[] }[] = [];
  dates.forEach((date, offset) => {
    if (offset === 0 || date.endsWith("-01")) months.push({ offset, dates: [] });
    months[months.length - 1]!.dates.push(date);
  });
  return months;
}

// The scrolling month starts on Sunday when a complete week fits inside the month.
export function monthStripStart(day: string, daysInMonth: number, direction?: -1 | 1) {
  const index = Number(day.slice(-2)) - 1;
  const sunday = index - new Date(day + "T00:00:00Z").getUTCDay();
  // After a partial week at either end, return to the nearest Sunday.
  const delta = direction === 1 ? 7 : direction === -1 && index === sunday ? -7 : 0;
  return Math.max(0, Math.min(sunday + delta, daysInMonth - 7));
}

// getUTCDay starts at Sunday. Padding stays outside the API range.
export function monthRows(dates: string[]) {
  const offset = new Date(dates[0]! + "T00:00:00Z").getUTCDay();
  const rows = Math.ceil((offset + dates.length) / 7);
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 7 }, (_, column) => dates[row * 7 + column - offset]));
}
