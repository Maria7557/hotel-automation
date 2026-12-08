import { expect, it } from "vitest";
import { editGuestTerms, renderPublicOfferPage } from "../src/index.js";
import { offerSnapshot } from "./fixtures.js";

it.each([{ state: "active" }, { state: "accepted" }, { state: "active", testMode: true }] as const)(
  "renders formatted guest terms in the $state proposal (test mode $testMode)",
  (context) => {
    const snapshot = offerSnapshot();
    const termsText = "**Check-in** is *after 3 pm*.\r\n- Bring **photo ID**\r\n- Ask about parking\r\n\r\n2. ***Sign*** the form\r\n4. Bring it to <reception>";
    const bookingMethod = "Call the hotel.\nUse the **offer reference**.";
    const html = renderPublicOfferPage({ ...snapshot, hotelSnapshot: { ...snapshot.hotelSnapshot, termsText, bookingMethod } }, {
      ...context, locale: "en", acceptActionPath: "/proposal/token/accept",
    });
    expect(html).toMatch(/<details class="offer-section guest-rules guest-terms"[^>]*>\s*<summary[^>]*>.*?Guest terms<\/summary>\s*<div class="guest-rule-content"><ul class="guest-terms-list"><li><strong>Check-in<\/strong> is <em>after 3 pm<\/em>\.<\/li><\/ul>/s);
    const bookingCard = context.state === "active"
      ? /<article class="option-card".*?<\/article>/s
      : /<section class="option-card accepted-stay".*?(?=<\/section>\s*<\/section>)/s;
    expect(html.match(bookingCard)?.[0]).toContain('class="offer-section guest-rules guest-terms"');
    expect(html).toContain('<ul class="guest-terms-list"><li>Bring <strong>photo ID</strong></li><li>Ask about parking</li></ul>');
    expect(html).toContain('<ol class="guest-terms-list"><li value="2"><strong><em>Sign</em></strong> the form</li><li value="4">Bring it to &lt;reception&gt;</li></ol>');
    expect(html).toContain(`<dt>Booking method</dt><dd>${bookingMethod}</dd>`);
  },
);

it("lists separate paragraphs and escapes HTML even inside formatting", () => {
  const snapshot = offerSnapshot();
  const termsText = "Please respect quiet hours.\n\n**<Front desk> & security**\nAsterisks without a pair stay visible *";
  const html = renderPublicOfferPage({ ...snapshot, hotelSnapshot: { ...snapshot.hotelSnapshot, termsText } }, {
    state: "active", locale: "en", acceptActionPath: "/proposal/token/accept",
  });
  expect(html).toContain('<ul class="guest-terms-list"><li>Please respect quiet hours.</li><li><strong>&lt;Front desk&gt; &amp; security</strong>\nAsterisks without a pair stay visible *</li></ul>');
});

it("shows a single free-form guest term as one list item", () => {
  const snapshot = offerSnapshot();
  const termsText = "Check-in: after 3 pm. Late arrivals should contact reception.";
  const html = renderPublicOfferPage({ ...snapshot, hotelSnapshot: { ...snapshot.hotelSnapshot, termsText } }, {
    state: "active", locale: "en", acceptActionPath: "/proposal/token/accept",
  });
  expect(html).toContain(`<div class="guest-rule-content"><ul class="guest-terms-list"><li>${termsText}</li></ul></div>`);
});

it("applies and removes emphasis while keeping list prefixes and the selection", () => {
  const value = "- Bring ID\n- Pay in cash";
  const bold = editGuestTerms(value, { start: 0, end: value.length }, "bold");
  expect(bold.value).toBe("- **Bring ID**\n- **Pay in cash**");
  const italic = editGuestTerms(bold.value, bold.selection, "italic");
  expect(italic.value).toBe("- ***Bring ID***\n- ***Pay in cash***");
  expect(editGuestTerms(italic.value, italic.selection, "italic")).toEqual(bold);
  expect(editGuestTerms(bold.value, bold.selection, "bold").value).toBe(value);
  expect(editGuestTerms("", { start: 0, end: 0 }, "bold")).toEqual({ value: "****", selection: { start: 2, end: 2 } });
});

it("formats only the selected lines and preserves a blank line between lists", () => {
  const value = "Instructions\nBring ID\nPay in cash\n\nSign the form";
  const bullet = editGuestTerms(value, { start: 13, end: value.length }, "bullet");
  expect(bullet.value).toBe("Instructions\n- Bring ID\n- Pay in cash\n\n- Sign the form");
  const numbered = editGuestTerms(bullet.value, bullet.selection, "number");
  expect(numbered.value).toBe("Instructions\n1. Bring ID\n2. Pay in cash\n\n1. Sign the form");
  expect(editGuestTerms(numbered.value, numbered.selection, "number").value).toBe(value);
  expect(editGuestTerms("2. Bring ID\n", { start: 12, end: 12 }, "number")).toEqual({
    value: "2. Bring ID\n3. ", selection: { start: 15, end: 15 },
  });
});
