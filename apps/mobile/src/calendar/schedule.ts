import type { ScheduledStay } from "@hotel/contracts";
import { theme } from "@hotel/design";

// Turnover can put arrivals and departures together above the physical room count.
export function scheduleDayBackground(count: number, roomCapacity: number) {
  if (count === 0) return theme.colors.surfaceMuted;
  if (!roomCapacity) return theme.colors.surface;
  if (count >= roomCapacity) return "#FFDF75";
  if (count * 2 >= roomCapacity) return "#FFF6C9";
  return theme.colors.successTint;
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
