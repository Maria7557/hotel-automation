type StaffDateRangeOptions = {
  locale: string;
  today: string;
  monthOnly?: "short" | "long" | undefined;
};

/** Format ISO calendar dates for staff, using the hotel's local date as today. */
export function formatStaffDateRange(start: string, end: string, { locale, today, monthOnly }: StaffDateRangeOptions) {
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  const crossesYear = startYear !== endYear;
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const parts: Intl.DateTimeFormatOptions = monthOnly ? { month: monthOnly } : { day: "numeric", month: "short" };
  const format = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
  const last = format(end, { ...parts, year: crossesYear || endYear !== today.slice(0, 4) ? "numeric" : undefined });
  if (start === end || (sameMonth && monthOnly)) return last;

  const first = format(start, sameMonth ? { day: "numeric" } : { ...parts, year: crossesYear ? "numeric" : undefined });
  return `${first} – ${last}`;
}
