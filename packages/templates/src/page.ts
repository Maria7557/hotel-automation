import { alternativeStayCopy } from "./alternative-stay-copy.js";
import { alternativeStayLabels, alternativeStayStyles, defaultAlternativeStayReason, renderAlternativeStayDates } from "./alternative-stay-details.js";
import { renderRoomTitle } from "./room-title.js";
import { localizedRoomName, templateLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { requestStatusAppearance } from "@hotel/design";
import { translate } from "@hotel/i18n";
import { copyFor, formatDate, formatStay, languageFor, localeFor } from "./content.js";
import { additionalAcceptanceCopy, bookingCancelled } from "./guest-acceptance-copy.js";
import { guestPageHeaderStyles, renderGuestPageHeader } from "./guest-page-header.js";
import { guestProposalMapOrigin, guestProposalMapStyles, renderGuestProposalMap } from "./guest-proposal-map.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { guestPaymentMessageCopy } from "./guest-payment-message-copy.js";
import { offerPaymentStyles, renderOfferPayment } from "./payment-page.js";
import { guestPageFooterStyles, renderHotelEmailFooter } from "./hotel-email-footer.js";
import { guestStaySummaryStyles, renderGuestStaySummary } from "./guest-stay-summary.js";
import { escapeHtml, requireAcceptActionPath, safeImageUrl, safeWebsiteUrl } from "./security.js";
import type { OfferSnapshot, PageRenderContext } from "./types.js";
import { guestBoardLabel, renderBoardBadge } from "./board.js";
import { hasAlternativeStay, snapshotForOption } from "./offer-details.js";
import { offerSections } from "./proposal-details.js";
import { renderOfferTerms } from "./offer-terms.js";
import { guestPhotoGalleryScriptTag } from "./guest-photo-gallery.js";
import { guestOfferCountdownScriptTag } from "./guest-offer-countdown.js";
import { guestOfferOptionPreviewStyles, renderGuestOfferOptionPreview } from "./guest-offer-option-preview.js";

function roomGallery(
  photos: readonly Readonly<{ url: string; alt: string; sortOrder?: number }>[] | undefined,
  roomName: string,
  optionIndex: number,
  { locale, mediaBaseUrl, hotel }: PageRenderContext,
  featureIcons?: readonly string[],
): string {
  const copy = copyFor(locale);
  const roomPhotos = [...(photos ?? [])].sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0));
  const servicePhotos = hotel?.servicePhotoUrls?.map((url) => ({ url, alt: hotel.name })) ?? [];
  const safePhotos = new Map<string, { safeUrl: string; alt: string }>();
  for (const photo of [...roomPhotos, ...servicePhotos]) {
    const safeUrl = safeImageUrl(photo.url, mediaBaseUrl);
    if (safeUrl && !safePhotos.has(safeUrl)) safePhotos.set(safeUrl, { safeUrl, alt: photo.alt });
  }

  const galleryPhotos = [...safePhotos.values()];
  if (galleryPhotos.length === 0) return "";

  const photoCount = galleryPhotos.length;
  const thumbnailLinks = galleryPhotos
    .map(
      (photo, index) =>
        `<a class="room-thumb${index === 0 ? " is-active" : ""}"${index === 0 ? ' aria-current="true"' : ""} href="#photo-${optionIndex}-${index}" aria-label="${escapeHtml(copy.openPhoto(index + 1, photoCount))}"><img src="${escapeHtml(photo.safeUrl)}" alt="${escapeHtml(photo.alt || roomName)}"${index > 0 ? ' loading="lazy"' : ""}></a>`,
    )
    .join("");
  const lightboxes = galleryPhotos
    .map((photo, index) => {
      const previous = index === 0 ? photoCount - 1 : index - 1;
      const isLast = index === photoCount - 1;
      const nextLink = isLast
        ? `<a class="photo-nav photo-next photo-finish" href="#option-${optionIndex}" aria-label="${escapeHtml(copy.closePhoto)}">›</a>`
        : `<a class="photo-nav photo-next" href="#photo-${optionIndex}-${index + 1}" aria-label="${escapeHtml(copy.nextPhoto)}">›</a>`;
      return `<span class="photo-lightbox" id="photo-${optionIndex}-${index}" role="dialog" aria-modal="true" aria-label="${escapeHtml(copy.openPhoto(index + 1, photoCount))}">
          <a class="photo-backdrop" href="#option-${optionIndex}" aria-label="${escapeHtml(copy.closePhoto)}"></a>
          <span class="photo-stage">
            <img src="${escapeHtml(photo.safeUrl)}" alt="${escapeHtml(photo.alt || roomName)}" loading="lazy">
            <span class="photo-toolbar"><strong>${renderRoomTitle(roomName, featureIcons)}</strong><span>${index + 1} / ${photoCount}</span></span>
            <a class="photo-close" href="#option-${optionIndex}" aria-label="${escapeHtml(copy.closePhoto)}">×</a>
            ${photoCount > 1 ? `<a class="photo-nav photo-prev" href="#photo-${optionIndex}-${previous}" aria-label="${escapeHtml(copy.previousPhoto)}">‹</a>${nextLink}` : ""}
          </span>
        </span>`;
    })
    .join("");

  const hero = galleryPhotos[0]!;
  return `<span class="room-gallery">
      <span class="room-gallery-stage">
        <a class="room-hero" href="#photo-${optionIndex}-0" aria-label="${escapeHtml(copy.openPhoto(1, photoCount))}"><img src="${escapeHtml(hero.safeUrl)}" alt="${escapeHtml(hero.alt || roomName)}" draggable="false"></a>
        <span class="gallery-count" aria-live="polite">1/${photoCount}</span>${photoCount > 1 ? `
        <button class="photo-nav photo-prev room-gallery-arrow" type="button" aria-label="${escapeHtml(copy.previousPhoto)}" hidden>‹</button>
        <button class="photo-nav photo-next room-gallery-arrow" type="button" aria-label="${escapeHtml(copy.nextPhoto)}" hidden>›</button>` : ""}
      </span>
      <span class="room-thumbnails" aria-label="${escapeHtml(copy.photos(photoCount))}">${thumbnailLinks}</span>
    </span>${lightboxes}`;
}

