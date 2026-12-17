import type { AutomaticOfferIssue } from "@hotel/contracts";
import type { HotelRequest } from "../api/types";
import { locale, t } from "../i18n";

type DatedIssue = Extract<AutomaticOfferIssue, { date: string }>["type"];
type SpecificIssue = Exclude<AutomaticOfferIssue["type"], DatedIssue | "min_stay">;

const issueLabels = {
  guest_note: "The guest left a note for staff to review.",
  alternative_dates: "The guest requested alternative dates. Choose which stay to offer.",
  additional_rooms: "The guest requested multiple rooms. Review the room requirements.",
  missing_phone_country_code: "The phone number is missing its country code.",
  meal_plan_needed: "Choose a supported meal plan for this request.",
  staff_review_selected: "Staff saved this request for review before sending an offer.",
  no_active_rooms: "There are no active room categories to offer.",
  room_capacity: "No active room category fits the number of adults and children.",
  rooms_unavailable: "No room that fits the guests is available in Ospio for every night of the stay.",
  weekly_stay_required: "Automatic offers require a stay of one or more full weeks.",
  stay_too_long: "This stay exceeds the maximum length for automatic offers.",
  rate_plan_conflict: "A rate plan has inconsistent names or currencies across the stay, or uses a different currency from the hotel.",
} satisfies Record<SpecificIssue, string>;

const fallbackLabels: Readonly<Record<string, string>> = {
  no_matching_room: "Ospio found no suitable room for the guest count and dates.",
  meal_plan_unavailable: "No active rate offers the requested meal plan for a suitable room.",
  missing_rate: "No usable rate covers the entire stay for a suitable room and meal plan.",
  ambiguous_rate: "Conflicting rates prevented Ospio from pricing the stay.",
  invalid_guest_data: "Review the guest’s contact and stay details before sending an offer.",
  manual_review: "Review the request before sending an offer.",
};

const dateLabels = {
  calendar_blocked: "Calendar blocks or limits close suitable rooms on {{v0}}.",
  calendar_reserved: "Existing reservations fill suitable rooms on {{v0}}.",
  overlap: "Rates overlap on {{v0}}.",
  gap: "No usable rate was found for {{v0}}.",
} satisfies Record<DatedIssue, string>;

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
  const dates: Record<DatedIssue, string[]> = { calendar_blocked: [], calendar_reserved: [], overlap: [], gap: [] };
  const minimumNights = new Set<number>();
  for (const issue of issues) {
    if ("date" in issue) dates[issue.type].push(issue.date);
    else if (issue.type === "min_stay") minimumNights.add(issue.requiredNights);
    else messages.add(t(issueLabels[issue.type]));
  }
  for (const [type, affectedDates] of Object.entries(dates)) {
    if (affectedDates.length) messages.add(t(dateLabels[type as DatedIssue], { v0: formatDates(affectedDates) }));
  }
  if (minimumNights.size) {
    const nights = [...minimumNights].sort((a, b) => a - b).join(", ");
    messages.add(t("Matching rates require minimum stays of {{v0}} nights.", { v0: nights }));
  }
  if (messages.size) return [...messages];
  const fallback = Object.hasOwn(fallbackLabels, request.attentionReason) ? fallbackLabels[request.attentionReason] : undefined;
  return fallback ? [t(fallback)] : [];
}
