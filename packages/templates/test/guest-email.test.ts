import { templateLanguages } from "@hotel/contracts";
import { describe, expect, it } from "vitest";
import { renderEmailHtml, renderEmailSubject, renderEmailText, renderInquiryConfirmation, renderPaymentLinkEmailDraft, renderPaymentLinkMessage, renderProposalSubjectTemplate } from "../src/index.js";
import { offerSnapshot } from "./fixtures.js";

const snapshot = offerSnapshot();
const hotel = { ...snapshot.hotelSnapshot, email: "hotel@example.com", website: "https://hotel.example", phone: "+39 12345678" };
const { checkIn, checkOut, occupancy: snapshotOccupancy } = snapshot.guestSnapshot;
const occupancy = { ...snapshotOccupancy, childAges: [...snapshotOccupancy.childAges] };

describe("guest email language", () => {
  it("gives the Italian acknowledgment and half-board proposal the same email layout", () => {
    const brandedHotel = { ...hotel, logoUrl: "https://hotel.example/logo.png" };
    const confirmation = renderInquiryConfirmation(brandedHotel, {
      guest: { name: "Anna", email: "anna@example.com", phone: null, language: "it-IT" },
      checkIn, checkOut, occupancy, mealPlan: "HB", note: "",
    });
    const proposal = renderEmailHtml({
      ...snapshot, hotelSnapshot: brandedHotel, guestSnapshot: { ...snapshot.guestSnapshot, mealPlan: "HB" },
    }, { publicOfferUrl: "https://offers.example/proposal/token", locale: "it-IT", hotel: brandedHotel });
    expect(confirmation.subject).toBe("Grazie per la tua richiesta! · Hotel Sole");
    expect(proposal).toContain('data-board="HB"');
    expect(proposal).toContain(">Mezza pensione</strong>");
    expect(confirmation.html).toContain("<strong>Trattamento</strong><br>Mezza pensione");
    expect(proposal).not.toContain("HB · Mezza pensione");
    for (const fragment of [
      "font-family:Poppins,Inter,Arial,sans-serif", "max-width:600px;background:#ffffff;border-radius:20px",
      'width="64" style="display:block;max-width:64px', "font-size:24px;line-height:32px",
      "padding:20px;background:#edf3fc;border-radius:16px", "border-radius:12px;background:#1769ff",
    ]) {
      expect(confirmation.html).toContain(fragment);
      expect(proposal).toContain(fragment);
    }
    expect(confirmation.html).toMatch(/<\/h1>\s*<p[^>]*>[^]*?<\/p>\s*<p[^>]*><a href="mailto:hotel@example\.com"[^]*?<\/p>\s*<div style="padding:20px/);
    expect(proposal).toMatch(/<\/h1>\s*<p[^>]*>[^]*?<\/p>\s*<p[^>]*><a [^>]*>Vedi la proposta<\/a><\/p>[^]*?Camera Doppia/);
  });

  it("places the built-in proposal link before the stay details in the plain-text draft", () => {
    const url = "https://offers.example/proposal/token";
    const text = renderEmailText(snapshot, { publicOfferUrl: url, hotel });
    expect(text).toContain(`personalizzata.\n\nVedi la proposta: ${url}\n\n`);
    expect(text.indexOf(url)).toBeLessThan(text.indexOf("Camera Doppia"));
  });

  it.each([
    "Bonjour Anna,\n\nLa chambre est prête.\n\nVoir votre proposition : https://offers.example/proposal/token",
    "Bonjour Anna,\n\nLa chambre est prête.",
  ])("places a saved proposal's detail copy below a single localized button", (body) => {
    const url = "https://offers.example/proposal/token";
    const context = { publicOfferUrl: url, hotel, locale: "fr-FR" };
    const html = renderEmailHtml(snapshot, context, { subject: "Votre proposition", body });
    const text = renderEmailText(snapshot, context, { body });
    expect(html).toMatch(/>Votre proposition<\/h1>\s*<p[^>]*>Bonjour Anna,<\/p>\s*<p[^>]*><a [^>]*>Voir votre proposition<\/a><\/p>[^]*?La chambre est prête\./);
    expect(text).toContain(`Bonjour Anna,\n\nVoir votre proposition: ${url}\n\n`);
    expect(text.indexOf(url)).toBeLessThan(text.indexOf("La chambre est prête."));
    expect(html.split(url)).toHaveLength(2);
    expect(text.split(url)).toHaveLength(2);
  });

  it.each([
    undefined,
    "Gentile {{guest_name}},\n\nPrenotazione #{{reservation_number}}\n{{payment_url}}",
    "{{deposit}} per la prenotazione #{{reservation_number}}.\n{{payment_url}}",
  ])("puts the payment button before deposit and reservation details", (emailBodyTemplate) => {
    const url = "https://offers.example/payment/token";
    const { html, text } = renderPaymentLinkMessage({
      hotel, guestName: "Anna", reservationNumber: "R123", amountCents: 5000, currency: "EUR", url,
      templates: { emailBodyTemplate },
    });
    expect(html).toMatch(/>Link per il pagamento<\/h1>\s*<p[^>]*>Gentile Anna,<\/p>\s*<p[^>]*><a [^>]*>Link per il pagamento<\/a><\/p>[^]*?#R123/);
    expect(text).toContain(`Gentile Anna,\n\nLink per il pagamento: ${url}\n\n`);
    expect(text.indexOf(url)).toBeLessThan(text.indexOf("50,00"));
    expect(html.split(url)).toHaveLength(2);
    expect(text.split(url)).toHaveLength(2);
  });

  it.each(templateLanguages)("localizes the confirmation and offer for %s", (language) => {
    const locale = `${language}-IT`;
    const confirmation = renderInquiryConfirmation(hotel, {
      guest: { name: "Anna", email: "anna@example.com", phone: null, language: locale },
      checkIn, checkOut, occupancy, mealPlan: "BB", note: "Quiet room, please.",
    });
    expect(confirmation.html).toContain(`<html lang="${language}">`);
    expect(confirmation.html).toContain("Quiet room, please.");
    expect(confirmation.html).not.toContain("{website}");
    const context = { publicOfferUrl: "https://offers.example/proposal/token", locale, hotel };
    expect(renderEmailHtml(snapshot, context)).toContain(`<html lang="${language}">`);
    expect(renderEmailSubject(snapshot, context)).toContain(hotel.name);
    expect(renderPaymentLinkEmailDraft(hotel, locale).subject).toMatch(/\S+ — Hotel Sole$/);
    const dateLocale = language === "en" ? "en-GB" : language === "it" ? "it-IT" : language;
    const arrival = new Intl.DateTimeFormat(dateLocale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(checkIn));
    expect(renderEmailText(snapshot, context)).toContain(arrival);
  });

  it.each([
    "HB · Mezza pensione · Proposta di soggiorno — {{hotel_name}}",
    "{{meal_plan}} · Proposta di soggiorno — {{hotel_name}}",
    "Proposta di soggiorno · {{ meal_plan }} — {{hotel_name}}",
    "Proposta di soggiorno — {{hotel_name}} · {{meal_plan}}",
    "{{meal_plan}}",
  ])("removes board information from saved proposal subjects such as %s", (template) => {
    expect(renderProposalSubjectTemplate(template, { hotel_name: "Hotel FB", meal_plan: "HB" }, "it"))
      .toBe("Proposta di soggiorno — Hotel FB");
  });

  it("uses French for the confirmation subject, dates, meal plan, and footer", () => {
    const { html, subject } = renderInquiryConfirmation(hotel, {
      guest: { name: "Camille", email: "camille@example.com", phone: null, language: "FR_ca" },
      checkIn: "2027-06-10", checkOut: "2027-06-12", occupancy, mealPlan: "HB",
      details: { requestedMealPlan: "Half Board" }, note: "Quiet room, please.",
    });
    expect(subject).toBe("Merci pour votre demande ! · Hotel Sole");
    for (const fragment of ["Date d’arrivée", "10 juin 2027", "Demi-pension", 'Téléphone: <a href="tel:+3912345678"', "Site web:", "Quiet room, please."]) {
      expect(html).toContain(fragment);
    }
    expect(html).not.toContain("Half Board");
  });
});
