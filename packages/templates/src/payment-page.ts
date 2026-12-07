import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { formatMoney } from "./content.js";
import { guestPageHeaderStyles, renderGuestPageHeader, type GuestPageHotel } from "./guest-page-header.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { guestPaymentDetails, type GuestPaymentDetails } from "./guest-payment-details.js";
import { guestPaymentMessageCopy } from "./guest-payment-message-copy.js";
import { expiredPaymentNotice } from "./guest-reminder.js";
import { guestPageFooterStyles, renderHotelEmailFooter } from "./hotel-email-footer.js";
import { renderGuestTermsContent } from "./offer-terms.js";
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
  cancellationPolicy?: string;
  expired?: boolean;
  focus?: boolean;
  expiresAt?: Date | null;
  timeZone?: string;
  readOnly?: boolean;
};

export const offerPaymentStyles = `
.payment-controls{margin:24px 0 0;padding:clamp(12px,3vw,20px);border:1px solid #dfe5ec;border-radius:14px;background:#fff;scroll-margin-block-start:20px}
.payment-controls:focus{outline:none}
.payment-controls:not(:target):not([data-focus-payment]) .payment-options{display:none}
.payment-controls:has(.payment-options):not(:target):not([data-focus-payment]) .payment-heading{margin-bottom:0}
.payment-heading{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin:0 0 14px}
.payment-heading h2{margin:0;font-size:18px;line-height:1.35}
.payment-amount{color:#17233b;font-size:clamp(18px,4vw,24px);font-weight:700;font-variant-numeric:tabular-nums}
.payment-heading:has(+.payment-options>.payment-deadline){margin-bottom:4px}
.payment-deadline,.payment-method-note{color:#445471;font-size:13px;line-height:1.5;margin:0 0 14px}
.payment-method-note{margin:10px 0 0}
.payment-methods{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(6px,1.8vw,10px);min-inline-size:0;margin:0;padding:0;border:0}
.payment-methods button{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:6px;min-width:0;min-height:76px;padding:10px 4px;border:1px solid #c8d3e2;border-radius:10px;background:#fff;color:#17233b;font:inherit;font-size:clamp(12px,3vw,14px);line-height:1.25;font-weight:650;text-align:center;overflow-wrap:anywhere;cursor:pointer}
.payment-methods button:hover:enabled{border-color:#1769ff;background:#f4f8ff}
.payment-methods button:focus-visible,.payment-policy input:focus-visible,.payment-policy summary:focus-visible{outline:2px solid #1758ad;outline-offset:2px}
.payment-method-icon{display:grid;place-items:center;height:24px;min-width:0;max-width:100%}
.payment-method-icon svg{display:block;max-width:100%;max-height:100%}
.payment-methods button:disabled,.payment-form:has(#payment-policy-accepted:not(:checked)) button{background:#f3f5f8;color:#536176;border-color:#e0e5ec;cursor:default}
.payment-methods button:disabled svg,.payment-form:has(#payment-policy-accepted:not(:checked)) button svg{opacity:.55}
.payment-form:has(#payment-policy-accepted:not(:checked)) button{pointer-events:none}
.payment-policy{margin:0 0 14px;padding:0 12px;border:1px solid #dfe5ec;border-radius:10px;background:#f7f9fc}
.payment-policy label{display:flex;align-items:center;gap:10px;min-height:44px;padding:8px 0;font-size:14px;font-weight:600;cursor:pointer}
.payment-policy input{appearance:none;display:grid;align-items:center;width:36px;height:22px;margin:0;padding:2px;border:1px solid #75849a;border-radius:999px;background:#e0e6ef;flex:none;cursor:pointer}
.payment-policy input::before{content:"";width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px #17233b40}
.payment-policy input:checked{background:#1769ff;border-color:#1769ff}
.payment-policy input:checked::before{transform:translateX(14px)}
.payment-policy summary{width:fit-content;padding:10px 0;color:#1758ad;font-size:14px;text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.payment-policy-content{padding:0 0 10px;color:#445471;font-size:14px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
.payment-policy-content .guest-terms-list{margin:0;padding-inline-start:20px}
.payment-policy-content .guest-terms-list>li+li{margin-top:6px}
.payment-notice{margin:0;padding:12px 14px;border-radius:10px;font-size:14px;font-weight:600;background:#edf3fc}
.payment-notice + .payment-notice,.payment-notice + form{margin-top:12px}
.payment-notice.paid{background:#e8f7ed;color:#165931}
@media(forced-colors:active){.payment-policy input{appearance:auto;width:20px;height:20px}.payment-policy input::before{display:none}}
`;

