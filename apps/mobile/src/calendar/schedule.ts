import type { ScheduledStay } from "@hotel/contracts";
import { staffRoomName } from "../i18n/room-name";

export function scheduledRoomName({ roomName, roomNameTranslations, assignedRoomNumber }: ScheduledStay) {
  const name = roomName ? staffRoomName({ name: roomName, nameTranslations: roomNameTranslations }) : null;
  return name && assignedRoomNumber ? `${name} · ${assignedRoomNumber}` : name;
}

function searchableText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function searchScheduledStays(stays: ScheduledStay[], query: string) {
  const terms = searchableText(query.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) return stays;
  return stays.filter((stay) => {
    const { guestName, reservationNumber, roomName, assignedRoomNumber, categoryRoomNumbers = [] } = stay;
    const name = searchableText(guestName);
    const category = searchableText([roomName, scheduledRoomName(stay)].filter(Boolean).join(" "));
    const numbers = (assignedRoomNumber ? [assignedRoomNumber] : categoryRoomNumbers).map((number) => number.toLowerCase());
    return terms.every((term) => term.startsWith("#")
      ? term.slice(1) === reservationNumber
      : name.includes(term) || category.includes(term) || term === reservationNumber || numbers.includes(term));
  });
}

export const stayTypes = ["Arrivals", "Departures", "Stay over"] as const;
export type StayType = typeof stayTypes[number];

// An empty filter shows all types, as does selecting every individual option.
export function toggleType(selection: StayType[], type: StayType | "All"): StayType[] {
  if (type === "All") return [];
  if (selection.includes(type)) return selection.filter((item) => item !== type);
  return selection.length + 1 === stayTypes.length ? [] : [...selection, type];
}

export function scheduleForDay(stays: ScheduledStay[], day: string, selection: StayType[]) {
  const groups: Record<StayType, ScheduledStay[]> = { Arrivals: [], Departures: [], "Stay over": [] };
  let count = 0;
  for (const stay of stays) {
    if (day < stay.checkIn || day > stay.checkOut) continue;
    const type = day === stay.checkIn ? "Arrivals" : day === stay.checkOut ? "Departures" : "Stay over";
    if (selection.length && !selection.includes(type)) continue;
    groups[type].push(stay);
    count++;
  }
  return { groups, count };
}
