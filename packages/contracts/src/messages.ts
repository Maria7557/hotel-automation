import { DEFAULT_GUEST_LANGUAGE, templateLanguageFor, type TemplateLanguage } from "./languages.js";

export const hotelEmailTemplateKinds = [
  "inquiry_confirmation",
  "stay_proposal",
  "alternative_stays",
  "offer_review_reminder",
  "payment_link",
  "payment_reminder",
  "bank_transfer_confirmation",
  "hotel_payment_request",
  "new_request_notification",
] as const;

export type HotelEmailTemplateKind = typeof hotelEmailTemplateKinds[number];
export type HotelEmailTemplate = { kind: HotelEmailTemplateKind; subject: string; html: string; text: string };

export const hotelWhatsAppTemplateKinds = ["stay_proposal", "alternative_stays", "offer_review_reminder", "payment_link", "payment_reminder"] as const;
export type HotelWhatsAppTemplateKind = typeof hotelWhatsAppTemplateKinds[number];
export type HotelWhatsAppTemplate = { kind: HotelWhatsAppTemplateKind; name: string; text: string };

export type MessageTemplateReference = { language: TemplateLanguage } & (
  | { channel: "email"; kind: HotelEmailTemplateKind }
  | { channel: "whatsapp"; kind: HotelWhatsAppTemplateKind }
);

export type OfferMessageHistoryEntry = {
  id: string;
  groupId?: string;
  template: MessageTemplateReference;
  sentAt: string;
  recipient: string;
  subject?: string;
};

export type PaymentLinkTemplates = {
  emailSubjectTemplate?: string | undefined;
  emailBodyTemplate?: string | undefined;
  whatsappBodyTemplate?: string | undefined;
};

export type MessageTemplates = {
  emailSubjectTemplate: string;
  emailBodyTemplate: string;
  whatsappBodyTemplate: string;
  paymentLink?: PaymentLinkTemplates | undefined;
};

export type MessageTemplateSettings = MessageTemplates & {
  templateLanguage?: TemplateLanguage | undefined;
  translations?: Partial<Record<TemplateLanguage, MessageTemplates>> | undefined;
};

export function resolveMessageTemplates(settings: MessageTemplateSettings, requestedLanguage?: string | null) {
  const requested = templateLanguageFor(requestedLanguage);
  const translation = requested ? settings.translations?.[requested] : undefined;
  if (requested && translation) return { templates: translation, language: requested };
  const language = settings.templateLanguage ?? DEFAULT_GUEST_LANGUAGE;
  return { templates: settings.translations?.[language] ?? settings, language };
}

export function resolveGuestEmailTemplates(
  settings: MessageTemplateSettings | null,
  language: TemplateLanguage,
): Pick<MessageTemplates, "emailSubjectTemplate" | "emailBodyTemplate"> | undefined {
  if (!settings) return undefined;
  return settings.translations?.[language] ?? ((settings.templateLanguage ?? DEFAULT_GUEST_LANGUAGE) === language ? settings : undefined);
}