function optionCards(snapshot: OfferSnapshot, context: PageRenderContext, roomNameLanguage: TemplateLanguage, showAlternativeDateLabel = false): string {
  const copy = copyFor(context.locale);
  const alternative = snapshot.kind === "alternative_stays";
  const accept = alternative ? alternativeStayLabels(context.locale).accept : copy.accept;
  if (snapshot.options.length === 0) return `<p class="empty">${escapeHtml(copy.noOptions)}</p>`;
  const selectedIndex = context.selectedOptionIndex ?? context.selectableOptions?.indexOf(true) ?? 0;

  return snapshot.options
    .map((option, index) => {
      if (context.selectableOptions?.[index] === false) return "";
      const roomName = localizedRoomName(option.roomName, option.roomSnapshot?.nameTranslations, roomNameLanguage);
      const gallery = roomGallery(option.roomSnapshot?.photos, roomName, index, context, option.roomSnapshot?.featureIcons);
      const meal = renderBoardBadge(option.mealPlan, context.locale);
      const showRateName = option.planName.trim() !== guestBoardLabel(option.mealPlan, context.locale);
      const stay = snapshotForOption(snapshot, option);
      const showsDates = alternative || snapshot.requestedStayOptions || (snapshot.options.length > 1 && hasAlternativeStay(snapshot, option));
      const dateDescription = showsDates ? ` aria-describedby="option-dates-${index}"` : "";
      const optionDates = showsDates ? escapeHtml(alternative
        ? `${formatDate(stay.guestSnapshot.checkIn, context.locale, true)} – ${formatDate(stay.guestSnapshot.checkOut, context.locale, true)}`
        : formatStay(stay, context.locale)) : "";
      const payment = context.directPayments?.[index];
      const acceptOption = context.directPayments && !payment
        ? context.previewMode || context.readOnly
          ? `<button type="button" disabled>${escapeHtml(accept)}</button>`
          : `<form${alternative ? ' class="alternative-accept"' : ""} method="post" action="${escapeHtml(requireAcceptActionPath(context.acceptActionPath))}">
              <input type="hidden" name="lang" value="${roomNameLanguage}">
              <input type="hidden" name="offerId" value="${escapeHtml(context.offerId ?? "")}">
              <input type="hidden" name="option" value="${index}">
              <button type="submit">${escapeHtml(accept)}</button>
            </form>`
        : "";
      return `<article class="option-card" id="option-${index}">
        ${gallery}
        <div class="option-content">
          <div class="option-header">
            <div><h3 class="room-name" id="option-name-${index}">${renderRoomTitle(roomName, option.roomSnapshot?.featureIcons)}</h3>${showRateName ? `<p class="rate-name" id="option-rate-${index}">${escapeHtml(option.planName)}</p>` : ""}</div>
            ${context.directPayments ? "" : `<label class="option-select"><input type="radio" name="option" value="${index}"${index === selectedIndex ? " checked" : ""}${context.state === "active" && !context.previewMode ? "" : " disabled"} aria-labelledby="option-select-${index} option-name-${index}${showRateName ? ` option-rate-${index}` : ""} option-board-${index}"${dateDescription}><span id="option-select-${index}">${escapeHtml(copy.select)}</span></label>`}
          </div>
          <div class="option-board" id="option-board-${index}">${meal}</div>
          ${showsDates ? `<span ${showAlternativeDateLabel ? 'class="rate-name"' : "hidden"} id="option-dates-${index}">${optionDates}</span>${alternative ? "" : renderGuestStaySummary(stay.guestSnapshot, context.locale)}` : ""}
          ${offerSections(option, context.locale, { guestTerms: snapshot.hotelSnapshot.termsText })}${acceptOption ? `\n          ${acceptOption}` : ""}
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
  const stay = snapshotForOption(snapshot, option).guestSnapshot;
  const guestName = snapshot.guestSnapshot.name;
  const language = languageFor(locale);
  const board = guestBoardLabel(stay.mealPlan, locale);
  const translations = option?.roomSnapshot?.nameTranslations;
  const roomName = !option ? "" : translations
    ? localizedRoomName(option.roomName, translations, locale)
    : translate(language, option.roomName);
  const rateName = option ? translate(language, option.planName) : "";
  const payment = context.payment ?? context.directPayments?.[selectedIndex];
  const accepted = context.state === "accepted";
  const showBookingStatus = bookingFinalised || (accepted && (!payment || payment.paid || payment.expired));

  return `<section class="accepted-proposal" aria-labelledby="confirmation-title">
    <h1 id="confirmation-title">${escapeHtml(!accepted ? copy.pageEyebrow : additionalLanguage ? copy.greeting(guestName) : copy.acceptedTitle(guestName))}</h1>
    ${bookingFinalised && !accepted ? "" : `<p class="proposal-intro">${escapeHtml(accepted ? copy.acceptedMessage : copy.emailIntro)}</p>`}
    ${renderGuestStaySummary(stay, locale, snapshot.kind === "alternative_stays")}

    ${showBookingStatus ? `<section class="booking-status ${bookingFinalised ? "booking-confirmed" : "booking-pending"}" aria-labelledby="booking-status-title">
      <h2 id="booking-status-title">${bookingFinalised ? '<span aria-hidden="true">✓</span> ' : ""}${escapeHtml(bookingFinalised ? copy.bookingConfirmed : copy.bookingPendingTitle)}</h2>
      ${bookingFinalised ? "" : `<p>${escapeHtml(copy.bookingPending)}</p>`}
    </section>` : ""}

    ${option ? `
      <h2 id="selected-stay-title"><span aria-hidden="true">✓</span> ${escapeHtml(additionalLanguage ? copy.stay : copy.selectedStay)}</h2>
      <section class="option-card accepted-stay" id="option-${selectedIndex}" aria-labelledby="selected-stay-title">
        ${roomGallery(option.roomSnapshot?.photos, roomName, selectedIndex, context, option.roomSnapshot?.featureIcons)}
        <div class="option-content">
          <div><h3 class="room-name">${renderRoomTitle(roomName, option.roomSnapshot?.featureIcons)}</h3>${rateName.trim() !== board ? `<p class="rate-name">${escapeHtml(rateName)}</p>` : ""}</div>
          ${offerSections(option, locale, { guestTerms: snapshot.hotelSnapshot.termsText, showPayments: !payment?.paid })}
        </div>
      </section>` : ""}
  </section>`;
}

function renderProposalExpiry(snapshot: OfferSnapshot, context: PageRenderContext): string {
  const { expiresAt, locale } = context;
  if (context.state !== "active" || context.bookingFinalised || context.payment || !expiresAt) return "";
  const timeZone = snapshot.hotelSnapshot.timezone ?? context.hotel?.timezone ?? "UTC";
  const options = { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" } as const;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(localeFor(locale), { ...options, timeZone });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    formatter = new Intl.DateTimeFormat(localeFor(locale), { ...options, timeZone: "UTC" });
  }
  const copy = copyFor(locale);
  return `<p class="proposal-expiry" data-expired-label="${escapeHtml(copy.expiredTitle)}">${escapeHtml(copy.expires)} <time datetime="${expiresAt.toISOString()}">${escapeHtml(formatter.format(expiresAt))}</time></p>`;
}

export function renderPublicOfferPage(snapshot: OfferSnapshot, context: PageRenderContext): string {
  const requestedLocale = context.locale ?? snapshot.guestSnapshot.language;
  const acceptanceLanguage = templateLanguageFor(requestedLocale) ?? languageFor(requestedLocale);
  const lang = snapshot.kind === "alternative_stays" || snapshot.requestedStayOptions || context.bookingFinalised || context.state === "accepted" || context.state === "cancelled" || context.payment || context.directPayments
    ? acceptanceLanguage : languageFor(requestedLocale);
  context = { ...context, locale: lang };
  const copy = copyFor(context.locale);
  const action = requireAcceptActionPath(context.acceptActionPath);
  let collectorOrigin = "";
  try {
    const url = new URL(context.monitoring?.collectorOrigin ?? "");
    if (["http:", "https:"].includes(url.protocol) && url.origin === context.monitoring?.collectorOrigin) collectorOrigin = url.origin;
  } catch { /* Invalid optional telemetry must not change page rendering. */ }
  const hasPayment = context.payment || context.directPayments;
  const paymentScript = hasPayment && !context.previewMode && !context.payment?.readOnly && !context.readOnly;
  const galleryScript = context.state === "active" || context.state === "accepted";
  const scriptPolicy = collectorOrigin || paymentScript || galleryScript ? "; script-src 'self'" : "";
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
  const coverPhoto = safeImageUrl(context.hotel?.photoUrls?.[0] ??
    (context.hotel?.photoUrls ? undefined : snapshot.hotelSnapshot.photos?.[0]?.url), context.mediaBaseUrl);
  const proposalMap = renderGuestProposalMap(hotel, acceptanceLanguage);
  const mapFramePolicy = proposalMap ? `; frame-src ${guestProposalMapOrigin}` : "";
  const formSources = context.previewMode || context.readOnly ? "'none'" : hasPayment ? "'self' https://www.paypal.com https://www.sandbox.paypal.com" : "'self'";
  const showAcceptAction = context.state === "active" && !context.bookingFinalised && !hasPayment && (context.selectableOptions?.some(Boolean) ?? snapshot.options.length > 0);
  const payment = context.payment ?? context.directPayments?.find((option) => option && !option.paid && !option.expired);
  const showPaymentAction = (context.state === "active" || context.state === "accepted") && payment && !payment.paid && !payment.expired
    && (!payment.nexiRequested || payment.paypalAvailable || payment.bankTransferAvailable);
  const paymentSuffix = payment?.proposal ? `-${payment.proposal.option}` : "";
  const paymentPending = showPaymentAction && (payment.nexiRequested || payment.outcome === "pending");
  const showSelectedStay = context.bookingFinalised || context.state === "accepted" || (context.state === "active" && (context.payment ||
    (snapshot.kind !== "alternative_stays" && snapshot.options.length === 1 && context.directPayments?.[0])));
  const optionPreview = context.state === "active" && !showSelectedStay
    ? renderGuestOfferOptionPreview(snapshot, context, acceptanceLanguage) : "";
  const paymentCopy = guestPaymentCopy(lang);
  const paymentActionLabel = context.state === "accepted" ? paymentCopy.confirmYourStay
    : paymentPending ? paymentCopy.otherOptions : guestPaymentMessageCopy(lang).action;
  const paymentOptionIndex = context.selectedOptionIndex ?? (snapshot.options.length === 1 ? payment?.proposal?.option : undefined);
  const offerToAccept = context.state === "active" && paymentOptionIndex !== undefined ? context.offerId : undefined;
  const paymentAction = !showPaymentAction ? "" : offerToAccept
    ? `<form class="offer-actions" method="post" action="${escapeHtml(action)}">
    <input type="hidden" name="offerId" value="${escapeHtml(offerToAccept)}">
    <input type="hidden" name="option" value="${paymentOptionIndex}">
    <input type="hidden" name="lang" value="${lang}">
    <input type="hidden" name="payment" value="1">
    <button class="payment-action" ${context.previewMode || context.readOnly ? 'type="button" disabled' : 'type="submit"'}>${escapeHtml(paymentCopy.acceptAndGoToPayment)}</button>
  </form>`
    : `<div class="offer-actions${paymentPending ? " payment-actions-pending" : ""}">
    <a class="payment-action" href="#payment-methods${paymentSuffix}" aria-controls="payment-options${paymentSuffix}">${escapeHtml(paymentActionLabel)}</a>
  </div>`;
  const showTerms = context.state === "active" || context.state === "accepted";
  const terms = showTerms ? renderOfferTerms(snapshot, lang) : "";
  const expiry = renderProposalExpiry(snapshot, context);
  const selectedOption = snapshot.options[context.selectedOptionIndex ?? 0];
  const paymentControls = !showTerms ? "" : context.payment
    ? renderOfferPayment({ ...context.payment, depositPercent: selectedOption?.depositPercent }, lang, selectedOption?.totalCents)
    : (context.directPayments ?? []).flatMap((payment, index) => {
      const option = snapshot.options[index];
      if (!payment || !option) return [];
      if (snapshot.options.length === 1) return [renderOfferPayment(payment, lang)];
      const roomName = localizedRoomName(option.roomName, option.roomSnapshot?.nameTranslations, guestLanguage);
      const stay = snapshotForOption(snapshot, option).guestSnapshot;
      const dates = `${formatDate(stay.checkIn, lang, snapshot.kind === "alternative_stays")} – ${formatDate(stay.checkOut, lang, snapshot.kind === "alternative_stays")}`;
      return [renderOfferPayment({ ...payment, optionLabel: [roomName, option.planName, dates].filter(Boolean).join(" · ") }, lang)];
    }).join("\n  ");
  const staySummary = () => renderGuestStaySummary(snapshotForOption(snapshot, snapshot.kind !== "alternative_stays" && snapshot.options.length === 1 ? snapshot.options[0] : undefined).guestSnapshot, lang, snapshot.kind === "alternative_stays");
  const bookingAction = context.previewMode
    ? `<button class="booking-link" type="button" disabled>${escapeHtml(copy.newBooking)}</button>`
    : `<a class="booking-link"${context.readOnly ? ' aria-disabled="true"' : ` href="${escapeHtml(websiteUrl)}" rel="noreferrer"`}>${escapeHtml(copy.newBooking)}</a>`;
  const expiredContent = () => `<section class="confirmation" aria-labelledby="expired-title">
    ${context.state === "revoked"
      ? `<h1 id="expired-title" class="status revoked">${escapeHtml(copy.revoked)}</h1>`
      : `<h1 id="expired-title">${escapeHtml(copy.expiredTitle)}</h1>
    <p class="status expired">${escapeHtml(copy.expired)}</p>`}
    ${websiteUrl ? `<p>${escapeHtml(copy.expiredNext)}</p>${bookingAction}` : ""}
  </section>
  ${staySummary()}`;
  const alternative = snapshot.kind === "alternative_stays" ? alternativeStayCopy(acceptanceLanguage, snapshot.alternativeForDateRules) : undefined;
  const alternativeLabels = alternative ? alternativeStayLabels(lang) : null;
  const heading = alternative ? (snapshot.options.length ? alternative.title : copy.stay) : copy.pageEyebrow;
  const standardContent = () => {
    const intro = `<h1>${escapeHtml(heading)}</h1>
  <p class="proposal-intro"><strong>${escapeHtml(copy.greeting(snapshot.guestSnapshot.name))}</strong>${alternative ? "" : `<br>${escapeHtml(copy.emailIntro)}`}</p>`;
    if (alternative && (snapshot.options.length === 0 || context.selectableOptions?.every((selectable) => !selectable))) {
      return `${intro}
  ${renderAlternativeStayDates(snapshot.guestSnapshot, [], lang, true)}
  <p class="empty">${escapeHtml(copy.noOptions)}</p>`;
    }
    if (context.selectableOptions && !context.selectableOptions.some(Boolean)) {
      return `${intro}
  ${staySummary()}
  <p class="empty">${escapeHtml(copy.noOptions)}</p>`;
    }
    const offeredStays = alternative ? snapshot.options.flatMap((option, index) => context.selectableOptions?.[index] === false
      ? [] : [snapshotForOption(snapshot, option).guestSnapshot]) : [];
    const cards = optionCards(snapshot, context, acceptanceLanguage, offeredStays.length > 1);
    const offerId = context.offerId ? `<input type="hidden" name="offerId" value="${escapeHtml(context.offerId)}">` : "";
    const acceptButton = context.previewMode ? 'type="button" disabled'
      : context.readOnly ? 'type="button" aria-disabled="true"' : 'type="submit"';
    const acceptAction = `<div class="offer-actions${alternative ? " alternative-accept" : ""}"><button ${acceptButton}>${escapeHtml(alternativeLabels?.accept ?? copy.accept)}</button></div>`;
    const formOrCards = showAcceptAction && !context.previewMode && !context.readOnly
      ? `<form method="post" action="${escapeHtml(action)}" class="offer-form"><input type="hidden" name="lang" value="${acceptanceLanguage}">${offerId}${cards}${acceptAction}</form>`
      : `<div class="offer-list">${cards}${showAcceptAction ? acceptAction : ""}</div>`;
    if (alternative && alternativeLabels) {
      const reason = snapshot.alternativeReason ?? (!snapshot.alternativeForDateRules ? { kind: "availability" as const } : undefined);
      const customReason = reason && (reason.kind !== "combined" || (reason.wholeWeeks && !reason.minimumNights))
        ? context.alternativeStayMessages?.[acceptanceLanguage]?.[reason.kind]?.trim() : "";
      const message = customReason || (reason ? defaultAlternativeStayReason(reason, lang) : alternative.introduction);
      const explanation = `<aside class="alternative-reason" aria-labelledby="alternative-reason-title"><span class="alternative-reason-icon" aria-hidden="true">i</span><div>
        <h2 id="alternative-reason-title">${escapeHtml(alternativeLabels.reason)}</h2><p>${escapeHtml(message)}</p></div></aside>`;
      const proposed = offeredStays.map((stay) => renderAlternativeStayDates(stay, [snapshot.guestSnapshot], lang)).join("\n  ");
      return `${intro}
  ${renderAlternativeStayDates(snapshot.guestSnapshot, offeredStays, lang, true)}
  ${proposed}
  ${explanation}
  ${formOrCards}`;
    }
    return `${intro}
  ${snapshot.requestedStayOptions ? "" : staySummary()}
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
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; form-action ${formSources}; base-uri 'none'; frame-ancestors 'none'${scriptPolicy}${monitoringPolicy}${mapFramePolicy}">
  ${galleryScript ? `${guestPhotoGalleryScriptTag}\n  ` : ""}${expiry ? `${guestOfferCountdownScriptTag}\n  ` : ""}${paymentScript ? '<script defer src="/proposal/guest-payment.js"></script>\n  ' : ""}${collectorOrigin ? '<script defer src="/signal.js" data-signal-screen="Offer"></script>\n  ' : ""}<title>${escapeHtml(alternative ? `${heading} — ${hotel.name}` : copy.title(snapshot.hotelSnapshot.name))}</title>
  <style>
    ${guestPageHeaderStyles}${optionPreview ? guestOfferOptionPreviewStyles : ""}${proposalMap ? guestProposalMapStyles : ""}
    ${guestPageFooterStyles}
    ${guestStaySummaryStyles}
    ${coverPhoto ? ".proposal-hotel-cover{display:block;width:100%;aspect-ratio:3/1;min-height:130px;object-fit:cover;border-radius:var(--radius);margin:0 0 24px}\n    " : ""}${alternative ? alternativeStayStyles : ""}${hasPayment ? `${offerPaymentStyles}\n    ` : ""}.proposal-intro{margin:12px 0 0;color:var(--muted);overflow-wrap:anywhere}
    .proposal-intro strong{color:var(--text)}
    .option-content{display:grid;gap:12px;min-width:0;padding:clamp(16px,4vw,24px);overflow-wrap:anywhere}
    .option-board>.board-badge{max-width:100%}
    .option-header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:4px 12px}
    .option-select{display:flex;min-height:44px;align-items:center;gap:8px;color:#1758ad;font-size:14px;font-weight:600;cursor:pointer}
    .option-select input{width:20px;height:20px;margin:0;accent-color:var(--primary);cursor:pointer}
    .room-name{margin:0;font-size:20px;line-height:24px}
    .rate-name{margin:4px 0 0;color:var(--muted);font-size:14px}
    .option-content>.stay-summary{margin:0}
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
    .proposal-expiry time{display:block;margin-top:2px;color:var(--text);font-weight:650;font-variant-numeric:tabular-nums}
    :root{--primary:#1769ff;--primary-tint:#edf3fc;--text:#202020;--muted:#4a4a4a;--line:#e5e5e5;--surface:#fff;--background:#f1f1f1;--warning:#fff1d9;--danger:#fce7e8;--radius:16px}
    *{box-sizing:border-box}body{margin:0;background:var(--background);color:var(--text);font-family:Poppins,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:16px;line-height:1.5}main{width:min(100%,720px);margin:0 auto;padding:24px 20px 48px}.test-banner{margin:0 0 20px;padding:12px 16px;border-radius:12px;background:var(--warning);font-size:13px;font-weight:700;text-align:center}h1{margin:0;font-size:28px;line-height:34px}h2{margin:32px 0 16px;font-size:20px;line-height:24px}.status{margin:20px 0 0;padding:16px;border-radius:12px;background:var(--primary-tint);font-weight:500}.status.expired{background:var(--warning)}.status.revoked{background:var(--danger)}.offer-form,.offer-list{display:grid;gap:16px}.option-card{display:block;overflow:hidden;background:var(--surface);border:2px solid transparent;border-radius:var(--radius)}.option-card:has(input:checked){border-color:var(--primary)}
    .room-gallery{display:grid;grid-template-columns:minmax(0,1fr);background:var(--surface)}
    .room-gallery-stage{position:relative;display:block}
    .room-hero{display:block;overflow:hidden;background:var(--line);touch-action:pan-y pinch-zoom}
    .room-hero img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;transition:transform .2s ease}
    .room-hero:hover img{transform:scale(1.02)}
    .room-hero:focus-visible{outline-offset:-4px}
    .gallery-count{position:absolute;right:12px;bottom:12px;padding:6px 10px;border-radius:999px;background:rgba(20,20,20,.78);color:#fff;font-size:12px;font-weight:700;pointer-events:none}
    .room-thumbnails{position:relative;display:flex;gap:8px;overflow-x:auto;margin-inline:8px;padding-block:8px;scroll-snap-type:x mandatory;scrollbar-width:thin}
    .room-thumb{flex:0 0 84px;overflow:hidden;border:2px solid transparent;border-radius:8px;scroll-snap-align:start}
    .room-thumb.is-active{border-color:var(--primary)}
    .room-thumb:focus-visible{outline-offset:-4px}
    .room-thumb img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}
    .room-gallery-stage .room-gallery-arrow{width:44px;height:44px;min-height:0;border-radius:50%;font:32px/1 system-ui}
    .room-gallery-arrow[hidden]{display:none}
    @media (hover:hover){
      .room-gallery-arrow{opacity:0;pointer-events:none}
      .room-gallery-stage:hover .room-gallery-arrow,.room-gallery-stage:has(:focus-visible) .room-gallery-arrow{opacity:1;pointer-events:auto}
    }
    .photo-lightbox{display:none;position:fixed;z-index:1000;inset:0;place-items:center;padding:16px}.photo-lightbox:target{display:grid}.photo-backdrop{position:absolute;inset:0;background:rgba(10,14,20,.94)}.photo-stage{position:relative;z-index:1;display:grid;width:min(100%,1100px);max-height:calc(100vh - 32px);overflow:hidden;border-radius:14px;background:#101318;box-shadow:0 24px 80px rgba(0,0,0,.5)}.photo-stage>img{display:block;width:100%;max-height:calc(100vh - 96px);object-fit:contain}.photo-toolbar{display:flex;justify-content:space-between;gap:16px;padding:14px 18px;color:#fff;font-size:14px}.photo-close,.photo-nav{position:absolute;display:grid;place-items:center;color:#fff;text-decoration:none;background:rgba(0,0,0,.62);backdrop-filter:blur(6px)}.photo-close{top:12px;right:12px;width:42px;height:42px;border-radius:50%;font-size:28px}.photo-nav{top:50%;width:46px;height:64px;border-radius:10px;font-size:42px;line-height:1;transform:translateY(-50%)}.photo-prev{left:12px}.photo-next{right:12px}button{width:100%;min-height:54px;border:0;border-radius:12px;background:var(--primary);color:#fff;font:600 14px Poppins,Inter,sans-serif;cursor:pointer}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #202020;outline-offset:3px}.empty{padding:20px;background:var(--surface);border-radius:var(--radius)}.confirmation{padding:32px 20px;border-radius:24px;background:var(--surface);box-shadow:0 18px 48px rgba(26,39,58,.08);text-align:center}@media(min-width:640px){main{padding-top:40px}.room-hero img{aspect-ratio:16/9}.room-thumb{flex-basis:104px}.confirmation{padding:40px}}${showSelectedStay ? `
    .accepted-proposal{overflow-wrap:anywhere}
    .accepted-proposal #selected-stay-title span{color:var(--primary)}
    .option-card.accepted-stay{border-color:var(--primary)}
    .booking-status{margin:24px 0 0;padding:16px;border-radius:14px}
    .booking-pending{background:var(--primary-tint);border:1px solid #d6e2f5;border-inline-start:4px solid var(--primary)}
    .booking-confirmed{background:${requestStatusAppearance.bookingFinalised.backgroundColor};color:${requestStatusAppearance.bookingFinalised.color}}
    .booking-status h2{display:flex;align-items:center;gap:8px;margin:0 0 8px;color:inherit;font-size:18px}
    .booking-status h2 span{display:inline-grid;width:24px;height:24px;place-items:center;border:1px solid currentColor;border-radius:50%;font-size:15px}
    .booking-status p{margin:0}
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
      .payment-actions-pending .payment-action { border: 1px solid #bac8d9; background: #f7f9fc; color: #24334b; }` : ""}
    }
` : ""}
${context.previewMode ? `    .preview-banner{display:flex;align-items:center;justify-content:center;gap:6px;background:var(--line);color:var(--muted)}
    .preview-banner svg{flex:none}
    button:disabled,.booking-link:disabled{background:var(--line);color:var(--muted);cursor:default}
    .option-select:has(input:disabled),.option-select input:disabled{color:var(--muted);cursor:default}
` : ""}  </style>
</head>
<body><main>
  ${renderGuestPageHeader({ hotel, language: acceptanceLanguage, guestLanguage, languageHref, mediaBaseUrl: context.mediaBaseUrl, showProposalMap: Boolean(proposalMap) })}
  ${optionPreview ? `${optionPreview}\n  ` : ""}${coverPhoto ? `<img class="proposal-hotel-cover" src="${escapeHtml(coverPhoto)}" alt="${escapeHtml(hotel.name)}">\n  ` : ""}${banner ? `${banner}\n  ` : ""}${context.state === "cancelled"
    ? `<section class="confirmation"><h1 class="status revoked">${escapeHtml(bookingCancelled[lang])}</h1></section>`
    : showSelectedStay ? acceptedProposal(snapshot, context) : context.state === "expired" || context.state === "revoked" ? expiredContent() : standardContent()}
  ${paymentAction ? `${paymentAction}\n  ` : ""}${terms ? `${terms}\n  ` : ""}${expiry ? `${expiry}\n  ` : ""}${paymentControls ? `${paymentControls}\n  ` : ""}${proposalMap ? `${proposalMap}\n  ` : ""}${renderHotelEmailFooter(hotel, lang, { guestPage: true, addressShownAbove: true }).html}
</main></body>
</html>`;
}
