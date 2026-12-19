import type { AutomaticOfferIssue, Inquiry } from "@hotel/contracts";
import type { HotelRequest } from "../api/types";
import { locale, t } from "../i18n";

type CalendarIssue = "calendar_blocked" | "calendar_reserved";
type RateCoverageIssue = "gap" | "overlap" | "rate_plan_conflict";
type LegacyIssue = "alternative_dates" | "additional_rooms" | "staff_review_selected";
type SpecificIssue = Exclude<AutomaticOfferIssue["type"], CalendarIssue | RateCoverageIssue | "min_stay" | LegacyIssue>;
type AttentionReason = NonNullable<Inquiry["attentionReason"]>;
const rateCoverageLabel = "No suitable room has a usable rate for every night with the requested meal plan.";

const issueLabels = {
  guest_note: "The guest left a note for staff to review.",
  multi_room_offer_unavailable: "No requested date range has enough suitable rooms with valid rates for the whole group.",
  missing_phone_country_code: "The phone number and email address are missing.",
  missing_guest_contact: "The phone number and email address are missing.",
  meal_plan_needed: "A requested room is missing a supported meal plan.",
  no_active_rooms: "There are no active room categories to offer.",
  room_capacity: "No active room category fits the guest counts and children’s ages.",
  room_capacity_rule: "The rooms that fit have too many empty places or require more notice before check-in.",
  rooms_unavailable: "No suitable room is available for the full stay.",
  weekly_stay_required: "Automatic offers require a stay of one or more full weeks.",
  stay_too_long: "This stay exceeds the maximum length for automatic offers.",
} satisfies Record<SpecificIssue, string>;

const fallbackLabels = {
  no_matching_room: "Ospio found no suitable room for the guest count and dates.",
  meal_plan_unavailable: rateCoverageLabel,
  missing_rate: rateCoverageLabel,
  ambiguous_rate: rateCoverageLabel,
} satisfies Partial<Record<AttentionReason, string>>;

const dateLabels = {
  calendar_blocked: "Calendar blocks or limits close suitable rooms on {{v0}}.",
  calendar_reserved: "Existing reservations fill suitable rooms on {{v0}}.",
} satisfies Record<CalendarIssue, string>;

export const declineRuleSections: ReadonlyArray<{ title: string; description?: string; reasons: readonly string[] }> = [
  {
    title: "Request details",
    reasons: [
      issueLabels.guest_note,
      issueLabels.missing_guest_contact,
      issueLabels.meal_plan_needed,
      "The stay is not a whole number of weeks and the hotel requires weekly stays.",
      issueLabels.stay_too_long,
    ],
  },
  {
    title: "Room fit and availability",
    reasons: [
      issueLabels.room_capacity,
      issueLabels.room_capacity_rule,
      "After room blocks, nightly limits and bookings are applied, too few suitable rooms are available for the full stay.",
    ],
  },
  {
    title: "Rates and meal plans",
    description: "Ospio adds up each night’s price, even when the rate changes during the stay.",
    reasons: [
      rateCoverageLabel,
      "The stay is shorter than the minimum for the matching rates.",
    ],
  },
  {
    title: "Automatic sending",
    reasons: [
      "Email or WhatsApp delivery failed.",
      "Ospio did not confirm the send within 15 minutes.",
    ],
  },
];

function formatDates(dates: string[]) {
  const sorted = [...new Set(dates)].sort();
  const formatter = new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const shown = sorted.slice(0, 3).map((date) => formatter.format(new Date(`${date}T00:00:00Z`))).join(", ");
  return sorted.length > 3 ? t("{{v0}} and {{v1}} more", { v0: shown, v1: sorted.length - 3 }) : shown;
}

export function automaticOfferReviewReasons(request: Pick<HotelRequest, "status" | "attentionReason" | "automaticOfferIssues">): string[] {
  if (request.status !== "attention" || !request.attentionReason) return [];
  const issues = request.automaticOfferIssues ?? [];
  const messages = new Set<string>();
  const dates: Record<CalendarIssue, string[]> = { calendar_blocked: [], calendar_reserved: [] };
  const minimumNights = new Set<number>();
  for (const issue of issues) {
    if (issue.type === "gap" || issue.type === "overlap" || issue.type === "rate_plan_conflict") messages.add(t(rateCoverageLabel));
    else if ("date" in issue) dates[issue.type].push(issue.date);
    else if (issue.type === "min_stay") minimumNights.add(issue.requiredNights);
    else if (issue.type !== "staff_review_selected" && issue.type !== "additional_rooms" && issue.type !== "alternative_dates") messages.add(t(issueLabels[issue.type]));
  }
  for (const [type, affectedDates] of Object.entries(dates)) {
    if (affectedDates.length) messages.add(t(dateLabels[type as CalendarIssue], { v0: formatDates(affectedDates) }));
  }
  if (minimumNights.size) {
    const nights = [...minimumNights].sort((a, b) => a - b).join(", ");
    messages.add(t("Matching rates require minimum stays of {{v0}} nights.", { v0: nights }));
  }
  if (messages.size) return [...messages];
  const fallback = Object.hasOwn(fallbackLabels, request.attentionReason)
    ? fallbackLabels[request.attentionReason as keyof typeof fallbackLabels]
    : undefined;
  return fallback ? [t(fallback)] : [];
}
