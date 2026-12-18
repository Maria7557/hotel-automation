import { guestEmailLanguageFor, hotelWhatsAppTemplateKinds, templateLanguages, type HotelEmailTemplateKind, type HotelWhatsAppTemplateKind, type OfferMessageHistoryEntry, type TemplateLanguage } from "@hotel/contracts";
import { resolveLanguage } from "@hotel/i18n";
import { z } from "zod";
import { unsealPrivateValue } from "./public-token.js";
import { BANK_TRANSFER_CONFIRMATION_KIND, HOTEL_PAYMENT_NOTICE_KIND, OFFER_REMINDER_KIND, PAYMENT_LINK_KIND, PAYMENT_REMINDER_KIND } from "../repositories/types.js";
import type { DeliveryRecord, HotelProfile, InquiryRecord, OfferRecord } from "../repositories/types.js";

const offerMessageKinds: Readonly<Partial<Record<string, HotelEmailTemplateKind>>> = {
  offer: "stay_proposal",
  [OFFER_REMINDER_KIND]: "offer_review_reminder",
  [PAYMENT_LINK_KIND]: "payment_link",
  [PAYMENT_REMINDER_KIND]: "payment_reminder",
  [BANK_TRANSFER_CONFIRMATION_KIND]: "bank_transfer_confirmation",
  [HOTEL_PAYMENT_NOTICE_KIND]: "hotel_payment_request",
};
const whatsappKinds = new Set<string>(hotelWhatsAppTemplateKinds);
const sentMessagesSchema = z.array(z.object({
  sentAt: z.iso.datetime(),
  language: z.enum(templateLanguages).optional(),
  subjectCiphertext: z.string().optional(),
  redirectedRecipient: z.string().optional(),
}));
export type SentMessageMetadata = { language: TemplateLanguage; subjectCiphertext?: string; redirectedRecipient?: string };

// Older delivery rows record only the latest successful send.
export function sentMessagesForDelivery(delivery: Pick<DeliveryRecord, "payload" | "state" | "createdAt" | "processedAt">): z.infer<typeof sentMessagesSchema> {
  const saved = sentMessagesSchema.safeParse(delivery.payload.sentMessages);
  if (saved.success && saved.data.length) return saved.data;
  return delivery.state === "provider_accepted" || delivery.state === "delivered"
    ? [{ sentAt: (delivery.processedAt ?? delivery.createdAt).toISOString() }]
    : [];
}

export function deliveryTemplateLanguage(
  delivery: Pick<DeliveryRecord, "kind" | "payload">,
  hotel: Pick<HotelProfile, "locale">,
  inquiry: Pick<InquiryRecord, "locale"> | null,
  offer: Pick<OfferRecord, "snapshot"> | null,
): TemplateLanguage {
  if (delivery.kind === HOTEL_PAYMENT_NOTICE_KIND) return resolveLanguage(hotel.locale);
  const guest = offer?.snapshot.guestSnapshot;
  const offerLanguage = guest && typeof guest === "object" && "language" in guest ? guest.language : undefined;
  const language = delivery.payload.language ?? (delivery.kind === "offer" ? offerLanguage : inquiry?.locale);
  return guestEmailLanguageFor(typeof language === "string" ? language : undefined);
}

export function offerMessageHistory(
  hotel: HotelProfile, inquiry: InquiryRecord, offers: OfferRecord[], deliveries: DeliveryRecord[], secret: string,
) {
  const versions = new Map(offers.map((offer) => [offer.id, offer]));
  const histories = new Map<string, OfferMessageHistoryEntry[]>();
  for (const delivery of deliveries) {
    if (delivery.inquiryId !== inquiry.id || !delivery.offerVersionId || delivery.channel === "push") continue;
    const defaultKind = Object.hasOwn(offerMessageKinds, delivery.kind) ? offerMessageKinds[delivery.kind] : undefined;
    if (!defaultKind) continue;
    const version = versions.get(delivery.offerVersionId);
    if (!version) continue;
    const payloadOfferId = delivery.payload.offerId;
    const sentOffer = (typeof payloadOfferId === "string" ? versions.get(payloadOfferId) : undefined) ?? version;
    const kind = delivery.kind === "offer" && sentOffer.snapshot.kind === "alternative_stays" ? "alternative_stays" : defaultKind;
    if (delivery.channel === "whatsapp" && !whatsappKinds.has(kind)) continue;
    const proposalId = version.proposalId ?? version.id;
    // Payment reminders can repeat for the same offer when the payment deadline is renewed.
    const expiresAt = delivery.payload.expiresAt;
    const groupId = kind === "payment_reminder" && typeof expiresAt === "number" ? `${sentOffer.id}:${expiresAt}` : sentOffer.id;
    sentMessagesForDelivery(delivery).forEach(({ sentAt, subjectCiphertext, language, redirectedRecipient }, index) => {
      const locale = language ?? deliveryTemplateLanguage(delivery, hotel, inquiry, sentOffer);
      const template = delivery.channel === "email"
        ? { channel: "email" as const, kind, language: locale }
        : { channel: "whatsapp" as const, kind: kind as HotelWhatsAppTemplateKind, language: locale };
      const history = histories.get(proposalId) ?? [];
      let subject: string | undefined;
      if (subjectCiphertext && delivery.channel === "email") {
        try { subject = unsealPrivateValue(subjectCiphertext, secret); }
        catch { /* Older records can use the template title if their original subject is unavailable. */ }
      }
      history.push({ id: `${delivery.id}:${index}`, groupId, sentAt, template, recipient: redirectedRecipient ?? delivery.recipient, ...(subject ? { subject } : {}) });
      histories.set(proposalId, history);
    });
  }
  for (const history of histories.values()) {
    history.sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.id.localeCompare(a.id));
  }
  return histories;
}
