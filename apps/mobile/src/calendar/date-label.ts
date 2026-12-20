import { formatStaffDateRange } from "@hotel/design";
import { locale } from "../i18n";
import type { CalendarView } from "./period";

export function displayDate(date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat(locale(), { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export function hotelToday(timezone: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
}

export function periodLabel(view: CalendarView, start: string, last: string, today: string, rollingMonth = false) {
  const monthOnly = view === "month" && !rollingMonth ? "long" : view === "fourMonths" ? "short" : undefined;
  return formatStaffDateRange(start, last, { locale: locale(), today, monthOnly });
}
