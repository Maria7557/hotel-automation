import { expect, it } from "vitest";
import { renderBankTransferConfirmation } from "../src/index.js";

it("renders the Bonifico confirmation with the shared email order and both guest links", () => {
  const hotel = { name: "Hotel Payment", email: "team@hotel.example" };
  const offerUrl = "https://offers.example/proposal/private-offer";
  const paymentUrl = "https://offers.example/proposal/payment/private-payment";
  const { subject, html, text } = renderBankTransferConfirmation({
    hotel, guestName: "Anna & Luca", locale: "en-GB", reservationNumber: "123",
    amountCents: 2_500, currency: "EUR", offerUrl, paymentUrl,
  });
  const expected = [
    "Payment method chosen successfully!</h1>",
    "Dear <strong>Anna &amp; Luca</strong>,<br>Payment method chosen: <strong>Bonifico</strong>",
    "An email will be sent to you with the confirmation voucher.",
    "See my offer</a>",
    "See payment methods</a>",
    "Deposit: €25.00 · #123",
    "team@hotel.example",
  ];
  const positions = expected.map((value) => html.indexOf(value));
  expect(positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1]!))).toBe(true);
  expect(subject).toBe("Payment method chosen successfully! — Hotel Payment");
  expect(html).toContain(`href="${offerUrl}"`);
  expect(html).not.toContain(`href="${paymentUrl}"`);
  expect(text).toContain(`Dear Anna & Luca,\nPayment method chosen: Bonifico\n\nAn email will be sent to you with the confirmation voucher.\n\nSee my offer: ${offerUrl}\n\nSee payment methods: ${offerUrl}`);
});
