import { describe, expect, it } from "vitest";
import {
  formatMoney,
  offerPriceBreakdown,
  renderAlternativeStayMessage,
  renderEmailHtml,
  renderEmailSubject,
  renderEmailText,
  renderPublicOfferPage,
  renderWhatsAppText,
  renderBoardBadge,
  type OfferPageState,
  type OfferSnapshot,
} from "../src/index.js";
import { renderAlternativeStayTemplate } from "../src/alternative-stay-message.js";
import { offerSnapshot } from "./fixtures.js";

const messageContext = {
  publicOfferUrl: "https://offers.example.com/o/opaque-token",
  locale: "it-IT",
} as const;

describe("staff and guest offer price breakdown", () => {
  it("uses the quoted amounts for extras, both discounts and the rounded check-in balance", () => {
    const breakdown = offerPriceBreakdown({
      currency: "EUR", accommodationCents: 60_000,
      extras: [{ id: "parking", name: "Parking", description: "Covered space", chargeMode: "per_night",
        quantity: 3, unitPriceCents: 1_400, totalCents: 4_200 }],
      rateDiscountCents: 3_000, discountPercent: 12.5, discountCents: 10_650, totalCents: 53_550,
      depositPercent: 25, depositCents: 13_388,
    }, "en-GB");
    expect(breakdown.charges).toEqual([
      { label: "Accommodation & board", amount: "€600.00" },
      { label: "Extras · Parking", amount: "€42.00", calculation: "3 × €14.00 · per night", description: "Covered space" },
      { label: "Subtotal", amount: "€642.00" },
      { label: "Discount", amount: "−€30.00" },
      { label: "Discount (−12.5%)", amount: "−€76.50" },
    ]);
    expect(breakdown.total).toEqual({ label: "Total stay", amount: "€535.50" });
    expect(breakdown.payments).toEqual([
      { label: "Deposit (25%)", amount: "€133.88" },
      { label: "Pay at check in day", amount: "€401.62" },
    ]);
  });

  it("distinguishes missing deposit terms from zero and full deposits", () => {
    const offer = { totalCents: 10_000, currency: "EUR" };
    expect(offerPriceBreakdown(offer, "it").payments).toEqual([]);
    for (const [percent, balance] of [[0, "100,00 €"], [100, "0,00 €"]] as const) {
      const { payments } = offerPriceBreakdown({ ...offer, depositPercent: percent, depositCents: percent * 100 }, "it-IT");
      expect(payments[1]).toEqual({ label: "Da pagare il giorno del check-in", amount: balance });
    }
  });

  it("shows the average nightly room price and exact room total when nightly prices vary", () => {
    const original = offerSnapshot();
    const option = original.options[0]!;
    const nights = Array.from({ length: 7 }, (_, index) => {
      const baseCents = index < 5 ? 32_089 : 32_090;
      return { date: `2027-01-${10 + index}`, ratePeriodId: "weekly", baseCents,
        extraAdultCents: 0, extraChildCents: 0, totalCents: baseCents };
    });
    const snapshot = { ...original, guestSnapshot: { ...original.guestSnapshot, checkOut: "2027-01-17" },
      options: [{ ...option, nights, totalCents: 224_625 }] };

    for (const state of ["active", "accepted"] as const) {
      const html = renderPublicOfferPage(snapshot, { state, acceptActionPath: "/o/token/accept", locale: "it-IT" });
      expect(html).toMatch(/>Camera<small[^>]*>320,89 € in media a notte<\/small><\/th><td[^>]*>2246,25 €<\/td>/);
      expect(html).not.toContain("320,90");
    }
    expect(offerPriceBreakdown(snapshot.options[0]!, "it").charges.map(({ amount }) => amount))
      .toEqual(["1604,45 €", "641,80 €"]);
  });
});

