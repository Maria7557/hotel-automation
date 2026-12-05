import { templateLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { translate, resolveLanguage } from "@hotel/i18n";
import { copyFor, formatDate, formatGuests, formatMoney, formatStay, languageFor } from "./content.js";
import { additionalAcceptanceCopy } from "./guest-acceptance-copy.js";
import { hotelMailingAddress } from "./hotel-email-footer.js";
import { escapeHtml, requireAcceptActionPath, safeImageUrl, safeWebsiteUrl } from "./security.js";
import type { OfferSnapshot, PageRenderContext } from "./types.js";
import { boardLabel, renderBoardBadge, renderOfferBoardBadge } from "./board.js";
import { renderOfferDetails, snapshotForOption } from "./offer-details.js";

function statusText(context: PageRenderContext): string {
  const copy = copyFor(context.locale);
  return copy[context.state];
}

function titleCase(value: string): string {
  return value
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function roomGallery(
  photos: readonly Readonly<{ url: string; alt: string; sortOrder?: number }>[] | undefined,
  roomName: string,
  optionIndex: number,
  locale?: string,
): string {
  const copy = copyFor(locale);
  const safePhotos = [...(photos ?? [])]
    .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
    .map((photo) => ({ ...photo, safeUrl: safeImageUrl(photo.url) }))
    .filter((photo): photo is typeof photo & { safeUrl: string } => photo.safeUrl !== null)
    .slice(0, 12);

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
            <img src="${escapeHtml(photo.safeUrl)}" alt="${escapeHtml(photo.alt || roomName)}">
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

function stayLength(snapshot: OfferSnapshot): number {
  const checkIn = new Date(`${snapshot.guestSnapshot.checkIn}T00:00:00.000Z`).getTime();
  const checkOut = new Date(`${snapshot.guestSnapshot.checkOut}T00:00:00.000Z`).getTime();
  const nights = (checkOut - checkIn) / 86_400_000;
  if (!Number.isSafeInteger(nights) || nights < 1) throw new Error("Stay must contain at least one night");
  return nights;
}

function roomDetails(option: OfferSnapshot["options"][number], locale?: string): string {
  const copy = copyFor(locale);
  const snapshot = option.roomSnapshot;
  const details: string[] = [];

  if (snapshot?.maxGuests) details.push(copy.upToGuests(snapshot.maxGuests));
  for (const bed of snapshot?.beds ?? []) {
    details.push(`${translate(resolveLanguage(locale, "it"), ({ single: "Single bed", double: "Double bed", queen: "Queen bed", king: "King bed", sofa_bed: "Sofa bed", "sofa bed": "Sofa bed", bunk: "Bunk bed", crib: "Cot" } as Record<string, string>)[bed.type] ?? titleCase(bed.type))} × ${bed.count}`);
  }

  const detailMarkup = details.length
    ? `<span class="room-facts">${details.map((detail) => `<span>${escapeHtml(detail)}</span>`).join("")}</span>`
    : "";
  const amenities = snapshot?.amenities?.length
    ? `<span class="amenities" aria-label="${escapeHtml(copy.amenities)}">${snapshot.amenities.map((amenity) => `<span>${escapeHtml(translate(resolveLanguage(locale, "it"), amenity))}</span>`).join("")}</span>`
    : "";

  return `${detailMarkup}${amenities}`;
}

function optionCards(snapshot: OfferSnapshot, context: PageRenderContext): string {
  const copy = copyFor(context.locale);
  if (snapshot.options.length === 0) return `<p class="empty">${escapeHtml(copy.noOptions)}</p>`;
  const selectedIndex = context.selectedOptionIndex ?? 0;

  return snapshot.options
    .map((option, index) => {
      const gallery = roomGallery(option.roomSnapshot?.photos, option.roomName, index, context.locale);
      const description = option.roomSnapshot?.description;
      const meal = renderBoardBadge(option.mealPlan, context.locale);
      return `<article class="option-card" id="option-${index}">
        ${gallery}
        <label class="option-content">
          <span class="option-select"><input type="radio" name="option" value="${index}"${index === selectedIndex ? " checked" : ""}${context.state === "active" ? "" : " disabled"}><span>${escapeHtml(copy.select)}</span></span>
          <span class="plan">${meal}</span>
          <strong class="room-name">${escapeHtml(option.roomName)}</strong>
          ${description ? `<span class="description">${escapeHtml(description)}</span>` : ""}
          ${roomDetails(option, context.locale)}
          <span class="plan">${escapeHtml(option.planName)}</span>${renderOfferDetails(snapshot, option, context.locale)}${option.note ? `\n          <span class="description">${escapeHtml(option.note)}</span>` : ""}
          <span class="plan">${escapeHtml(copy.offerStatuses[context.state === "active" ? "available" : context.state === "accepted" && selectedIndex === index ? "accepted" : "expired"])}</span>${context.state === "active" ? `\n          <span class="description">${escapeHtml(copy.activeNote)}</span>` : ""}
          <span class="price"><small>${escapeHtml(copy.perStay)}</small>${escapeHtml(formatMoney(option.totalCents, context.locale))}</span>
        </label>
      </article>`;
    })
    .join("\n");
}

function acceptedProposal(snapshot: OfferSnapshot, context: PageRenderContext, logoUrl: string | null): string {
  const { locale, bookingFinalised } = context;
  const guestLanguage = templateLanguageFor(locale);
  const additionalLanguage = guestLanguage !== "en" && guestLanguage !== "it" ? guestLanguage : undefined;
  const copy = { ...copyFor(locale), phone: "Tel", ...(additionalLanguage ? additionalAcceptanceCopy(additionalLanguage) : {}) };
  const hotel: NonNullable<PageRenderContext["hotel"]> = context.hotel ?? {
    name: snapshot.hotelSnapshot.name,
    website: snapshot.hotelSnapshot.websiteUrl ?? null,
  };
  const address = hotelMailingAddress(hotel);
  const phone = hotel.phone?.trim();
  const website = safeWebsiteUrl(hotel.website);
  const contacts = [address, phone && `${copy.phone}: ${phone}`].filter(Boolean).join("\n");
  const option = snapshot.options[context.selectedOptionIndex ?? 0];
  const stay = snapshotForOption(snapshot, option);
  const { checkIn, checkOut, mealPlan, occupancy } = stay.guestSnapshot;
  const language = languageFor(locale);
  const roomDescription = option?.description?.trim() || option?.roomSnapshot?.description;
  const roomPrice = option?.nights?.length
    ? option.nights.reduce((total, night) => total + night.baseCents, 0)
    : undefined;
  const stayRows = [
    [copy.arrival, formatDate(checkIn, locale)],
    [copy.departure, formatDate(checkOut, locale)],
    [additionalLanguage ? copy.stay : copy.lengthOfStay, copy.nights(stayLength(stay))],
    [copy.board, boardLabel(mealPlan, locale)],
    [copy.adultCount, occupancy.adults],
    [copy.childCount, occupancy.childAges.length > 0
      ? `${occupancy.childAges.length} (${copy.ages(occupancy.childAges.join(", "))})`
      : 0],
  ];
  const price = option && (roomPrice ?? option.accommodationCents);
  const pricing = option ? renderOfferDetails(snapshot, option, locale, false) : "";

  return `<section class="confirmation" aria-labelledby="confirmation-title">
    ${logoUrl ? `<img class="logo confirmation-logo" src="${escapeHtml(logoUrl)}" alt="">` : ""}
    <h1 id="confirmation-title">${escapeHtml(additionalLanguage ? copy.greeting(hotel.name) : copy.acceptedTitle(hotel.name))}</h1>
    ${contacts ? `<p class="confirmation-contacts">${escapeHtml(contacts)}</p>` : ""}
    <p>${escapeHtml(copy.acceptedMessage)}</p>
    <p>${escapeHtml(copy.acceptedSignOff)}<br><strong>${escapeHtml(snapshot.guestSnapshot.name)}</strong></p>

    <section class="booking-status ${bookingFinalised ? "booking-confirmed" : "booking-warning"}" aria-labelledby="booking-status-title">
      <h2 id="booking-status-title"><span aria-hidden="true">${bookingFinalised ? "✓" : "!"}</span> ${escapeHtml(bookingFinalised ? copy.bookingConfirmed : copy.warning)}</h2>
      ${bookingFinalised ? "" : `<p>${escapeHtml(copy.bookingPending)}</p>`}
    </section>

    <section class="accepted-stay" aria-labelledby="selected-stay-title">
      <h2 id="selected-stay-title"><span aria-hidden="true">✓</span> ${escapeHtml(additionalLanguage ? copy.stay : copy.selectedStay)}</h2>
      ${option ? `<p class="accepted-room"><strong>${escapeHtml(translate(language, option.roomName))}</strong> · ${escapeHtml(translate(language, option.planName))}</p>` : ""}
      ${roomDescription ? `<p class="accepted-description">${escapeHtml(roomDescription)}</p>` : ""}
      <dl class="accepted-facts">${stayRows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
      ${option && price !== undefined ? `<p class="accepted-room-price">${escapeHtml(roomPrice === undefined ? copy.accommodation : additionalLanguage ? copy.room : copy.roomPrice)} <strong>${escapeHtml(formatMoney(price, locale, option.currency))}</strong></p>` : ""}
      ${option ? `<p class="accepted-total">${escapeHtml(copy.perStay)} <strong>${escapeHtml(formatMoney(option.totalCents, locale, option.currency))}</strong></p>` : ""}
    </section>
    ${pricing ? `<div class="accepted-pricing">${pricing}</div>` : ""}

    <footer class="confirmation-footer">
      <address><strong>${escapeHtml(hotel.name)}</strong>${contacts ? `<br>${escapeHtml(contacts)}` : ""}${website ? `<br><a href="${escapeHtml(website)}" rel="noreferrer">${escapeHtml(hotel.website)}</a>` : ""}</address>
    </footer>
  </section>`;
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
  const monitoringPolicy = collectorOrigin ? `; script-src 'self'; connect-src ${collectorOrigin}` : "";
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
    return escapeHtml(`?${query}`);
  };
  const guestLanguage = templateLanguageFor(snapshot.guestSnapshot.language) ?? acceptanceLanguage;
  const guestLanguageLink = context.state === "accepted" && guestLanguage !== "en" && guestLanguage !== "it"
    ? `<a href="${languageHref(guestLanguage)}" lang="${guestLanguage}" ${lang === guestLanguage ? 'aria-current="true"' : ""}>${escapeHtml(new Intl.DisplayNames([guestLanguage], { type: "language" }).of(guestLanguage) ?? guestLanguage)}</a>`
    : "";
  const logoUrl = safeImageUrl(snapshot.hotelSnapshot.logoUrl);
  const websiteUrl = safeWebsiteUrl(context.websiteUrl ?? snapshot.hotelSnapshot.websiteUrl);
  const expiredContent = `<section class="confirmation" aria-labelledby="expired-title">
    <h1 id="expired-title">${escapeHtml(copy.expiredTitle)}</h1>
    <p class="status ${context.state}">${escapeHtml(statusText(context))}</p>
    ${websiteUrl ? `<p>${escapeHtml(copy.expiredNext)}</p><a class="booking-link" href="${escapeHtml(websiteUrl)}" rel="noreferrer">${escapeHtml(copy.newBooking)}</a>` : ""}
  </section>`;
  const standardContent = () => {
    const cards = optionCards(snapshot, context);
    const formOrCards = snapshot.options.length > 0
      ? `<form method="post" action="${escapeHtml(action)}" class="offer-form"><input type="hidden" name="lang" value="${acceptanceLanguage}">${cards}<button type="submit">${escapeHtml(copy.accept)}</button></form>`
      : `<div class="offer-list">${cards}</div>`;
    const board = `<div style="margin:16px 0">${renderOfferBoardBadge(snapshot, context.locale)}</div>`;
    const staySummary = `${board}<dl class="summary"><div class="stay"><dt>${escapeHtml(copy.stay)}</dt><dd>${escapeHtml(formatStay(snapshot, context.locale))}</dd></div><div><dt>${escapeHtml(copy.guests)}</dt><dd>${escapeHtml(formatGuests(snapshot, context.locale))}</dd></div><div class="nights"><dt>${escapeHtml(copy.lengthOfStay)}</dt><dd>${escapeHtml(copy.nights(stayLength(snapshot)))}</dd></div></dl>`;
    return `<p class="eyebrow">${escapeHtml(copy.pageEyebrow)}</p>
  <h1>${escapeHtml(copy.greeting(snapshot.guestSnapshot.name))}</h1>
  ${staySummary}
  <p class="status ${context.state}">${escapeHtml(statusText(context))}</p>
  <h2>${escapeHtml(snapshot.hotelSnapshot.name)}</h2>
  ${formOrCards}`;
  };

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow,noarchive,nosnippet">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'${monitoringPolicy}">
  ${collectorOrigin ? '<script defer src="/signal.js" data-signal-screen="Offer"></script>\n  ' : ""}<title>${escapeHtml(copy.title(snapshot.hotelSnapshot.name))}</title>
  <style>
    .offer-details{display:grid;gap:8px;font-size:14px;color:#4a4a4a;white-space:pre-line}
    .booking-link{display:block;margin-top:24px;padding:16px 20px;background:#1769ff;color:#fff;border-radius:12px;text-align:center;text-decoration:none;font-weight:600}
    :root{--primary:#1769ff;--primary-tint:#edf3fc;--text:#202020;--muted:#4a4a4a;--line:#e5e5e5;--surface:#fff;--background:#f1f1f1;--warning:#fff1d9;--success:#e4f5ed;--success-strong:#178457;--danger:#fce7e8;--radius:16px}
    *{box-sizing:border-box}body{margin:0;background:var(--background);color:var(--text);font-family:Poppins,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:16px;line-height:1.5}main{width:min(100%,720px);margin:0 auto;padding:24px 20px 48px}.test-banner{margin:0 0 20px;padding:12px 16px;border-radius:12px;background:var(--warning);font-size:13px;font-weight:700;text-align:center}.brand{display:flex;align-items:center;gap:12px;margin-bottom:32px}.logo{width:48px;height:48px;object-fit:contain;border-radius:12px}.brand-name{font-size:18px;font-weight:600}.eyebrow{margin:0 0 8px;color:var(--primary);font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}h1{margin:0;font-size:28px;line-height:34px}h2{margin:32px 0 16px;font-size:20px;line-height:24px}.summary{display:grid;grid-template-columns:1fr 1fr;gap:16px 12px;margin-top:24px;padding:20px;background:var(--surface);border-radius:var(--radius)}.summary .stay{grid-column:1/-1}.summary div{display:grid;gap:2px}.summary dt{color:var(--muted);font-size:12px}.summary dd{margin:0;font-weight:600}.summary .nights dd{color:var(--primary);font-size:22px;font-weight:800;line-height:1.2}.status{margin:20px 0 0;padding:16px;border-radius:12px;background:var(--primary-tint);font-weight:500}.status.expired{background:var(--warning)}.status.accepted{background:var(--success)}.status.revoked{background:var(--danger)}.offer-form,.offer-list{display:grid;gap:16px}.option-card{display:block;overflow:hidden;background:var(--surface);border:2px solid transparent;border-radius:var(--radius)}.option-card:has(input:checked){border-color:var(--primary)}.room-gallery{display:grid;gap:0;background:var(--surface)}.room-hero{position:relative;display:block;overflow:hidden;background:var(--line)}.room-hero img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;transition:transform .2s ease}.room-hero:hover img{transform:scale(1.02)}.gallery-count{position:absolute;right:12px;bottom:12px;padding:6px 10px;border-radius:999px;background:rgba(20,20,20,.78);color:#fff;font-size:12px;font-weight:700}.room-thumbnails{display:flex;gap:8px;overflow-x:auto;padding:8px;scroll-snap-type:x mandatory;scrollbar-width:thin}.room-thumb{flex:0 0 84px;overflow:hidden;border:2px solid transparent;border-radius:8px;scroll-snap-align:start}.room-thumb.is-active{border-color:var(--primary)}.room-thumb img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}.photo-lightbox{display:none;position:fixed;z-index:1000;inset:0;place-items:center;padding:16px}.photo-lightbox:target{display:grid}.photo-backdrop{position:absolute;inset:0;background:rgba(10,14,20,.94)}.photo-stage{position:relative;z-index:1;display:grid;width:min(100%,1100px);max-height:calc(100vh - 32px);overflow:hidden;border-radius:14px;background:#101318;box-shadow:0 24px 80px rgba(0,0,0,.5)}.photo-stage>img{display:block;width:100%;max-height:calc(100vh - 96px);object-fit:contain}.photo-toolbar{display:flex;justify-content:space-between;gap:16px;padding:14px 18px;color:#fff;font-size:14px}.photo-close,.photo-nav{position:absolute;display:grid;place-items:center;color:#fff;text-decoration:none;background:rgba(0,0,0,.62);backdrop-filter:blur(6px)}.photo-close{top:12px;right:12px;width:42px;height:42px;border-radius:50%;font-size:28px}.photo-nav{top:50%;width:46px;height:64px;border-radius:10px;font-size:42px;line-height:1;transform:translateY(-50%)}.photo-prev{left:12px}.photo-next{right:12px}.option-content{display:grid;gap:10px;padding:20px;cursor:pointer}.option-select{display:flex;align-items:center;gap:8px;color:var(--primary);font-size:14px;font-weight:600}.option-select input{width:20px;height:20px;accent-color:var(--primary)}.room-name{font-size:20px;line-height:24px}.description{color:var(--muted);font-size:14px}.room-facts,.amenities{display:flex;flex-wrap:wrap;gap:8px}.room-facts span,.amenities span{padding:5px 9px;border-radius:999px;background:#f3f5f7;color:var(--muted);font-size:12px}.amenities span{background:var(--primary-tint);color:#24518b}.plan{display:grid;gap:2px;padding-top:4px;color:var(--muted);font-size:14px}.plan strong{color:var(--text);font-size:14px}.price{display:flex;align-items:end;justify-content:space-between;gap:12px;margin-top:6px;padding-top:14px;border-top:1px solid var(--line);font-size:22px;font-weight:700}.price small{color:var(--muted);font-size:12px;font-weight:400}button{width:100%;min-height:54px;border:0;border-radius:12px;background:var(--primary);color:#fff;font:600 14px Poppins,Inter,sans-serif;cursor:pointer}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #202020;outline-offset:3px}.empty{padding:20px;background:var(--surface);border-radius:var(--radius)}.confirmation{padding:32px 20px;border-radius:24px;background:var(--surface);box-shadow:0 18px 48px rgba(26,39,58,.08);text-align:center}@media(min-width:640px){main{padding-top:40px}.summary{grid-template-columns:1.6fr .8fr .6fr;align-items:end}.summary .stay{grid-column:auto}.room-hero img{aspect-ratio:16/9}.room-thumb{flex-basis:104px}.confirmation{padding:40px}}${context.state === "accepted" ? `
    .confirmation[aria-labelledby="confirmation-title"]{text-align:left;overflow-wrap:anywhere}
    .confirmation-logo{margin-bottom:12px}
    .confirmation-contacts,.confirmation-footer address{white-space:pre-line}
    .confirmation-contacts{margin:8px 0 16px;color:var(--muted)}
    .accepted-stay,.booking-status{margin:24px 0 0;padding:16px;border-radius:14px}
    .accepted-stay{background:#f7f8fa}
    .accepted-stay h2,.booking-status h2{margin:0 0 8px;font-size:18px}
    .accepted-stay h2 span{color:var(--success-strong)}
    .accepted-room,.accepted-description{margin:4px 0}
    .accepted-description{color:var(--muted);white-space:pre-line}
    .accepted-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px;margin:12px 0}
    .accepted-facts dt{color:var(--muted);font-size:13px}
    .accepted-facts dd{margin:0;font-weight:600}
    .accepted-room-price,.accepted-total{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin:8px 0 0}
    .accepted-total{padding-top:8px;border-top:1px solid var(--line);font-weight:600}
    .accepted-total strong{font-size:22px}
    .booking-warning{background:var(--warning);border:1px solid #e6bb65;border-inline-start:4px solid #a45b08;color:#663900}
    .booking-confirmed{background:var(--success);color:#135638}
    .booking-status h2{display:flex;align-items:center;gap:8px;color:inherit}
    .booking-status h2 span{display:inline-grid;width:24px;height:24px;place-items:center;border:1px solid currentColor;border-radius:50%;font-size:15px}
    .booking-status p{margin:0}
    .accepted-pricing{margin:20px 0 0}
    .confirmation-footer{margin:24px 0 0;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:14px}
    .confirmation-footer address{font-style:normal}
    @media(min-width:540px){.accepted-facts{grid-template-columns:repeat(3,minmax(0,1fr))}}
` : ""}
  </style>
</head>
<body><main>
  <nav${lang === "it" ? ' aria-label="Lingua"' : lang === "en" ? ' aria-label="Language"' : ""} style="display:flex;justify-content:flex-end;gap:16px;margin-bottom:16px"><a href="${languageHref("en")}" lang="en" ${lang === "en" ? 'aria-current="true"' : ""}>English</a><a href="${languageHref("it")}" lang="it" ${lang === "it" ? 'aria-current="true"' : ""}>Italiano</a>${guestLanguageLink}</nav>
  ${context.testMode ? `<p class="test-banner">${escapeHtml(copy.testMode)}</p>\n  ` : ""}${context.state === "accepted" ? acceptedProposal(snapshot, context, logoUrl) : `<header class="brand">${logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="">` : ""}<span class="brand-name">${escapeHtml(snapshot.hotelSnapshot.name)}</span></header>
  ${context.state === "expired" || context.state === "revoked" ? expiredContent : standardContent()}`}
</main></body>
</html>`;
}
