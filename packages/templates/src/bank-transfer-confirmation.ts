import { bankTransferPageIntroduction } from "./bank-transfer-details.js";
import { guestEmailLanguageFor } from "@hotel/contracts";
import { copyFor } from "./content.js";
import { emailParagraphHtml, guestMessageSubject, renderGuestEmailLayout, renderGuestEmailText } from "./guest-email-layout.js";
import { guestIntroduction, guestPaymentDetails, paymentDetailsText, paymentOptionsUrl, type GuestPaymentDetails } from "./guest-payment-details.js";
import { guestPaymentMessageCopy } from "./guest-payment-message-copy.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";

export function renderBankTransferConfirmation(input: GuestPaymentDetails & {
  hotel: HotelEmailProfile & { logoUrl?: string | null };
  guestName?: string;
  locale?: string;
  offerUrl?: string;
  paymentUrl?: string;
  instructionsOnPage?: boolean;
}) {
  const { hotel, offerUrl, paymentUrl } = input;
  const language = guestEmailLanguageFor(input.locale);
  const copy = guestPaymentMessageCopy(language);
  const introduction = guestIntroduction(language, input.guestName ?? "", input.instructionsOnPage ? bankTransferPageIntroduction(language) : copy.bankIntroduction);
  const url = offerUrl ?? paymentUrl;
  const actions = [{ label: paymentUrl && !offerUrl ? copy.action : copyFor(language).emailCta, url: url === undefined ? undefined : paymentOptionsUrl(url) }];
  const details = [paymentDetailsText(guestPaymentDetails(input, language).rows), copy.help].filter(Boolean).join("\n\n");
  const subject = guestMessageSubject(copy.bankTitle, hotel.name);
  return {
    subject,
    text: renderGuestEmailText({ language, hotel, introduction, actions, details }),
    html: renderGuestEmailLayout({
      language, title: subject, heading: copy.bankTitle, hotel, introductionHtml: emailParagraphHtml(introduction), actions,
      detailsHtml: `        <p style="margin:0;font-size:16px;line-height:24px">${emailParagraphHtml(details)}</p>`,
    }),
  };
}
