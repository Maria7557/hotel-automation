import { locale, t } from "../i18n";
import type { CalendarView } from "./period";

export function displayDate(date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat(locale(), { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export function scheduleStayDates(checkIn: string, checkOut: string) {
  const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
  if (!Number.isFinite(nights)) return { nights: 0, label: t("Dates unavailable") };
  const crossesYear = checkIn.slice(0, 4) !== checkOut.slice(0, 4);
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: crossesYear ? "numeric" : undefined };
  const start = displayDate(checkIn, checkIn.slice(0, 7) === checkOut.slice(0, 7) ? { day: "numeric" } : options);
  const label = `${t("{{count}} night", { count: nights })} · ${start} – ${displayDate(checkOut, options)}`;
  return { nights, label };
}

// Use the hotel's local year and label each non-current year only once.
export function periodLabel(view: CalendarView, start: string, last: string, today: string) {
  const year = (date: string) => date.slice(0, 4);
  const endYear: Intl.DateTimeFormatOptions = year(last) === year(today) ? {} : { year: "numeric" };
  if (view === "month") return displayDate(start, { month: "long", ...endYear });
  const parts: Intl.DateTimeFormatOptions = view === "fourMonths" ? { month: "short" } : { day: "numeric", month: "short" };
  const end = displayDate(last, { ...parts, ...endYear });
  if (view === "day") return end;
  if (start.slice(0, 7) === last.slice(0, 7)) return displayDate(start, { day: "numeric" }) + " – " + end;
  const showFirstYear = year(start) !== year(today) && year(start) !== year(last);
  const first = displayDate(start, { ...parts, ...(showFirstYear ? { year: "numeric" } : {}) });
  if (view === "fourMonths") return first.replace(" ", "\u00a0") + " – " + end.replace(" ", "\u00a0");
  return first + " – " + end;
}
