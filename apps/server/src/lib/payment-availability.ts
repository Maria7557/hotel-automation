import { paymentAvailabilitySettingsSchema } from "@hotel/contracts";

export function paymentAvailabilityFromStorage(settings: { paymentAvailability?: unknown } | null | undefined) {
  const parsed = paymentAvailabilitySettingsSchema.safeParse(settings?.paymentAvailability ?? {});
  return parsed.success ? parsed.data : paymentAvailabilitySettingsSchema.parse({});
}

export function hotelDate(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map((kind) => parts.find(({ type }) => type === kind)?.value).join("-");
}
