import type { OfferMessageHistoryEntry } from "@hotel/contracts";
import { describe, expect, it } from "vitest";
import { offerMessageHistoryEvents } from "../../mobile/src/requests/offer-message-history-events.js";

const email: OfferMessageHistoryEntry = {
  id: "email", groupId: "revision-1", sentAt: "2027-01-01T10:00:00.000Z",
  template: { channel: "email", kind: "stay_proposal", language: "en" },
  subject: "Your stay at the hotel", recipient: "guest@example.com",
};
const whatsapp: OfferMessageHistoryEntry = {
  id: "whatsapp", groupId: "revision-1", sentAt: "2027-01-01T10:04:00.000Z",
  template: { channel: "whatsapp", kind: "stay_proposal", language: "fr" },
  recipient: "+33612345678",
};

describe("mobile offer message history", () => {
  it("displays both channels in one event and preserves both template references", () => {
    expect(offerMessageHistoryEvents([email, whatsapp])).toEqual([{ latest: whatsapp, email, whatsapp }]);
  });

  it("keeps messages from a different revision or template in their own events", () => {
    const revised = { ...whatsapp, groupId: "revision-2" };
    const reminder = { ...whatsapp, id: "reminder", template: { ...whatsapp.template, kind: "offer_review_reminder" as const } };
    expect(offerMessageHistoryEvents([email, revised, reminder])).toEqual([
      { latest: revised, whatsapp: revised },
      { latest: reminder, whatsapp: reminder },
      { latest: email, email },
    ]);
  });

  it("keeps earlier attempts on the same channel visible in chronological order", () => {
    const resent = { ...email, id: "resent", sentAt: "2027-01-01T10:03:00.000Z" };
    expect(offerMessageHistoryEvents([email, whatsapp, resent])).toEqual([
      { latest: whatsapp, email: resent, whatsapp },
      { latest: email, email },
    ]);
  });
});
