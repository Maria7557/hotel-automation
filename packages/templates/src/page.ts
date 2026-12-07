import { templateLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { translate } from "@hotel/i18n";
import { copyFor, formatDate, formatGuests, formatStay, languageFor, localeFor } from "./content.js";
import { additionalAcceptanceCopy } from "./guest-acceptance-copy.js";
import { guestPageHeaderStyles, renderGuestPageHeader } from "./guest-page-header.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { offerPaymentStyles, renderOfferPayment } from "./payment-page.js";
import { guestPageFooterStyles, renderHotelEmailFooter } from "./hotel-email-footer.js";
import { escapeHtml, requireAcceptActionPath, safeImageUrl, safeWebsiteUrl } from "./security.js";
import type { OfferSnapshot, PageRenderContext } from "./types.js";
import { guestBoardLabel, renderBoardBadge, renderOfferBoardBadge } from "./board.js";
import { hasAlternativeStay, snapshotForOption } from "./offer-details.js";
import { offerSections, proposalStayFacts, stayLength } from "./proposal-details.js";
import { renderOfferTerms } from "./offer-terms.js";

function statusText(context: PageRenderContext): string {
  const copy = copyFor(context.locale);
  return copy[context.state];
}

function roomGallery(
  photos: readonly Readonly<{ url: string; alt: string; sortOrder?: number }>[] | undefined,
  roomName: string,
  optionIndex: number,
  { locale, mediaBaseUrl }: PageRenderContext,
): string {
  const copy = copyFor(locale);
  const safePhotos = [...(photos ?? [])]
    .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
    .map((photo) => ({ ...photo, safeUrl: safeImageUrl(photo.url, mediaBaseUrl) }))
    .filter((photo): photo is typeof photo & { safeUrl: string } => photo.safeUrl !== null);

  if (safePhotos.length === 0) return "";

  const photoCount = safePhotos.length;
  const thumbnailLinks = safePhotos
    .map(
      (photo, index) =>
        `<a class="room-thumb${index === 0 ? " is-active" : ""}" href="#photo-${optionIndex}-${index}" aria-label="${escapeHtml(copy.openPhoto(index + 1, photoCount))}"><img src="${escapeHtml(photo.safeUrl)}" alt="${escapeHtml(photo.alt || roomName)}"${index > 0 ? ' loading="lazy"' : ""}></a>`,
    )
    .join("");
  const lightboxes = safePhotos
    .map((photo, index) => {
      const previous = index === 0 ? photoCount - 1 : index - 1;
      const next = index === photoCount - 1 ? 0 : index + 1;
      return `<span class="photo-lightbox" id="photo-${optionIndex}-${index}" role="dialog" aria-modal="true" aria-label="${escapeHtml(copy.openPhoto(index + 1, photoCount))}">
          <a class="photo-backdrop" href="#option-${optionIndex}" aria-label="${escapeHtml(copy.closePhoto)}"></a>
          <span class="photo-stage">
            <img src="${escapeHtml(photo.safeUrl)}" alt="${escapeHtml(photo.alt || roomName)}" loading="lazy">
            <span class="photo-toolbar"><strong>${escapeHtml(roomName)}</strong><span>${index + 1} / ${photoCount}</span></span>
            <a class="photo-close" href="#option-${optionIndex}" aria-label="${escapeHtml(copy.closePhoto)}">×</a>
            ${photoCount > 1 ? `<a class="photo-nav photo-prev" href="#photo-${optionIndex}-${previous}" aria-label="${escapeHtml(copy.previousPhoto)}">‹</a><a class="photo-nav photo-next" href="#photo-${optionIndex}-${next}" aria-label="${escapeHtml(copy.nextPhoto)}">›</a>` : ""}
          </span>
        </span>`;
    })
    .join("");

  const hero = safePhotos[0]!;
  return `<span class="room-gallery">
      <a class="room-hero" href="#photo-${optionIndex}-0" aria-label="${escapeHtml(copy.openPhoto(1, photoCount))}"><img src="${escapeHtml(hero.safeUrl)}" alt="${escapeHtml(hero.alt || roomName)}"><span class="gallery-count">${escapeHtml(copy.photos(photoCount))}</span></a>
      <span class="room-thumbnails" aria-label="${escapeHtml(copy.photos(photoCount))}">${thumbnailLinks}</span>
    </span>${lightboxes}`;
}

function optionCards(snapshot: OfferSnapshot, context: PageRenderContext): string {
  const copy = copyFor(context.locale);
  if (snapshot.options.length === 0) return `<p class="empty">${escapeHtml(copy.noOptions)}</p>`;
  const selectedIndex = context.selectedOptionIndex ?? 0;

  return snapshot.options
    .map((option, index) => {
      const gallery = roomGallery(option.roomSnapshot?.photos, option.roomName, index, context);
      const meal = renderBoardBadge(option.mealPlan, context.locale);
      const showRateName = option.planName.trim() !== guestBoardLabel(option.mealPlan, context.locale);
      const stay = snapshotForOption(snapshot, option);
      const ages = stay.guestSnapshot.occupancy.childAges;
      return `<article class="option-card" id="option-${index}">
        ${gallery}
        <div class="option-content">
          <div class="option-header">
            <div><h3 class="room-name" id="option-name-${index}">${escapeHtml(option.roomName)}</h3>${showRateName ? `<p class="rate-name" id="option-rate-${index}">${escapeHtml(option.planName)}</p>` : ""}</div>
            <label class="option-select"><input type="radio" name="option" value="${index}"${index === selectedIndex ? " checked" : ""}${context.state === "active" && !context.previewMode ? "" : " disabled"} aria-labelledby="option-select-${index} option-name-${index}${showRateName ? ` option-rate-${index}` : ""} option-board-${index}"><span id="option-select-${index}">${escapeHtml(copy.select)}</span></label>
          </div>
          <div class="option-board" id="option-board-${index}">${meal}</div>
          ${hasAlternativeStay(snapshot, option) ? `<dl class="option-stay"><div><dt>${escapeHtml(copy.stay)}</dt><dd>${escapeHtml(formatStay(stay, context.locale))}</dd></div><div><dt>${escapeHtml(copy.lengthOfStay)}</dt><dd>${escapeHtml(copy.nights(stayLength(stay)))}</dd></div><div><dt>${escapeHtml(copy.guests)}</dt><dd>${escapeHtml(formatGuests(stay, context.locale))}${ages.length ? ` (${escapeHtml(copy.ages(ages.join(", ")))})` : ""}</dd></div></dl>` : ""}
          ${offerSections(option, context.locale, { guestTerms: snapshot.hotelSnapshot.termsText })}
        </div>
      </article>`;
    })
    .join("\n");
}

function acceptedProposal(snapshot: OfferSnapshot, context: PageRenderContext): string {
  const { locale, bookingFinalised } = context;
  const guestLanguage = templateLanguageFor(locale);
  const additionalLanguage = guestLanguage !== "en" && guestLanguage !== "it" ? guestLanguage : undefined;
  const copy = { ...copyFor(locale), ...(additionalLanguage ? additionalAcceptanceCopy(additionalLanguage) : {}) };
  const selectedIndex = context.selectedOptionIndex ?? 0;
  const option = snapshot.options[selectedIndex];
  const stay = snapshotForOption(snapshot, option);
  const { checkIn, checkOut, mealPlan, occupancy } = stay.guestSnapshot;
  const guestName = snapshot.guestSnapshot.name;
  const language = languageFor(locale);
  const board = guestBoardLabel(mealPlan, locale);
  const rateName = option ? translate(language, option.planName) : "";
  const stayRows = [
    [copy.arrival, formatDate(checkIn, locale)],
    [copy.departure, formatDate(checkOut, locale)],
    [additionalLanguage ? copy.stay : copy.lengthOfStay, copy.nights(stayLength(stay))],
    [copy.board, board],
    [copy.adultCount, occupancy.adults],
    [copy.childCount, occupancy.childAges.length > 0
      ? `${occupancy.childAges.length} (${copy.ages(occupancy.childAges.join(", "))})`
      : 0],
  ];
  const payment = context.payment;
  const showBookingStatus = bookingFinalised || !payment || payment.paid || payment.expired;

  return `<section class="confirmation" aria-labelledby="confirmation-title">
    <h1 id="confirmation-title">${escapeHtml(additionalLanguage ? copy.greeting(guestName) : copy.acceptedTitle(guestName))}</h1>
    <p>${escapeHtml(copy.acceptedMessage)}</p>

    ${showBookingStatus ? `<section class="booking-status ${bookingFinalised ? "booking-confirmed" : "booking-pending"}" aria-labelledby="booking-status-title">
      <h2 id="booking-status-title">${bookingFinalised ? '<span aria-hidden="true">✓</span> ' : ""}${escapeHtml(bookingFinalised ? copy.bookingConfirmed : copy.bookingPendingTitle)}</h2>
      ${bookingFinalised ? "" : `<p>${escapeHtml(copy.bookingPending)}</p>`}
    </section>` : ""}

    <section class="accepted-stay" aria-labelledby="selected-stay-title">
      <h2 id="selected-stay-title"><span aria-hidden="true">✓</span> ${escapeHtml(additionalLanguage ? copy.stay : copy.selectedStay)}</h2>
      ${option ? `<div class="accepted-room" id="option-${selectedIndex}"><h3 class="room-name">${escapeHtml(translate(language, option.roomName))}</h3>${rateName.trim() !== board ? `<p class="rate-name">${escapeHtml(rateName)}</p>` : ""}</div>` : ""}
      ${option ? roomGallery(option.roomSnapshot?.photos, option.roomName, selectedIndex, context) : ""}
      <dl class="accepted-facts">${stayRows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
      ${option ? offerSections(option, locale, { guestTerms: snapshot.hotelSnapshot.termsText }) : ""}
    </section>
    ${payment ? renderOfferPayment(payment, locale) : ""}
  </section>`;
}

function renderProposalExpiry(snapshot: OfferSnapshot, context: PageRenderContext): string {
  const { expiresAt, locale } = context;
  if (context.state !== "active" || !expiresAt) return "";
  const timeZone = snapshot.hotelSnapshot.timezone ?? context.hotel?.timezone ?? "UTC";
  const options = { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" } as const;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(localeFor(locale), { ...options, timeZone });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    formatter = new Intl.DateTimeFormat(localeFor(locale), { ...options, timeZone: "UTC" });
  }
  return `<p class="proposal-expiry">${escapeHtml(copyFor(locale).expires)} <time datetime="${expiresAt.toISOString()}">${escapeHtml(formatter.format(expiresAt))}</time></p>`;
}

export function renderPublicOfferPage(snapshot: OfferSnapshot, context: PageRenderContext): string {
  const requestedLocale = context.locale ?? snapshot.guestSnapshot.language;
  const acceptanceLanguage = templateLanguageFor(requestedLocale) ?? languageFor(requestedLocale);
  const lang = context.state === "accepted" ? acceptanceLanguage : languageFor(requestedLocale);
  context = { ...context, locale: lang };
  const copy = copyFor(context.locale);
  const action = requireAcceptActionPath(context.acceptActionPath);
  let collectorOrigin = "";
  try {
    const url = new URL(context.monitoring?.collectorOrigin ?? "");
    if (["http:", "https:"].includes(url.protocol) && url.origin === context.monitoring?.collectorOrigin) collectorOrigin = url.origin;
  } catch { /* Invalid optional telemetry must not change page rendering. */ }
  const paymentScript = context.payment && !context.readOnly;
  const scriptPolicy = collectorOrigin || paymentScript ? "; script-src 'self'" : "";
  const monitoringPolicy = collectorOrigin ? `; connect-src ${collectorOrigin}` : "";
  const languageHref = (language: TemplateLanguage): string => {
    const query = new URLSearchParams();
    // Preview selection lives in the URL; real acceptance remains repository-backed.
    if (context.testMode) {
      if (context.state === "accepted") query.set("accepted", "1");
      const selectedIndex = context.selectedOptionIndex ?? 0;
      if (Number.isInteger(selectedIndex) && selectedIndex >= 0 && selectedIndex < snapshot.options.length) {
        query.set("option", String(selectedIndex));
      }
    }
    query.set("lang", language);
    if (context.payment?.focus) query.set("payment", "1");
    if (context.payment?.outcome) query.set("paypal", context.payment.outcome);
    return `?${query}${context.payment?.focus ? "#payment-methods" : ""}`;
  };
  const guestLanguage = templateLanguageFor(snapshot.guestSnapshot.language) ?? acceptanceLanguage;
  const banner = context.previewMode
    ? `<p class="test-banner preview-banner">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>
    <span>${escapeHtml(copy.previewMode)}</span>
  </p>`
    : context.testMode ? `<p class="test-banner">${escapeHtml(copy.testMode)}</p>` : "";
  const websiteUrl = safeWebsiteUrl(context.websiteUrl ?? snapshot.hotelSnapshot.websiteUrl);
  const hotel = {
    name: snapshot.hotelSnapshot.name,
    website: snapshot.hotelSnapshot.websiteUrl ?? null,
    ...(snapshot.hotelSnapshot.description === undefined ? {} : { description: snapshot.hotelSnapshot.description }),
    ...context.hotel,
    logoUrl: context.hotel?.logoUrl === undefined ? snapshot.hotelSnapshot.logoUrl : context.hotel.logoUrl,
  };
  const formSources = context.previewMode || context.readOnly ? "'none'" : context.payment ? "'self' https://www.paypal.com https://www.sandbox.paypal.com" : "'self'";
  const showAcceptAction = context.state === "active" && snapshot.options.length > 0;
  const payment = context.payment;
  const showPaymentAction = context.state === "accepted" && payment && !payment.paid && !payment.expired;
  const paymentPending = showPaymentAction && (payment.bankRequested || payment.nexiRequested || payment.outcome === "pending");
  const paymentCopy = guestPaymentCopy(lang);
  const paymentAction = showPaymentAction ? `<div class="offer-actions${paymentPending ? " payment-actions-pending" : ""}">
    <a class="payment-action" href="#payment-methods" aria-controls="payment-options"${paymentPending ? ' aria-describedby="payment-action-status"' : ""}>${escapeHtml(paymentPending ? paymentCopy.otherOptions : paymentCopy.payDeposit)}</a>
    ${paymentPending ? `<p id="payment-action-status" role="status">${escapeHtml(paymentCopy.requestProcessing)}</p>` : ""}
  </div>` : "";
  const showTerms = context.state === "active" || context.state === "accepted";
  const terms = showTerms ? renderOfferTerms(snapshot, lang) : "";
  const expiry = renderProposalExpiry(snapshot, context);
  const bookingAction = context.previewMode
    ? `<button class="booking-link" type="button" disabled>${escapeHtml(copy.newBooking)}</button>`
    : `<a class="booking-link"${context.readOnly ? ' aria-disabled="true"' : ` href="${escapeHtml(websiteUrl)}" rel="noreferrer"`}>${escapeHtml(copy.newBooking)}</a>`;
  const expiredContent = `<section class="confirmation" aria-labelledby="expired-title">
    ${context.state === "revoked"
      ? `<h1 id="expired-title" class="status revoked">${escapeHtml(copy.revoked)}</h1>`
      : `<h1 id="expired-title">${escapeHtml(copy.expiredTitle)}</h1>
    <p class="status expired">${escapeHtml(statusText(context))}</p>`}
    ${websiteUrl ? `<p>${escapeHtml(copy.expiredNext)}</p>${bookingAction}` : ""}
  </section>`;
  const standardContent = () => {
    const cards = optionCards(snapshot, context);
    const offerId = context.offerId ? `<input type="hidden" name="offerId" value="${escapeHtml(context.offerId)}">` : "";
    const acceptButton = context.previewMode ? 'type="button" disabled'
      : context.readOnly ? 'type="button" aria-disabled="true"' : 'type="submit"';
    const acceptAction = `<div class="offer-actions"><button ${acceptButton}>${escapeHtml(copy.accept)}</button></div>`;
    const formOrCards = showAcceptAction && !context.previewMode && !context.readOnly
      ? `<form method="post" action="${escapeHtml(action)}" class="offer-form"><input type="hidden" name="lang" value="${acceptanceLanguage}">${offerId}${cards}${acceptAction}</form>`
      : `<div class="offer-list">${cards}${showAcceptAction ? acceptAction : ""}</div>`;
    const staySummary = `<dl class="summary">${Object.entries(proposalStayFacts(snapshot, context.locale)).map(([key, { label, value }]) =>
      `<div class="summary-${key}"><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`).join("")}<div class="summary-board"><dt>${escapeHtml(copy.board)}</dt><dd>${renderOfferBoardBadge(snapshot, lang)}</dd></div></dl>`;
    return `<h1>${escapeHtml(copy.pageEyebrow)}</h1>
  <p class="proposal-intro"><strong>${escapeHtml(copy.greeting(snapshot.guestSnapshot.name))}</strong><br>${escapeHtml(copy.emailIntro)}</p>
  ${staySummary}
  <h2>${escapeHtml(copy.stayOptions)}</h2>
  ${formOrCards}`;
  };

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow,noarchive,nosnippet">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; form-action ${formSources}; base-uri 'none'; frame-ancestors 'none'${scriptPolicy}${monitoringPolicy}">
  ${paymentScript ? '<script defer src="/proposal/guest-payment.js"></script>\n  ' : ""}${collectorOrigin ? '<script defer src="/signal.js" data-signal-screen="Offer"></script>\n  ' : ""}<title>${escapeHtml(copy.title(snapshot.hotelSnapshot.name))}</title>
  <style>
    ${guestPageHeaderStyles}
    ${guestPageFooterStyles}
    ${context.payment ? `${offerPaymentStyles}\n    ` : ""}.proposal-intro{margin:12px 0 0;color:var(--muted);overflow-wrap:anywhere}
    .proposal-intro strong{color:var(--text)}
    .summary .summary-stay,.summary .summary-board{grid-column:1/-1}
    .summary-board{padding-top:12px;border-top:1px solid var(--line)}
    .option-content{display:grid;gap:12px;min-width:0;padding:clamp(16px,4vw,24px);overflow-wrap:anywhere}
    .option-board>.board-badge{max-width:100%}
    .option-header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:4px 12px}
    .option-select{display:flex;min-height:44px;align-items:center;gap:8px;color:#1758ad;font-size:14px;font-weight:600;cursor:pointer}
    .option-select input{width:20px;height:20px;margin:0;accent-color:var(--primary);cursor:pointer}
    .room-name{margin:0;font-size:20px;line-height:24px}
    .rate-name{margin:4px 0 0;color:var(--muted);font-size:14px}
    .option-stay{display:flex;flex-wrap:wrap;column-gap:18px;row-gap:6px;margin:0;padding:12px 14px;border:1px solid var(--line);border-radius:10px;font-size:14px}
    .option-stay dt{color:var(--muted);font-size:12px}
    .option-stay dd{margin:0;font-weight:600}
    .detail-icon{font-variant-emoji:text}
    ${terms ? `.offer-terms{margin:16px 0 0;padding:clamp(16px,4vw,20px);background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
    .offer-terms h2{margin:0 0 12px}.offer-terms dl{display:grid;gap:12px;margin:0}
    .offer-terms dl>div+div{padding-top:12px;border-top:1px solid var(--line)}
    .offer-terms dt{font-weight:600}.offer-terms dd{margin:4px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
    ` : ""}.guest-rules>summary{display:flex;align-items:center;min-height:44px;list-style:none;font-weight:650;cursor:pointer}
    .guest-rules>summary .detail-icon{flex:none}
    .guest-rules>summary::-webkit-details-marker{display:none}
    .guest-rules>summary::after{content:"";flex:none;width:7px;height:7px;margin-inline-start:auto;border:solid var(--muted);border-width:0 2px 2px 0;transform:translate(-5px,-2px) rotate(45deg)}
    .guest-rules[open]>summary::after{transform:translate(-5px,2px) rotate(225deg)}
    .guest-rules>summary:focus-visible{outline:2px solid var(--text);outline-offset:2px;border-radius:6px}
    .guest-rule-content{margin-top:8px;padding:12px 14px;border-radius:10px;background:#f3f5f7;color:var(--muted);font-size:14px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
    .guest-rule-content .guest-terms-list{margin:0;padding-inline-start:18px}
    .guest-rule-content .guest-terms-list+.guest-terms-list,.guest-rule-content li+li{margin-top:8px}
    .booking-link{display:block;margin-top:24px;padding:16px 20px;background:#1769ff;color:#fff;border-radius:12px;text-align:center;text-decoration:none;font-weight:600}
    .proposal-expiry{margin:20px 0 0;text-align:center;color:var(--muted);font-size:14px}
    .proposal-expiry time{display:block;margin-top:2px;color:var(--text);font-weight:650}
    :root{--primary:#1769ff;--primary-tint:#edf3fc;--text:#202020;--muted:#4a4a4a;--line:#e5e5e5;--surface:#fff;--background:#f1f1f1;--warning:#fff1d9;--success:#e4f5ed;--success-strong:#178457;--danger:#fce7e8;--radius:16px}
    *{box-sizing:border-box}body{margin:0;background:var(--background);color:var(--text);font-family:Poppins,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:16px;line-height:1.5}main{width:min(100%,720px);margin:0 auto;padding:24px 20px 48px}.test-banner{margin:0 0 20px;padding:12px 16px;border-radius:12px;background:var(--warning);font-size:13px;font-weight:700;text-align:center}h1{margin:0;font-size:28px;line-height:34px}h2{margin:32px 0 16px;font-size:20px;line-height:24px}.summary{display:grid;grid-template-columns:1fr 1fr;gap:16px 12px;margin-top:24px;padding:20px;background:var(--surface);border-radius:var(--radius)}.summary div{display:grid;gap:2px}.summary dt{color:var(--muted);font-size:12px}.summary dd{margin:0;font-weight:600}.status{margin:20px 0 0;padding:16px;border-radius:12px;background:var(--primary-tint);font-weight:500}.status.expired{background:var(--warning)}.status.accepted{background:var(--success)}.status.revoked{background:var(--danger)}.offer-form,.offer-list{display:grid;gap:16px}.option-card{display:block;overflow:hidden;background:var(--surface);border:2px solid transparent;border-radius:var(--radius)}.option-card:has(input:checked){border-color:var(--primary)}.room-gallery{display:grid;gap:0;background:var(--surface)}.room-hero{position:relative;display:block;overflow:hidden;background:var(--line)}.room-hero img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;transition:transform .2s ease}.room-hero:hover img{transform:scale(1.02)}.gallery-count{position:absolute;right:12px;bottom:12px;padding:6px 10px;border-radius:999px;background:rgba(20,20,20,.78);color:#fff;font-size:12px;font-weight:700}.room-thumbnails{display:flex;gap:8px;overflow-x:auto;padding:8px;scroll-snap-type:x mandatory;scrollbar-width:thin}.room-thumb{flex:0 0 84px;overflow:hidden;border:2px solid transparent;border-radius:8px;scroll-snap-align:start}.room-thumb.is-active{border-color:var(--primary)}.room-thumb img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}.photo-lightbox{display:none;position:fixed;z-index:1000;inset:0;place-items:center;padding:16px}.photo-lightbox:target{display:grid}.photo-backdrop{position:absolute;inset:0;background:rgba(10,14,20,.94)}.photo-stage{position:relative;z-index:1;display:grid;width:min(100%,1100px);max-height:calc(100vh - 32px);overflow:hidden;border-radius:14px;background:#101318;box-shadow:0 24px 80px rgba(0,0,0,.5)}.photo-stage>img{display:block;width:100%;max-height:calc(100vh - 96px);object-fit:contain}.photo-toolbar{display:flex;justify-content:space-between;gap:16px;padding:14px 18px;color:#fff;font-size:14px}.photo-close,.photo-nav{position:absolute;display:grid;place-items:center;color:#fff;text-decoration:none;background:rgba(0,0,0,.62);backdrop-filter:blur(6px)}.photo-close{top:12px;right:12px;width:42px;height:42px;border-radius:50%;font-size:28px}.photo-nav{top:50%;width:46px;height:64px;border-radius:10px;font-size:42px;line-height:1;transform:translateY(-50%)}.photo-prev{left:12px}.photo-next{right:12px}button{width:100%;min-height:54px;border:0;border-radius:12px;background:var(--primary);color:#fff;font:600 14px Poppins,Inter,sans-serif;cursor:pointer}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #202020;outline-offset:3px}.empty{padding:20px;background:var(--surface);border-radius:var(--radius)}.confirmation{padding:32px 20px;border-radius:24px;background:var(--surface);box-shadow:0 18px 48px rgba(26,39,58,.08);text-align:center}@media(min-width:640px){main{padding-top:40px}.summary{grid-template-columns:1.6fr .8fr .6fr;align-items:end}.summary .summary-stay{grid-column:auto}.room-hero img{aspect-ratio:16/9}.room-thumb{flex-basis:104px}.confirmation{padding:40px}}${context.state === "accepted" ? `
    .confirmation[aria-labelledby="confirmation-title"]{text-align:left;overflow-wrap:anywhere}
    .accepted-stay,.booking-status{margin:24px 0 0;padding:16px;border-radius:14px}
    .accepted-stay{background:#f7f8fa}
    .accepted-stay h2,.booking-status h2{margin:0 0 8px;font-size:18px}
    .accepted-stay h2 span{color:var(--success-strong)}
    .accepted-room{margin:4px 0}
    .accepted-stay .room-hero{margin-top:12px;border-radius:12px}
    .accepted-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px;margin:12px 0}
    .accepted-facts dt{color:var(--muted);font-size:13px}
    .accepted-facts dd{margin:0;font-weight:600}
    .booking-pending{background:var(--primary-tint);border:1px solid #d6e2f5;border-inline-start:4px solid var(--primary)}
    .booking-confirmed{background:var(--success);color:#135638}
    .booking-status h2{display:flex;align-items:center;gap:8px;color:inherit}
    .booking-status h2 span{display:inline-grid;width:24px;height:24px;place-items:center;border:1px solid currentColor;border-radius:50%;font-size:15px}
    .booking-status p{margin:0}
    @media(min-width:540px){.accepted-facts{grid-template-columns:repeat(3,minmax(0,1fr))}}
` : ""}${showAcceptAction || showPaymentAction ? `
    @media screen {
      :root {
        --accept-button-height: 54px;
        --accept-bar-padding: 12px;
        --accept-bar-bottom: calc(var(--accept-bar-padding) + env(safe-area-inset-bottom, 0px));
        --accept-bar-height: calc(var(--accept-button-height) + var(--accept-bar-padding) + var(--accept-bar-bottom) + ${paymentPending ? 45 : 1}px);
        scroll-padding-bottom: var(--accept-bar-height);
      }
      main { padding-bottom: calc(var(--accept-bar-height) + 20px); }
      .offer-actions {
        position: fixed;
        z-index: 1;
        inset: auto 0 0;
        padding: var(--accept-bar-padding) max(20px, env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px)) var(--accept-bar-bottom);
        border-top: 1px solid var(--line);
        background: var(--surface);
      }
      .offer-actions :is(button,.payment-action) {
        display: block;
        max-width: 680px;
        min-height: var(--accept-button-height);
        margin: 0 auto;
      }
      ${showPaymentAction ? `.offer-actions .payment-action {
        display: grid;
        place-items: center;
        padding: 8px 14px;
        border-radius: 12px;
        background: var(--primary);
        color: #fff;
        text-align: center;
        text-decoration: none;
        font: 600 14px Poppins, Inter, sans-serif;
      }
      .payment-actions-pending .payment-action { border: 1px solid #bac8d9; background: #f7f9fc; color: #24334b; }
      .payment-actions-pending p { max-width: 680px; margin: 6px auto 0; color: var(--muted); font-size: 13px; text-align: center; }` : ""}
    }
` : ""}
${context.previewMode ? `    .preview-banner{display:flex;align-items:center;justify-content:center;gap:6px;background:var(--line);color:var(--muted)}
    .preview-banner svg{flex:none}
    button:disabled,.booking-link:disabled{background:var(--line);color:var(--muted);cursor:default}
    .option-select:has(input:disabled),.option-select input:disabled{color:var(--muted);cursor:default}
` : ""}  </style>
</head>
<body><main>
  ${renderGuestPageHeader({ hotel, language: lang, guestLanguage: context.state === "accepted" ? guestLanguage : undefined, languageHref, mediaBaseUrl: context.mediaBaseUrl })}
  ${banner ? `${banner}\n  ` : ""}${context.state === "accepted" ? acceptedProposal(snapshot, context) : context.state === "expired" || context.state === "revoked" ? expiredContent : standardContent()}
  ${paymentAction ? `${paymentAction}\n  ` : ""}${terms ? `${terms}\n  ` : ""}${expiry ? `${expiry}\n  ` : ""}${renderHotelEmailFooter(hotel, lang, { guestPage: true }).html}
</main></body>
</html>`;
}
