import { z } from "zod";

export const DASHBOARD_PAGE_SIZE = 30;
export const AUTOMATIC_SENDING_TIMEOUT_MS = 15 * 60_000;
export const AUTOMATIC_SENDING_TIMEOUT_REASON = "automatic_sending_timeout";
export const dashboardQuerySchema = z.object({
  scope: z.enum(["today", "all", "actions"]).default("today"),
  status: z.enum(["all", "new", "waiting", "payment", "completed", "booked", "cancelled", "attention"]).default("all"),
  search: z.string().trim().max(160).default(""),
  sort: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(DASHBOARD_PAGE_SIZE).default(DASHBOARD_PAGE_SIZE),
}).strict();

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
export const MAX_BOOKING_CONFIRMATION_NOTE_LENGTH = 1000;
export const finaliseBookingSchema = z.object({
  note: z.string().trim().max(MAX_BOOKING_CONFIRMATION_NOTE_LENGTH).default(""),
});

export const MAX_CANCELLATION_NOTE_LENGTH = 1000;
export const cancelBookingSchema = z.object({
  note: z.string().trim().min(1).max(MAX_CANCELLATION_NOTE_LENGTH),
}).strict();
export type DashboardPagination = { page: number; limit: number; total: number };
export type RequestStatus = Exclude<DashboardQuery["status"], "all">;
export const dashboardActionStatuses = ["payment", "attention"] as const satisfies readonly RequestStatus[];
export type DashboardActionStatus = typeof dashboardActionStatuses[number];

export type DashboardCounts = {
  total: number;
  new: number;
  offerSent: number;
  requiresConfirmation: number;
  requiresConfirmationTotalCents: number;
  needsAttention: number;
  waitingForReply: number;
  waitingForPayment: number;
  booked: number;
  cancelled: number;
};

export const requestStatusLabels = {
  new: "New request",
  waiting: "Waiting for reply",
  payment: "Payment link needed",
  completed: "Waiting for payment",
  booked: "Full confirmed",
  cancelled: "Cancelled",
  attention: "Review needed",
} as const satisfies Record<RequestStatus, string>;

export function dashboardIncludesRequest(query: Pick<DashboardQuery, "scope" | "search">, status: RequestStatus, receivedToday: boolean): boolean {
  return query.scope === "actions"
    ? dashboardActionStatuses.some((action) => action === status)
    : query.scope === "all" || Boolean(query.search) || receivedToday;
}
