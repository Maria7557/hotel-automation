import { z } from "zod";
import { isoDateSchema } from "./common.js";

export const DASHBOARD_PAGE_SIZE = 30;
export const AUTOMATIC_SENDING_TIMEOUT_MS = 15 * 60_000;
export const AUTOMATIC_SENDING_TIMEOUT_REASON = "automatic_sending_timeout";
const requestStatusFilterSchema = z.enum(["all", "new", "waiting", "payment", "completed", "booked", "cancelled", "attention"]);

export const dashboardQuerySchema = z.object({
  scope: z.enum(["today", "all", "actions"]).default("today"),
  status: requestStatusFilterSchema.default("all"),
  search: z.string().trim().max(160).default(""),
  sort: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(DASHBOARD_PAGE_SIZE).default(DASHBOARD_PAGE_SIZE),
}).strict();

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
const deletionStatusSchema = requestStatusFilterSchema.exclude(["all"]);
const requestDeletionDates = {
  receivedFrom: isoDateSchema.optional(),
  receivedTo: isoDateSchema.optional(),
};
export const requestDeletionFiltersSchema = z.union([
  z.object({
    ...requestDeletionDates,
    statuses: z.array(deletionStatusSchema).max(deletionStatusSchema.options.length).default([])
      .transform((statuses) => [...new Set(statuses)]),
  }).strict(),
  z.object({ ...requestDeletionDates, status: requestStatusFilterSchema }).strict()
    .transform(({ status, ...dates }) => ({ ...dates, statuses: status === "all" ? [] : [status] })),
]).refine(({ statuses, receivedFrom, receivedTo }) => statuses.length > 0 || receivedFrom || receivedTo, {
  message: "Choose a received date or status.",
}).refine(({ statuses, receivedFrom, receivedTo }) => statuses.length < deletionStatusSchema.options.length || receivedFrom || receivedTo, {
  message: "Choose a received date when filtering by all statuses.",
}).refine(({ receivedFrom, receivedTo }) => !receivedFrom || !receivedTo || receivedFrom <= receivedTo, {
  message: "The end date must be on or after the start date.",
});

export const bulkRequestDeletionSchema = z.union([
  z.object({ ids: z.array(z.uuid()).min(1), archiveIds: z.array(z.uuid()).optional() }).strict()
    .refine(({ ids, archiveIds }) => {
      const selected = new Set(ids);
      return !archiveIds || archiveIds.every((id) => selected.has(id));
    }),
  z.object({ filters: requestDeletionFiltersSchema, revision: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
]);

export type RequestDeletionFilters = z.infer<typeof requestDeletionFiltersSchema>;
export type BulkRequestDeletion = z.infer<typeof bulkRequestDeletionSchema>;
export type RequestDeletionPreview = { count: number; archived: number; skipped: number; revision: string };
export type BulkRequestDeletionResult = { deleted: number; archived: number };

export const MAX_BOOKING_CONFIRMATION_NOTE_LENGTH = 1000;
export const finaliseBookingSchema = z.object({
  note: z.string().trim().max(MAX_BOOKING_CONFIRMATION_NOTE_LENGTH).default(""),
  selection: z.object({ offerId: z.uuid(), optionIndex: z.number().int().nonnegative() }).optional(),
});
export type BookingOfferSelection = NonNullable<z.infer<typeof finaliseBookingSchema>["selection"]>;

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
