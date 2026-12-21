import { locale as uiLocale, t } from "../i18n";
import type { HotelRequest, RoomReference } from "../api/types";

const dayMs = 86_400_000;
const dateParts = (value: string) => new Date(`${value}T00:00:00Z`);
const month = (date: Date) => new Intl.DateTimeFormat(uiLocale(), { month: "short", timeZone: "UTC" }).format(date);

export function formatStay(checkIn: string, checkOut: string, weekdays = false): string {
  const start = dateParts(checkIn), end = dateParts(checkOut);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return t("Dates unavailable");
  if (weekdays) {
    const formatter = new Intl.DateTimeFormat(uiLocale(), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC",
      ...(start.getUTCFullYear() !== end.getUTCFullYear() ? { year: "numeric" } : {}),
    });
    return `${formatter.format(start)} – ${formatter.format(end)}`;
  }
  if (start.getUTCFullYear() !== end.getUTCFullYear()) return `${start.getUTCDate()} ${month(start)} ${start.getUTCFullYear()} - ${end.getUTCDate()} ${month(end)} ${end.getUTCFullYear()}`;
  if (start.getUTCMonth() !== end.getUTCMonth()) return `${start.getUTCDate()} ${month(start)} - ${end.getUTCDate()} ${month(end)}`;
  return `${start.getUTCDate()} - ${end.getUTCDate()} ${month(start)}`;
}

function stayNights(checkIn: string, checkOut: string) {
  return Math.max(0, Math.round((dateParts(checkOut).getTime() - dateParts(checkIn).getTime()) / dayMs));
}

export function formatStaySummary(checkIn: string, checkOut: string, weekdays = false) {
  const dates = formatStay(checkIn, checkOut, weekdays);
  const nights = stayNights(checkIn, checkOut);
  const nightUnit = nights === 1 ? t("night") : t("nights");
  return { dates, nights: Number.isFinite(nights) ? nights : null, nightUnit };
}

type RequestStay = Pick<HotelRequest, "checkIn" | "checkOut" | "occupancy" | "details" | "acceptedAt" | "bookingFinalisedAt">;
export function formatOccupancyParts(request: RequestStay) {
  const nights = stayNights(request.checkIn, request.checkOut);
  const rooms = [request.occupancy, ...(request.acceptedAt || request.bookingFinalisedAt ? [] : request.details?.additionalRooms?.map((room) => room.occupancy) ?? [])];
  const adults = rooms.reduce((total, room) => total + room.adults, 0);
  const childAges = rooms.flatMap((room) => room.childAges);
  const people = adults + childAges.length;
  const nightsLabel = t("{{count}} night", { count: nights });
  return {
    nights,
    people,
    adults,
    children: childAges.length,
    summary: `${nightsLabel} · ${t("{{count}} person", { count: people })}`,
    breakdown: `(${t("{{count}} adult", { count: adults })}, ${t("{{count}} child", { count: childAges.length })})`,
  };
}

export function formatOccupancy(request: RequestStay): string {
  const { summary, breakdown } = formatOccupancyParts(request);
  return `${summary} ${breakdown}`;
}

export function roomsForRequest({ offers }: Pick<HotelRequest, "offers">): RoomReference[] {
  const accepted = offers?.find(({ status }) => status === "accepted");
  return distinctRooms(accepted ? [accepted] : offers ?? []);
}

export function distinctRooms(rooms: readonly RoomReference[]): RoomReference[] {
  const unique = new Map<string, RoomReference>();
  for (const { roomId, roomName, roomNameTranslations } of rooms) {
    if (roomId && !unique.has(roomId)) unique.set(roomId, { roomId, roomName, ...(roomNameTranslations ? { roomNameTranslations } : {}) });
  }
  return [...unique.values()];
}

export function contactUrl(channel: "email" | "whatsapp", recipient?: string, message?: { text: string; subject?: string }): string | null {
  if (!recipient) return null;
  if (channel === "email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return null;
    const query = message ? `?${[
      ...(message.subject ? [`subject=${encodeURIComponent(message.subject)}`] : []),
      `body=${encodeURIComponent(message.text)}`,
    ].join("&")}` : "";
    return `mailto:${encodeURIComponent(recipient)}${query}`;
  }
  const digits = recipient.replace(/[\s().-]/g, "").replace(/^00/, "+");
  if (!/^\+[1-9]\d{6,14}$/.test(digits)) return null;
  return `https://wa.me/${digits.slice(1)}${message ? `?text=${encodeURIComponent(message.text)}` : ""}`;
}

export function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat(uiLocale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function requestWait(request: Pick<HotelRequest, "status" | "receivedAt" | "acceptedAt" | "offerSentAt">): { since: string; description: string } | null {
  if (request.status === "completed" || request.status === "booked" || request.status === "cancelled") return null;
  const startedAt = request.status === "payment" ? request.acceptedAt
    : request.status === "waiting" ? request.offerSentAt : request.receivedAt;
  return {
    since: startedAt && Number.isFinite(Date.parse(startedAt)) ? startedAt : request.receivedAt,
    description: request.status === "payment" ? t("User waiting for payment link")
      : request.status === "waiting" ? t("Waiting for user reply") : t("Waiting for action since request received"),
  };
}

export function formatPaymentLinkWait(acceptedAt: string, now = Date.now()): string | null {
  const accepted = Date.parse(acceptedAt);
  if (!Number.isFinite(accepted)) return null;
  const minutes = Math.max(0, Math.floor((now - accepted) / 60_000));
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return t("{{v0}}d {{v1}}h", { v0: Math.floor(hours / 24), v1: hours % 24 });
}
