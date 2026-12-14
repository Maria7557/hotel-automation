import { describe, expect, it } from "vitest";
import { calendarQuerySchema } from "@hotel/contracts";
import { enumerateNights } from "@hotel/domain";
import { adjacentPeriod, monthRows, periodFor } from "../../mobile/src/calendar/period.js";
import { scheduleForDay, toggleType } from "../../mobile/src/calendar/schedule.js";

describe("staff calendar views", () => {
  it.each([
    ["2026-02-20", 28, 6], ["2028-02-29", 29, 1], ["2026-11-12", 30, 6], ["2026-12-31", 31, 1],
  ] as const)("shows exactly the calendar month for %s with Monday first", (day, length, offset) => {
    const { start, endExclusive } = periodFor("month", day);
    expect(calendarQuerySchema.safeParse({ start, endExclusive }).success).toBe(true);
    const dates = enumerateNights(start, endExclusive);
    expect(dates).toHaveLength(length);
    const rows = monthRows(dates);
    expect(rows[0]![offset]).toBe(start);
    expect(rows.flat().filter(Boolean)).toEqual(dates);
    expect(rows.every((row) => row.length === 7)).toBe(true);
  });

  it("preserves the selected date, clamps short months and crosses years", () => {
    const jan = periodFor("month", "2028-01-31");
    expect(adjacentPeriod(jan, 1)).toMatchObject({ day: "2028-02-29", endExclusive: "2028-03-01" });
    expect(adjacentPeriod(jan, -1)).toMatchObject({ day: "2027-12-31", start: "2027-12-01" });
    const week = { ...periodFor("week", "2026-12-26"), day: "2026-12-31" };
    expect(adjacentPeriod(week, 1)).toMatchObject({ start: "2027-01-02", day: "2027-01-07" });
    const day = periodFor("day", week.day);
    expect(day).toMatchObject({ start: "2026-12-31", endExclusive: "2027-01-01" });
    expect(adjacentPeriod(day, 1)?.day).toBe("2027-01-01");
    expect(adjacentPeriod(day, -1)?.day).toBe("2026-12-30");
  });

  it("counts the same stay types in the grid and the daily list", () => {
    const stay = (id: string, from: string, to: string) => ({
      id, reservationNumber: id, guestName: id, roomName: null, checkIn: "2026-12-" + from, checkOut: "2026-12-" + to,
    });
    const stays = [stay("a", "07", "14"), stay("b", "14", "24"), stay("c", "13", "15"), stay("d", "15", "16")];
    const day = "2026-12-14";
    expect(scheduleForDay(stays, day, []).count).toBe(3);
    const types = toggleType(["Arrivals"], "Departures");
    expect(scheduleForDay(stays, day, types)).toEqual({
      count: 2, groups: { Arrivals: [stays[1]], Departures: [stays[0]], "Stay over": [] },
    });
    expect(scheduleForDay(stays, day, ["Stay over"]).groups["Stay over"]).toEqual([stays[2]]);
    expect(scheduleForDay(stays, "2026-12-24", ["Stay over"]).count).toBe(0);
    expect(toggleType(types, "Arrivals")).toEqual(["Departures"]);
    expect(toggleType(types, "All")).toEqual([]);
    expect(toggleType(types, "Stay over")).toEqual([]);
    expect(toggleType(["Departures"], "Departures")).toEqual([]);
  });
});
