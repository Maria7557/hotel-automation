import type { AutomaticOfferIssue, Inquiry } from "@hotel/contracts";
import { BedDouble, CalendarClock, CalendarRange, CalendarX, ContactRound, MailX, MessageSquareText, ReceiptText, TimerOff, UsersRound, Utensils, type LucideIcon } from "lucide-react-native";
import type { HotelRequest } from "../api/types";
import { locale, t } from "../i18n";
import type { MainPage } from "../navigation/routes";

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
  room_capacity_rule: "No available room meets the hotel’s offer rule for capacity and advance notice.",
  custom_room_case_unavailable: "The matching custom case could not produce an offer.",
  rooms_unavailable: "No suitable room is available for the full stay.",
  weekly_stay_required: "Automatic offers require a stay of one or more full weeks.",
  stay_weekdays: "The requested arrival or departure falls outside the allowed weekdays.",
  alternative_proposition_failed: "Failed to find an alternative proposition.",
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

type RuleSection = {
  title: string;
  icon?: LucideIcon;
  description?: string;
  reasons?: readonly { label: string; icon: LucideIcon }[];
  link?: { page: MainPage; label: string };
};

export const declineRuleSections: readonly RuleSection[] = [
  {
    title: "Custom Cases",
    icon: BedDouble,
    description: "The first matching custom case controls room selection. If it cannot produce an offer, send the request to staff review.",
    link: { page: "settings/messages/rules/offer-rules", label: "Manage Custom Cases" },
  },
  {
    title: "Request details",
    reasons: [
      { label: issueLabels.guest_note, icon: MessageSquareText },
      { label: issueLabels.missing_guest_contact, icon: ContactRound },
      { label: issueLabels.meal_plan_needed, icon: Utensils },
      { label: issueLabels.stay_too_long, icon: CalendarRange },
      { label: issueLabels.no_active_rooms, icon: BedDouble },
      { label: issueLabels.room_capacity, icon: UsersRound },
      { label: issueLabels.room_capacity_rule, icon: CalendarClock },
      { label: rateCoverageLabel, icon: ReceiptText },
    ],
  },
  {
    title: "Automatic sending",
    reasons: [
      { label: "Email or WhatsApp delivery failed.", icon: MailX },
      { label: "Ospio did not confirm the send within 15 minutes.", icon: TimerOff },
    ],
  },
  {
    title: issueLabels.alternative_proposition_failed,
    description: "Flag the request for staff review when no alternative meets the offer rules.",
    link: { page: "settings/messages/rules/alternative-rules", label: "Rules for Alternative Proposition" },
  },
];

export const alternativeRuleSections: readonly RuleSection[] = [
  {
    title: "Arrival or departure on a restricted weekday",
    icon: CalendarX,
    description: "Move the arrival and departure to the nearest allowed dates. Send one offer that meets the hotel’s offer rules.",
  },
  {
    title: "No availability",
    icon: BedDouble,
    description: "Check all suitable rooms for the closest available stay before and after the requested dates. Send up to two offers for the same number of nights, using the hotel’s room preferences.",
  },
  {
    title: "Minimum stay or whole-week requirement",
    icon: CalendarRange,
    description: "Keep the arrival date and extend or shorten the stay to meet the rate and stay rules. Send up to two offers with suitable rooms.",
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