describe("message renderers", () => {
  it("defaults guest messages and offer pages to Italian without a locale", () => {
    const snapshot = offerSnapshot();
    const context = { publicOfferUrl: messageContext.publicOfferUrl };
    expect(renderEmailSubject(snapshot, context)).toContain("Proposta di soggiorno");
    expect(renderEmailText(snapshot, context)).toContain("Gentile Anna,");
    expect(renderWhatsAppText(snapshot, context)).toContain("Gentile Anna,");
    expect(renderEmailHtml(snapshot, context)).toContain('<html lang="it">');
    expect(renderPublicOfferPage(snapshot, { state: "active", acceptActionPath: "/o/token/accept" })).toContain('<html lang="it">');
    expect(renderBoardBadge(undefined)).toContain("Trattamento: da confermare");
  });

  it("uses the guest's room name translation and falls back to the Italian room name", () => {
    const original = offerSnapshot();
    const snapshot = { ...original, options: original.options.map((option) => ({
      ...option, roomSnapshot: { ...option.roomSnapshot, nameTranslations: { en: "Double Room", it: "Camera matrimoniale", fr: "Chambre double" } },
    })) };
    const english = { ...messageContext, locale: "en-GB" };
    expect(renderWhatsAppText(snapshot, english)).toContain("Double Room");
    expect(renderPublicOfferPage(snapshot, { state: "active", acceptActionPath: "/o/token/accept", locale: "en-GB" }))
      .toContain("Double Room");
    expect(renderPublicOfferPage(snapshot, { state: "active", acceptActionPath: "/o/token/accept", locale: "fr-FR" }))
      .toContain("Chambre double");
    expect(renderPublicOfferPage(snapshot, { state: "accepted", acceptActionPath: "/o/token/accept", locale: "de" }))
      .toContain("Camera matrimoniale");
  });

  it("shows Italian room names, beds and amenities together on proposal pages", () => {
    const original = offerSnapshot();
    const option = original.options[0]!;
    const snapshot = { ...original, options: [{ ...option, roomName: "Basic double", roomSnapshot: {
      ...option.roomSnapshot, nameTranslations: { it: "Camera matrimoniale Basic" },
      beds: [{ type: "double", count: 1 }, { type: "bunk", count: 1 }, { type: "single", count: 1 }],
      amenities: ["Private bathroom", "City view", "Wi-Fi", "Air conditioning", "Aria condizionata",
        "Beach service", "Sky TV", "Coffee machine", "Accessible", "Spa & relax"],
    } }] };
    for (const html of [
      renderPublicOfferPage(snapshot, { state: "active", acceptActionPath: "/o/test/accept", locale: "it-IT" }),
      renderPublicOfferPage(snapshot, { state: "accepted", acceptActionPath: "/o/test/accept", locale: "it" }),
    ]) {
      expect(html).toContain("Camera matrimoniale Basic");
      for (const label of ["Letto matrimoniale × 1", "Letto a castello × 1", "Letto singolo × 1",
        "Bagno privato", "Vista sulla città", "Wi-Fi", "Aria condizionata", "Servizio spiaggia",
        "TV con canali Sky", "Macchina da caffè", "Camera accessibile alle persone con disabilità", "Spa &amp; relax"]) {
        expect(html.split(`>${label}</span>`)).toHaveLength(2);
      }
      expect(html).not.toContain(">Private bathroom<");
    }
  });

  it("renders distinguishing icons before room titles on proposal pages", () => {
    const original = offerSnapshot();
    const [option] = original.options;
    const snapshot = { ...original, options: [{ ...option!, roomName: "Room with a view", roomSnapshot: {
      ...option!.roomSnapshot, featureIcons: ["City view", "Accessible"],
    } }] };
    for (const html of [
      renderPublicOfferPage(snapshot, { state: "active", acceptActionPath: "/o/test/accept" }),
      renderPublicOfferPage(snapshot, { state: "accepted", acceptActionPath: "/o/test/accept" }),
    ]) {
      const heading = [...html.matchAll(/<h[23]\b[^>]*>(.*?)<\/h[23]>/gs)]
        .find(([, content]) => content?.endsWith("Room with a view"))?.[1];
      expect(heading?.startsWith('<span aria-hidden="true"')).toBe(true);
      expect(heading?.match(/<svg /g)).toHaveLength(2);
    }
  });

  it("uses the saved guest language when no rendering locale is supplied", () => {
    const original = offerSnapshot();
    const snapshot = { ...original, guestSnapshot: { ...original.guestSnapshot, language: "en-GB" } };
    const context = { publicOfferUrl: messageContext.publicOfferUrl };
    expect(renderEmailText(snapshot, context)).toContain("Hello Anna,");
    expect(renderWhatsAppText(snapshot, context)).toContain("Hello Anna,");
    expect(renderEmailHtml(snapshot, context)).toContain('<html lang="en">');
    expect(renderPublicOfferPage(snapshot, { state: "active", acceptActionPath: "/o/token/accept" })).toContain('<html lang="en">');
  });

  it.each([
    ["BB", "1/3", 1 / 3 * 100, "Bed & Breakfast", "Bed &amp; Breakfast"],
    ["HB", "1/2", 50, "Half Board", "Half Board"],
    ["FB", "3/3", 100, "All Inclusive", "All Inclusive"],
  ] as const)("renders %s by its guest label while keeping its visual coverage", (board, coverage, width, label, escapedLabel) => {
    const html = renderBoardBadge(board, "en");
    expect(html).toContain(`data-board="${board}"`);
    expect(html).toContain(`data-coverage="${coverage}"`);
    expect(html).toContain(`width:${width}%`);
    expect(html).toContain(`>${escapedLabel}</strong>`);
    expect(html).not.toContain(`>${board}<`);
    const original = offerSnapshot();
    const snapshot = { ...original, guestSnapshot: { ...original.guestSnapshot, mealPlan: board },
      options: original.options.map((option) => ({ ...option, mealPlan: board })) };
    expect(renderEmailSubject(snapshot, messageContext)).toBe("Proposta di soggiorno — Hotel Sole");
    const pageSnapshot = { ...snapshot, options: [{ ...snapshot.options[0]!, planName: label }] };
    for (const state of ["active", "accepted"] as const) {
      const page = renderPublicOfferPage(pageSnapshot, { state, acceptActionPath: "/o/token/accept", locale: "en-GB" });
      expect(page.split(`>${escapedLabel}<`)).toHaveLength(state === "active" ? 3 : 2);
      const gallery = page.indexOf('class="room-gallery"');
      const boardLabel = page.lastIndexOf(`>${escapedLabel}<`);
      expect(gallery).toBeGreaterThan(-1);
      if (state === "accepted") expect(boardLabel).toBeLessThan(gallery);
      else expect(boardLabel).toBeGreaterThan(gallery);
      expect(page).not.toContain(`${board} ·`);
    }
    expect(renderWhatsAppText(snapshot, messageContext)).toContain(`${board} ·`);
  });
  it("renders stable Italian email and WhatsApp output", () => {
    const snapshot = offerSnapshot();
    expect({
      subject: renderEmailSubject(snapshot, messageContext),
      text: renderEmailText(snapshot, messageContext),
      html: renderEmailHtml(snapshot, messageContext).replace(/^[ \t]+$/gm, ""),
      whatsapp: renderWhatsAppText(snapshot, messageContext),
    }).toMatchSnapshot();
  });

  it("keeps the Italian alternative offer brief in WhatsApp", () => {
    const snapshot = offerSnapshot();
    const message = renderAlternativeStayMessage({
      ...snapshot,
      kind: "alternative_stays",
      alternativeForDateRules: true,
      guestSnapshot: { ...snapshot.guestSnapshot, checkIn: "2027-07-25", checkOut: "2027-07-26" },
      options: [{ ...snapshot.options[0]!, checkIn: "2027-07-25", checkOut: "2027-08-01", mealPlan: "FB" }],
    }, messageContext);
    expect(message.whatsapp).toBe([
      "Gentile Anna,",
      "Le date che ci ha indicato non rientrano nelle condizioni di soggiorno previste per quel periodo. Ci farebbe piacere accoglierla e abbiamo preparato una proposta alternativa per lei.",
      `*Scopra la proposta*\n${messageContext.publicOfferUrl}`,
      snapshot.hotelSnapshot.name,
    ].join("\n\n"));
    expect(message.text).toBe(message.whatsapp.replace(
      `*Scopra la proposta*\n${messageContext.publicOfferUrl}`,
      `Scopra la proposta: ${messageContext.publicOfferUrl}`,
    ));
    expect(message.html).toContain(">Scopra la proposta</a>");
    expect(message.html).toContain('class="hotel-contact-footer"');
    expect(message.html).not.toContain("All Inclusive");
    const preview = renderAlternativeStayTemplate(snapshot.hotelSnapshot, "it");
    expect(preview.whatsapp).toBe(message.whatsapp
      .replace("Anna", "{{guest_name}}")
      .replace(messageContext.publicOfferUrl, "{{offer_url}}"));
    expect(preview.html).toContain(">Scopra la proposta</span>");
  });

  it("shows a proposed stay in the English alternative offer previews", () => {
    const preview = renderAlternativeStayTemplate({ name: "Hotel Sole" }, "en");
    expect(preview.whatsapp).toContain("Hello {{guest_name}},\nWe’ve prepared alternative dates for your stay.");
    expect(preview.whatsapp).toContain("{{offer_url}}");
    expect(preview.text).toContain("We’ve prepared alternative dates for your stay.");
  });

  it("uses the availability explanation only for unavailable rooms in WhatsApp", () => {
    const snapshot = offerSnapshot();
    const message = renderAlternativeStayMessage({ ...snapshot, kind: "alternative_stays" }, messageContext);
    expect(message.whatsapp).toBe([
      "Gentile Anna,\nCi dispiace, non ci sono camere disponibili per le date richieste.",
      messageContext.publicOfferUrl,
      snapshot.hotelSnapshot.name,
    ].join("\n\n"));
  });

  it("localizes guest emails and falls back to Italian for unsupported languages", () => {
    const snapshot = offerSnapshot();
    expect(
      renderEmailText(snapshot, { ...messageContext, locale: "en-US" }),
    ).toContain("Hello Anna,");
    expect(
      renderEmailText(snapshot, { ...messageContext, locale: "fr-FR" }),
    ).toContain("Bonjour Anna,");
    expect(
      renderEmailText(snapshot, { ...messageContext, locale: "ja-JP" }),
    ).toContain("Gentile Anna,");
  });

  it("shows the localized balance immediately after the deposit in WhatsApp", () => {
    const original = offerSnapshot();
    const snapshot = {
      ...original,
      options: [{ ...original.options[0]!, totalCents: 84_000, depositPercent: 30, depositCents: 25_200 }],
    };
    expect(renderWhatsAppText(snapshot, messageContext)).toContain("Caparra (30%): 252,00 €\nDa pagare il giorno del check-in: 588,00 €");
    expect(renderWhatsAppText(snapshot, { ...messageContext, locale: "en" })).toContain("Deposit (30%): €252.00\nPay at check in day: €588.00");
  });

  it("always formats monetary values as EUR", () => {
    expect(formatMoney(12_345, "it-IT")).toContain("123,45");
    expect(formatMoney(12_345, "it-IT")).toContain("€");
  });

  it("does not mutate a deeply frozen snapshot", () => {
    const freeze = <T>(value: T): T => {
      if (value !== null && typeof value === "object") {
        Object.freeze(value);
        for (const child of Object.values(value)) freeze(child);
      }
      return value;
    };
    const snapshot = freeze(offerSnapshot());
    const before = JSON.stringify(snapshot);
    renderEmailSubject(snapshot, messageContext);
    renderEmailText(snapshot, messageContext);
    renderEmailHtml(snapshot, messageContext);
    renderWhatsAppText(snapshot, messageContext);
    renderPublicOfferPage(snapshot, {
      state: "active",
      acceptActionPath: "/o/opaque-token/accept",
    });
    expect(JSON.stringify(snapshot)).toBe(before);
  });
});

