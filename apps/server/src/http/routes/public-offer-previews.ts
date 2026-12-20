import { hotelGuestContact } from "../../lib/hotel-guest-contact.js";
import type { ChannelRepository } from "../../repositories/types.js";
import { DEFAULT_GUEST_LANGUAGE, templateLanguageFor } from "@hotel/contracts";
import { PUBLIC_OFFER_PREVIEW_PATH, demoPublicOfferPreviewHotel, guestProposalMapOrigin, publicOfferPreviewPages, publicOfferPreviewPaymentStates, renderPublicOfferPreview } from "@hotel/templates";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { errors } from "../../lib/errors.js";
import { sealPrivateValue, unsealPrivateValue } from "../../lib/public-token.js";
import type { AuthService } from "../../services/auth.js";
import type { PaymentMethodSettingsService } from "../../services/payment-method-settings.js";
import type { HotelService } from "../../services/hotels.js";
import { requireAuthentication } from "../authenticate.js";

const ticketLifetimeMs = 30 * 60_000;
const ticketSchema = z.object({ userId: z.uuid(), hotelId: z.uuid(), expiresAt: z.number().int() });
const previewParams = z.object({
  ticket: z.string().max(256),
  page: z.enum(publicOfferPreviewPages),
  paymentState: z.union([z.enum(publicOfferPreviewPaymentStates), z.enum([
    "paypal-disabled", "bank-requested", "nexi-requested", "bank-and-nexi-requested", "paypal-pending", "paypal-unavailable",
  ]).transform(() => "awaiting-payment" as const)]),
  bookingStatus: z.enum(["pending", "confirmed"]),
});

function readPreviewTicket(ticket: string, secret: string, now: Date) {
  let claims: z.infer<typeof ticketSchema>;
  try {
    claims = ticketSchema.parse(JSON.parse(unsealPrivateValue(ticket, secret)));
  } catch {
    throw errors.offerNotFound();
  }
  if (claims.expiresAt <= now.getTime()) throw errors.offerNotFound();
  return claims;
}

export async function registerPublicOfferPreviewRoutes(
  app: FastifyInstance,
  auth: AuthService,
  hotels: HotelService,
  authSecret: string,
  publicBaseUrl: string,
  channels: ChannelRepository,
  methods: PaymentMethodSettingsService,
) {
  const secret = `public-offer-preview:${authSecret}`;
  app.get("/v1/hotel/public-offer-preview-link", { preHandler: requireAuthentication(auth) }, async (request, reply) => {
    const userId = request.currentUser!.id;
    const hotel = await hotels.get(userId);
    const ticket = sealPrivateValue(JSON.stringify({ userId, hotelId: hotel.id, expiresAt: Date.now() + ticketLifetimeMs }), secret);
    reply.header("Cache-Control", "private, no-store");
    return { data: { url: new URL(`${PUBLIC_OFFER_PREVIEW_PATH}/${ticket}`, publicBaseUrl).href } };
  });

  app.get(`${PUBLIC_OFFER_PREVIEW_PATH}/:ticket/:page/:paymentState/:bookingStatus`, async (request, reply) => {
    const { ticket, page, paymentState, bookingStatus } = previewParams.parse(request.params);
    const now = new Date();
    let hotel = demoPublicOfferPreviewHotel;
    if (ticket !== "demo") {
      const claims = readPreviewTicket(ticket, secret, now);
      const current = await hotels.get(claims.userId);
      if (current.id !== claims.hotelId) throw errors.offerNotFound();
      const contact = await hotelGuestContact(current, channels);
      hotel = contact;
      if ((page === "offer-with-payment" || page === "approved-offer-with-payment") && paymentState === "awaiting-payment") {
        const { provider, paymentEmail } = await methods.paypalCheckout(current.id);
        hotel = { ...contact, paypalAvailable: Boolean(provider || paymentEmail) };
      }
    }
    const { lang } = request.query as { lang?: unknown };
    const language = (typeof lang === "string" ? templateLanguageFor(lang) : undefined) ?? DEFAULT_GUEST_LANGUAGE;
    const html = renderPublicOfferPreview({ page, paymentState, language, bookingFinalised: bookingStatus === "confirmed" }, hotel, publicBaseUrl, now);
    return reply
      .header("Cache-Control", "private, no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet")
      .header("Content-Security-Policy", `default-src 'none'; script-src 'self'; img-src 'self' https:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src ${guestProposalMapOrigin}`)
      .type("text/html; charset=utf-8")
      .send(html);
  });
}
