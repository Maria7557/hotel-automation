import { createHash } from "node:crypto";
import { supportedLanguage } from "@hotel/i18n";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  DEMO_OFFER_PATH, demoOfferSnapshot, guestOfferCountdownPath, guestPhotoGalleryPath,
  installGuestOfferCountdown, installGuestPhotoGalleries, renderDemoOfferPage, renderPublicOfferPage, type OfferSnapshot,
} from "@hotel/templates";
import { cancelBookingSchema, finaliseBookingSchema, internationalGuestPhoneSchema, paymentAvailabilitySettingsSchema } from "@hotel/contracts";
import { z } from "zod";
import { bulkRequestDeletionSchema, requestDeletionFiltersSchema, dashboardQuerySchema, expirationSettingsSchema, inquiryFormInputSchema, manualInquiryInputSchema, offerSettingsUpdateSchema, reactivateReservationOfferSchema, reservationOfferInputSchema, sendReservationOffersSchema, templateLanguageFor, templateLanguages } from "@hotel/contracts";
import { automaticOfferRulesSchema, roomCapacityRuleUpdateSchema } from "@hotel/contracts";

import { acceptedCancellationPolicy, acceptedDeposit } from "../../lib/accepted-stay.js";
import { AppError, errors } from "../../lib/errors.js";
import type { AuthService } from "../../services/auth.js";
import { offerPaymentPath, type DepositPaymentsService } from "../../services/deposit-payments.js";
import type { AutomationService } from "../../services/automation.js";
import { requireAuthentication } from "../authenticate.js";
import { websiteFormConfirmation, websiteFormReturnUrl, readWebsiteForm } from "../website-form.js";
import {
  publicHotelParamsSchema,
  publicInquirySchema,
  publicOfferParamsSchema,
  acceptOfferSchema,
} from "../public-schemas.js";

function previewOptionSchema(optionCount: number) {
  return z.coerce.number().int().min(0).max(optionCount - 1);
}

