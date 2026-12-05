import { locale as uiLocale } from "../i18n";
import { requestLabel } from "../requests/status";
import { AUTOMATIC_SENDING_TIMEOUT_MS, AUTOMATIC_SENDING_TIMEOUT_REASON } from "@hotel/contracts";
import type { DeliverySummary, HotelProfile, HotelRequest } from "./types";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const mockProfile: HotelProfile = {
  name: "Casa Aurelia",
  city: "Florence, Italy",
  address: "",
  countryCode: "IT",
  email: "booking@casaaurelia.it",
  currency: "EUR",
  locale: "en-GB",
  timezone: "Europe/Rome",
  description: "A small independent hotel in the heart of Florence.",
  phone: "+39 055 000 0000",
  website: "https://example.com",
  logoUrl: "",
  photoUrls: [],
  termsText: "Availability is confirmed by the hotel after the offer is accepted.",
  publicKey: "11111111-1111-4111-8111-111111111111",
  allowedOrigins: ["https://hotel.example.com"],
  widgetCss: "",
};

const primaryRequests: HotelRequest[] = [
    {
      id: "req_1008",
      reservationNumber: "1",
      guestName: "Anna Rossi",
      mealPlan: "HB",
      checkIn: "2026-11-12",
      checkOut: "2026-11-16",
      occupancy: { adults: 2, childAges: [7] },
      stayLabel: "12–16 November · 4 nights",
      guestLabel: "2 adults · 1 child",
      roomLabel: "Deluxe Room",
      totalLabel: "€ 640",
      totalCents: 64_000,
      currency: "EUR",
      receivedAt: minutesAgo(3),
      acceptedAt: minutesAgo(2),
      status: "payment",
      statusLabel: requestLabel("payment"),
      nextAction: "Review availability",
      email: { status: "sent", recipient: "anna@example.com", processedAt: "2026-10-31T12:11:00.000Z" },
      whatsapp: { status: "sent", recipient: "+393331234567", processedAt: "2026-10-31T12:11:10.000Z" },
    },
    {
      id: "req_1007",
      reservationNumber: "2",
      guestName: "Luca Bianchi",
      mealPlan: "BB",
      checkIn: "2026-11-20",
      checkOut: "2026-11-23",
      occupancy: { adults: 2, childAges: [] },
      stayLabel: "20–23 November · 3 nights",
      guestLabel: "2 adults",
      roomLabel: "Junior Suite",
      totalLabel: "€ 570",
      totalCents: 57_000,
      currency: "EUR",
      receivedAt: minutesAgo(5),
      status: "attention",
      statusLabel: requestLabel("attention", true),
      nextAction: "Retry WhatsApp",
      attentionReason: "WHATSAPP_DELIVERY_FAILED",
      email: { status: "sent", recipient: "luca@example.com", processedAt: "2026-10-31T11:43:00.000Z" },
      whatsapp: { status: "failed", recipient: "+393339876543", lastErrorCode: "WAHA_SESSION_NOT_WORKING", processedAt: null },
    },
    {
      id: "req_1006",
      reservationNumber: "3",
      guestName: "Sofia Müller",
      mealPlan: "FB",
      checkIn: "2026-12-02",
      checkOut: "2026-12-07",
      occupancy: { adults: 2, childAges: [5, 9] },
      stayLabel: "2–7 December · 5 nights",
      guestLabel: "2 adults · 2 children",
      roomLabel: "Family Room",
      totalLabel: "€ 1.050",
      totalCents: 105_000,
      currency: "EUR",
      receivedAt: minutesAgo(20),
      acceptedAt: minutesAgo(15),
      status: "payment",
      statusLabel: requestLabel("payment"),
      nextAction: "Review availability",
      email: { status: "sent", recipient: "sofia@example.com", processedAt: "2026-10-31T10:19:00.000Z" },
      whatsapp: { status: "sent", recipient: "+491701234567", processedAt: "2026-10-31T10:19:08.000Z" },
    },
];

