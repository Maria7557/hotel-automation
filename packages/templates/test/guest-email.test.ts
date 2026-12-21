import { templateLanguages } from "@hotel/contracts";
import { describe, expect, it } from "vitest";
import { renderEmailHtml, renderEmailSubject, renderEmailText, renderGuestReminder, renderInquiryConfirmation, renderPaymentLinkEmailDraft, renderPaymentLinkMessage, renderProposalSubjectTemplate } from "../src/index.js";
import { offerSnapshot } from "./fixtures.js";

const snapshot = offerSnapshot();
const hotel = { ...snapshot.hotelSnapshot, email: "hotel@example.com", website: "https://hotel.example", phone: "+39 12345678" };
const { checkIn, checkOut, occupancy: snapshotOccupancy } = snapshot.guestSnapshot;
const occupancy = { ...snapshotOccupancy, childAges: [...snapshotOccupancy.childAges] };

describe("guest email language", () => {
  it("uses the shared layout without images or actions in the Italian acknowledgment", () => {
    const brandedHotel = { ...hotel, logoUrl: "https://hotel.example/logo.png" };
    const confirmation = renderInquiryConfirmation(brandedHotel, {
      guest: { name: "Anna", email: "anna@example.com", phone: null, language: "it-IT" },
      checkIn, checkOut, occupancy, mealPlan: "HB", note: "",
    });
    const proposal = renderEmailHtml({
      ...snapshot, hotelSnapshot: brandedHotel, guestSnapshot: { ...snapshot.guestSnapshot, mealPlan: "HB" },
    }, { publicOfferUrl: "https://offers.example/proposal/token", locale: "it-IT", hotel: brandedHotel });
    expect(confirmation.subject).toBe("Grazie per la tua richiesta! — Hotel Sole");
    expect(confirmation.html).toMatch(/>Trattamento<\/th><td[^>]*>Mezza pensione<\/td>/);
    expect(proposal).not.toContain("Mezza pensione");
    for (const fragment of [
      "font-family:Poppins,Inter,Arial,sans-serif", "max-width:600px;background:#ffffff;border-radius:20px",
      "font-size:24px;line-height:32px",
    ]) {
      expect(confirmation.html).toContain(fragment);
      expect(proposal).toContain(fragment);
    }
    expect(confirmation.html).not.toMatch(/<img\b|<a\b/);
    expect(confirmation.html).toMatch(/<\/h1>\s*<p[^>]*>[^]*?<\/p>\s*<div style="padding:16px/);
    expect(proposal).toContain(brandedHotel.logoUrl);
    expect(proposal).toMatch(/<\/h1>\s*<p[^>]*>[^]*?<\/p>\s*<p[^>]*><a [^>]*>Vedi la proposta<\/a><\/p>/);
  });

  it("shows only supplied inquiry details and lets guests reply through their mail client", () => {
    const guest = { name: "Anna", email: "anna@example.com", phone: "+375255482447", language: "en" };
    const { html, text, replyTo } = renderInquiryConfirmation(hotel, {
      guest, checkIn, checkOut, occupancy: { adults: 2, childAges: [] }, mealPlan: null, note: "   ",
    });
    expect(replyTo).toBe(hotel.email);
    expect(html).not.toContain("href=");
    for (const body of [html, text]) {
      expect(body).not.toMatch(/Surname|Treatment|Children|Message|Total Adults/);
      for (const contact of [guest.email, guest.phone, hotel.website]) {
        expect(body).toContain(contact);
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
      expect(rendered).toContain("Details at https://guide.example/hotel or www.guide.example.");
    }
  });

  it("omits Reply-To when it matches the recipient", () => {
    const confirmation = renderInquiryConfirmation(hotel, {
      guest: { name: "Anna", email: hotel.email.toUpperCase(), phone: null, language: "en" },
      checkIn, checkOut, occupancy, mealPlan: null, note: "",
    });
    expect(confirmation.replyTo).toBeUndefined();
    expect(confirmation.html).not.toContain("mailto:");
    expect(confirmation.text).not.toContain("Click here to answer");
    expect(confirmation.text.replaceAll("\u200B", "")).toContain(hotel.email);
  });

  it("links to the proposal from the plain-text draft", () => {
    const url = "https://offers.example/proposal/token";
    const text = renderEmailText(snapshot, { publicOfferUrl: url, hotel });
    expect(text).toContain(`personalizzata.\n\nVedi la proposta: ${url}\n\n`);
    expect(text.split(url)).toHaveLength(2);
    expect(text).not.toContain("Camera Doppia");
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
    "Gentile {{guest_name}},\nSoggiorno: {{stay}}\nArrivo: {{check_in}}\nPartenza: {{check_out}}\nScadenza: {{payment_link_expires_at}}\n{{payment_url}}",
  ])("sends a short payment message, including with older templates", (emailBodyTemplate) => {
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
      expect(message).not.toMatch(/72,00|gennaio 2027|dicembre 2026|13:30|Soggiorno:|Arrivo:|Partenza:|Scadenza:/);
      expect(message).toContain("Per qualsiasi domanda, siamo a sua disposizione.");
      expect(message).not.toMatch(/reservation_number|Prenotazione #|Link per il pagamento:/);
    }
  });

  it("leaves stay details on the proposal page in WhatsApp review reminders", () => {
    const url = "https://offers.example/proposal/private-token";
    const reminder = renderGuestReminder({ hotel, guestName: "Anna", checkIn, checkOut, locale: "it-IT", url, payment: false });
    expect(reminder.whatsapp).toBe(["Gentile Anna,\nPromemoria per la tua proposta", url, hotel.name].join("\n\n"));
    expect(reminder.text).toContain("Soggiorno:");
  });

  it("uses the same payment details in reminders and keeps hotel-written subjects", () => {
    const url = "https://offers.example/proposal/private-token";
    const input = { hotel, guestName: "Anna", checkIn, checkOut, locale: "en-GB", amountCents: 7200, url };
    const reminder = renderGuestReminder({ ...input, payment: true });
    expect(reminder.subject).toBe("A reminder about your stay deposit — Hotel Sole");
    expect(reminder.text).toContain(`${url}?payment=1#payment-methods`);
    expect(reminder.text).toContain("If you haven’t arranged your deposit yet");
    expect(reminder.text).toContain("Deposit: €72.00");
    const custom = renderPaymentLinkMessage({ ...input, templates: { emailSubjectTemplate: "Fwd: Your deposit #{{reservation_number}} — {{hotel_name}}" } });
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
    expect(confirmation.text).toContain(arrival);
    expect(renderEmailText(snapshot, context)).not.toContain(arrival);
  });

  it.each([
    "HB · Mezza pensione · Proposta di soggiorno — {{hotel_name}}",
    "{{meal_plan}} · Proposta di soggiorno — {{hotel_name}}",
    "Proposta di soggiorno · {{ meal_plan }} — {{hotel_name}}",
    "Proposta di soggiorno — {{hotel_name}} · {{meal_plan}}",
    "Re: FW: Proposta di soggiorno — {{hotel_name}}",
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