export async function registerAutomationRoutes(
  app: FastifyInstance,
  authService: AuthService,
  automationService: AutomationService,
  payments: DepositPaymentsService,
  mediaBaseUrl: string,
): Promise<void> {
  await app.register(async (intake) => {
    const path = "/v1/public/hotels/:publicKey/inquiries";
    const cors = { config: { cors: { origin: true } } };
    intake.addContentTypeParser("multipart/form-data", { parseAs: "buffer", bodyLimit: 32 * 1024 }, (_request, body, done) => done(null, body));
    intake.options(path, cors, async (_request, reply) => reply.code(204).send());
    intake.post(
      path,
      cors,
      async (request, reply) => {
        const { publicKey } = publicHotelParamsSchema.parse(request.params);
        const idempotencyHeader = request.headers["idempotency-key"];
        const idempotencyKey = Array.isArray(idempotencyHeader) ? idempotencyHeader[0] : idempotencyHeader;
        if (Buffer.isBuffer(request.body)) {
          const { inquiry, returnAddress, siteId } = await readWebsiteForm(request.body, request.headers["content-type"] ?? "");
          const origin = request.headers.origin;
          const fetchMode = request.headers["sec-fetch-mode"];
          const acceptsHtml = request.headers.accept?.split(",", 1)[0]?.trim() === "text/html";
          const navigation = fetchMode === "navigate" || (!fetchMode && acceptsHtml);
          const returnUrl = navigation ? websiteFormReturnUrl(returnAddress, origin) : null;
          if (idempotencyKey !== undefined && (!idempotencyKey.trim() || idempotencyKey.length > 154)) throw errors.idempotencyKeyRequired();
          const key = idempotencyKey === undefined
            ? `post-body:${createHash("sha256").update(JSON.stringify(inquiry)).digest("hex")}`
            : `post:${idempotencyKey}`;
          const result = await automationService.intake(publicKey, origin, key, inquiry);
          reply.header("Cache-Control", "no-store");
          if (returnUrl) {
            const confirmation = websiteFormConfirmation(returnUrl, result.reservationNumber, siteId, inquiry.guest.language);
            return reply.header("Content-Security-Policy", confirmation.policy)
              .header("Referrer-Policy", "origin")
              .header("X-Content-Type-Options", "nosniff")
              .type("text/html; charset=utf-8")
              .send(confirmation.html);
          }
          return reply.code(result.replayed ? 200 : 202).send({ data: result });
        }

        if (!idempotencyKey) throw errors.idempotencyKeyRequired();
        const parsed = publicInquirySchema.parse(request.body);
        if (parsed.website) {
          return reply.code(202).send({
            data: { automated: false, attentionReason: null, deliveriesScheduled: 0, replayed: false },
          });
        }
        const { website: _website, ...inquiry } = parsed;
        const result = await automationService.intake(publicKey, request.headers.origin, idempotencyKey, inquiry);
        return reply.code(result.replayed ? 200 : 202).send({ data: result });
      },
    );
  });

  app.get(
    "/v1/public/offers/:token",
    { config: { cors: { origin: true } } },
    async (request, reply) => {
      const { token } = publicOfferParamsSchema.parse(request.params);
      reply.header("Cache-Control", "private, no-store");
      return { data: { offer: await automationService.getProposal(token) } };
    },
  );

  app.post(
    "/v1/public/offers/:token/accept",
    { config: { cors: { origin: true } } },
    async (request) => {
      const { token } = publicOfferParamsSchema.parse(request.params);
      const { option, offerId } = acceptOfferSchema.parse(request.body ?? {});
      return { data: { offer: await automationService.acceptProposal(token, option, offerId) } };
    },
  );

  app.get(DEMO_OFFER_PATH, async (request, reply) => {
    const query = z.object({ accepted: z.literal("1").optional(), lang: z.enum(["en", "it"]).default("it"), option: previewOptionSchema(demoOfferSnapshot.options.length).prefault(0) }).parse(request.query);
    return reply
      .header("Cache-Control", "private, no-store")
      .header("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet")
      .type("text/html; charset=utf-8")
      .send(renderDemoOfferPage(query.accepted === "1", query.option, query.lang, app.signalPageContext));
  });

  app.post(`${DEMO_OFFER_PATH}/accept`, async (request, reply) => {
    const { option } = z.object({ option: previewOptionSchema(demoOfferSnapshot.options.length).prefault(0) }).parse(request.body ?? {});
    return reply.redirect(`${DEMO_OFFER_PATH}?accepted=1&option=${option}${supportedLanguage((request.body as { lang?: string } | undefined)?.lang) ? `&lang=${supportedLanguage((request.body as { lang?: string }).lang)}` : ""}`, 303);
  });

  app.get("/proposal/test/:token", async (request, reply) => {
    const { token } = publicOfferParamsSchema.parse(request.params);
    const { snapshot, hotel, expiresAt } = await automationService.testProposalPage(token);
    const { option } = z.object({ option: previewOptionSchema(snapshot.options.length).optional() }).parse(request.query);
    const accepted = (request.query as { accepted?: unknown }).accepted === "1";
    const html = renderPublicOfferPage(snapshot as unknown as OfferSnapshot, {
      ...(app.signalPageContext ? { monitoring: app.signalPageContext } : {}),
      state: accepted ? "accepted" : "active",
      acceptActionPath: `/proposal/test/${token}/accept`,
      expiresAt,
      mediaBaseUrl,
      testMode: true,
      hotel,
      ...(option === undefined ? {} : { selectedOptionIndex: option }),
      ...(supportedLanguage((request.query as { lang?: string }).lang) ? { locale: supportedLanguage((request.query as { lang?: string }).lang)! } : {}),
    });
    return reply
      .header("Cache-Control", "private, no-store")
      .header("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet")
      .type("text/html; charset=utf-8")
      .send(html);
  });

  app.post("/proposal/test/:token/accept", async (request, reply) => {
    const { token } = publicOfferParamsSchema.parse(request.params);
    const { snapshot } = await automationService.testProposalPage(token);
    const { option } = z.object({ option: previewOptionSchema(snapshot.options.length).prefault(0) }).parse(request.body ?? {});
    return reply.redirect(`/proposal/test/${token}?accepted=1&option=${option}${supportedLanguage((request.body as { lang?: string } | undefined)?.lang) ? `&lang=${supportedLanguage((request.body as { lang?: string }).lang)}` : ""}`, 303);
  });

  const renderProposal = (previewMode: boolean) => async (request: FastifyRequest, reply: FastifyReply) => {
    const { token } = publicOfferParamsSchema.parse(request.params);
    const { offer, state, websiteUrl, hotel, guestLanguage, reservationNumber, bookingFinalised, payment, selectableOptions, alternativeStayMessages } = await automationService.proposalPage(token);
    const snapshot = offer.snapshot as unknown as OfferSnapshot;
    const { lang, paypal, payment: focusPayment } = request.query as { lang?: unknown; paypal?: unknown; payment?: unknown };
    const requestedLanguage = typeof lang === "string" ? templateLanguageFor(lang) : undefined;
    const outcome: "pending" | "unavailable" | null = paypal === "pending" || paypal === "unavailable" ? paypal : null;
    const actionPath = offerPaymentPath(token);
    const directPayments = state === "active" && !bookingFinalised && !payment && hotel
      ? await Promise.all(snapshot.options.map(async (option, index) => {
        if (selectableOptions?.[index] === false) return null;
        const deposit = acceptedDeposit(offer.snapshot, index, true);
        return deposit ? {
          ...deposit, actionPath, paypalAvailable: await payments.paypalAvailable(offer.hotelId, deposit),
          readOnly: previewMode, bankTransferAvailable: Boolean(hotel.bankTransfer), paid: false, nexiRequested: false, outcome,
          depositPercent: option.depositPercent, cancellationPolicy: acceptedCancellationPolicy(offer.snapshot, index),
          proposal: { id: offer.id, option: index },
        } : null;
      })) : [];
    const html = renderPublicOfferPage(snapshot, {
      ...(app.signalPageContext ? { monitoring: app.signalPageContext } : {}),
      state,
      expiresAt: offer.expiresAt,
      mediaBaseUrl,
      websiteUrl,
      hotel,
      bookingFinalised,
      previewMode,
      ...(alternativeStayMessages ? { alternativeStayMessages } : {}),
      locale: requestedLanguage ?? snapshot.guestSnapshot.language ?? guestLanguage,
      ...(directPayments.some(Boolean) ? { directPayments } : {}),
      ...(selectableOptions ? { selectableOptions } : {}),
      ...((state === "accepted" || state === "active") && payment ? { payment: {
        ...await payments.offerOptions(payment, offer.hotelId),
        reservationNumber, bankTransferAvailable: Boolean(hotel?.bankTransfer),
        authorizedBankTransfer: !previewMode && payment.bankDetailsAuthorizedAt ? hotel?.bankTransfer ?? null : null,
        readOnly: previewMode,
        actionPath, amountCents: payment.amountCents, currency: payment.currency,
        cancellationPolicy: acceptedCancellationPolicy(offer.snapshot, offer.selectedOptionIndex),
        expiresAt: payment.expiresAt, ...(hotel?.timezone ? { timeZone: hotel.timezone } : {}),
        paid: Boolean(payment.paidAt), nexiRequested: Boolean(payment.nexiRequestedAt),
        focus: focusPayment === "1" || outcome === "unavailable",
        outcome,
      } } : {}),
      acceptActionPath: `/proposal/${token}/accept`,
      offerId: offer.id,
      ...(offer.selectedOptionIndex === null ? {} : { selectedOptionIndex: offer.selectedOptionIndex }),
    });
    return reply
      .header("Cache-Control", "private, no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet")
      .type("text/html; charset=utf-8")
      .send(html);
  };
  app.get(guestPhotoGalleryPath, async (_request, reply) => reply
    .header("Cache-Control", "no-cache")
    .type("application/javascript; charset=utf-8")
    .send(`(${installGuestPhotoGalleries.toString()})(document);`));
  app.get(guestOfferCountdownPath, async (_request, reply) => reply
    .header("Cache-Control", "no-cache")
    .type("application/javascript; charset=utf-8")
    .send(`(${installGuestOfferCountdown.toString()})(document);`));
  app.get("/proposal/:token", renderProposal(false));
  app.get("/proposal/:token/preview", renderProposal(true));

  app.post("/proposal/:token/accept", async (request, reply) => {
    const { token } = publicOfferParamsSchema.parse(request.params);
    const { option, offerId } = acceptOfferSchema.parse(request.body ?? {});
    const { lang: requestedLanguage, payment } = (request.body ?? {}) as { lang?: unknown; payment?: unknown };
    const language = typeof requestedLanguage === "string" ? templateLanguageFor(requestedLanguage) : undefined;
    const query = new URLSearchParams();
    if (language) query.set("lang", language);
    let fragment = "";
    try {
      await automationService.acceptProposal(token, option, offerId ?? null);
      if (payment === "1") {
        query.set("payment", "1");
        fragment = "#payment-methods";
      }
    } catch (error) {
      // Reopen the link so the guest sees the latest terms or the expired offer.
      if (!(error instanceof AppError) || (error.statusCode !== 410 && !["OFFER_UPDATED", "PAYMENT_ALREADY_STARTED", "OFFER_STAY_UNAVAILABLE"].includes(error.code))) throw error;
    }
    return reply.redirect(`/proposal/${token}${query.size ? `?${query}` : ""}${fragment}`, 303);
  });

  const authenticate = requireAuthentication(authService);
  app.get("/v1/payment-availability-settings", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.paymentAvailability(request.currentUser!.id) };
  });
  app.put("/v1/payment-availability-settings", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const rule = paymentAvailabilitySettingsSchema.parse(request.body);
    return { data: await automationService.savePaymentAvailability(request.currentUser!.id, rule) };
  });
  app.get("/v1/expiration-settings", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return { data: { settings: await automationService.expirationSettings(request.currentUser!.id) } };
  });
  app.put("/v1/expiration-settings", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return { data: { settings: await automationService.saveExpirationSettings(request.currentUser!.id, expirationSettingsSchema.parse(request.body)) } };
  });
  app.get("/v1/offer-settings", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return { data: { settings: await automationService.offerSettings(request.currentUser!.id) } };
  });
  app.put("/v1/offer-settings", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return { data: { settings: await automationService.saveOfferSettings(request.currentUser!.id, offerSettingsUpdateSchema.parse(request.body)) } };
  });
  app.put("/v1/offer-settings/rules", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return { data: { rules: await automationService.saveAutomaticOfferRules(request.currentUser!.id, automaticOfferRulesSchema.parse(request.body)) } };
  });
  app.patch("/v1/offer-settings/rules", { preHandler: authenticate }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const roomCapacity = roomCapacityRuleUpdateSchema.parse(request.body);
    return { data: { rules: await automationService.saveAutomaticOfferRules(request.currentUser!.id, { roomCapacity }) } };
  });
  app.get("/v1/inquiries/:inquiryId/offer-editor", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.offerEditor(request.currentUser!.id, inquiryId) };
  });
  app.post("/v1/inquiries/:inquiryId/offers/preview", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    reply.header("Cache-Control", "private, no-store");
    return { data: { offer: await automationService.previewReservationOffer(request.currentUser!.id, inquiryId, reservationOfferInputSchema.parse(request.body)) } };
  });
  app.post("/v1/inquiries/form", { preHandler: authenticate }, async (request, reply) => {
    const key = z.string().trim().min(1).max(155).safeParse(request.headers["idempotency-key"]);
    if (!key.success) throw errors.idempotencyKeyRequired();
    const input = inquiryFormInputSchema.parse(request.body);
    const result = await automationService.createFormInquiry(request.currentUser!.id, key.data, input);
    reply.header("Cache-Control", "private, no-store");
    return reply.code(result.replayed ? 200 : 202).send({ data: result });
  });
  app.post("/v1/inquiries/:inquiryId/offers", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const key = z.string().trim().min(1).max(153).safeParse(request.headers["idempotency-key"]);
    if (!key.success) throw errors.idempotencyKeyRequired();
    const input = sendReservationOffersSchema.parse(request.body);
    const result = await automationService.sendReservationOffers(request.currentUser!.id, inquiryId, key.data, input);
    reply.header("Cache-Control", "private, no-store");
    return reply.code(result.replayed ? 200 : 201).send({ data: result });
  });
  app.post("/v1/inquiries/:inquiryId/offers/deactivate", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const { offerId } = z.object({ offerId: z.uuid() }).parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.deactivateReservationOffer(request.currentUser!.id, inquiryId, offerId) };
  });
  app.post("/v1/inquiries/:inquiryId/offers/reactivate", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const input = reactivateReservationOfferSchema.parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.reactivateReservationOffer(request.currentUser!.id, inquiryId, input) };
  });
  app.delete("/v1/inquiries/:inquiryId/offers/:offerId", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId, offerId } = z.object({ inquiryId: z.uuid(), offerId: z.uuid() }).parse(request.params);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.deleteReservationOffer(request.currentUser!.id, inquiryId, offerId) };
  });
  app.post("/v1/inquiries", { preHandler: authenticate }, async (request, reply) => {
    const key = z.string().trim().min(1).max(153).safeParse(request.headers["idempotency-key"]);
    if (!key.success) throw errors.idempotencyKeyRequired();
    const input = manualInquiryInputSchema.parse(request.body);
    const result = await automationService.createManualInquiry(request.currentUser!.id, key.data, input);
    reply.header("Cache-Control", "private, no-store");
    return reply.code(result.replayed ? 200 : 201).send({ data: result });
  });
  app.post("/v1/inquiries/bulk-delete/preview", { preHandler: authenticate }, async (request, reply) => {
    const filters = requestDeletionFiltersSchema.parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.previewRequestDeletion(request.currentUser!.id, filters) };
  });
  app.post("/v1/inquiries/bulk-delete", { preHandler: authenticate }, async (request, reply) => {
    const input = bulkRequestDeletionSchema.parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.deleteRequests(request.currentUser!.id, input) };
  });
  app.get("/v1/inquiries/:inquiryId", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    reply.header("Cache-Control", "private, no-store");
    return { data: { inquiry: await automationService.request(request.currentUser!.id, inquiryId) } };
  });
  app.delete("/v1/inquiries/:inquiryId", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    await automationService.deleteRequest(request.currentUser!.id, inquiryId);
    return reply.code(204).send();
  });
  app.put("/v1/inquiries/:inquiryId/phone", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const { phone } = z.object({ phone: internationalGuestPhoneSchema }).strict().parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: { inquiry: await automationService.confirmRequestPhone(request.currentUser!.id, inquiryId, phone) } };
  });
  app.get("/v1/inquiries/:inquiryId/share-message", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const { channel, language } = z.object({ channel: z.enum(["email", "whatsapp"]), language: z.enum(["en", "it"]).optional() }).parse(request.query);
    reply.header("Cache-Control", "private, no-store");
    return { data: { message: await automationService.offerShareMessage(request.currentUser!.id, inquiryId, channel, language) } };
  });
  app.post("/v1/inquiries/:inquiryId/manual-sent", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const key = z.string().trim().min(1).max(153).safeParse(request.headers["idempotency-key"]);
    if (!key.success) throw errors.idempotencyKeyRequired();
    const { offerId, channel, language } = z.object({ offerId: z.uuid(), channel: z.enum(["email", "whatsapp"]), language: z.enum(templateLanguages) }).parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.markManualOfferSent(request.currentUser!.id, inquiryId, key.data, offerId, channel, language) };
  });
  app.post("/v1/inquiries/summaries", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryIds } = z.object({ inquiryIds: z.array(z.uuid()).min(1).max(100) }).parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: { inquiries: await automationService.requests(request.currentUser!.id, [...new Set(inquiryIds)]) } };
  });
  app.post("/v1/inquiries/:inquiryId/payment-link-sent", { preHandler: authenticate }, async (request) => {
    if (!request.currentUser) throw errors.unauthorized();
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    return { data: await automationService.markPaymentLinkSent(request.currentUser.id, inquiryId) };
  });

  app.post("/v1/inquiries/:inquiryId/finalise-booking", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const { note, selection } = finaliseBookingSchema.parse(request.body === undefined ? {} : request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.finaliseBooking(request.currentUser!.id, inquiryId, note, selection) };
  });
  app.post("/v1/inquiries/:inquiryId/cancel-booking", { preHandler: authenticate }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const { note } = cancelBookingSchema.parse(request.body);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.cancelBooking(request.currentUser!.id, inquiryId, note) };
  });

  app.get("/v1/dashboard", { preHandler: authenticate }, async (request, reply) => {
    if (!request.currentUser) throw errors.unauthorized();
    const query = dashboardQuerySchema.parse(request.query);
    reply.header("Cache-Control", "private, no-store");
    return { data: await automationService.dashboard(request.currentUser.id, query) };
  });
}
