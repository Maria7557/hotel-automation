import { templateLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { renderPaymentPage } from "@hotel/templates";
import { z } from "zod";
import { AppError } from "../../lib/errors.js";
import type { AuthService } from "../../services/auth.js";
import { paymentPagePath, type DepositPaymentsService, type PayPalOutcome } from "../../services/deposit-payments.js";
import { requireAuthentication } from "../authenticate.js";

const tokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const methodParams = tokenParams.extend({ method: z.enum(["bank", "nexi", "paypal"]) });
const webhookHeaderNames = ["auth-algo", "cert-url", "transmission-id", "transmission-sig", "transmission-time"] as const;

export async function registerPaymentRoutes(app: FastifyInstance, auth: AuthService, payments: DepositPaymentsService, mediaBaseUrl: string) {
  app.post("/v1/inquiries/:inquiryId/payment-link", { preHandler: requireAuthentication(auth) }, async (request, reply) => {
    const { inquiryId } = z.object({ inquiryId: z.uuid() }).parse(request.params);
    const result = await payments.sendLink(request.currentUser!.id, inquiryId);
    return reply.code(202).send({ data: result });
  });

  app.get("/proposal/payment/:token", async (request, reply) => {
    const { token } = tokenParams.parse(request.params);
    const { hotel, inquiry, payment, paypalAvailable, expired } = await payments.page(token);
    const query = request.query as { paypal?: unknown };
    const outcome = query.paypal === "pending" || query.paypal === "unavailable" ? query.paypal : null;
    return privatePage(reply).code(expired ? 410 : 200).type("text/html; charset=utf-8").send(renderPaymentPage({
      hotel, locale: inquiry.locale, requestedLanguage: paymentLanguage(request), mediaBaseUrl,
      reservationNumber: inquiry.reservationNumber, amountCents: payment.amountCents,
      currency: payment.currency, actionPath: paymentPagePath(token), paypalAvailable, paid: Boolean(payment.paidAt),
      bankRequested: Boolean(payment.bankRequestedAt), nexiRequested: Boolean(payment.nexiRequestedAt), outcome, expired,
    }));
  });

  app.post("/proposal/payment/:token/:method", async (request, reply) => {
    const { token, method } = methodParams.parse(request.params);
    const language = paymentLanguage(request);
    try {
      if (method !== "paypal") {
        await payments.requestMethod(token, method);
        return privatePage(reply).redirect(paymentLocation(token, language), 303);
      }
      const result = await paypalGuestAction(request, () => payments.startPaypal(token, language));
      return privatePage(reply).redirect("approvalUrl" in result ? result.approvalUrl : paymentLocation(token, language, result.outcome), 303);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "PAYMENT_LINK_EXPIRED") throw error;
      return privatePage(reply).redirect(paymentLocation(token, language), 303);
    }
  });

  app.get("/proposal/payment/:token/paypal/return", async (request, reply) => {
    const { token } = tokenParams.parse(request.params);
    const query = request.query as { token?: unknown };
    const result = await paypalGuestAction(request, async () => ({ outcome: await payments.returnFromPaypal(token, query.token) }));
    return privatePage(reply).redirect(paymentLocation(token, paymentLanguage(request), result.outcome), 303);
  });

  app.get("/proposal/payment/:token/paypal/cancel", async (request, reply) => {
    const { token } = tokenParams.parse(request.params);
    return privatePage(reply).redirect(paymentLocation(token, paymentLanguage(request)), 303);
  });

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
}

function paymentLanguage(request: FastifyRequest): TemplateLanguage | undefined {
  const { lang } = request.query as { lang?: unknown };
  return typeof lang === "string" ? templateLanguageFor(lang) : undefined;
}

function paymentLocation(token: string, language?: TemplateLanguage, outcome?: PayPalOutcome) {
  const query = new URLSearchParams();
  if (outcome) query.set("paypal", outcome);
  if (language) query.set("lang", language);
  return `${paymentPagePath(token)}${query.size ? `?${query}` : ""}`;
}

function privatePage(reply: FastifyReply) {
  return reply.header("Cache-Control", "private, no-store")
    .header("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet")
    .header("Referrer-Policy", "no-referrer")
    .header("Content-Security-Policy", "default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; form-action 'self' https://www.paypal.com https://www.sandbox.paypal.com; base-uri 'none'; frame-ancestors 'none'");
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
