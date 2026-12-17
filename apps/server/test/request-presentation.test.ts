import { describe, expect, it } from "vitest";
import { renderPaymentLinkEmailDraft } from "@hotel/templates";
import { contactUrl, formatOccupancy, formatPaymentLinkWait, formatStay, formatStaySummary, requestWait, roomsForRequest } from "../../mobile/src/requests/presentation.js";
import type { ReservationOffer } from "@hotel/contracts";

describe("reservation summary formatting", () => {
  it("formats stays without timezone shifts, including month and year boundaries", () => {
    expect(formatStay("2026-11-01", "2026-11-03")).toBe("1 - 3 Nov");
    expect(formatStay("2026-11-30", "2026-12-02")).toBe("30 Nov - 2 Dec");
    expect(formatStay("2026-12-31", "2027-01-02")).toBe("31 Dec 2026 - 2 Jan 2027");
  });
  it("formats a shared stay summary across dates and night counts", () => {
    expect(formatStaySummary("2026-12-14", "2026-12-24")).toEqual({ dates: "14 - 24 Dec", nights: 10, nightUnit: "nights" });
    expect(formatStaySummary("2026-12-31", "2027-01-01")).toEqual({ dates: "31 Dec 2026 - 1 Jan 2027", nights: 1, nightUnit: "night" });
    expect(formatStaySummary("", "").nights).toBeNull();
  });
  it("counts guests and nights from dates across daylight saving changes", () => {
    expect(formatOccupancy({ checkIn: "2026-10-24", checkOut: "2026-10-26", occupancy: { adults: 2, childAges: [5, 9] } })).toBe("2 nights · 4 people (2 adults, 2 children)");
    expect(formatOccupancy({ checkIn: "2026-11-01", checkOut: "2026-11-02", occupancy: { adults: 1, childAges: [] } })).toBe("1 night · 1 person (1 adult, 0 children)");
  });
  it("links each offered room once and uses the selected room after acceptance", () => {
    const standard = { roomId: "standard", roomName: "Standard" };
    const suite = { roomId: "suite", roomName: "Suite" };
    const offers: ReservationOffer[] = [standard, standard, suite].map((room, index) => ({
      id: String(index), ...room, planName: "Flexible", totalCents: 10000, note: "", mealPlan: "BB",
      currency: "EUR", status: "available", expiresAt: "2026-11-09T10:00:00Z",
    }));
    expect(roomsForRequest({ offers })).toEqual([standard, suite]);
    expect(roomsForRequest({ offers: offers.map((offer) => ({ ...offer, status: offer.roomId === "suite" ? "accepted" : "expired" })) })).toEqual([suite]);
    expect(roomsForRequest({})).toEqual([]);
  });
  it("builds compose links from complete contacts and rejects invalid destinations", () => {
    expect(contactUrl("email", "guest+one@example.com")).toBe("mailto:guest%2Bone%40example.com");
    expect(contactUrl("whatsapp", "0039 (333) 123-4567")).toBe("https://wa.me/393331234567");
    expect(contactUrl("whatsapp", "3331234567")).toBeNull();
    expect(contactUrl("email", "guest@example.com\nBcc:other@example.com")).toBeNull();
    expect(contactUrl("email")).toBeNull();
  });

  it.each([
    ["it-IT", "Caparra per il suo soggiorno"],
    ["en-GB", "Deposit for your stay"],
    ["fr-CA", "Acompte pour votre séjour"],
    [undefined, "Caparra per il suo soggiorno"],
  ])("prepares a payment email in the guest language %s", (language, subject) => {
    const draft = renderPaymentLinkEmailDraft({ name: "Hotel Sole", address: "Via Roma 1" }, language, {
      guestName: "Anna", checkIn: "2027-01-10", checkOut: "2027-01-12", amountCents: 7200,
      url: "https://offers.example/proposal/private-token",
    });
    const url = new URL(contactUrl("email", "guest@example.com", draft)!);
    expect(url.searchParams.get("subject")).toBe(`${subject} — Hotel Sole`);
    expect(url.searchParams.get("body")).toContain("Anna");
    expect(url.searchParams.get("body")).toContain("2027");
    expect(url.searchParams.get("body")).toContain("72");
    expect(url.searchParams.get("body")).toContain("https://offers.example/proposal/private-token?payment=1#payment-methods");
    expect(url.searchParams.get("body")?.endsWith("\n\nHotel Sole\nVia Roma 1")).toBe(true);
  });
});

describe("waiting time on unfinished requests", () => {
  const timestamps = { receivedAt: "2026-11-09T10:00:00Z", offerSentAt: "2026-11-09T10:15:00Z", acceptedAt: "2026-11-09T10:30:00Z" };
  const now = Date.parse("2026-11-09T11:00:00Z");

  it.each([
    ["new", "1h 0m"],
    ["attention", "1h 0m"],
    ["payment", "30m"],
    ["waiting", "45m"],
  ] as const)("shows a live elapsed time for %s requests", (status, expected) => {
    const wait = requestWait({ ...timestamps, status });
    expect(wait).not.toBeNull();
    expect(formatPaymentLinkWait(wait!.since, now)).toBe(expected);
  });

  it("keeps the timer visible when an unfinished request is missing its later workflow timestamp", () => {
    for (const status of ["payment", "waiting"] as const) {
      for (const missing of [null, "invalid timestamp"]) {
        const wait = requestWait({ ...timestamps, status, acceptedAt: missing, offerSentAt: missing });
        expect(formatPaymentLinkWait(wait!.since, now)).toBe("1h 0m");
      }
    }
  });

  it("shows a time immediately for a newly received request", () => {
    const wait = requestWait({ status: "new", receivedAt: new Date(now).toISOString() });
    expect(formatPaymentLinkWait(wait!.since, now)).toBe("<1m");
  });

  it("stops showing an action timer once our work is complete", () => {
    expect(requestWait({ ...timestamps, status: "completed" })).toBeNull();
  });
});
