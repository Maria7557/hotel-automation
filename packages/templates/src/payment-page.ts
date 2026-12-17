import { guestEmailLanguageFor, type BankTransferSettings, type TemplateLanguage } from "@hotel/contracts";
import { renderBankTransferDetails } from "./bank-transfer-details.js";
import { colors } from "@hotel/design";
import { copyFor, formatMoney } from "./content.js";
import { guestPageHeaderStyles, renderGuestPageHeader, type GuestPageHotel } from "./guest-page-header.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { formatDepositPercent, guestPaymentDetails } from "./guest-payment-details.js";
import { guestPaymentMessageCopy } from "./guest-payment-message-copy.js";
import { expiredPaymentNotice } from "./guest-reminder.js";
import { guestPageFooterStyles, renderHotelEmailFooter } from "./hotel-email-footer.js";
import { guestStaySummaryStyles, renderGuestStaySummary, type GuestStay } from "./guest-stay-summary.js";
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
  bankTransfer?: BankTransferSettings | null;
  reservationNumber?: string;
  depositPercent?: number | undefined;
  nexiRequested: boolean;
  outcome: "pending" | "unavailable" | null;
  cancellationPolicy?: string;
  expired?: boolean;
  focus?: boolean;
  expiresAt?: Date | null;
  timeZone?: string;
  readOnly?: boolean;
  proposal?: { id: string; option: number };
  optionLabel?: string;
};

export const offerPaymentStyles = `
.payment-controls{margin:24px 0 0;padding:clamp(12px,3vw,20px);border:1px solid #dfe5ec;border-radius:14px;background:#fff;scroll-margin-block-start:20px}
.payment-controls:focus{outline:none}
.payment-heading{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin:0 0 14px}
.payment-heading h2{margin:0;font-size:18px;line-height:1.35}
.payment-amount{color:#17233b;font-size:clamp(18px,4vw,24px);font-weight:700;font-variant-numeric:tabular-nums}
.payment-percent{font-size:14px;font-weight:600}
.payment-heading.deposit-summary{padding:12px 14px;border-radius:10px;background:#f2f5f8;color:#17233b}
.payment-option-label{margin:0 0 10px;color:#445471;font-size:14px}
.payment-heading:has(+.payment-options>.payment-deadline){margin-bottom:4px}
.payment-deadline,.payment-instructions,.payment-method-note{color:#445471;font-size:13px;line-height:1.5;margin:0 0 14px}
.payment-method-note{margin:10px 0 0}
.payment-methods{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(6px,1.8vw,10px);min-inline-size:0;margin:0;padding:0;border:0}
.payment-methods button{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:6px;min-width:0;min-height:76px;padding:10px 4px;border:1px solid #c8d3e2;border-radius:10px;background:#fff;color:#17233b;font:inherit;font-size:clamp(12px,3vw,14px);line-height:1.25;font-weight:650;text-align:center;overflow-wrap:anywhere;cursor:pointer}
.payment-methods .payment-method-primary:enabled{border-color:#5b8fd1;background:#edf3fc;color:#17457d}
.payment-methods button:hover:enabled{border-color:#1769ff;background:#f4f8ff}
.payment-methods button:focus-visible,.payment-policy input:focus-visible,.payment-policy summary:focus-visible{outline:2px solid #1758ad;outline-offset:2px}
.payment-method-icon{display:grid;place-items:center;height:24px;min-width:0;max-width:100%}
.payment-method-icon svg{display:block;max-width:100%;max-height:100%}
.payment-methods button:disabled{background:#f3f5f8;color:#536176;border-color:#e0e5ec;cursor:default}
.payment-methods button:disabled svg{opacity:.55}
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
.payment-policy-error{margin:0 0 10px;color:#b42318;font-size:13px;line-height:1.45}
.payment-notice{margin:0;padding:12px 14px;border-radius:10px;font-size:14px;font-weight:600;background:#edf3fc}
.payment-notice + .payment-notice,.payment-notice + form,.payment-form + .payment-notice{margin-top:12px}
.bank-transfer-details{margin:16px 0 0;padding:14px;border:1px solid #dfe5ec;border-radius:10px;background:#f7f9fc;font-size:14px}
.bank-transfer-details h3,.bank-transfer-details p{margin:0}
.bank-transfer-details dl{display:grid;gap:8px;margin:12px 0}
.bank-transfer-details dl div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:10px}
.bank-transfer-details dd{margin:0;font-weight:650;overflow-wrap:anywhere;user-select:all}
.bank-transfer-details dl div:has(.bank-transfer-copy){position:relative;align-items:center;padding:0 10px;border:1px solid #dfe5ec;border-radius:8px;background:#fff}
.bank-transfer-details dl div:has(.bank-transfer-copy:hover){background:#edf3fc;border-color:#aec6e8}
.bank-transfer-details .bank-transfer-copy{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:8px 0;border-radius:0;background:transparent;color:#17233b;font:inherit;text-align:start;overflow-wrap:anywhere}
.bank-transfer-copy::before{content:"";position:absolute;inset:0;border-radius:8px}
.bank-transfer-copy:focus-visible::before{outline:2px solid #1758ad;outline-offset:2px}
.bank-transfer-copy svg{flex:none;color:#1758ad}
.bank-transfer-details .bank-transfer-toast{position:fixed;z-index:11;inset-block-start:max(16px,env(safe-area-inset-top));inset-inline:16px;width:max-content;max-width:calc(100% - 32px);margin:0 auto;padding:10px 16px;border:1px solid #aec6e8;border-radius:10px;background:#edf3fc;color:#17233b;box-shadow:0 4px 16px #17233b26;font-weight:650;text-align:center;pointer-events:none}
.bank-transfer-toast:empty{opacity:0}
.payment-notice.paid{background:${colors.brand.primaryTint};color:#17457d}
.payment-notice.paid .payment-heading{margin:0}
.payment-notice.paid .payment-amount{color:inherit}
.payment-balance{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin:12px 0 0;padding:0 14px}
@media(forced-colors:active){.payment-policy input{appearance:auto;width:20px;height:20px}.payment-policy input::before{display:none}}
`;

