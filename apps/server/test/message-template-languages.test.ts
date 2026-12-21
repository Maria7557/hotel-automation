import { describe, expect, it } from "vitest";
import { templateLanguages, type MessageTemplateSettings } from "@hotel/contracts";
import { demoOfferSnapshot } from "@hotel/templates";
import { hotelEmailTemplatesQuerySchema } from "../src/http/channel-schemas.js";
import { renderOfferDelivery } from "../src/services/offer-delivery-renderer.js";
import { renderDemoMessagePreview } from "../../mobile/src/api/demo-message-preview";

const legacy = {
  emailSubjectTemplate: "Offerta per {{guest_name}}",
  emailBodyTemplate: "Corpo italiano per {{guest_name}} {{offer_url}}",
  whatsappBodyTemplate: "Messaggio italiano per {{guest_name}} {{offer_url}}",
};
const french = {
  emailSubjectTemplate: "Offre pour {{guest_name}}",
  emailBodyTemplate: "Bonjour {{guest_name}}, votre offre est prête. {{offer_url}}",
  whatsappBodyTemplate: "Bonjour {{guest_name}}, voici votre offre. {{offer_url}}",
};

function render(language: string, channel: "email" | "whatsapp", settings: MessageTemplateSettings) {
  return renderOfferDelivery({
    snapshot: { ...demoOfferSnapshot, guestSnapshot: { ...demoOfferSnapshot.guestSnapshot, language } },
    hotel: demoOfferSnapshot.hotelSnapshot,
    proposalUrl: "https://offers.example/proposal/token",
    channel,
    settings: { ...settings, hotelId: "hotel", createdAt: new Date(), updatedAt: new Date() },
  });
}

describe("European message templates", () => {
  it.each(templateLanguages)("accepts %s for message template previews", (language) => {
    expect(hotelEmailTemplatesQuerySchema.parse({ language }).language).toBe(language);
  });

  it.each(["fr", "fr-FR", "FR_ca"])("selects French copy for %s without changing Legacy copy", (language) => {
    const settings = { ...legacy, templateLanguage: "it" as const, translations: { fr: french } };
    for (const channel of ["email", "whatsapp"] as const) {
      const result = render(language, channel, settings);
      expect(result.text).toContain("Bonjour Mario Rossi");
      expect(result.text).not.toContain("italiano");
      expect(result.text).toContain("https://offers.example/proposal/token");
      if (result.channel === "email") {
        expect(result.subject).toContain("Offre pour Mario Rossi");
        expect(result.html).toContain('<html lang="fr">');
      }
    }
    expect(settings.emailBodyTemplate).toBe(legacy.emailBodyTemplate);
    expect(settings.templateLanguage).toBe("it");
  });

  it.each([
    ["de-DE", "Guten Tag Mario Rossi", "de", "Guten Tag Mario Rossi,"],
    ["en-GB", "Hello Mario Rossi", "en", "Hello Mario Rossi,"],
    ["ja-JP", "Corpo italiano per Mario Rossi", "it", "Gentile Mario Rossi,"],
  ])("selects the correct default message languages for %s", (language, greeting, expectedLanguage, whatsappGreeting) => {
    const settings = { ...legacy, translations: { fr: french } };
    const email = render(language, "email", settings);
    expect(email.text).toContain(greeting);
    expect(email.channel === "email" && email.html).toContain(`<html lang="${expectedLanguage}">`);
    expect(render(language, "whatsapp", settings).text.split("\n")[0]).toBe(whatsappGreeting);
  });

  it("uses French Legacy copy for French guests and built-in German for German guests", () => {
    const settings = { ...legacy, templateLanguage: "fr" as const, translations: {
      fr: french, en: { ...legacy, emailBodyTemplate: "English copy" },
    } };
    expect(render("fr-CA", "email", settings).text).toContain("Bonjour Mario Rossi");
    const result = render("de-DE", "email", settings);
    expect(result.text).toContain("Guten Tag Mario Rossi");
    expect(result.text).not.toContain("Bonjour Mario Rossi");
    expect(result.channel === "email" && result.html).toContain('<html lang="de">');
  });

  it.each(["email", "whatsapp"] as const)("uses the same translation and fallback in %s demo previews", (channel) => {
    const settings = { ...legacy, translations: { fr: french } };
    const preview = renderDemoMessagePreview(channel, settings, "https://offers.example", "fr");
    expect(preview.text).toContain("Bonjour Mario Rossi");
    expect(preview.offer.url).toBe("https://offers.example/proposal/preview?lang=en");
    const fallback = renderDemoMessagePreview(channel, settings, "https://offers.example", "de");
    expect(fallback.text).toContain("Guten Tag Mario Rossi");
  });

  it("rejects unsupported preview languages", () => {
    expect(hotelEmailTemplatesQuerySchema.safeParse({ language: "xx" }).success).toBe(false);
  });
});
