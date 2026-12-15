import { describe, expect, it, vi } from "vitest";
import { calendarQuerySchema } from "@hotel/contracts";
import { enumerateNights } from "@hotel/domain";
import { adjacentPeriod, monthRows, periodFor } from "../../mobile/src/calendar/period.js";
import { scheduleDayBackground, scheduleForDay, toggleType } from "../../mobile/src/calendar/schedule.js";
import { formatStayPricing } from "../../mobile/src/calendar/stay-pricing.js";
import { stayPricing } from "../src/lib/accepted-stay.js";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("expo-secure-store", () => ({}));
vi.mock("../../mobile/src/monitoring", () => ({ monitor: null }));

describe("staff calendar views", () => {
  it("shows confirmed receipts separately from payment requests and computes the check-in balance in cents", () => {
    const option = { totalCents: 32005, currency: "EUR", depositCents: 9602 };
    const now = new Date("2026-12-01T10:00:00Z");
    const payment = { amountCents: 9602, currency: "EUR", bankRequestedAt: now, nexiRequestedAt: null, paidAt: null };
    const pending = formatStayPricing(stayPricing(option, payment)!);
    expect(pending.total.amount).toBe("€320.05");
    expect(pending.paid.amount).toBe("€0.00");
    expect(pending.paid.description).toContain("Bank transfer requested");
    expect(pending.due.amount).toBe("€320.05");
    const captured = { ...payment, paidAt: now };
    const partial = formatStayPricing(stayPricing(option, captured)!);
    expect(partial.paid.amount).toBe("€96.02");
    expect(partial.paid.description).toContain("PayPal deposit paid");
    expect(partial.paid.description).not.toContain("Bank transfer requested");
    expect(partial.due.amount).toBe("€224.03");
    expect(formatStayPricing(stayPricing(option, { ...captured, amountCents: 32005 })!).due.amount).toBe("€0.00");
    expect(formatStayPricing(stayPricing(option, { ...captured, currency: "USD" })!).due.amount).toBe("—");
    expect(stayPricing({ roomName: "Legacy room" }, null)).toBeNull();
  });

  it("adds a demo stay only on manual confirmation and removes it on cancellation", async () => {
    const modulePath = new URL("../../mobile/src/api/client.ts", import.meta.url).pathname;
    const { apiClient } = await import(modulePath);
    const demo = { demo: true };
    const request = await apiClient.getRequest("req_1008", demo);
    const schedule = () => apiClient.getReservationSchedule({ start: request.checkIn, endExclusive: request.checkOut }, true);
    expect(await schedule()).toEqual({ stays: [], roomCapacity: 15 });
    await apiClient.markPaymentLinkSent(request.id, demo);
    expect((await schedule()).stays).toEqual([]);
    await apiClient.finaliseBooking(request.id, demo);
    expect((await schedule()).stays).toMatchObject([{ id: request.id }]);
    await expect(apiClient.cancelBooking(request.id, "  ", demo)).rejects.toThrow();
    await apiClient.cancelBooking(request.id, " Guest called ", demo);
    expect((await schedule()).stays).toEqual([]);
    expect(await apiClient.getRequest(request.id, demo)).toMatchObject({ status: "cancelled", bookingCancellationNote: "Guest called" });
    await expect(apiClient.finaliseBooking(request.id, demo)).rejects.toMatchObject({ code: "BOOKING_UNAVAILABLE" });
  });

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

  it.each([
    [0, 0, "#F1F1F1"], [0, 51, "#F1F1F1"], [1, 0, "#FFFFFF"],
    [1, 51, "#E5F6EE"], [25, 51, "#E5F6EE"],
    [25, 50, "#FFF6C9"], [26, 51, "#FFF6C9"], [50, 51, "#FFF6C9"],
    [1, 1, "#FFDF75"], [51, 51, "#FFDF75"], [52, 51, "#FFDF75"],
  ] as const)("colors %i scheduled stays against %i active rooms", (count, capacity, background) => {
    expect(scheduleDayBackground(count, capacity)).toBe(background);
  });

  it("counts the same stay types in the grid and the daily list", () => {
    const stay = (id: string, from: string, to: string) => ({
      id, reservationNumber: id, guestName: id, roomName: null, pricing: null, checkIn: "2026-12-" + from, checkOut: "2026-12-" + to,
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
