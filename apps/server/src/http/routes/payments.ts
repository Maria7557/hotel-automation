import { hotelGuestContact } from "../../lib/hotel-guest-contact.js";
import type { ChannelRepository } from "../../repositories/types.js";
import { bankTransferSettingsSchema, paypalSetupInputSchema, templateLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { renderPaymentPage } from "@hotel/templates";
import { z } from "zod";
import { AppError } from "../../lib/errors.js";
import { paypalStandardCheckoutUrl } from "../../providers/paypal-standard.js";
import type { PaymentMethodSettingsService } from "../../services/payment-method-settings.js";
import type { AuthService } from "../../services/auth.js";
import type { AutomationService } from "../../services/automation.js";
import { legacyPaymentPath, offerPagePath, type DepositPaymentsService, type PaymentLinkOrigin, type PayPalOutcome } from "../../services/deposit-payments.js";
import { requireAuthentication } from "../authenticate.js";
import { acceptOfferSchema, publicOfferParamsSchema } from "../public-schemas.js";

const tokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const offerMethodParams = publicOfferParamsSchema.extend({ method: z.enum(["bank", "nexi", "paypal"]) });
const legacyMethodParams = tokenParams.extend(offerMethodParams.pick({ method: true }).shape);
const webhookHeaderNames = ["auth-algo", "cert-url", "transmission-id", "transmission-sig", "transmission-time"] as const;

const guestPaymentScript = `
document.querySelector("#paypal-standard-checkout")?.requestSubmit();
for (const details of document.querySelectorAll(".bank-transfer-details")) {
  const toast = details.querySelector(".bank-transfer-toast");
  if (!toast) continue;
  let dismissToast;
  let lastCopy = 0;
  for (const button of details.querySelectorAll(".bank-transfer-copy")) {
    const value = button.querySelector("[data-bank-value]");
    if (!value) continue;
    button.addEventListener("click", async () => {
      const copy = ++lastCopy;
      clearTimeout(dismissToast);
      toast.textContent = "";
      let message;
      try {
        await navigator.clipboard.writeText(value.textContent);
        message = button.dataset.copySuccess;
      } catch {
        if (copy !== lastCopy) return;
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(value);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        message = toast.dataset.copyFailure;
      }
      if (copy !== lastCopy) return;
      toast.textContent = message;
      dismissToast = setTimeout(() => { toast.textContent = ""; }, 3000);
    });
  }
}
for (const consent of document.querySelectorAll('input[name="cancellationPolicyAccepted"]')) {
  const consentError = consent.closest(".payment-policy")?.querySelector(".payment-policy-error");
  if (!consentError) continue;
  const methods = consent.form?.querySelector(".payment-methods");
  const updateMethods = () => {
    if (methods) methods.disabled = !consent.checked;
  };
  updateMethods();
  consent.addEventListener("invalid", (event) => {
    event.preventDefault();
    consentError.hidden = false;
    consent.setAttribute("aria-invalid", "true");
    consent.setAttribute("aria-describedby", consentError.id);
    consent.focus();
  });
  consent.addEventListener("change", () => {
    updateMethods();
    if (!consent.checked) return;
    consentError.hidden = true;
    consent.removeAttribute("aria-invalid");
    consent.removeAttribute("aria-describedby");
  });
}
const payment = document.querySelector("[data-focus-payment]");
if (payment && !window.location.hash) {
  payment.focus({ preventScroll: true });
  payment.scrollIntoView();
}
for (const link of document.querySelectorAll(".guest-page-language a")) {
  link.addEventListener("click", () => {
    const hash = window.location.hash;
    if (!/^#payment-methods(?:-[0-9]+)?$/.test(hash)) return;
    const url = new URL(link.href);
    url.searchParams.set("payment", "1");
    url.hash = hash;
    link.href = url.href;
  });
}
`;

export async function registerPaymentRoutes(app: FastifyInstance, auth: AuthService, payments: DepositPaymentsService, mediaBaseUrl: string, methods: PaymentMethodSettingsService, automation: AutomationService, channels: ChannelRepository) {
  const authenticate = requireAuthentication(auth);
  app.get("/v1/hotel/payment-methods", { preHandler: authenticate }, async (request, reply) => {
    return reply.header("Cache-Control", "private, no-store").send({ data: await methods.get(request.currentUser!.id) });
  });
  app.put("/v1/hotel/payment-methods/bank-transfer", { preHandler: authenticate }, async (request) => {
    const input = z.object({ bankTransfer: bankTransferSettingsSchema.nullable() }).parse(request.body);
    return { data: await methods.saveBankTransfer(request.currentUser!.id, input.bankTransfer) };
  });
  app.put("/v1/hotel/payment-methods/paypal", { preHandler: authenticate }, async (request, reply) => {
    const input = paypalSetupInputSchema.safeParse(request.body);
    if (!input.success) throw new AppError(400, "INVALID_PAYPAL_SETTINGS", "Enter valid PayPal credentials and webhook details.");
    return reply.header("Cache-Control", "private, no-store").send({ data: await methods.connectPayPal(request.currentUser!.id, input.data) });
  });

  app.get("/proposal/guest-payment.js", async (_request, reply) => reply
    .header("Cache-Control", "no-cache")
    .type("application/javascript; charset=utf-8")
    .send(guestPaymentScript));

  app.post("/v1/inquiries/:inquiryId/payment-link", { preHandler: requireAuthentication(auth) }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const result = await payments.sendLink(request.currentUser!.id, inquiryId);
    return reply.code(202).send({ data: result });
  });

  app.get("/proposal/payment/:token", async (request, reply) => {
    const { token } = tokenParams.parse(request.params);
    const { hotel, inquiry, payment, paypalAvailable, expired, offerPath, cancellationPolicy } = await payments.legacyPage(token);
    const language = paymentLanguage(request);
    if (offerPath) return privatePage(reply).redirect(paymentLocation(offerPath, language, paymentOutcome(request), true), 303);
    const outcome = paymentOutcome(request);
    return privatePage(reply).code(expired ? 410 : 200).type("text/html; charset=utf-8").send(renderPaymentPage({
      hotel: await hotelGuestContact(hotel, channels), locale: inquiry.locale, requestedLanguage: language, mediaBaseUrl,
      stay: inquiry, amountCents: payment.amountCents,
      expiresAt: payment.expiresAt, timeZone: hotel.timezone,
      currency: payment.currency, actionPath: legacyPaymentPath(token), paypalAvailable, paid: Boolean(payment.paidAt),
      cancellationPolicy, reservationNumber: inquiry.reservationNumber,
      bankTransferAvailable: Boolean(hotel.bankTransfer),
      authorizedBankTransfer: payment.bankDetailsAuthorizedAt ? hotel.bankTransfer ?? null : null,
      nexiRequested: Boolean(payment.nexiRequestedAt), outcome, expired,
    }));
  });

  const returnLocation = async (token: string, origin: PaymentLinkOrigin, language?: TemplateLanguage, outcome?: PayPalOutcome, focus = outcome !== "pending") => {
    if (origin === "offer") return paymentLocation(offerPagePath(token), language, outcome, focus);
    const { offerPath } = await payments.legacyPage(token);
    return paymentLocation(offerPath ?? legacyPaymentPath(token), language, outcome, focus);
  };

  const selectMethod = (origin: PaymentLinkOrigin) => async (request: FastifyRequest, reply: FastifyReply) => {
    const { token, method } = (origin === "offer" ? offerMethodParams : legacyMethodParams).parse(request.params);
    const language = paymentLanguage(request);
    const body = request.body as { cancellationPolicyAccepted?: unknown; offerId?: unknown } | undefined;
    const cancellationPolicyAccepted = body?.cancellationPolicyAccepted === "1";
    try {
      if (origin === "offer" && body?.offerId !== undefined) {
        if (method === "bank" && !(await automation.proposalPage(token)).hotel?.bankTransfer) {
          return privatePage(reply).redirect(paymentLocation(offerPagePath(token), language, null, true), 303);
        }
        const { option, offerId } = acceptOfferSchema.required({ offerId: true }).parse(body);
        await automation.startAttachedPayment(token, option, offerId, {
          cancellationPolicyAccepted,
          ...(method === "paypal" ? { checkAvailability: (hotelId, deposit) => payments.paypalAvailable(hotelId, deposit) } : {}),
        });
      }
      if (method === "bank") {
        await payments.authorizeBankDetails(token, origin, cancellationPolicyAccepted);
        return privatePage(reply).redirect(await returnLocation(token, origin, language), 303);
      }
      if (method === "nexi") {
        await payments.requestNexi(token, origin, cancellationPolicyAccepted);
        return privatePage(reply).redirect(await returnLocation(token, origin, language, undefined, false), 303);
      }
      const result = await paypalGuestAction(request, () => payments.startPaypal(token, origin, cancellationPolicyAccepted, language));
      if ("checkout" in result) {
        const { hotel, inquiry, payment } = result.context;
        const proposalPath = origin === "offer" ? offerPagePath(token) : legacyPaymentPath(token);
        return privatePage(reply).type("text/html; charset=utf-8").send(renderPaymentPage({
          hotel: await hotelGuestContact(hotel, channels), stay: inquiry, locale: inquiry.locale, requestedLanguage: result.language, mediaBaseUrl,
          amountCents: payment.amountCents, currency: payment.currency, actionPath: proposalPath,
          paypalAvailable: true, paid: false, nexiRequested: false, outcome: null,
          paypalCheckout: { action: paypalStandardCheckoutUrl, fields: result.checkout, proposalPath },
        }));
      }
      const location = "approvalUrl" in result ? result.approvalUrl : await returnLocation(token, origin, language, result.outcome);
      return privatePage(reply).redirect(location, 303);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.code === "PAYMENT_LINK_EXPIRED") return privatePage(reply).redirect(await returnLocation(token, origin, language), 303);
      if (origin === "offer" && ["OFFER_UPDATED", "OFFER_EXPIRED", "OFFER_REVOKED", "PAYMENT_ALREADY_STARTED", "OFFER_STAY_UNAVAILABLE"].includes(error.code)) {
        return privatePage(reply).redirect(paymentLocation(offerPagePath(token), language), 303);
      }
      if (error.code === "PAYPAL_NOT_CONFIGURED") {
        return privatePage(reply).redirect(await returnLocation(token, origin, language, "unavailable"), 303);
      }
      throw error;
    }
  };

  const paypalReturn = (origin: PaymentLinkOrigin) => async (request: FastifyRequest, reply: FastifyReply) => {
    const { token } = (origin === "offer" ? publicOfferParamsSchema : tokenParams).parse(request.params);
    const query = request.query as { token?: unknown };
    const result = await paypalGuestAction(request, async () => ({ outcome: await payments.returnFromPaypal(token, query.token, origin) }));
    return privatePage(reply).redirect(await returnLocation(token, origin, paymentLanguage(request), result.outcome), 303);
  };

  const paypalCancel = (origin: PaymentLinkOrigin) => async (request: FastifyRequest, reply: FastifyReply) => {
    const { token } = (origin === "offer" ? publicOfferParamsSchema : tokenParams).parse(request.params);
    return privatePage(reply).redirect(await returnLocation(token, origin, paymentLanguage(request)), 303);
  };

  for (const [path, origin] of [["/proposal/:token/payment", "offer"], ["/proposal/payment/:token", "legacy"]] as const) {
    app.post(`${path}/:method`, selectMethod(origin));
    app.get(`${path}/paypal/return`, paypalReturn(origin));
    app.get(`${path}/paypal/cancel`, paypalCancel(origin));
  }

  app.post("/v1/public/paypal/:hotelId/webhook", { bodyLimit: 64 * 1024 }, async (request, reply) => {
    const { hotelId } = z.object({ hotelId: z.uuid() }).parse(request.params);
    const headers: Record<string, string> = {};
    for (const name of webhookHeaderNames) {
      const value = request.headers[`paypal-${name}`];
      if (typeof value !== "string" || !value) throw new AppError(400, "PAYPAL_WEBHOOK_HEADERS_MISSING", "Invalid PayPal notification.");
      headers[name.replaceAll("-", "_")] = value;
    }
    await payments.handlePaypalWebhook(hotelId, headers, request.body);
    return reply.code(204).send();
  });

  await app.register(async (ipn) => {
    const formType = "application/x-www-form-urlencoded";
    ipn.removeContentTypeParser(formType);
    ipn.addContentTypeParser(formType, { parseAs: "buffer" }, (_request, body, done) => done(null, body));
    ipn.post("/v1/public/paypal/:hotelId/ipn", { bodyLimit: 32 * 1024 }, async (request, reply) => {
      const { hotelId } = z.object({ hotelId: z.uuid() }).parse(request.params);
      if (!Buffer.isBuffer(request.body)) throw new AppError(415, "PAYPAL_IPN_INVALID", "Invalid PayPal notification.");
      await payments.handlePaypalIpn(hotelId, request.body);
      return reply.code(200).send("");
    });
  });
}