function renderPaymentMethods(input: OfferPaymentControls, language: TemplateLanguage, requestedLanguage?: TemplateLanguage) {
  const { paid, expired, bankRequested, nexiRequested, outcome, paypalAvailable, cancellationPolicy } = input;
  const path = requireAcceptActionPath(input.actionPath);
  const copy = guestPaymentCopy(language);
  const details = guestPaymentMessageCopy(language);
  const { deadline } = guestPaymentDetails({ expiresAt: input.expiresAt ?? null, ...(input.timeZone ? { timeZone: input.timeZone } : {}) }, language);
  const languageQuery = requestedLanguage ? `?${new URLSearchParams({ lang: requestedLanguage })}` : "";
  const suffix = input.proposal ? `-${input.proposal.option}` : "";
  const paypalLabel = !paypalAvailable ? "PayPal" : bankRequested || nexiRequested ? copy.switchToPayPal : copy.payWithPayPal;
  const method = (key: keyof typeof paymentMethodLogos, label: string, disabled: boolean) => {
    const action = input.readOnly ? 'type="button"' : `type="submit" formaction="${escapeHtml(`${path}/${key}${languageQuery}`)}"`;
    const description = key === "paypal" && paypalAvailable ? ` aria-describedby="paypal-instructions${suffix}"` : "";
    return `<button${key === "bank" ? ' class="payment-method-primary"' : ""}${description} ${action}${input.readOnly || disabled ? " disabled" : ""}><span class="payment-method-icon">${paymentMethodLogos[key]}</span><span>${escapeHtml(label)}</span></button>`;
  };
  if (paid) return `<p class="payment-notice paid" role="status">${escapeHtml(copy.paid)}</p>`;
  if (expired) return `<p class="payment-notice" role="status">${escapeHtml(expiredPaymentNotice(language))}</p>`;
  const notice = (message: string) => `<p class="payment-notice" role="status">${escapeHtml(message)}</p>`;
  const bankDetails = bankRequested && input.bankTransfer && input.reservationNumber
    ? renderBankTransferDetails(input.bankTransfer, { ...input, reservationNumber: input.reservationNumber }, language) : "";
  const followUpMethods = [!bankRequested && !input.bankTransfer && copy.bank, !nexiRequested && "Nexi"].filter(Boolean).join(" · ");
  const openControls = input.readOnly ? '<div class="payment-form">' : '<form class="payment-form" method="post">';
  return `${deadline ? `<p class="payment-deadline">${escapeHtml(details.linkExpiry)}: ${escapeHtml(deadline)}</p>` : ""}
  ${outcome === "pending" ? notice(copy.pending) : ""}
  ${outcome === "unavailable" ? notice(copy.paypalUnavailable) : ""}
  ${nexiRequested ? notice(`Nexi · ${copy.requested} ${copy.followUp}`) : ""}
  ${openControls}
    ${input.proposal && !input.readOnly ? `<input type="hidden" name="offerId" value="${escapeHtml(input.proposal.id)}"><input type="hidden" name="option" value="${input.proposal.option}">` : ""}
    ${paypalAvailable ? `<p class="payment-instructions" id="paypal-instructions${suffix}">${escapeHtml(copy.paypalInstructions)}</p>` : ""}
    ${cancellationPolicy ? `<div class="payment-policy">
      <details><summary>${escapeHtml(copy.readPolicies)}</summary><div class="payment-policy-content">${renderGuestTermsContent(cancellationPolicy)}</div></details>
      <label><input id="payment-policy-accepted${suffix}" type="checkbox" role="switch" name="cancellationPolicyAccepted" value="1" autocomplete="off"${input.readOnly ? " disabled" : " required"}> ${escapeHtml(copy.acceptCancellation)}</label>
      <p class="payment-policy-error" id="payment-policy-required${suffix}" role="alert" hidden>${escapeHtml(copy.cancellationRequired)}</p>
    </div>` : ""}
    <fieldset class="payment-methods" aria-label="${escapeHtml(details.action)}">
      ${method("bank", copy.bank, bankRequested)}
      ${method("paypal", paypalLabel, !paypalAvailable)}
      ${method("nexi", "Nexi", nexiRequested)}
    </fieldset>
  ${input.readOnly ? "</div>" : "</form>"}
  ${bankDetails || (bankRequested ? notice(`${copy.bank} · ${copy.requested} ${copy.followUp}`) : "")}
  ${!paypalAvailable && outcome !== "unavailable" ? `<p class="payment-method-note">${escapeHtml(copy.paypalUnavailable)}</p>` : ""}
  ${followUpMethods ? `<p class="payment-method-note"><strong>${escapeHtml(followUpMethods)}</strong> · ${escapeHtml(copy.followUp)}</p>` : ""}`;
}

