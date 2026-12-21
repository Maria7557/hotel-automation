import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { basePage, fromHash, href, parentPage, type Page } from "../../mobile/src/navigation/routes.js";
import { DEMO_OFFER_PATH } from "@hotel/templates";

describe("Ospio web navigation", () => {
  const pages: Page[] = [
    "welcome", "register", "login", "forgot-password", "setup",
    "requests", "requests/new", "schedule", "availability", "clients", "clients/new", "settings",
    { kind: "availabilitySearch", date: "2027-09-11", occupancy: { adults: 2, childAges: [0, 7] }, category: "r/1", nights: 4, mealPlan: "HB" },
    { kind: "availabilitySearch", date: "2027-09-11", occupancy: { adults: 2, childAges: [] }, category: "", demo: true },
    "settings/rooms", "settings/rooms/import", "settings/rooms/new",
    "settings/profile", "settings/messages", "settings/messages/whatsapp", "settings/messages/public-offers",
    "settings/messages/connections", "settings/messages/rules", "settings/messages/rules/expirations",
    "settings/messages/rules/decline-rules", "settings/messages/rules/offer-rules", "settings/messages/rules/alternative-rules",
    "settings/payment/connections", "settings/payment/connections/paypal", "settings/payment/connections/bank-transfer", "settings/payment/rules",
    "settings/website", "settings/offers", "settings/notifications", "settings/support",
    { kind: "client", id: "client-id" }, { kind: "reservation", id: "reservation-id" },
    { kind: "scheduleItem", id: "reservation-id" },
    { kind: "messageTemplate", id: "whatsapp:payment_reminder:it" },
    { kind: "room", id: "r/1" }, { kind: "room", id: "r/1", view: "edit" },
    { kind: "room", id: "r/1", view: "copy" }, { kind: "room", id: "r/1", view: "rates" },
    { kind: "room", id: "r/1", view: "rates/new" },
    { kind: "room", id: "r/1", view: "rate-edit", rateId: "a?#/%" },
    { kind: "room", id: "r/1", view: "preview", rateId: "a?#/%" },
  ];
  it("can reconstruct every screen from its link without history or stored state", () => {
    expect(new Set(pages.map(href)).size).toBe(pages.length);
    for (const page of pages) {
      const url = new URL(href(page), "https://hotel.example/");
      expect(url.pathname).toBe("/");
      expect(fromHash(url.hash)).toEqual(page);
    }
  });

  it("maps old room translation bookmarks to the room catalogue", () => {
    const page = fromHash("#/settings/rooms/translations");
    expect(page).toBe("settings/rooms");
    expect(href(page!)).toBe("#/settings/rooms");
  });

  it("ignores an invalid meal plan while keeping availability search details", () => {
    const link = "#/availability?date=2027-06-18&adults=2&childAge=10&childAge=8";
    expect(fromHash(link + "&mealPlan=invalid")).toEqual({
      kind: "availabilitySearch", date: "2027-06-18", occupancy: { adults: 2, childAges: [10, 8] }, category: "",
    });
  });

  it("opens moved automation settings from old bookmarks", () => {
    expect(fromHash("#/settings/connections")).toBe("settings/messages/connections");
    expect(fromHash("#/settings/expirations")).toBe("settings/messages/rules/expirations");
    expect(fromHash("#/requests/all")).toBe("requests");
    expect(fromHash("#/requests/decline-rules")).toBe("settings/messages/rules/decline-rules");
    expect(fromHash("#/requests/offer-rules")).toBe("settings/messages/rules/offer-rules");
    expect(fromHash("#/settings/payment")).toBe("settings/payment/connections");
  });

  it("returns pasted links to their hotel section", () => {
    expect(parentPage("settings/messages/rules/decline-rules")).toBe("settings/messages/rules");
    expect(parentPage("settings/messages/rules/offer-rules")).toBe("settings/messages/rules");
    expect(parentPage("settings/profile")).toBe("settings");
    expect(parentPage("settings/messages/connections")).toBe("settings");
    expect(parentPage("settings/messages/rules/expirations")).toBe("settings/messages/rules");
    expect(parentPage("settings/payment/connections/paypal")).toBe("settings/payment/connections");
    expect(parentPage("settings/payment/connections/bank-transfer")).toBe("settings/payment/connections");
    expect(parentPage("settings/payment/rules")).toBe("settings");
    expect(parentPage("settings/offers")).toBe("settings/rooms");
    expect(parentPage("settings/rooms/new")).toBe("settings/rooms");
    expect(parentPage({ kind: "room", id: "r", view: "rate-edit", rateId: "p" })).toEqual({ kind: "room", id: "r", view: "rates" });
    expect(basePage({ kind: "reservation", id: "r" })).toBe("requests");
    expect(basePage({ kind: "scheduleItem", id: "r" })).toBe("schedule");
    expect(parentPage({ kind: "scheduleItem", id: "r" })).toBe("schedule");
    const search = fromHash("#/availability?date=2027-09-11&adults=2")!;
    expect(basePage(search)).toBe("availability");
    expect(parentPage(search)).toBe("availability");
    expect(basePage({ kind: "client", id: "c" })).toBe("clients");
    expect(parentPage("forgot-password")).toBe("login");
  });

  it("rejects unknown pages, malformed IDs and reset fragments", () => {
    for (const hash of ["#/settings/other", "#/rooms/%/copy", "#/rooms/a/rates/%/edit", "#/rooms/r/rates/p",
      "#/rooms/r/rates/p/edit/extra", "#/rooms/r/edit?other", "#reset-password=secret", "#//other.example",
      "#/availability?date=2027-02-29&adults=2", "#/availability?date=2027-09-11&adults=0",
      "#/availability?date=2027-09-11&adults=2&childAge=18"]) {
      expect(fromHash(hash)).toBeNull();
    }
  });
});

describe("legacy web host fallback", () => {
  const html = readFileSync(new URL("../../mobile/public/index.html", import.meta.url), "utf8");
  const guard = html.match(/<script id="ospio-entry">([\s\S]*?)<\/script>/)![1]!;
  it("removes unrelated addresses before startup without retaining their parameters", () => {
    expect(html.indexOf(guard)).toBeLessThan(html.indexOf("/signal.js"));
    for (const pathname of ["/other-project/", "/other-project/index.html", "/proposal/preview/old", "/assets/extra"]) {
      const replace = vi.fn();
      runInNewContext(guard, { location: { pathname, search: "?foo=bar", hash: "#/clients", replace } });
      expect(replace).toHaveBeenCalledWith("/");
    }
  });
  it("preserves hotel links and preview language selection", () => {
    for (const pathname of ["/", "/index.html", DEMO_OFFER_PATH, DEMO_OFFER_PATH + "/"]) {
      const replace = vi.fn();
      runInNewContext(guard, { location: { pathname, search: "?lang=it", hash: "#reset-password=test", replace } });
      expect(replace).not.toHaveBeenCalled();
    }
  });
});
