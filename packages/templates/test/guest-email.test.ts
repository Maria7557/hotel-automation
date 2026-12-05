import { templateLanguages } from "@hotel/contracts";
import { describe, expect, it } from "vitest";
import { renderEmailHtml, renderEmailSubject, renderEmailText, renderInquiryConfirmation } from "../src/index.js";
import { offerSnapshot } from "./fixtures.js";

const snapshot = offerSnapshot();
const hotel = { ...snapshot.hotelSnapshot, email: "hotel@example.com", website: "https://hotel.example", phone: "+39 12345678" };
const { checkIn, checkOut, occupancy: snapshotOccupancy } = snapshot.guestSnapshot;
const occupancy = { ...snapshotOccupancy, childAges: [...snapshotOccupancy.childAges] };

describe("guest email language", () => {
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
    const dateLocale = language === "en" ? "en-GB" : language === "it" ? "it-IT" : language;
    const arrival = new Intl.DateTimeFormat(dateLocale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(checkIn));
    expect(renderEmailText(snapshot, context)).toContain(arrival);
  });

  it("uses French for the confirmation subject, dates, meal plan, and footer", () => {
    const { html, subject } = renderInquiryConfirmation(hotel, {
      guest: { name: "Camille", email: "camille@example.com", phone: null, language: "FR_ca" },
      checkIn: "2027-06-10", checkOut: "2027-06-12", occupancy, mealPlan: "HB",
      details: { requestedMealPlan: "Half Board" }, note: "Quiet room, please.",
    });
    expect(subject).toBe("Merci pour votre demande ! · Hotel Sole");
    for (const fragment of ["Date d’arrivée", "10 juin 2027", "Demi-pension", "Téléphone: +39 12345678", "Site web:", "Quiet room, please."]) {
      expect(html).toContain(fragment);
    }
    expect(html).not.toContain("Half Board");
  });
});