function renderPaymentMethods(input: OfferPaymentControls, language: TemplateLanguage, requestedLanguage?: TemplateLanguage) {
  const { paid, expired, bankRequested, nexiRequested, outcome, paypalAvailable, cancellationPolicy } = input;
  const path = requireAcceptActionPath(input.actionPath);
  const copy = guestPaymentCopy(language);
  const details = guestPaymentMessageCopy(language);
  const { deadline } = guestPaymentDetails({ expiresAt: input.expiresAt ?? null, ...(input.timeZone ? { timeZone: input.timeZone } : {}) }, language);
  const languageQuery = requestedLanguage ? `?${new URLSearchParams({ lang: requestedLanguage })}` : "";
  const method = (key: keyof typeof paymentMethodLogos, label: string, disabled: boolean) => {
    const action = input.readOnly ? 'type="button" aria-disabled="true"' : `type="submit" formaction="${escapeHtml(`${path}/${key}${languageQuery}`)}"`;
    return `<button ${action}${disabled ? " disabled" : ""}><span class="payment-method-icon">${paymentMethodLogos[key]}</span><span>${escapeHtml(label)}</span></button>`;
  };
  if (paid) return `<p class="payment-notice paid" role="status">${escapeHtml(copy.paid)}</p>`;
  if (expired) return `<p class="payment-notice" role="status">${escapeHtml(expiredPaymentNotice(language))}</p>`;
  const notice = (message: string) => `<p class="payment-notice" role="status">${escapeHtml(message)}</p>`;
  const followUpMethods = [!bankRequested && copy.bank, !nexiRequested && "Nexi"].filter(Boolean).join(" · ");
  const openControls = input.readOnly ? '<div class="payment-form">' : '<form class="payment-form" method="post">';
  return `${deadline && !bankRequested && !nexiRequested ? `<p class="payment-deadline">${escapeHtml(details.linkExpiry)}: ${escapeHtml(deadline)}</p>` : ""}
  ${outcome === "pending" ? notice(copy.pending) : ""}
  ${outcome === "unavailable" ? notice(copy.paypalUnavailable) : ""}
  ${bankRequested ? notice(`${copy.bank} · ${copy.requested} ${copy.followUp}`) : ""}
  ${nexiRequested ? notice(`Nexi · ${copy.requested} ${copy.followUp}`) : ""}
  ${openControls}
    ${cancellationPolicy ? `<div class="payment-policy">
      <details><summary>${escapeHtml(copy.readPolicies)}</summary><div class="payment-policy-content">${renderGuestTermsContent(cancellationPolicy)}</div></details>
      <label><input id="payment-policy-accepted" type="checkbox" role="switch" name="cancellationPolicyAccepted" value="1" autocomplete="off" required> ${escapeHtml(copy.acceptCancellation)}</label>
    </div>` : ""}
    <fieldset class="payment-methods" aria-label="${escapeHtml(details.action)}">
      ${method("paypal", "PayPal", !paypalAvailable)}
      ${method("bank", copy.bank, bankRequested)}
      ${method("nexi", "Nexi", nexiRequested)}
    </fieldset>
  ${input.readOnly ? "</div>" : "</form>"}
  ${!paypalAvailable && outcome !== "unavailable" ? `<p class="payment-method-note">${escapeHtml(copy.paypalUnavailable)}</p>` : ""}
  ${followUpMethods ? `<p class="payment-method-note"><strong>${escapeHtml(followUpMethods)}</strong> · ${escapeHtml(copy.followUp)}</p>` : ""}`;
}

export function renderOfferPayment(input: OfferPaymentControls, locale?: string) {
  const copy = guestPaymentCopy(locale);
  const methods = renderPaymentMethods(input, copy.language, copy.language);
  const amount = formatMoney(input.amountCents, copy.language, input.currency);
  const { title } = guestPaymentMessageCopy(copy.language);
  return `<section class="payment-controls" id="payment-methods" aria-labelledby="payment-title" tabindex="-1"${input.focus ? " data-focus-payment" : ""}>
    <div class="payment-heading"><h2 id="payment-title">${escapeHtml(title)}</h2><strong class="payment-amount">${escapeHtml(amount)}</strong></div>
    ${input.paid || input.expired ? methods : `<div class="payment-options" id="payment-options">${methods}</div>`}
  </section>`;
}

export function renderPaymentPage(input: OfferPaymentControls & GuestPaymentDetails & {
  hotel: GuestPageHotel;
  locale: string;
  requestedLanguage?: TemplateLanguage | undefined;
  mediaBaseUrl?: string;
}) {
  const { hotel, paid, outcome } = input;
  const copy = guestPaymentCopy(input.requestedLanguage ?? input.locale);
  const message = guestPaymentMessageCopy(copy.language);
  const { rows } = guestPaymentDetails({ amountCents: input.amountCents, currency: input.currency,
    ...(input.checkIn && input.checkOut ? { checkIn: input.checkIn, checkOut: input.checkOut } : {}) }, copy.language);
  const languageHref = (language: TemplateLanguage) => {
    const query = new URLSearchParams({ lang: language });
    if (outcome && !paid) query.set("paypal", outcome);
    return `?${query}`;
  };
  return `<!doctype html>
<html lang="${copy.language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(message.title)} — ${escapeHtml(hotel.name)}</title>
${input.readOnly ? "" : '<script defer src="/proposal/guest-payment.js"></script>'}
<style>
*{box-sizing:border-box}body{margin:0;background:#f1f1f1;color:#17233b;font:16px/1.5 system-ui,sans-serif}
main{width:min(100% - 32px,560px);margin:clamp(24px,8vh,80px) auto}
.payment-page-card{background:#fff;border:1px solid #dfe7f3;border-radius:20px;padding:clamp(16px,5vw,36px)}
h1{font-size:clamp(25px,6vw,34px);line-height:1.2;margin:8px 0 16px}
.summary{background:#edf3fc;border-radius:12px;padding:16px;margin:0 0 24px}.summary dt{font-weight:600}.summary dd{margin:0 0 8px}.summary dd:last-child{margin:0}
${offerPaymentStyles}
${guestPageHeaderStyles}
${guestPageFooterStyles}
</style></head>
<body><main>${renderGuestPageHeader({ hotel, language: copy.language, guestLanguage: guestEmailLanguageFor(input.locale), languageHref, mediaBaseUrl: input.mediaBaseUrl })}
<section class="payment-page-card" aria-labelledby="payment-page-title">
<h1 id="payment-page-title">${escapeHtml(message.title)}</h1>
<dl class="summary">${rows.map(({ label, value }) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")}</dl>
${renderPaymentMethods(input, copy.language, input.requestedLanguage)}
</section>
${renderHotelEmailFooter(hotel, copy.language, { guestPage: true }).html}
</main></body></html>`;
}