const demoNames = ["Emma Wilson", "Noah Martin", "Olivia Brown", "Liam Garcia", "Mia Taylor", "Ethan Davis", "Ava Moore", "Leo Anderson"];
const pendingDelivery = (variant: number, channel: "email" | "whatsapp", recipient: string): DeliverySummary => ({
  status: "pending",
  state: variant === 1 ? "processing" : "scheduled",
  attemptCount: variant === 3 ? 1 : 0,
  recipient,
  lastErrorCode: variant === 2 ? `${channel.toUpperCase()}_CONNECTION_NOT_READY` : variant === 3 ? "PROVIDER_HTTP_429" : null,
});
const generatedRequests: HotelRequest[] = Array.from({ length: 283 }, (_, index) => {
  const status: HotelRequest["status"] = index < 22 ? "payment" : index < 25 ? "attention" : index < 97 ? "waiting" : "new";
  const totalCents = 28_000 + (index % 7) * 9_500;
  const review = status === "attention" && index === 24;
  const failed = status === "attention" && !review;
  const receivedAt = minutesAgo(status === "new" ? index % 20 : 28 + (index % 180) * 4);
  return {
    id: `req_demo_${index}`,
    reservationNumber: String(index + 4),
    guestName: demoNames[index % demoNames.length]!,
    mealPlan: (["BB", "HB", "FB"] as const)[index % 3]!,
    checkIn: `2026-11-${String(3 + index % 20).padStart(2, "0")}`,
    checkOut: `2026-11-${String(5 + index % 20).padStart(2, "0")}`,
    occupancy: { adults: 2, childAges: index % 4 === 0 ? [7] : [] },
    stayLabel: `${3 + (index % 20)}–${5 + (index % 20)} November · 2 nights`,
    guestLabel: index % 4 === 0 ? "2 adults · 1 child" : "2 adults",
    roomLabel: index % 3 === 0 ? "Deluxe Room" : index % 3 === 1 ? "Classic Double" : "Junior Suite",
    totalLabel: new Intl.NumberFormat(uiLocale(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(totalCents / 100),
    totalCents,
    currency: "EUR",
    receivedAt,
    ...(status === "new" ? { processingDeadlineAt: new Date(Date.parse(receivedAt) + AUTOMATIC_SENDING_TIMEOUT_MS).toISOString() } : {}),
    ...(status === "waiting" ? { offerSentAt: minutesAgo(26 + (index % 180) * 4) } : {}),
    status,
    statusLabel: requestLabel(status, failed),
    ...(status === "payment" ? { nextAction: "Review availability", acceptedAt: minutesAgo(24 + index * 4) } : review ? { nextAction: "Review rates and request" } : failed ? { nextAction: "Review delivery" } : {}),
    ...(review ? { attentionReason: "manual_review" } : {}),
    ...(failed ? { attentionReason: "EMAIL_DELIVERY_FAILED" } : {}),
    email: status === "new" ? pendingDelivery(index % 4, "email", `guest${index + 1}@example.com`) : { status: failed ? "failed" : "sent", recipient: `guest${index + 1}@example.com`, lastErrorCode: failed ? "GMAIL_ACCESS_REVOKED" : null },
    whatsapp: status === "new" && index % 4 !== 0 ? pendingDelivery((index + 1) % 4, "whatsapp", `+39333000${String(index).padStart(4, "0")}`) : { status: index % 4 === 0 ? "unused" : "sent", recipient: `+39333000${String(index).padStart(4, "0")}` },
  };
});

export const mockDashboard = {
  requests: [...primaryRequests, ...generatedRequests],
};

export function refreshDemoSendingStatuses(now = Date.now()) {
  for (const request of mockDashboard.requests) {
    if (request.status !== "new") continue;
    request.processingDeadlineAt ??= new Date(Date.parse(request.receivedAt) + AUTOMATIC_SENDING_TIMEOUT_MS).toISOString();
    const deadline = Date.parse(request.processingDeadlineAt);
    if (!Number.isFinite(deadline) || deadline > now) continue;
    request.status = "attention";
    request.statusLabel = requestLabel("attention", true);
    request.attentionReason = AUTOMATIC_SENDING_TIMEOUT_REASON;
    request.nextAction = "Check delivery and channel connections";
  }
}
