import { templateLanguages } from "@hotel/contracts";
import { describe, expect, it } from "vitest";
import { renderEmailHtml, renderEmailSubject, renderEmailText, renderGuestReminder, renderInquiryConfirmation, renderPaymentLinkEmailDraft, renderPaymentLinkMessage, renderProposalSubjectTemplate } from "../src/index.js";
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
    expect(confirmation.subject).toBe("Grazie per la tua richiesta! — Hotel Sole");
    expect(proposal).toContain('data-board="HB"');
    expect(proposal).toContain(">Mezza pensione</strong>");
    expect(confirmation.html).toMatch(/>Trattamento<\/th><td[^>]*>Mezza pensione<\/td>/);
    expect(proposal).not.toContain("HB · Mezza pensione");
    for (const fragment of [
      "font-family:Poppins,Inter,Arial,sans-serif", "max-width:600px;background:#ffffff;border-radius:20px",
      'width="64" style="display:block;max-width:64px', "font-size:24px;line-height:32px",
      "border-radius:8px;background:#183c73",
    ]) {
      expect(confirmation.html).toContain(fragment);
      expect(proposal).toContain(fragment);
    }
    expect(confirmation.html).toMatch(/<\/h1>\s*<p[^>]*>[^]*?<\/p>\s*<p[^>]*><a href="mailto:hotel@example\.com"[^]*?<\/p>\s*<div style="padding:16px/);
    expect(proposal).toMatch(/<\/h1>\s*<p[^>]*>[^]*?<\/p>\s*<p[^>]*><a [^>]*>Vedi la proposta<\/a><\/p>[^]*?Camera Doppia/);
  });

  it("shows only supplied inquiry details and keeps reply as the only link", () => {
    const guest = { name: "Anna", email: "anna@example.com", phone: "+375255482447", language: "en" };
    const { html, text } = renderInquiryConfirmation(hotel, {
      guest, checkIn, checkOut, occupancy: { adults: 2, childAges: [] }, mealPlan: null, note: "   ",
    });
    expect(html.match(/href="[^"]*"/g)).toEqual(['href="mailto:hotel@example.com"']);
    for (const body of [html, text]) {
      expect(body).not.toMatch(/Surname|Treatment|Children|Message|Total Adults/);
      for (const contact of [guest.email, guest.phone, hotel.website]) {
        expect(body).not.toContain(contact);
        expect(body.replaceAll("\u200B", "")).toContain(contact);
      }
    }
    expect(renderInquiryConfirmation(hotel, null, "en").html).not.toContain("Below is a summary");
  });

  it("renders URLs in saved copy as text and leaves only the proposal button clickable", () => {
    const url = "https://offers.example/proposal/token";
    const body = "Hello Anna!\nDetails at https://guide.example/hotel or www.guide.example.";
    const context = { publicOfferUrl: url, hotel, locale: "en" };
    const html = renderEmailHtml(snapshot, context, { subject: "Your proposal", body });
    const text = renderEmailText(snapshot, context, { body });
    expect(html.match(/href="[^"]*"/g)).toEqual([`href="${url}"`]);
    for (const rendered of [html, text]) {
      expect(rendered).not.toContain("https://guide.example");
      expect(rendered).not.toContain("www.guide.example");
      expect(rendered.replaceAll("\u200B", "")).toContain("Details at https://guide.example/hotel or www.guide.example.");
    }
  });

  it("omits a reply action that would send the confirmation recipient to their own address", () => {
    const confirmation = renderInquiryConfirmation(hotel, {
      guest: { name: "Anna", email: hotel.email.toUpperCase(), phone: null, language: "en" },
      checkIn, checkOut, occupancy, mealPlan: null, note: "",
    });
    expect(confirmation.replyTo).toBeUndefined();
    expect(confirmation.html).not.toContain("mailto:");
    expect(confirmation.text).not.toContain("Click here to answer");
    expect(confirmation.text.replaceAll("\u200B", "")).toContain(hotel.email);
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
    "Gentile {{guest_name}},\n\nPrenotazione #{{reservation_number}}\nLink per il pagamento: {{payment_url}}",
    "{{deposit}} per la prenotazione #{{reservation_number}}.\n{{payment_url}}",
  ])("puts the payment button before the stay and deposit, including in older templates", (emailBodyTemplate) => {
    const url = "https://offers.example/payment/token";
    const { subject, html, text, whatsapp } = renderPaymentLinkMessage({
      hotel, guestName: "Anna", checkIn, checkOut, amountCents: 7200, currency: "EUR", url,
      expiresAt: new Date("2026-12-10T12:30:00Z"), timeZone: "Europe/Rome",
      templates: { emailBodyTemplate, whatsappBodyTemplate: emailBodyTemplate },
    });
    expect(subject).toBe("Caparra per il suo soggiorno — Hotel Sole");
    expect(html).toMatch(/>Caparra per il suo soggiorno<\/h1>\s*<p[^>]*>Gentile Anna,<br>Grazie[^<]*<\/p>\s*<p[^>]*><a [^>]*>Vedi le opzioni di pagamento<\/a>/);
    expect(text).toContain(`Vedi le opzioni di pagamento: ${url}`);
    for (const message of [html, text, whatsapp]) {
      expect(message.split(url)).toHaveLength(2);
      expect(message.indexOf(url)).toBeLessThan(message.indexOf("72,00"));
      expect(message).toContain("10 gennaio 2027 – 12 gennaio 2027");
      expect(message).toContain("Link di pagamento valido fino al: 10 dicembre 2026");
      expect(message).toContain("13:30");
      expect(message).toContain("Per qualsiasi domanda, siamo a sua disposizione.");
      expect(message).not.toMatch(/reservation_number|Prenotazione #|Link per il pagamento:/);
    }
  });

  it("uses the same payment details in reminders and keeps hotel-written subjects", () => {
    const url = "https://offers.example/proposal/private-token";
    const input = { hotel, guestName: "Anna", checkIn, checkOut, locale: "en-GB", amountCents: 7200, url };
    const reminder = renderGuestReminder({ ...input, payment: true });
    expect(reminder.subject).toBe("A reminder about your stay deposit — Hotel Sole");
    expect(reminder.text).toContain(`${url}?payment=1#payment-methods`);
    expect(reminder.text).toContain("If you haven’t arranged your deposit yet");
    expect(reminder.text).toContain("Deposit: €72.00");
    const custom = renderPaymentLinkMessage({ ...input, templates: { emailSubjectTemplate: "Your deposit #{{reservation_number}} — {{hotel_name}}" } });
    expect(custom.subject).toBe("Your deposit — Hotel Sole");
    expect(custom.html).toContain(">Your deposit — Hotel Sole</h1>");
    expect(custom.whatsappTitle).toBe("Deposit for your stay — Hotel Sole");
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
    const payment = renderPaymentLinkMessage({ hotel, locale, url: context.publicOfferUrl, checkIn, checkOut, amountCents: 7200 });
    expect(payment.html).toContain(`<html lang="${language}">`);
    expect(payment.whatsapp).toContain(context.publicOfferUrl);
    expect(payment.text).not.toContain("{{");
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
    expect(subject).toBe("Merci pour votre demande ! — Hotel Sole");
    for (const fragment of ["Date d’arrivée", "10 juin 2027", "Demi-pension", 'Téléphone / WhatsApp: +39', "Site web:", "Quiet room, please."]) {
      expect(html.replaceAll("\u200B", "")).toContain(fragment);
    }
    expect(html).not.toContain("Half Board");
  });
});
