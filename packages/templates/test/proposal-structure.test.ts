import { describe, expect, it } from "vitest";
import {
  renderEmailHtml, renderHotelEmailFooter, renderInquiryConfirmation, renderPaymentLinkEmailDraft,
  renderPaymentLinkMessage, renderPaymentPage, renderPublicOfferPage, type OfferPageState,
} from "../src/index.js";
import { offerSnapshot } from "./fixtures.js";

const hotel = {
  name: "Current Hotel", address: "Via Roma 30", phone: "0039 (06) 1234567",
  email: "hello+stay@hotel.example", website: "https://hotel.example", logoUrl: "https://hotel.example/current-logo.png",
};
const context = { hotel, locale: "it", publicOfferUrl: "https://offers.example/proposal/token" };

describe("proposal structure and shared hotel footer", () => {
  it("groups the same details in the website proposal and both email variants", () => {
    const snapshot = offerSnapshot();
    const option = { ...snapshot.options[0]!, depositPercent: 20, depositCents: 4_400,
      cancellationPolicy: "Rimborso fino a 15 giorni prima dell’arrivo.\nNessun rimborso dopo tale termine." };
    const offered = { ...snapshot, options: [option] };
    const page = renderPublicOfferPage(offered, { ...context, state: "active", acceptActionPath: "/proposal/token/accept" });
    const email = renderEmailHtml(offered, context);
    const custom = renderEmailHtml(offered, context, { subject: "Offerta per Anna", body: "Gentile Anna,\n\nGrazie per averci contattato." });
    expect(page).toContain("<h1>La sua proposta di soggiorno</h1>");
    expect(page).toContain("<strong>Gentile Anna,</strong><br>abbiamo preparato la sua proposta di soggiorno personalizzata.");
    expect(page).not.toContain(">Attiva<");
    expect(custom).toContain("Grazie per averci contattato.");
    for (const html of [page, email, custom]) {
      const sections = [...html.matchAll(/<section class="offer-section ([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)];
      expect(sections.map((match) => match[1])).toEqual(["room-details", "pricing-section", "cancellation-section"]);
      expect(sections[0]![2]).toContain(option.roomSnapshot!.description);
      for (const label of ["Dettaglio del prezzo", "Totale soggiorno", "Caparra (20%)", "Da pagare il giorno del check-in"]) {
        expect(sections[1]![2]).toContain(label);
      }
      expect(sections[2]![2]).toContain("Nessun rimborso dopo tale termine.");
      expect(sections[2]![2]).not.toContain("<ul");
      expect(html).toContain("Camera e colazione");
    }
    expect(page).toContain(renderHotelEmailFooter(hotel, context.locale, { guestPage: true }).html);
    for (const html of [email, custom]) expect(html).toContain(renderHotelEmailFooter(hotel, context.locale).html);
  });

  it.each(["active", "accepted"] as const)("lists blank-line-separated cancellation policy entries on the %s proposal", (state) => {
    const snapshot = offerSnapshot();
    const entries = [
      "Cancellation within 15 days of the arrival date: the deposit will be fully refunded, withholding €50 as administrative costs",
      "Cancellation from 14 to 1 day before arrival: a non-nominal voucher will be issued valid until September 2024",
      "Early departure by the customer: no refund will be issued",
    ];
    const cancellationPolicy = `${entries[0]}\r\n\r\n${entries[1]}\n \n\n${entries[2]}\n<Hotel policy>`;
    const option = { ...snapshot.options[0]!, cancellationPolicy };
    const page = renderPublicOfferPage({ ...snapshot, options: [option] }, {
      ...context, locale: "en", state, acceptActionPath: "/proposal/token/accept",
    });
    const list = page.match(/<ul class="cancellation-list"[^>]*>(.*?)<\/ul>/s)?.[1];
    expect(list).toBeDefined();
    expect([...list!.matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map((match) => match[1])).toEqual([
      entries[0], entries[1], `${entries[2]}<br>&lt;Hotel policy&gt;`,
    ]);
  });

  it.each<OfferPageState>(["active", "accepted", "expired", "revoked"])("uses the current profile at the top and bottom of the %s proposal", (state) => {
    const html = renderPublicOfferPage(offerSnapshot(), { ...context, state, acceptActionPath: "/proposal/token/accept" });
    expect(html.match(/<header class="guest-page-header">/g)).toHaveLength(1);
    expect(html).toMatch(/<a class="guest-page-brand" href="https:\/\/hotel\.example\/"[^>]*><img class="guest-page-logo" src="https:\/\/hotel\.example\/current-logo\.png"[^>]*><span class="guest-page-name">Current Hotel<\/span><\/a>/);
    expect(html).toContain('<button type="button" popovertarget="guest-page-language-choices" aria-label="Cambia lingua" title="Cambia lingua"><svg');
    expect(html).toContain('<nav id="guest-page-language-choices" popover="auto" aria-label="Cambia lingua">');
    expect(html).toContain('href="?lang=en" lang="en"');
    expect(html).not.toContain('src="https://cdn.example.com/logo.png"');
    expect(html).toContain(renderHotelEmailFooter(hotel, context.locale, { guestPage: true }).html);
    expect(html.match(/<footer\b/g)).toHaveLength(1);
    expect(html).toContain('href="https://wa.me/39061234567"');
    expect(html).toContain('href="mailto:hello%2Bstay@hotel.example"');
  });

  it("keeps the hotel name visible when the current profile has no safe website or logo", () => {
    const updated = { ...hotel, website: "javascript:alert(1)", logoUrl: null };
    const html = renderPublicOfferPage(offerSnapshot(), { ...context, hotel: updated, state: "active", acceptActionPath: "/proposal/token/accept" });
    expect(html).toContain('<span class="guest-page-brand"><span class="guest-page-name">Current Hotel</span></span>');
    expect(html).not.toContain('<img class="guest-page-logo"');
    expect(html).not.toContain('href="javascript:');
  });

  it("localizes the new room and price labels in a regional guest language", () => {
    const html = renderEmailHtml(offerSnapshot(), { ...context, locale: "fr-CA" });
    for (const label of ["Proposition de séjour", "Détails de la chambre", "Capacité maximale", "Lit queen size", "Détail du prix", 'Téléphone: <a']) {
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
    const payment = { hotel, locale, reservationNumber: "42", amountCents: 4_400, currency: "EUR" };
    const message = renderPaymentLinkMessage({ ...payment, guestName: "Anna", url: "https://offers.example/proposal/payment/token" });
    const page = renderPaymentPage({ ...payment, actionPath: "/proposal/payment/token", paypalAvailable: false, paid: false, bankRequested: false, nexiRequested: false, outcome: null });
    const proposal = renderPublicOfferPage(offerSnapshot(), { ...context, state: "active", acceptActionPath: "/proposal/token/accept" });
    expect(page).toContain(proposal.match(/<header class="guest-page-header">[\s\S]*?<\/header>/)![0]);
    for (const html of [inquiry.html, message.html]) expect(html).toContain(footer.html);
    expect(page).toContain(renderHotelEmailFooter(hotel, locale, { guestPage: true }).html);
    for (const text of [message.text, renderPaymentLinkEmailDraft(hotel, locale).text]) expect(text.endsWith(footer.text)).toBe(true);
  });
});
