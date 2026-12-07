import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatMoney } from "./content.js";
import { guestPageHeaderStyles, renderGuestPageHeader, type GuestPageHotel } from "./guest-page-header.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { expiredPaymentNotice } from "./guest-reminder.js";
import { guestPageFooterStyles, renderHotelEmailFooter } from "./hotel-email-footer.js";
import { paymentLinkSubjects } from "./payment-link-email.js";
import { paymentMethodLogos } from "./payment-method-logos.js";
import { escapeHtml, requireAcceptActionPath } from "./security.js";

export type OfferPaymentControls = {
  amountCents: number;
  currency: string;
  actionPath: string;
  paypalAvailable: boolean;
  paid: boolean;
  bankRequested: boolean;
  nexiRequested: boolean;
  outcome: "pending" | "unavailable" | null;
  expired?: boolean;
  open?: boolean;
};

export const offerPaymentStyles = `
.payment-controls{margin:24px 0 0;padding:16px;border:1px solid #dfe5ec;border-radius:14px;background:#fff}
.payment-controls details[open] .payment-toggle{margin-bottom:16px}
.payment-toggle{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;list-style:none;padding:12px 16px;min-height:44px;background:#1769ff;color:white;border-radius:12px;font-weight:650;cursor:pointer}
.payment-toggle::-webkit-details-marker{display:none}
.payment-toggle:focus-visible{outline:2px solid #1758ad;outline-offset:3px}
.payment-methods form{margin:0 0 12px}
.payment-methods form p{font-size:14px;color:#445471;margin:6px 0 14px}
.payment-methods button{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:8px 14px;min-height:44px;border:1px solid #aebdd4;border-radius:10px;background:#fff;color:#17233b;font:inherit;font-weight:650;text-align:start;cursor:pointer}
.payment-methods button svg{display:block;flex:none}
.payment-methods button:disabled{background:#f0f3f8;color:#48576f;border-color:#dfe3eb;cursor:default}
.payment-notice{margin:0;padding:12px 16px;border-radius:10px;font-weight:600;background:#edf3fc}
.payment-notice + form{margin-top:12px}
.payment-notice.paid{background:#e8f7ed;color:#165931}
`;

function renderPaymentMethods(input: OfferPaymentControls, language: TemplateLanguage, requestedLanguage?: TemplateLanguage) {
  const { paid, expired, bankRequested, nexiRequested, outcome, paypalAvailable } = input;
  const path = requireAcceptActionPath(input.actionPath);
  const copy = guestPaymentCopy(language);
  const languageQuery = requestedLanguage ? `?${new URLSearchParams({ lang: requestedLanguage })}` : "";
  const method = (key: keyof typeof paymentMethodLogos, label: string, disabled: boolean, detail?: string) =>
    `<form method="post" action="${escapeHtml(`${path}/${key}${languageQuery}`)}">
      <button type="submit"${disabled ? " disabled" : ""}><span>${escapeHtml(label)}</span>${paymentMethodLogos[key]}</button>
      ${detail ? `<p>${escapeHtml(detail)}</p>` : ""}
    </form>`;
  if (paid) return `<p class="payment-notice paid" role="status">${escapeHtml(copy.paid)}</p>`;
  if (expired) return `<p class="payment-notice" role="status">${escapeHtml(expiredPaymentNotice(language))}</p>`;
  return `<div class="payment-methods">
    ${outcome === "pending" ? `<p class="payment-notice" role="status">${escapeHtml(copy.pending)}</p>` : ""}
    ${method("paypal", "PayPal", !paypalAvailable, !paypalAvailable || outcome === "unavailable" ? copy.paypalUnavailable : undefined)}
    ${method("bank", copy.bank, bankRequested, bankRequested ? `${copy.requested} ${copy.followUp}` : copy.followUp)}
    ${method("nexi", "Nexi", nexiRequested, nexiRequested ? `${copy.requested} ${copy.followUp}` : copy.followUp)}
  </div>`;
}

export function renderOfferPayment(input: OfferPaymentControls, locale?: string) {
  const copy = guestPaymentCopy(locale);
  const methods = renderPaymentMethods(input, copy.language, copy.language);
  const amount = formatMoney(input.amountCents, copy.language, input.currency);
  return `<section class="payment-controls" id="payment-methods">
    ${input.paid || input.expired ? methods : `<details${input.open ? " open" : ""}>
      <summary class="payment-toggle">${escapeHtml(copy.payDeposit)} <span>${escapeHtml(amount)}</span></summary>
      ${methods}
    </details>`}
  </section>`;
}

export function renderPaymentPage(input: OfferPaymentControls & {
  hotel: GuestPageHotel;
  locale: string;
  requestedLanguage?: TemplateLanguage | undefined;
  mediaBaseUrl?: string;
  reservationNumber: string;
}) {
  const { hotel, paid, outcome } = input;
  const copy = guestPaymentCopy(input.requestedLanguage ?? input.locale);
  const title = paymentLinkSubjects[copy.language];
  const amount = formatMoney(input.amountCents, copy.language, input.currency);
  const languageHref = (language: TemplateLanguage) => {
    const query = new URLSearchParams({ lang: language });
    if (outcome && !paid) query.set("paypal", outcome);
    return `?${query}`;
  };
  return `<!doctype html>
<html lang="${copy.language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} · ${escapeHtml(hotel.name)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eff4fa;color:#17233b;font:16px/1.5 system-ui,sans-serif}
main{width:min(100% - 32px,560px);margin:clamp(24px,8vh,80px) auto;background:#fff;border:1px solid #dfe7f3;border-radius:20px;padding:clamp(20px,5vw,36px)}
h1{font-size:clamp(25px,6vw,34px);line-height:1.2;margin:8px 0 16px}
.summary{background:#edf3fc;border-radius:12px;padding:16px;margin:0 0 24px}.summary strong{font-size:22px;display:block}
${offerPaymentStyles}
${guestPageHeaderStyles}
${guestPageFooterStyles}
</style></head>
<body><main>${renderGuestPageHeader({ hotel, language: copy.language, guestLanguage: guestEmailLanguageFor(input.locale), languageHref, mediaBaseUrl: input.mediaBaseUrl })}
<h1>${escapeHtml(title)}</h1>
<p class="summary">${escapeHtml(copyFor(copy.language).deposit)} · #${escapeHtml(input.reservationNumber)}<strong>${escapeHtml(amount)}</strong></p>
${renderPaymentMethods(input, copy.language, input.requestedLanguage)}
${renderHotelEmailFooter(hotel, copy.language, { guestPage: true }).html}
</main></body></html>`;
}
