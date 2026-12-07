import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatMoney } from "./content.js";
import { guestPageHeaderStyles, renderGuestPageHeader, type GuestPageHotel } from "./guest-page-header.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { expiredPaymentNotice } from "./guest-reminder.js";
import { renderHotelEmailFooter } from "./hotel-email-footer.js";
import { paymentLinkSubjects } from "./payment-link-email.js";
import { escapeHtml, requireAcceptActionPath } from "./security.js";

export function renderPaymentPage(input: {
  hotel: GuestPageHotel;
  locale: string;
  requestedLanguage?: TemplateLanguage | undefined;
  mediaBaseUrl?: string;
  reservationNumber: string;
  amountCents: number;
  currency: string;
  actionPath: string;
  paypalAvailable: boolean;
  paid: boolean;
  bankRequested: boolean;
  nexiRequested: boolean;
  outcome: "pending" | "unavailable" | null;
  expired?: boolean;
}) {
  const { hotel, paid, bankRequested, nexiRequested, outcome, paypalAvailable } = input;
  const path = requireAcceptActionPath(input.actionPath);
  const copy = guestPaymentCopy(input.requestedLanguage ?? input.locale);
  const title = paymentLinkSubjects[copy.language];
  const amount = formatMoney(input.amountCents, copy.language, input.currency);
  const languageQuery = input.requestedLanguage ? `?${new URLSearchParams({ lang: input.requestedLanguage })}` : "";
  const languageHref = (language: TemplateLanguage) => {
    const query = new URLSearchParams({ lang: language });
    if (outcome && !paid) query.set("paypal", outcome);
    return `?${query}`;
  };
  const method = (key: string, label: string, disabled: boolean, detail?: string) =>
    `<form method="post" action="${escapeHtml(`${path}/${key}${languageQuery}`)}"><button${disabled ? " disabled" : ""}>${escapeHtml(label)}</button>${detail ? `<p>${escapeHtml(detail)}</p>` : ""}</form>`;
  return `<!doctype html>
<html lang="${copy.language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} · ${escapeHtml(hotel.name)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eff4fa;color:#17233b;font:16px/1.5 system-ui,sans-serif}
main{width:min(100% - 32px,560px);margin:clamp(24px,8vh,80px) auto;background:#fff;border:1px solid #dfe7f3;border-radius:20px;padding:clamp(20px,5vw,36px)}
h1{font-size:clamp(25px,6vw,34px);line-height:1.2;margin:8px 0 16px}
.summary{background:#edf3fc;border-radius:12px;padding:16px;margin:0 0 24px}.summary strong{font-size:22px;display:block}
form{margin:0 0 12px}form p{font-size:14px;color:#445471;margin:6px 0 14px}
button{width:100%;background:#fff;border:1px solid #aebdd4;border-radius:10px;font:inherit;font-weight:650;min-height:44px;color:#17233b;cursor:pointer}
form:first-of-type button{background:#1758cd;color:white;border-color:#1758cd}button:disabled,form:first-of-type button:disabled{background:#f0f3f8;color:#48576f;border-color:#dfe7f3;cursor:default}
button:focus-visible{outline:2px solid #1758cd;outline-offset:3px}.notice{font-weight:600;padding:12px 16px;border-radius:10px;background:#edf3fc}.paid{background:#e8f7ed;color:#165931}
${guestPageHeaderStyles}
</style></head>
<body><main>${renderGuestPageHeader({ hotel, language: copy.language, guestLanguage: guestEmailLanguageFor(input.locale), languageHref, mediaBaseUrl: input.mediaBaseUrl })}
<h1>${escapeHtml(title)}</h1>
<p class="summary">${escapeHtml(copyFor(copy.language).deposit)} · #${escapeHtml(input.reservationNumber)}<strong>${escapeHtml(amount)}</strong></p>
${paid ? `<p class="notice paid" role="status">${escapeHtml(copy.paid)}</p>` : input.expired
  ? `<p class="notice" role="status">${escapeHtml(expiredPaymentNotice(copy.language))}</p>` : `
  ${outcome === "pending" ? `<p class="notice" role="status">${escapeHtml(copy.pending)}</p>` : ""}
  ${method("paypal", "PayPal", !paypalAvailable, !paypalAvailable || outcome === "unavailable" ? copy.paypalUnavailable : undefined)}
  ${method("bank", copy.bank, bankRequested, bankRequested ? `${copy.requested} ${copy.followUp}` : copy.followUp)}
  ${method("nexi", "Nexi", nexiRequested, nexiRequested ? `${copy.requested} ${copy.followUp}` : copy.followUp)}
`}
${renderHotelEmailFooter(hotel, copy.language, { guestPage: true }).html}
</main></body></html>`;
}
