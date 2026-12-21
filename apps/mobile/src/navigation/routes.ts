import { mealPlanSchema, occupancySchema, type MealPlan, type Occupancy } from "@hotel/contracts";
import { isPickerDay } from "@hotel/design";
import { detailFromHash, detailHref, type DetailPage } from "./detail-href";

const authPages = ["welcome", "login", "register", "forgot-password", "setup"] as const;
const inventoryPages = ["settings/rooms", "settings/rooms/new", "settings/rooms/import"] as const;
const pages = [
  "requests", "requests/new", "schedule", "availability", "clients", "clients/new", "settings",
  "settings/profile", ...inventoryPages, "settings/offers",
  "settings/messages", "settings/messages/whatsapp", "settings/messages/public-offers",
  "settings/messages/connections", "settings/messages/rules", "settings/messages/rules/expirations", "settings/messages/rules/decline-rules", "settings/messages/rules/offer-rules", "settings/messages/rules/options", "settings/messages/rules/alternative-rules",
  "settings/payment/connections", "settings/payment/connections/paypal", "settings/payment/connections/bank-transfer",
  "settings/payment/rules",
  "settings/website", "settings/notifications", "settings/migration-testing", "settings/support",
] as const;
const namedPages = [...authPages, ...pages];
export type AuthPage = typeof authPages[number];
export type MainPage = typeof pages[number];
export type InventoryPage = typeof inventoryPages[number];
export type RoomPage = { kind: "room"; id: string } & (
  | { view?: "detail" | "edit" | "copy" | "rates" | "rates/new" }
  | { view: "preview" | "rate-edit"; rateId: string }
);
export type Detail = Exclude<DetailPage, { kind: "room" }> | RoomPage;
export type AvailabilitySearch = { kind: "availabilitySearch"; date: string; occupancy: Occupancy; category: string; nights?: number; mealPlan?: MealPlan; demo?: true };
export type Page = AuthPage | MainPage | Detail | AvailabilitySearch;
export type Navigate = (page: Page, replace?: boolean) => void;

export function isAuthPage(page: Page): page is AuthPage {
  return authPages.some(value => value === page);
}

export function isInventoryPage(page: MainPage): page is InventoryPage {
  return inventoryPages.some(value => value === page);
}

export function href(page: Page): string {
  if (typeof page === "string") return "#/" + page;
  if (page.kind === "availabilitySearch") {
    const params = new URLSearchParams({ date: page.date, adults: String(page.occupancy.adults) });
    if (page.nights !== undefined) params.set("nights", String(page.nights));
    for (const age of page.occupancy.childAges) params.append("childAge", String(age));
    if (page.category) params.set("category", page.category);
    if (page.mealPlan) params.set("mealPlan", page.mealPlan);
    if (page.demo) params.set("demo", "1");
    return `#/availability?${params}`;
  }
  const path = detailHref(page.kind, page.id);
  if (page.kind !== "room" || !page.view || page.view === "detail") return path;
  if ("rateId" in page) return path + "/rates/" + encodeURIComponent(page.rateId) + (page.view === "preview" ? "/preview" : "/edit");
  return path + "/" + page.view;
}

export function fromHash(hash: string): Page | null {
  if (hash.startsWith("#/availability?")) {
    const params = new URLSearchParams(hash.slice("#/availability?".length));
    const date = params.get("date");
    const nights = Number(params.get("nights"));
    const occupancy = occupancySchema.safeParse({
      adults: Number(params.get("adults")),
      childAges: params.getAll("childAge").map((age) => age === "" ? NaN : Number(age)),
    });
    if (!date || !isPickerDay(date) || !occupancy.success || occupancy.data.adults > 50 || occupancy.data.childAges.length > 20) return null;
    const mealPlan = mealPlanSchema.safeParse(params.get("mealPlan"));
    return { kind: "availabilitySearch", date, occupancy: occupancy.data, category: params.get("category") ?? "",
      ...(Number.isSafeInteger(nights) && nights > 0 ? { nights } : {}),
      ...(mealPlan.success ? { mealPlan: mealPlan.data } : {}),
      ...(params.get("demo") === "1" ? { demo: true } : {}) };
  }
  if (hash === "#/settings/rooms/translations") return "settings/rooms";
  if (hash === "#/settings/connections") return "settings/messages/connections";
  if (hash === "#/requests/all") return "requests";
  if (hash === "#/requests/decline-rules") return "settings/messages/rules/decline-rules";
  if (hash === "#/requests/offer-rules") return "settings/messages/rules/offer-rules";
  if (hash === "#/settings/expirations") return "settings/messages/rules/expirations";
  if (hash === "#/settings/payment") return "settings/payment/connections";
  const page = namedPages.find(name => href(name) === hash);
  if (page) return page;
  const room = /^#\/rooms\/([^/]+)\/(edit|copy|rates|rates\/new|rates\/([^/]+)\/(edit|preview))$/.exec(hash);
  if (!room) return detailFromHash(hash);
  try {
    const id = decodeURIComponent(room[1]!);
    if (room[3]) return { kind: "room", id, rateId: decodeURIComponent(room[3]), view: room[4] === "preview" ? "preview" : "rate-edit" };
    return { kind: "room", id, view: room[2] as "copy" | "edit" | "rates" | "rates/new" };
  } catch { return null; }
}

// The in-app Back button on a pasted link must stay inside the hotel.
export function parentPage(page: Page): Page {
  if (typeof page !== "string") {
    if (page.kind === "availabilitySearch") return "availability";
    if (page.kind === "client") return "clients";
    if (page.kind === "reservation") return "requests";
    if (page.kind === "scheduleItem") return "schedule";
    if (page.kind === "messageTemplate") return "settings/messages";
    if (page.view === "rates/new" || "rateId" in page) return { kind: "room", id: page.id, view: "rates" };
    if (page.view === "edit" || page.view === "copy") return { kind: "room", id: page.id };
    return "settings/rooms";
  }
  if (page === "forgot-password" || page === "setup") return "login";
  if (isAuthPage(page)) return "welcome";
  if (page === "clients/new") return "clients";
  if (page === "settings/offers" || page.startsWith("settings/rooms/")) return "settings/rooms";
  if (page === "settings/messages/whatsapp" || page === "settings/messages/public-offers") return "settings/messages";
  if (page.startsWith("settings/messages/rules/")) return "settings/messages/rules";
  if (page.startsWith("settings/payment/connections/")) return "settings/payment/connections";
  if (page.startsWith("settings/")) return "settings";
  return "requests";
}

export function basePage(page: Page): MainPage {
  if (isAuthPage(page)) return "requests";
  if (typeof page === "string") return page;
  if (page.kind === "availabilitySearch") return "availability";
  if (page.kind === "room") return "settings/rooms";
  if (page.kind === "scheduleItem") return "schedule";
  if (page.kind === "messageTemplate") return "settings/messages";
  return page.kind === "client" ? "clients" : "requests";
}