describe("public offer page", () => {
  it.each(["active", "accepted"] as const)("preserves the selected preview option in %s language links", (state) => {
    for (const selectedOptionIndex of [0, 1]) {
      const html = renderPublicOfferPage(offerSnapshot(), {
        state, selectedOptionIndex, testMode: true, acceptActionPath: "/proposal/test/token/accept", locale: "it",
      });
      for (const language of ["en", "it"]) {
        expect(html).toContain(`href="?${state === "accepted" ? "accepted=1&amp;" : ""}option=${selectedOptionIndex}&amp;lang=${language}"`);
      }
      expect(html).toContain('name="referrer" content="no-referrer"');
      expect(html).toContain("form-action 'self'");
    }
  });

  it("leaves accepted real-offer selection in persisted state rather than language URLs", () => {
    const html = renderPublicOfferPage(offerSnapshot(), {
      state: "accepted", selectedOptionIndex: 1, acceptActionPath: "/proposal/token/accept",
    });
    expect(html).toContain("Junior Suite");
    expect(html).toContain('href="?lang=en"');
    expect(html).toContain('href="?lang=it"');
    expect(html).not.toContain("accepted=1");
    expect(html).not.toContain("option=1");
  });

  it.each([-1, 0.5, 2, NaN, Infinity, '1&next=https://evil.example' as unknown as number])(
    "does not put an invalid preview option into language links: %s", (selectedOptionIndex) => {
      const html = renderPublicOfferPage(offerSnapshot(), {
        state: "accepted", selectedOptionIndex, testMode: true, acceptActionPath: "/proposal/test/token/accept",
      });
      expect(html).toContain('href="?accepted=1&amp;lang=en"');
      expect(html).toContain('href="?accepted=1&amp;lang=it"');
      expect(html).not.toContain("evil.example");
    },
  );

  it("links expired reservations back to the hotel booking website", () => {
    const html = renderPublicOfferPage(offerSnapshot(), {
      state: "expired", acceptActionPath: "/o/token/accept", websiteUrl: "https://hotel.example/book?availability=1&new=1", locale: "en",
    });
    expect(html).toContain("This reservation offer has expired");
    expect(html).toContain('href="https://hotel.example/book?availability=1&amp;new=1"');
    expect(html).toContain("Make a new booking &amp; check availability");
    expect(html).not.toContain("<form");
    expect(html).not.toContain('class="option-select"');
  });

  it("places the selected stay summary and headings above the photo card on accepted offers with payment", () => {
    const snapshot = offerSnapshot();
    const selected = {
      ...snapshot.options[1]!,
      mealPlan: "HB" as const,
      checkIn: "2026-12-28",
      checkOut: "2026-12-31",
      occupancy: { adults: 2, childAges: [] },
    };
    const html = renderPublicOfferPage({ ...snapshot, options: [snapshot.options[0]!, selected] }, {
      state: "accepted", locale: "en", acceptActionPath: "/proposal/token/accept", selectedOptionIndex: 1,
      hotel: { name: "Current Hotel", logoUrl: "https://hotel.example/current-logo.png", website: "https://hotel.example" },
      payment: {
        amountCents: 8_400, currency: "EUR", actionPath: "/proposal/token/payment",
        paypalAvailable: true, paid: false, nexiRequested: false, outcome: null,
      },
    });
    const header = html.match(/<header class="guest-page-header">.*?<\/header>/s)?.[0];
    expect(header).toMatch(/<a class="guest-page-brand" href="https:\/\/hotel\.example\/"[^>]*><img class="guest-page-logo" src="https:\/\/hotel\.example\/current-logo\.png"/);
    expect(html).toMatch(/<h1 id="confirmation-title">Dear Anna,<\/h1>\s*<p class="proposal-intro">[^<]+<\/p>\s*<dl class="stay-summary">/);
    const summary = html.match(/<dl class="stay-summary">(.*?)<\/dl>/s)?.[1];
    expect(summary).toBe([
      "<div><dt>Arrival</dt><dd>28 December 2026</dd></div>",
      "<div><dt>Departure</dt><dd>31 December 2026</dd></div>",
      "<div><dt>Length of stay</dt><dd>3 nights</dd></div>",
      "<div><dt>Board</dt><dd>Half Board</dd></div>",
      "<div><dt>Adults</dt><dd>2</dd></div>",
      "<div><dt>Children</dt><dd>0</dd></div>",
    ].join(""));
    expect(html).toMatch(/<\/dl>\s*<h2 id="selected-stay-title">[^\n]+<\/h2>\s*<section class="option-card accepted-stay" id="option-1" aria-labelledby="selected-stay-title">\s*<span class="room-gallery">/);
    expect(html).toContain('class="photo-close" href="#option-1"');
    expect(html).toContain('class="payment-action" href="#payment-methods"');
  });

  it.each(["javascript:alert(1)", "data:text/html,booking", "https://user:pass@hotel.example"])("does not render unsafe booking links: %s", (websiteUrl) => {
    const html = renderPublicOfferPage(offerSnapshot(), { state: "expired", acceptActionPath: "/o/token/accept", websiteUrl });
    expect(html).not.toContain('class="booking-link"');
  });

  it("includes every offer price and staff note in WhatsApp", () => {
    const original = offerSnapshot();
    const snapshot = { ...original, options: Array.from({ length: 6 }, (_, index) => ({ ...original.options[0]!, planName: `Choice ${index + 1}`, totalCents: 20_000 + index * 1_000, note: `Note ${index + 1}` })) };
    const text = renderWhatsAppText(snapshot, { ...messageContext, locale: "en" });
    for (let index = 0; index < 6; index++) {
      expect(text).toContain(`Choice ${index + 1}`);
      expect(text).toContain(`Note ${index + 1}`);
      expect(text).toContain(formatMoney(20_000 + index * 1_000, "en"));
    }
  });

  it("renders a stable mobile-first active page", () => {
    const html = renderPublicOfferPage(offerSnapshot(), {
      state: "active",
      acceptActionPath: "/o/opaque-token/accept",
      locale: "it-IT",
      expiresAt: new Date("2027-01-08T23:30:00Z"),
    });
    expect(html.replace(/^[ \t]+$/gm, "")).toMatchSnapshot();
  });

  it("has exactly one POST form and does not put guest PII in its URL", () => {
    const html = renderPublicOfferPage(offerSnapshot(), {
      state: "active",
      acceptActionPath: "/o/opaque-token/accept",
    });
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).toContain('<form method="post" action="/o/opaque-token/accept"');
    expect(html).not.toContain("anna%40");
    expect(html).not.toContain("Anna/accept");
  });

  it.each<OfferPageState>(["expired", "revoked"])(
    "renders the %s state without an actionable form",
    (state) => {
      const html = renderPublicOfferPage(offerSnapshot(), {
        state,
        acceptActionPath: "/o/opaque-token/accept",
      });
      expect(html).toContain(`class="status ${state}"`);
      expect(html).not.toContain("<form");
      expect(html).not.toContain('class="offer-actions"');
    },
  );

  it("shows the Italian pending booking status, selected stay and hotel contacts after acceptance", () => {
    const snapshot = offerSnapshot();
    const selected = {
      ...snapshot.options[1]!,
      mealPlan: "HB" as const,
      checkIn: "2027-01-15",
      checkOut: "2027-01-17",
      occupancy: { adults: 3, childAges: [] },
    };
    const html = renderPublicOfferPage({ ...snapshot, options: [snapshot.options[0]!, selected] }, {
      state: "accepted",
      acceptActionPath: "/o/opaque-token/accept",
      selectedOptionIndex: 1,
      expiresAt: new Date("2027-01-08T23:30:00Z"),
      hotel: { name: "Hotel Sole & Spa", city: "Portofino", countryCode: "IT", phone: "+375 25 548-24-47",
        email: "hello+stay@hotel.example", website: "https://hotel.example" },
    });
    expect(html).toContain('class="accepted-proposal"');
    expect(html).toContain('<img class="guest-page-logo" src="https://cdn.example.com/logo.png"');
    expect(html).toContain('<h1 id="confirmation-title">Gentile Anna,</h1>');
    expect(html).toContain("Grazie per aver accettato la nostra proposta di soggiorno.");
    expect(html).not.toContain("Cordiali saluti,");
    expect(html).not.toContain('<strong><a class="hotel-website-link"');
    expect(html).toContain("Junior Suite");
    expect(html).toContain('id="option-1"');
    expect(html).toContain('class="room-hero" href="#photo-1-0"');
    expect(html).toContain('src="https://images.unsplash.com/photo-1566665797739-1674de7a421a');
    expect(html).not.toContain('class="proposal-expiry"');
    expect(html).toContain("Più spazio per il soggiorno.");
    expect(html).toContain("<dt>Arrivo</dt><dd>15 gennaio 2027</dd>");
    expect(html).toContain("<dt>Partenza</dt><dd>17 gennaio 2027</dd>");
    expect(html).toContain("<dt>Trattamento</dt><dd>Mezza pensione</dd>");
    expect(html).toContain("<dt>Adulti</dt><dd>3</dd>");
    expect(html).toContain("<dt>Bambini</dt><dd>0</dd>");
    expect(html).toContain(formatMoney(28_000, "it"));
    expect(html).toContain('class="booking-status booking-pending"');
    expect(html).toContain("Prenotazione in attesa di conferma");
    expect(html).toContain("Le invieremo un’e-mail quando la prenotazione sarà confermata.");
    expect(html).toContain('<footer class="hotel-contact-footer"');
    expect(html).toContain('Portofino, IT');
    expect(html).toContain('class="hotel-contact-action" href="tel:+375255482447"');
    expect(html).toContain('class="hotel-contact-action" href="https://wa.me/375255482447"');
    expect(html).toContain('Email: <a href="mailto:hello%2Bstay@hotel.example"');
    expect(html).toContain('href="https://hotel.example/"');
    expect(html).not.toContain("Camera Doppia");
    expect(html).not.toContain('class="option-card"');
  });

  it("sets crawler, referrer and content security policies", () => {
    const html = renderPublicOfferPage(offerSnapshot(), {
      state: "active",
      acceptActionPath: "/o/opaque-token/accept",
    });
    expect(html).toContain('name="robots" content="noindex,nofollow,noarchive,nosnippet"');
    expect(html).toContain('name="referrer" content="no-referrer"');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("form-action 'self'");
    expect(html).toContain("script-src 'self'");
    expect(html.match(/<script\b[^>]*>/g)).toEqual(['<script defer src="/proposal/guest-photo-gallery.js">']);
  });
});