function paymentLanguage(request: FastifyRequest): TemplateLanguage | undefined {
  const { lang } = request.query as { lang?: unknown };
  return typeof lang === "string" ? templateLanguageFor(lang) : undefined;
}

function paymentOutcome(request: FastifyRequest) {
  const { paypal } = request.query as { paypal?: unknown };
  return paypal === "pending" || paypal === "unavailable" ? paypal : null;
}

function paymentLocation(path: string, language?: TemplateLanguage, outcome?: PayPalOutcome | null, open = false) {
  const query = new URLSearchParams();
  if (outcome) query.set("paypal", outcome);
  if (language) query.set("lang", language);
  if (open) query.set("payment", "1");
  return `${path}${query.size ? `?${query}` : ""}${open ? "#payment-methods" : ""}`;
}

function privatePage(reply: FastifyReply) {
  return reply.header("Cache-Control", "private, no-store")
    .header("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet")
    .header("Referrer-Policy", "no-referrer")
    .header("Content-Security-Policy", "default-src 'none'; img-src 'self' https:; script-src 'self'; style-src 'unsafe-inline'; form-action 'self' https://www.paypal.com https://www.sandbox.paypal.com; base-uri 'none'; frame-ancestors 'none'");
}

async function paypalGuestAction<T>(request: FastifyRequest, action: () => Promise<T>): Promise<T | { outcome: "unavailable" }> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) throw error;
    request.log.error({ err: error }, "PayPal guest checkout could not complete");
    return { outcome: "unavailable" };
  }
}
