import { describe, expect, it } from "vitest";

import { NotificationService, type PlatformNotificationMailer, type PushMessage, type PushNotificationProvider } from "../src/services/notifications.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

class PushSpy implements PushNotificationProvider {
  messages: PushMessage[] = [];
  async send(messages: PushMessage[]) {
    this.messages.push(...messages);
    return messages.map(({ to }) => ({ token: to, ok: true, deviceNotRegistered: false }));
  }
}

class MailSpy implements PlatformNotificationMailer {
  readonly configured = true;
  messages: Array<Parameters<PlatformNotificationMailer["send"]>[0]> = [];
  async send(message: Parameters<PlatformNotificationMailer["send"]>[0]) { this.messages.push(message); }
}

describe("notification service", () => {
  it("keeps payment and error push mandatory while making all requests optional", async () => {
    const repositories = createMemoryRepositories();
    const user = await repositories.auth.createUser({ email: "owner@example.com", displayName: "Owner", passwordHash: "hash" });
    const hotel = await repositories.hotels.createForUser(user.id, {
      name: "Casa Blu", city: "Firenze", countryCode: "IT", locale: "en-GB", description: null,
      currency: "EUR", timezone: "Europe/Rome", email: "hello@hotel.example", phone: "+39 055 1234567", website: null, logoUrl: null,
      photoUrls: [], termsText: null,
    });
    await repositories.notifications.registerPushDeviceForUser(user.id, {
      expoPushToken: "ExponentPushToken[owner-phone]", platform: "ios", deviceName: "iPhone",
    });
    await repositories.channels.configureMailForUser({
      userId: user.id, kind: "smtp", encryptedCredentials: "stored-credentials", metadata: { senderEmail: "booking@hotel.example" },
    });
    const push = new PushSpy();
    const mail = new MailSpy();
    const service = new NotificationService(repositories.notifications, push, mail, repositories.hotels, repositories.channels);

    await service.notify({ type: "inquiry", mealPlan: "BB", hotelId: hotel.id, inquiryId: "inquiry-1", guestName: "Anna", checkIn: "2027-01-01", checkOut: "2027-01-02", attentionReason: null });
    expect(push.messages).toHaveLength(0);

    await service.notify({ type: "payment", mealPlan: "BB", hotelId: hotel.id, inquiryId: "inquiry-1", guestName: "Anna" });
    await service.notify({ type: "error", hotelId: hotel.id, inquiryId: "inquiry-1", guestName: "Anna", message: "Delivery failed." });
    expect(push.messages.map(({ title }) => title)).toEqual(["BB · Guest accepted", "Action required"]);

    await repositories.notifications.upsertPreferencesForUser(user.id, {
      pushAllRequests: true, emailIncomingRequests: true, emailAddress: "desk@example.com",
    });
    await service.notify({ type: "inquiry", mealPlan: "BB", hotelId: hotel.id, inquiryId: "inquiry-2", guestName: "Marco", checkIn: "2027-02-01", checkOut: "2027-02-03", attentionReason: null });
    expect(push.messages.at(-1)?.title).toBe("BB · New request");
    expect(mail.messages).toMatchObject([{ to: "desk@example.com", subject: "BB · New request: Marco" }]);
    expect(mail.messages[0]?.html?.replaceAll("\u200B", "")).toContain("booking@hotel.example");
    expect(mail.messages[0]?.html?.replaceAll("\u200B", "")).not.toContain("hello@hotel.example");
    expect(mail.messages[0]?.html).not.toContain('href=');
    expect(mail.messages[0]?.text?.replaceAll("\u200B", "")).toContain("Phone / WhatsApp: +39 055 1234567");
  });
});
