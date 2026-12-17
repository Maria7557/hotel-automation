import { expect, it } from "vitest";
import { renderBankTransferConfirmation } from "../src/index.js";

it("acknowledges the bank transfer request and explains what the guest should expect", () => {
  const hotel = { name: "Hotel Payment", email: "team@hotel.example" };
  const offerUrl = "https://offers.example/proposal/private-offer";
  const paymentUrl = "https://offers.example/proposal/payment/private-payment";
  const { subject, html, text } = renderBankTransferConfirmation({
    hotel, guestName: "Anna & Luca", locale: "en-GB", checkIn: "2027-01-10", checkOut: "2027-01-12",
    amountCents: 2_500, currency: "EUR", offerUrl, paymentUrl,
  });
  const expected = [
    "Bank transfer requested</h1>",
    "Hello Anna &amp; Luca,<br>Thank you for choosing to pay your deposit by bank transfer. We’ll send you the transfer details.",
    "View your proposal</a>",
    "Stay: 10 January 2027 – 12 January 2027",
    "Deposit: €25.00",
    "team@hotel.example",
  ];
  const positions = expected.map((value) => html.replaceAll("\u200B", "").indexOf(value));
  expect(positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1]!))).toBe(true);
  expect(subject).toBe("Bank transfer requested — Hotel Payment");
  const checkoutUrl = `${offerUrl}?payment=1#payment-methods`;
  expect(html.match(/href="[^"]*"/g)).toEqual([`href="${checkoutUrl}"`]);
  expect(text).toContain(`View your proposal: ${checkoutUrl}\n\nStay:`);
  expect(text).not.toMatch(/voucher|#\d+/i);
});
