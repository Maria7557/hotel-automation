import { describe, expect, it } from "vitest";
import { dashboardIncludesRequest, dashboardQuerySchema } from "./dashboard.js";

describe("dashboard date scopes", () => {
  it("defaults incoming to today and rejects unknown scopes", () => {
    expect(dashboardQuerySchema.parse({}).scope).toBe("today");
    expect(dashboardQuerySchema.safeParse({ scope: "unknown" }).success).toBe(false);
  });
  it("keeps ordinary incoming daily but searches every date", () => {
    const daily = dashboardQuerySchema.parse({});
    for (const status of ["new", "waiting", "payment", "completed", "attention"] as const) {
      expect(dashboardIncludesRequest(daily, status, true)).toBe(true);
      expect(dashboardIncludesRequest(daily, status, false)).toBe(false);
      expect(dashboardIncludesRequest({ ...daily, search: "#42" }, status, false)).toBe(true);
    }
  });
  it("includes every request status across dates in All", () => {
    const all = dashboardQuerySchema.parse({ scope: "all" });
    for (const status of ["new", "payment", "attention", "waiting", "completed", "booked", "cancelled"] as const) {
      expect(dashboardIncludesRequest(all, status, false)).toBe(true);
    }
  });
  it("includes payment links and delivery issues across dates in To do", () => {
    for (const search of ["", "#42"]) {
      const actions = dashboardQuerySchema.parse({ scope: "actions", search });
      for (const today of [true, false]) {
        for (const status of ["payment", "attention"] as const) expect(dashboardIncludesRequest(actions, status, today)).toBe(true);
        for (const status of ["new", "waiting", "completed", "booked", "cancelled"] as const) expect(dashboardIncludesRequest(actions, status, today)).toBe(false);
      }
    }
  });
});