describe("security boundaries", () => {
  it.each(["en", "it"])("allows the supported %s language on offer links", (language) => {
    const publicOfferUrl = `${messageContext.publicOfferUrl}?lang=${language}`;
    expect(renderEmailText(offerSnapshot(), { publicOfferUrl })).toContain(publicOfferUrl);
    expect(renderWhatsAppText(offerSnapshot(), { publicOfferUrl })).toContain(publicOfferUrl);
  });

  it.each(["lang=fr", "lang=en&email=anna%40example.com", "lang=en&lang=it", "lang=anna%40example.com"])("rejects unapproved language query parameters: %s", (query) => {
    expect(() => renderEmailText(offerSnapshot(), { publicOfferUrl: `${messageContext.publicOfferUrl}?${query}` })).toThrow();
  });

  function maliciousSnapshot(): OfferSnapshot {
    const safe = offerSnapshot();
    return {
      ...safe,
      hotelSnapshot: {
        ...safe.hotelSnapshot,
        name: 'Bad\r\nBcc: victim@example.com<script>alert("hotel")</script>',
        logoUrl: "javascript:alert(1)",
      },
      guestSnapshot: {
        ...safe.guestSnapshot,
        name: '<img src=x onerror="alert(guest)">',
      },
      options: [
        {
          ...safe.options[0]!,
          roomName: "<svg onload=alert(1)>",
          roomSnapshot: {
            ...safe.options[0]!.roomSnapshot,
            description: "</span><script>alert(1)</script>",
            photos: [{ url: "data:image/svg+xml,<svg onload=alert(1)>", alt: "x" }],
          },
        },
      ],
    };
  }

  it("escapes every dynamic HTML field and drops unsafe images", () => {
    const snapshot = maliciousSnapshot();
    const email = renderEmailHtml(snapshot, messageContext);
    const page = renderPublicOfferPage(snapshot, {
      state: "active",
      acceptActionPath: "/o/opaque-token/accept",
    });
    const acceptedPage = renderPublicOfferPage(snapshot, {
      state: "accepted",
      acceptActionPath: "/o/opaque-token/accept",
      hotel: { name: snapshot.hotelSnapshot.name, address: "<script>alert(1)</script>", website: "javascript:alert(1)",
        phone: '12345" onclick="alert(1)', email: "invalid@example.com?subject=unexpected" },
    });
    for (const html of [email, page, acceptedPage]) {
      expect(html).not.toContain("<script>alert");
      expect(html).not.toContain("<svg onload");
      expect(html).not.toContain("javascript:alert");
      expect(html).not.toContain("data:image/svg+xml");
      expect(html).toContain("&lt;");
    }
    expect(acceptedPage).not.toContain('href="tel:');
    expect(acceptedPage).not.toContain('href="https://wa.me/');
    expect(acceptedPage).not.toContain('href="mailto:');
  });

  it("removes CRLF and control characters from the email subject", () => {
    const subject = renderEmailSubject(maliciousSnapshot(), messageContext);
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject).toContain("Bcc: victim@example.com");
  });

  it.each([
    "javascript:alert(1)",
    "https://user:pass@offers.example.com/o/token",
    "https://offers.example.com/o/token?email=anna@example.com",
    "https://offers.example.com/o/token#anna",
  ])("rejects an unsafe or PII-prone public offer URL: %s", (publicOfferUrl) => {
    expect(() =>
      renderEmailText(offerSnapshot(), { publicOfferUrl }),
    ).toThrow();
  });

  it.each([
    "https://evil.example/accept",
    "//evil.example/accept",
    "/o/token/accept?email=anna@example.com",
    "/o/token/accept#anna",
  ])("rejects a non-local or PII-prone accept action: %s", (acceptActionPath) => {
    expect(() =>
      renderPublicOfferPage(offerSnapshot(), {
        state: "active",
        acceptActionPath,
      }),
    ).toThrow();
  });
});
