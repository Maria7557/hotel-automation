import { formatStaffDateRange } from "@hotel/design";
import { locale, t } from "../i18n";
import type { CalendarView } from "./period";

export function displayDate(date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat(locale(), { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export function hotelToday(timezone: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
}

export function scheduleStayDates(checkIn: string, checkOut: string, today: string) {
  const nights = (Date.parse(checkOut + "T00:00:00Z") - Date.parse(checkIn + "T00:00:00Z")) / 86_400_000;
  if (!Number.isFinite(nights)) return { nights: 0, label: t("Dates unavailable") };
  const range = formatStaffDateRange(checkIn, checkOut, { locale: locale(), today });
  const label = `${t("{{count}} night", { count: nights })} · ${range}`;
  return { nights, label };
}

export function periodLabel(view: CalendarView, start: string, last: string, today: string) {
  const monthOnly = view === "month" ? "long" : view === "fourMonths" ? "short" : undefined;
  return formatStaffDateRange(start, last, { locale: locale(), today, monthOnly });
}
