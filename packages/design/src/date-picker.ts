export type PickerLevel = "day" | "month" | "year";
export type DatePickerProps = {
  label: string;
  value: string;
  today?: string | undefined;
  initialDate?: string | undefined;
  clearable?: boolean;
  showNextMonth?: boolean;
  onSelect: (date: string) => void;
  onClose: () => void;
};

// The staff calendars need a representable day after the last selectable night.
export const firstPickerDay = "0100-01-01";
export const lastPickerDay = "9999-12-30";
const utc = (day: string) => new Date(day + "T00:00:00Z");
const iso = (date: Date) => date.toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");

export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isPickerDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < firstPickerDay || day > lastPickerDay) return false;
  const date = utc(day);
  return Number.isFinite(date.getTime()) && iso(date) === day;
}

export function pickerStart({ value, initialDate, today = localToday() }: DatePickerProps) {
  return isPickerDay(value) ? value : initialDate && isPickerDay(initialDate) ? initialDate : today;
}

export function formatPickerDay(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(utc(day));
}

// Keep the focused day where possible, including when leaving a leap year.
export function movePicker(day: string, unit: PickerLevel, amount: number) {
  const date = utc(day);
  if (unit === "day") date.setUTCDate(date.getUTCDate() + amount);
  else {
    const wanted = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + amount * (unit === "month" ? 1 : 12), 1);
    const end = new Date(date);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    date.setUTCDate(Math.min(wanted, end.getUTCDate()));
  }
  if (date.getUTCFullYear() < 100) return firstPickerDay;
  if (date.getUTCFullYear() > 9999) return lastPickerDay;
  return iso(date) > lastPickerDay ? lastPickerDay : iso(date);
}

export function pickerPage(cursor: string, level: PickerLevel, locale: string) {
  const year = Number(cursor.slice(0, 4));
  const month = Number(cursor.slice(5, 7));
  const first = utc(cursor.slice(0, 7) + "-01");
  const offset = first.getUTCDay();
  const firstYear = year - (year - 100) % 12;
  const days = level === "day";
  const years = level === "year";
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
  const title = days ? format({ month: "long", year: "numeric" }).format(first)
    : years ? `${firstYear}–${Math.min(firstYear + 11, 9999)}` : String(year);
  const weekday = format({ weekday: "short" });
  const weekdays = days ? Array.from({ length: 7 }, (_, i) => weekday.format(Date.UTC(year, month - 1, 1 - offset + i))) : [];
  const long = format(days ? { dateStyle: "full" } : years ? { year: "numeric" } : { month: "long" });
  const short = format({ month: "short" });
  const unit = days ? "month" : "year";
  const step = years ? 12 : 1;
  const prefix = days ? 10 : years ? 4 : 7;
  const matches = (date: string, other: string) => date.slice(0, prefix) === other.slice(0, prefix);
  const page = (direction: number) => {
    const next = movePicker(cursor, unit, step * direction);
    return years ? (firstYear + step * direction < 100 || firstYear + step * direction > 9999 ? null : next)
      : next.slice(0, days ? 7 : 4) === cursor.slice(0, days ? 7 : 4) ? null : next;
  };
  // Six rows keep the arrows and footer still when moving between months.
  const cells = Array.from({ length: days ? 42 : 12 }, (_, i) => {
    const date = new Date(first);
    if (days) date.setUTCDate(i + 1 - offset);
    else if (years) date.setUTCFullYear(firstYear + i);
    else date.setUTCMonth(i);
    if (date.getUTCFullYear() < 100 || date.getUTCFullYear() > 9999 || iso(date) > lastPickerDay) return null;
    const value = days ? iso(date) : movePicker(cursor, level, years ? firstYear + i - year : i + 1 - month);
    return {
      value, label: long.format(date),
      text: days ? String(date.getUTCDate()) : years ? String(firstYear + i) : short.format(date),
      outside: days && date.getUTCMonth() + 1 !== month,
    };
  });
  return {
    title, weekdays, cells, matches, columns: days ? 7 : 3, previous: page(-1), next: page(1),
    previousLabel: days ? "Previous month" : years ? "Previous 12 years" : "Previous year",
    nextLabel: days ? "Next month" : years ? "Next 12 years" : "Next year",
    up: days ? "month" : "year", down: years ? "month" : "day",
  } as const;
}

export function pickerView(cursor: string, level: PickerLevel, locale: string, showNextMonth = false) {
  let primary = pickerPage(cursor, level, locale);
  if (!showNextMonth || level !== "day") return { primary, following: null, next: primary.next };
  // The last pair ends at the upper date limit.
  if (!primary.next && primary.previous) primary = pickerPage(primary.previous, level, locale);
  const following = primary.next ? pickerPage(primary.next, level, locale) : null;
  return { primary, following, next: following?.next ? primary.next : null };
}
