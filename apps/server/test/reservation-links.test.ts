import { describe, expect, it } from "vitest";
import { detailFromHash, detailHref, messageTemplateFromId, messageTemplateId, shouldOpenInApp } from "../../mobile/src/navigation/detail-href.js";

describe("internal detail links", () => {
  it("uses stable, escaped detail URLs rather than today's request-list filters", () => {
    expect(detailHref("reservation", "historical-id")).toBe("#/reservations/historical-id");
    expect(detailHref("client", "client/id ?")).toBe("#/clients/client%2Fid%20%3F");
  });
  it("round-trips room links and ignores malformed room URLs", () => {
    expect(detailHref("room", "room/id")).toBe("#/rooms/room%2Fid");
    expect(detailFromHash("#/rooms/room%2Fid")).toEqual({ kind: "room", id: "room/id" });
    expect(detailFromHash("#/rooms/%")).toBeNull();
  });
  it("round-trips the template channel, kind and language in history links", () => {
    const template = { channel: "whatsapp", kind: "payment_reminder", language: "fr" } as const;
    const id = messageTemplateId(template);
    const detail = detailFromHash(detailHref("messageTemplate", id));
    expect(detail).toEqual({ kind: "messageTemplate", id });
    expect(messageTemplateFromId(detail!.id)).toEqual(template);
    expect(detailFromHash(detailHref("messageTemplate", "whatsapp:inquiry_confirmation:fr"))).toBeNull();
    expect(detailFromHash(detailHref("messageTemplate", "email:payment_link:unsupported"))).toBeNull();
  });
  it("preserves browser open-in-new-tab gestures", () => {
    expect(shouldOpenInApp({ button: 0 })).toBe(true);
    expect(shouldOpenInApp({})).toBe(true);
    for (const event of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }]) {
      expect(shouldOpenInApp(event)).toBe(false);
    }
  });
});
