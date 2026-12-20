import { describe, expect, it } from "vitest";
import {
  renderEmailHtml, renderHotelEmailFooter, renderInquiryConfirmation, renderPaymentLinkEmailDraft,
  demoPublicOfferPreviewHotel, publicOfferPreviewPages, renderPaymentLinkMessage, renderPaymentPage,
  renderPublicOfferPage, renderPublicOfferPreview, type OfferPageState,
} from "../src/index.js";
import { offerSnapshot } from "./fixtures.js";

const hotel = {
  name: "Current Hotel", address: "Via Roma 30", phone: "0039 (06) 1234567",
  description: "A quiet stay near <the coast>.",
  locationDescription: "30 meters from the sea & beach",
  email: "hello+stay@hotel.example", website: "https://hotel.example", logoUrl: "https://hotel.example/current-logo.png",
};
const context = { hotel, locale: "it", publicOfferUrl: "https://offers.example/proposal/token" };
const cancellationClauses = [
  "Cancellation within 15 days of the arrival date: the deposit will be fully refunded, withholding €50 as administrative costs",
  "Cancellation from 14 to 1 day before arrival: a non-nominal voucher will be issued valid until September 2024",
  "Early departure by the customer: no refund will be issued",
] as const;

describe("proposal structure and shared hotel footer", () => {
  it("keeps room details, pricing and cancellation in the stay card and shows booking method separately", () => {
    const snapshot = offerSnapshot();
    const option = { ...snapshot.options[0]!, depositPercent: 20, depositCents: 4_400,
      cancellationPolicy: "Rimborso fino a 15 giorni prima dell’arrivo.\nNessun rimborso dopo tale termine." };
    const offered = { ...snapshot, hotelSnapshot: { ...snapshot.hotelSnapshot, termsText: "Arrivo dopo le 15:00.", bookingMethod: "Risponda all’offerta." }, options: [option] };
    const page = renderPublicOfferPage(offered, { ...context, state: "active", acceptActionPath: "/proposal/token/accept" });
    const email = renderEmailHtml(offered, context);
    const custom = renderEmailHtml(offered, context, { subject: "Offerta per Anna", body: "Gentile Anna,\n\nGrazie per averci contattato." });
    expect(page).toContain("<h1>La sua proposta di soggiorno</h1>");
    expect(page).toContain("<strong>Gentile Anna,</strong><br>abbiamo preparato la sua proposta di soggiorno personalizzata.");
    expect(page).not.toContain(">Attiva<");
    expect(custom).toContain("Grazie per averci contattato.");
    const sections = [...page.matchAll(/<section class="offer-section ([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)];
    expect(sections.map((match) => match[1])).toEqual(["room-details", "pricing-section"]);
    expect(sections[0]![2]).toContain(option.roomSnapshot!.description);
    for (const label of ["Dettaglio del prezzo", "Totale soggiorno", "Caparra (20%)", "Da pagare il giorno del check-in"]) {
      expect(sections[1]![2]).toContain(label);
    }
    for (const html of [email, custom]) {
      expect(html).not.toMatch(/offer-section|Camera Doppia|Camera e colazione|Dettaglio del prezzo|Totale soggiorno|Ospiti|Durata del soggiorno/);
      expect(html).toContain(context.publicOfferUrl);
    }
    const terms = page.match(/<section class="offer-terms"[^>]*>(.*?)<\/section>/s)?.[1];
    expect(terms).toContain("Condizioni dell’offerta");
    expect(terms).toContain("<dt>Modalità di prenotazione</dt>");
    expect(page).toContain("<div><dt>Trattamento</dt><dd>Camera e colazione</dd></div>");
    expect(page).toMatch(/<\/section>\s+<details class="offer-section guest-rules cancellation-section".*?Nessun rimborso dopo tale termine\..*?<\/details>\s+<details class="offer-section guest-rules guest-terms".*?Condizioni per l’ospite<\/summary>\s*<div class="guest-rule-content"><ul class="guest-terms-list"><li>Arrivo dopo le 15:00\.<\/li><\/ul><\/div>/s);
    expect(page).toContain(renderHotelEmailFooter(hotel, context.locale, { guestPage: true, addressShownAbove: true }).html);
    for (const html of [email, custom]) expect(html).toContain(renderHotelEmailFooter(hotel, context.locale).html);
  });

  it.each(["active", "accepted"] as const)("shows the cancellation policy in the stay card on the %s proposal", (state) => {
    const snapshot = offerSnapshot();
    const [refund, voucher, departure] = cancellationClauses;
    const cancellationPolicy = `${refund}\r\n\r\n${voucher}\n \n\n${departure}\n<Hotel policy>`;
    const option = { ...snapshot.options[0]!, cancellationPolicy };
    const page = renderPublicOfferPage({ ...snapshot, options: [option] }, {
      ...context, locale: "en", state, acceptActionPath: "/proposal/token/accept",
    });
    const policy = page.match(/<details class="offer-section guest-rules cancellation-section"[^>]*>(.*?)<\/details>/s)?.[1];
    expect(policy).toBeDefined();
    expect([...policy!.matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map((match) => match[1])).toEqual([
      refund, voucher, `${departure}\n&lt;Hotel policy&gt;`,
    ]);
  });

  it.each([["a single line", " "], ["separate lines", "\n"], ["separate paragraphs", "\r\n\r\n"]])(
    "lists the guest terms clauses saved as %s",
    (_, separator) => {
      const snapshot = offerSnapshot();
      const termsText = cancellationClauses.join(separator);
      const page = renderPublicOfferPage({ ...snapshot, hotelSnapshot: { ...snapshot.hotelSnapshot, termsText } }, {
        ...context, locale: "en", state: "active", acceptActionPath: "/proposal/token/accept",
      });
      expect(page).toContain(`<ul class="guest-terms-list">${cancellationClauses.map((entry) => `<li>${entry}</li>`).join("")}</ul>`);
    },
  );

  it("shows each option's cancellation policy inside its card", () => {
    const snapshot = offerSnapshot();
    const [double, suite] = snapshot.options;
    const first = { ...double!, cancellationPolicy: "Cancel up to 48 hours before arrival." };
    const second = { ...suite!, cancellationPolicy: "Cancel up to 24 hours before arrival." };
    const pageContext = { ...context, locale: "en", acceptActionPath: "/proposal/token/accept" };
    const offered = { ...snapshot, options: [first, second] };
    const active = renderPublicOfferPage(offered, { ...pageContext, state: "active" });
    const cards = [...active.matchAll(/<article class="option-card"[^>]*>(.*?)<\/article>/gs)].map(([, card]) => card);
    expect(cards[0]).toContain(first.cancellationPolicy);
    expect(cards[0]).not.toContain(second.cancellationPolicy);
    expect(cards[1]).toContain(second.cancellationPolicy);
    expect(cards[1]).not.toContain(first.cancellationPolicy);
    const accepted = renderPublicOfferPage(offered, { ...pageContext, state: "accepted", selectedOptionIndex: 1 });
    expect(accepted).toContain(second.cancellationPolicy);
    expect(accepted).not.toContain(first.cancellationPolicy);
  });

  it.each<OfferPageState>(["active", "accepted", "expired", "revoked"])("uses the current profile at the top and bottom of the %s proposal", (state) => {
    const html = renderPublicOfferPage(offerSnapshot(), { ...context, state, acceptActionPath: "/proposal/token/accept" });
    expect(html.match(/<header class="guest-page-header">/g)).toHaveLength(1);
    const header = html.match(/<body><main>\s*(<header\b.*?<\/header>)/s)?.[1];
    expect(header).toMatch(/<a class="guest-page-brand" href="https:\/\/hotel\.example\/"[^>]*><img class="guest-page-logo" src="https:\/\/hotel\.example\/current-logo\.png"[^>]*><span class="guest-page-name">Current Hotel<\/span><\/a>/);
    expect(header).toMatch(/<p class="guest-page-address">Via Roma 30<\/p>\s*<p class="guest-page-location">30 meters from the sea &amp; beach<\/p>/);
    expect(html).toMatch(/<details class="guest-page-language">\s*<summary aria-label="Cambia lingua" title="Cambia lingua"><svg/);
    expect(html).toContain('<nav aria-label="Cambia lingua">');
    expect(html).toContain('href="?lang=en" lang="en"');
    expect(html).not.toContain('src="https://cdn.example.com/logo.png"');
    const footer = renderHotelEmailFooter(hotel, context.locale, { guestPage: true, addressShownAbove: true }).html;
    expect(html).toContain(footer);
    expect(html.match(/<footer\b/g)).toHaveLength(1);
    expect(footer).toContain('<h2 class="hotel-contact-name"><a class="hotel-website-link" href="https://hotel.example/" rel="noreferrer">Current Hotel</a></h2>');
    expect(footer).toMatch(/<a class="hotel-contact-action" href="tel:\+39061234567"><svg class="hotel-call-icon".*?<span>Chiama 0039 \(06\) 1234567<\/span><\/a>/);
    expect(footer).toMatch(/<a class="hotel-contact-action" href="https:\/\/wa\.me\/39061234567"[^>]*><svg class="hotel-whatsapp-icon".*?WhatsApp<\/span><\/a>/);
    expect(footer).toContain('href="mailto:hello%2Bstay@hotel.example"');
    expect(footer).toContain('</h2><p class="hotel-contact-description">A quiet stay near &lt;the coast&gt;.</p><div class="hotel-contact-rows"><div class="hotel-contact-row">Email:');
    expect(footer).not.toContain(hotel.address);
    expect(footer.match(/href="tel:/g)).toHaveLength(1);
    expect(footer).not.toContain(`>${hotel.website}</a>`);
  });

  it("shows the full mailing address as entered in the header and map section", () => {
    const address = "Via Ippocampi 1 71012 Rodi Garganico (FG), Italy";
    const html = renderPublicOfferPage(offerSnapshot(), {
      ...context, hotel: {
        ...hotel, address, city: "Rodi Garganico", countryCode: "IT",
        locationLink: { label: "Excellent location", showMap: true },
      },
      state: "active", acceptActionPath: "/proposal/token/accept",
    });
    expect(html).toContain(`<span>${address} – <a`);
    expect(html).toContain(`<p>${address}</p>`);
    expect(html.split(address)).toHaveLength(3);
  });

  it("uses the city and country in the header when the profile has no street address", () => {
    const html = renderPublicOfferPage(offerSnapshot(), {
      ...context, hotel: { ...hotel, address: null, city: "Firenze", countryCode: "IT", locationDescription: null },
      state: "active", acceptActionPath: "/proposal/token/accept",
    });
    expect(html).toContain('<p class="guest-page-address">Firenze, IT</p>');
    expect(html).not.toContain('class="guest-page-location"');
  });

  it.each([undefined, "alternative_stays"] as const)("uses a single current hotel photo below the shared header (%s)", (kind) => {
    const first = "https://hotel.example/cover.jpg";
    const second = "https://hotel.example/second.jpg";
    const html = renderPublicOfferPage({ ...offerSnapshot(), ...(kind ? { kind } : {}) }, {
      ...context, hotel: { ...hotel, photoUrls: [first, second] },
      state: "active", acceptActionPath: "/proposal/token/accept",
    });
    expect(html).toMatch(/<\/header>\s*<section class="offer-option-preview"[^>]*>.*?<\/section>\s*<img class="proposal-hotel-cover" src="https:\/\/hotel\.example\/cover\.jpg"/s);
    expect(html.match(/class="proposal-hotel-cover"/g)).toHaveLength(1);
    expect(html).not.toContain(second);
  });

  it("previews only available options and links to their existing room cards", () => {
    const snapshot = offerSnapshot();
    const [double, suite] = snapshot.options;
    const offered = { ...snapshot, options: [double!, suite!, {
      ...suite!, roomName: "Family Suite", mealPlan: "HB" as const, totalCents: 36_025,
    }] };
    const pageContext = { ...context, locale: "en", state: "active" as const, acceptActionPath: "/proposal/token/accept" };
    const html = renderPublicOfferPage(offered, { ...pageContext, selectableOptions: [true, false, true] });
    const preview = html.match(/<section class="offer-option-preview"[^>]*>(.*?)<\/section>/s)?.[1];
    expect(preview).toContain("2 options for your stay");
    expect(preview).toContain("Totals for 2 nights");
    expect(preview).toContain("Bed &amp; Breakfast");
    expect(preview).toContain("Half Board");
    expect(preview).toContain("€360.25");
    expect(preview).toContain(double!.roomSnapshot!.photos![0]!.url.replaceAll("&", "&amp;"));
    expect([...preview!.matchAll(/href="#option-(\d+)"/g)].map(([, index]) => index)).toEqual(["0", "2"]);
    for (const index of [0, 2]) expect(html).toContain(`<article class="option-card" id="option-${index}">`);
    expect(renderPublicOfferPage(offered, { ...pageContext, selectableOptions: [true, false, false] })).not.toContain("offer-option-preview");
    expect(renderPublicOfferPage(offered, { ...pageContext, state: "accepted" })).not.toContain("offer-option-preview");
  });

  it.each(publicOfferPreviewPages)("matches the approved-with-payment stay summary and includes the demo monogram on %s", (page) => {
    const html = renderPublicOfferPreview({ page, language: "en", paymentState: "awaiting-payment", bookingFinalised: false },
      demoPublicOfferPreviewHotel, "https://ospio.online", new Date("2026-12-08T12:00:00Z"));
    expect(html).toContain('<span class="guest-page-monogram" aria-hidden="true">CA</span>');
    if (page === "alternative-stays") {
      expect(html).toMatch(/class="alternative-stay alternative-requested"[\s\S]*<s>Thu,? 7 Jan 2027<\/s>/i);
      expect(html.match(/class="alternative-stay alternative-proposed"/g)).toHaveLength(2);
      expect(html).toMatch(/class="alternative-stay alternative-proposed"(?:(?!<\/section>)[\s\S])*<\/section>\s*<aside class="alternative-reason"[\s\S]*?<\/aside>\s*<div class="offer-list">/);
      expect(html).toContain("Accept alternative proposal");
      return;
    }
    const summary = html.match(/<dl class="stay-summary">(.*?)<\/dl>/s)?.[1];
    expect(summary).toBe([
      "<div><dt>Arrival</dt><dd>7 January 2027</dd></div>",
      "<div><dt>Departure</dt><dd>9 January 2027</dd></div>",
      "<div><dt>Length of stay</dt><dd>2 nights</dd></div>",
      "<div><dt>Board</dt><dd>Bed &amp; Breakfast</dd></div>",
      "<div><dt>Adults</dt><dd>2</dd></div>",
      "<div><dt>Children</dt><dd>0</dd></div>",
    ].join(""));
  });

  it.each(["http://hotel.chatsocials.app", "https://hotel.chatsocials.app", "http://ospio.online"])(
    "uses the current media host for a stored logo uploaded to %s", (origin) => {
      const path = "/media/a84bbc20-57b3-4106-a841-59989571e9ce.png";
      const html = renderPublicOfferPage(offerSnapshot(), {
        ...context, hotel: { ...hotel, logoUrl: `${origin}${path}` }, mediaBaseUrl: "https://ospio.online",
        state: "active", acceptActionPath: "/proposal/token/accept",
      });
      expect(html).toContain(`<img class="guest-page-logo" src="https://ospio.online${path}"`);
    },
  );

  it("keeps the hotel name visible when the current profile has no safe website or logo", () => {
    const updated = { ...hotel, website: "javascript:alert(1)", logoUrl: null };
    const html = renderPublicOfferPage(offerSnapshot(), { ...context, hotel: updated, state: "active", acceptActionPath: "/proposal/token/accept" });
    expect(html).toContain('<span class="guest-page-brand"><span class="guest-page-monogram" aria-hidden="true">CH</span><span class="guest-page-name">Current Hotel</span></span>');
    expect(html).not.toContain('<img class="guest-page-logo"');
    expect(html).not.toContain('href="javascript:');
  });

  it("localizes the room and price labels on the guest page", () => {
    const html = renderPublicOfferPage(offerSnapshot(), { ...context, locale: "fr-CA", state: "accepted", acceptActionPath: "/proposal/token/accept" });
    for (const label of ["<html lang=\"fr\">", "Détails de la chambre", "Capacité maximale", "Lit queen size", "Détail du prix", "Appeler 0039 (06) 1234567"]) {
      expect(html).toContain(label);
    }
  });

  it("reuses the footer in the inquiry email, payment email, payment page and drafts", () => {
    const { locale } = context;
    const { checkIn, checkOut, occupancy } = offerSnapshot().guestSnapshot;
    const footer = renderHotelEmailFooter(hotel, locale);
    const inquiry = renderInquiryConfirmation(hotel, {
      guest: { name: "Anna", email: "anna@example.com", phone: null, language: locale },
      checkIn, checkOut, occupancy: { ...occupancy, childAges: [...occupancy.childAges] }, mealPlan: "BB", note: "",
    });
    const payment = { hotel, locale, checkIn, checkOut, amountCents: 4_400, currency: "EUR" };
    const message = renderPaymentLinkMessage({ ...payment, guestName: "Anna", url: "https://offers.example/proposal/payment/token" });
    const page = renderPaymentPage({ ...payment, stay: offerSnapshot().guestSnapshot, actionPath: "/proposal/payment/token", paypalAvailable: false, paid: false, nexiRequested: false, outcome: null });
    const proposal = renderPublicOfferPage(offerSnapshot(), { ...context, state: "active", acceptActionPath: "/proposal/token/accept" });
    expect(page).toContain(proposal.match(/<header class="guest-page-header">[\s\S]*?<\/header>/)![0]);
    for (const html of [inquiry.html, message.html]) expect(html).toContain(footer.html);
    expect(page).toContain(renderHotelEmailFooter(hotel, locale, { guestPage: true }).html);
    expect(footer.html).not.toContain("href=");
    for (const text of [message.text, renderPaymentLinkEmailDraft(hotel, locale).text]) expect(text.endsWith(footer.text)).toBe(true);
  });
});