export function renderOfferPayment(input: OfferPaymentControls, locale?: string, stayTotalCents?: number) {
  const copy = guestPaymentCopy(locale);
  const amount = formatMoney(input.amountCents, copy.language, input.currency);
  const { title } = guestPaymentMessageCopy(copy.language);
  const percent = !input.paid && !input.expired && input.depositPercent !== undefined
    ? ` <span class="payment-percent">(${escapeHtml(formatDepositPercent(input.depositPercent, copy.language))})</span>` : "";
  const suffix = input.proposal ? `-${input.proposal.option}` : "";
  const heading = `<div class="payment-heading${input.paid || input.expired ? "" : " deposit-summary"}"><h2 id="payment-title${suffix}">${escapeHtml(input.paid ? copy.paid : title)}</h2><strong class="payment-amount">${escapeHtml(amount)}${percent}</strong></div>`;
  let content: string;
  if (input.paid) {
    const balance = stayTotalCents === undefined ? "" : formatMoney(Math.max(0, stayTotalCents - input.amountCents), copy.language, input.currency);
    content = `<div class="payment-notice paid" role="status">${heading}</div>
    ${balance ? `<p class="payment-balance"><strong>${escapeHtml(copyFor(copy.language).dueAtCheckIn)}</strong><strong class="payment-amount">${escapeHtml(balance)}</strong></p>` : ""}`;
  } else {
    const methods = renderPaymentMethods(input, copy.language, copy.language);
    content = `${heading}
    ${input.expired ? methods : `<div class="payment-options" id="payment-options${suffix}">${methods}</div>`}`;
  }
  return `<section class="payment-controls" id="payment-methods${suffix}" aria-labelledby="payment-title${suffix}" tabindex="-1"${input.focus ? " data-focus-payment" : ""}>
    ${input.optionLabel ? `<p class="payment-option-label">${escapeHtml(input.optionLabel)}</p>` : ""}
    ${content}
  </section>`;
}

export function renderPaymentPage(input: OfferPaymentControls & {
  hotel: GuestPageHotel;
  stay: GuestStay;
  locale: string;
  requestedLanguage?: TemplateLanguage | undefined;
  mediaBaseUrl?: string;
  paypalCheckout?: { action: string; fields: Record<string, string>; proposalPath: string };
}) {
  const { hotel, paid, outcome, paypalCheckout } = input;
  const copy = guestPaymentCopy(input.requestedLanguage ?? input.locale);
  const message = guestPaymentMessageCopy(copy.language);
  const deposit = formatMoney(input.amountCents, copy.language, input.currency);
  const languageHref = (language: TemplateLanguage) => {
    const query = new URLSearchParams({ lang: language });
    if (outcome && !paid) query.set("paypal", outcome);
    if (paypalCheckout) {
      query.set("payment", "1");
      return `${paypalCheckout.proposalPath}?${query}#payment-methods`;
    }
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
${offerPaymentStyles}
${guestPageHeaderStyles}
${guestPageFooterStyles}
${guestStaySummaryStyles}
</style></head>
<body><main>${renderGuestPageHeader({ hotel, language: copy.language, guestLanguage: guestEmailLanguageFor(input.locale), languageHref, mediaBaseUrl: input.mediaBaseUrl })}
<section class="payment-page-card" id="payment-methods" aria-labelledby="payment-page-title">
<h1 id="payment-page-title">${escapeHtml(message.title)}</h1>
${renderGuestStaySummary(input.stay, copy.language)}
<p class="payment-heading">${escapeHtml(copyFor(copy.language).deposit)} <strong class="payment-amount">${escapeHtml(deposit)}</strong></p>
${paypalCheckout ? `<p class="payment-instructions">${escapeHtml(copy.paypalInstructions)}</p>
<form id="paypal-standard-checkout" method="post" action="${escapeHtml(paypalCheckout.action)}" accept-charset="UTF-8">
  ${Object.entries(paypalCheckout.fields).map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`).join("")}
  <div class="payment-methods"><button type="submit">${escapeHtml(copy.payWithPayPal)}</button></div>
</form>` : renderPaymentMethods(input, copy.language, input.requestedLanguage)}
</section>
${renderHotelEmailFooter(hotel, copy.language, { guestPage: true }).html}
</main></body></html>`;
}
