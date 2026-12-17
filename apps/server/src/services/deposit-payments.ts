import { randomUUID } from "node:crypto";
import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, safeImageUrl } from "@hotel/templates";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { paymentLinkExpired } from "../lib/payment-delivery.js";
import { hashPublicToken, sealPrivateValue, unsealPrivateValue } from "../lib/public-token.js";
import { matchesPayPalAmount, paypalAmount, type PayPalOrder, type PayPalProvider } from "../providers/paypal.js";
import { paypalStandardCheckoutUrl, paypalStandardPayee, paypalStandardReference, verifyPayPalIpn } from "../providers/paypal-standard.js";
import type { ProviderFetch } from "../providers/http.js";
import type { PaymentMethodSettingsService } from "./payment-method-settings.js";
import type { NotificationService } from "./notifications.js";
import type { DepositPayment, DepositPaymentContext, ManualPaymentMethod, PaymentRepository } from "../repositories/types.js";

export const offerPagePath = (token: string) => `/proposal/${token}`;
export const legacyPaymentPath = (token: string) => `/proposal/payment/${token}`;
export const offerPaymentPath = (token: string) => `${offerPagePath(token)}/payment`;
export type PaymentLinkOrigin = "offer" | "legacy";
export type PayPalOutcome = "paid" | "pending" | "cancelled" | "unavailable";
type PayPalStart = { outcome: PayPalOutcome } | { approvalUrl: string } | {
  checkout: Record<string, string>;
  context: DepositPaymentContext;
  language: TemplateLanguage;
};

const paypalEvent = z.object({
  event_type: z.string(),
  resource: z.object({
    id: z.string().min(1).max(64),
    supplementary_data: z.object({ related_ids: z.object({ order_id: z.string().min(1).max(64) }) }).optional(),
    links: z.array(z.object({ rel: z.string(), href: z.string() })).optional(),
  }),
});
const paypalId = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);

export class DepositPaymentsService {
  constructor(
    private readonly repository: PaymentRepository,
    private readonly authSecret: string,
    private readonly publicBaseUrl: string,
    private readonly methods: PaymentMethodSettingsService,
    private readonly notifications?: NotificationService,
    private readonly paypalTransport: ProviderFetch = fetch,
  ) {}

  async sendLink(userId: string, inquiryId: string) {
    return this.repository.queuePaymentLink({ userId, inquiryId, paymentId: randomUUID(), now: new Date() });
  }

  async offerOptions(payment: DepositPayment, hotelId: string) {
    return {
      expired: !payment.paidAt && paymentLinkExpired(payment, new Date()),
      paypalAvailable: await this.paypalAvailable(hotelId, payment),
    };
  }

  async paypalAvailable(hotelId: string, { amountCents, currency }: Pick<DepositPayment, "amountCents" | "currency">) {
    if (paypalAmount(amountCents, currency) === null) return false;
    const { provider, paymentEmail } = await this.methods.paypalCheckout(hotelId);
    return Boolean(provider || paymentEmail);
  }

  async legacyPage(token: string) {
    const context = await this.context(token, "legacy");
    const { payment, hotel } = context;
    let offerPath: string | undefined;
    const ciphertext = await this.repository.findPaymentOfferUrl(payment.offerVersionId);
    if (ciphertext) {
      try {
        const path = new URL(unsealPrivateValue(ciphertext, this.authSecret)).pathname;
        if (/^\/proposal\/[A-Za-z0-9_-]+$/.test(path)) offerPath = path;
      } catch {
        // The original private payment URL can still show the deposit if the offer URL is unavailable.
      }
    }
    return { ...context, ...await this.offerOptions(payment, hotel.id), offerPath };
  }

  async requestMethod(token: string, method: ManualPaymentMethod, origin: PaymentLinkOrigin, cancellationPolicyAccepted: boolean) {
    const now = new Date();
    const { payment, inquiry, hotel } = await this.openContext(token, origin, now, cancellationPolicyAccepted);
    const page = origin === "offer" ? offerPagePath(token) : legacyPaymentPath(token);
    const paymentUrlCiphertext = sealPrivateValue(new URL(page, this.publicBaseUrl).href, this.authSecret);
    const showBankDetails = method === "bank" && Boolean(hotel.bankTransfer);
    if (!await this.repository.requestManualPaymentMethod({ paymentId: payment.id, method, paymentUrlCiphertext, now })) return showBankDetails;
    try {
      await this.notifications?.notify({
        type: "payment_method", hotelId: hotel.id, inquiryId: inquiry.id, guestName: inquiry.guestName, mealPlan: inquiry.mealPlan, method,
      });
    } catch {
      // The persisted request and queued hotel email remain available.
    }
    return showBankDetails;
  }

  async startPaypal(token: string, origin: PaymentLinkOrigin, cancellationPolicyAccepted: boolean, language?: TemplateLanguage): Promise<PayPalStart> {
    const context = await this.openContext(token, origin, new Date(), cancellationPolicyAccepted);
    const { payment, hotel, inquiry } = context;
    if (payment.paidAt) return { outcome: "paid" };
    const { provider, paymentEmail } = await this.methods.paypalCheckout(hotel.id);
    const amount = paypalAmount(payment.amountCents, payment.currency);
    if (amount === null) return { outcome: "unavailable" };
    const checkoutLanguage = language ?? guestEmailLanguageFor(inquiry.locale);
    const languageQuery = `?${new URLSearchParams({ lang: checkoutLanguage })}`;
    const path = origin === "offer" ? offerPaymentPath(token) : legacyPaymentPath(token);
    const callback = new URL(path, this.publicBaseUrl).href;
    const returnUrl = `${callback}/paypal/return${languageQuery}`;
    const cancelUrl = `${callback}/paypal/cancel${languageQuery}`;
    const description = `${copyFor(checkoutLanguage).deposit} #${inquiry.reservationNumber} | ${hotel.name}`;
    if (paymentEmail) {
      const reference = `wps-${payment.id}`;
      const payeeUrl = `${paypalStandardCheckoutUrl}?${new URLSearchParams({ business: paymentEmail })}`;
      const saved = !payment.paypalOrderId &&
        await this.repository.savePaypalOrder(payment.id, payment.paypalAttempt, reference, payeeUrl, new Date());
      const current = saved ? null : await this.openContext(token, origin, new Date(), cancellationPolicyAccepted);
      if (current?.payment.paidAt) return { outcome: "paid" };
      const payee = saved ? paymentEmail : current?.payment.paypalOrderId === reference
        ? paypalStandardPayee(current.payment.paypalApprovalUrl) : null;
      if (!payee) return { outcome: "unavailable" };
      const logo = safeImageUrl(hotel.logoUrl, this.publicBaseUrl);
      return {
        context, language: checkoutLanguage,
        checkout: {
          cmd: "_xclick", business: payee, amount, currency_code: payment.currency,
          item_name: Array.from(description).slice(0, 127).join(""), item_number: inquiry.reservationNumber,
          invoice: reference, custom: reference,
          no_shipping: "1", shipping: "0.00", tax: "0.00", charset: "utf-8", rm: "1",
          lc: new Intl.Locale(checkoutLanguage).maximize().region ?? hotel.countryCode,
          ...(logo?.startsWith("https:") ? { image_url: logo } : {}),
          return: returnUrl, cancel_return: cancelUrl,
          notify_url: new URL(`/v1/public/paypal/${hotel.id}/ipn`, this.publicBaseUrl).href,
        },
      };
    }
    if (!provider) return { outcome: "unavailable" };
    if (payment.paypalOrderId) {
      const order = await provider.order(payment.paypalOrderId);
      this.checkOrder(order, context, provider, payment.paypalOrderId);
      if (order.status === "APPROVED" || order.status === "COMPLETED") {
        const outcome = await this.confirmPayPal(context, provider, payment.paypalOrderId, order);
        if (outcome !== "cancelled") return { outcome };
        const captures = order.purchase_units[0]?.payments?.captures ?? [];
        // Reuse an existing checkout until PayPal explicitly reports a terminal failure.
        if (captures.length === 0 || !captures.every(({ status }) => status === "DECLINED" || status === "FAILED")) {
          return { outcome: "unavailable" };
        }
      } else if (order.status !== "VOIDED") {
        return payment.paypalApprovalUrl ? { approvalUrl: payment.paypalApprovalUrl } : { outcome: "pending" };
      }
      if (!await this.repository.resetPaypalOrder(payment.id, payment.paypalOrderId, new Date())) return { outcome: "pending" };
      return this.startPaypal(token, origin, cancellationPolicyAccepted, language);
    }

    const order = await provider.createOrder({
      paymentId: payment.id, attempt: payment.paypalAttempt, amount, currency: payment.currency,
      brandName: hotel.name, locale: checkoutLanguage,
      description, returnUrl, cancelUrl,
    });
    if (await this.repository.savePaypalOrder(payment.id, payment.paypalAttempt, order.id, order.approvalUrl, new Date())) {
      return { approvalUrl: order.approvalUrl };
    }
    const current = (await this.openContext(token, origin, new Date(), cancellationPolicyAccepted)).payment;
    if (current.paidAt) return { outcome: "paid" };
    return current.paypalOrderId === order.id && current.paypalApprovalUrl
      ? { approvalUrl: current.paypalApprovalUrl } : { outcome: "pending" };
  }

  async returnFromPaypal(token: string, candidate: unknown, origin: PaymentLinkOrigin): Promise<PayPalOutcome> {
    const context = await this.context(token, origin);
    const { payment, hotel } = context;
    if (payment.paidAt) return "paid";
    if (paypalStandardReference.safeParse(payment.paypalOrderId).success) return "pending";
    const key = paypalId.safeParse(candidate);
    const provider = await this.methods.paypalForHotel(hotel.id);
    if (!provider || !key.success || key.data !== payment.paypalOrderId) return "cancelled";
    return this.confirmPayPal(context, provider, key.data);
  }

  async handlePaypalIpn(hotelId: string, raw: Buffer) {
    const params = new URLSearchParams(raw.toString("utf8"));
    const reference = paypalStandardReference.safeParse(params.get("custom"));
    const transaction = paypalId.safeParse(params.get("txn_id"));
    if (!reference.success || !transaction.success || params.get("payment_status") !== "Completed"
      || params.get("invoice") !== reference.data || params.has("test_ipn")
      || params.getAll("custom").length !== 1 || params.getAll("txn_id").length !== 1
      || params.getAll("receiver_email").length !== 1 || params.getAll("payment_status").length !== 1
      || params.getAll("invoice").length !== 1 || params.getAll("mc_currency").length !== 1
      || params.getAll("mc_gross").length !== 1 || params.has("cmd")) return;
    const context = await this.repository.findDepositPaymentByOrder(hotelId, reference.data);
    if (!context || context.payment.paidAt) return;
    const { payment } = context;
    const payee = paypalStandardPayee(payment.paypalApprovalUrl);
    if (!payee || payee !== params.get("receiver_email")?.trim().toLowerCase()
      || !matchesPayPalAmount({ currency_code: params.get("mc_currency") ?? "", value: params.get("mc_gross") ?? "" }, payment.amountCents, payment.currency)) return;
    if (!await verifyPayPalIpn(this.paypalTransport, raw)) return;
    await this.repository.recordPaypalDeposit(payment.id, reference.data, transaction.data, new Date());
  }

  async handlePaypalWebhook(hotelId: string, headers: Record<string, string>, event: unknown) {
    const provider = await this.methods.paypalForHotel(hotelId);
    if (!provider) throw new AppError(404, "PAYPAL_NOT_CONFIGURED", "PayPal is unavailable.");
    if (!await provider.verifyWebhook(headers, event)) throw new AppError(400, "PAYPAL_WEBHOOK_INVALID", "Invalid PayPal notification.");
    const parsed = paypalEvent.safeParse(event);
    if (!parsed.success) return;
    const { event_type: type, resource } = parsed.data;
    const orderId = type === "CHECKOUT.ORDER.APPROVED" ? resource.id
      : type === "PAYMENT.CAPTURE.COMPLETED" ? captureOrderId(resource) : null;
    if (!orderId) return;
    const context = await this.repository.findDepositPaymentByOrder(hotelId, orderId);
    if (!context || context.payment.paidAt) return;
    if (type === "CHECKOUT.ORDER.APPROVED") {
      // Do not initiate a new charge after cancellation. A completed capture still belongs in the payment history.
      if (context.inquiry.bookingCancelledAt) return;
      const result = await this.confirmPayPal(context, provider, orderId);
      if (result === "cancelled") throw new AppError(503, "PAYPAL_CAPTURE_UNAVAILABLE", "PayPal confirmation is pending.");
      return;
    }
    const order = await provider.order(orderId);
    const outcome = await this.recordCapture(order, context, provider, orderId, resource.id);
    if (outcome !== "paid") throw new AppError(503, "PAYPAL_CAPTURE_UNAVAILABLE", "PayPal confirmation is pending.");
  }

  private async confirmPayPal(context: DepositPaymentContext, provider: PayPalProvider, orderId: string, currentOrder?: PayPalOrder): Promise<PayPalOutcome> {
    let order = currentOrder ?? await provider.order(orderId);
    this.checkOrder(order, context, provider, orderId);
    if (order.status === "APPROVED") {
      try {
        await provider.captureOrder(orderId, context.payment.id, context.payment.paypalAttempt);
      } catch (error) {
        order = await provider.order(orderId);
        if (order.status === "APPROVED") throw error;
        return this.recordCapture(order, context, provider, orderId);
      }
      order = await provider.order(orderId);
      if (order.status === "APPROVED") return "pending";
    }
    return this.recordCapture(order, context, provider, orderId);
  }

  private async recordCapture(order: PayPalOrder, context: DepositPaymentContext, provider: PayPalProvider, orderId: string, expectedCaptureId?: string): Promise<PayPalOutcome> {
    const unit = this.checkOrder(order, context, provider, orderId);
    const captures = unit.payments?.captures ?? [];
    const capture = captures.find(({ status, id }) => status === "COMPLETED" && (!expectedCaptureId || expectedCaptureId === id));
    if (!capture) return captures.some(({ status }) => status === "PENDING") ? "pending" : "cancelled";
    const { payment } = context;
    if (!matchesPayPalAmount(capture.amount, payment.amountCents, payment.currency)) {
      throw new AppError(502, "PAYPAL_CAPTURE_MISMATCH", "PayPal could not confirm the requested deposit.");
    }
    const recorded = await this.repository.recordPaypalDeposit(payment.id, orderId, capture.id, new Date());
    if (!recorded) {
      const current = await this.repository.findDepositPaymentByOrder(context.hotel.id, orderId);
      if (current?.payment.paypalCaptureId !== capture.id || !current.payment.paidAt) return "pending";
    }
    return "paid";
  }

  private checkOrder(order: PayPalOrder, { payment }: DepositPaymentContext, provider: PayPalProvider, orderId: string) {
    const unit = order.purchase_units[0];
    if (order.id !== orderId || order.purchase_units.length !== 1 || !unit || unit.reference_id !== payment.id
      || unit.payee.merchant_id !== provider.connection.merchantId
      || !matchesPayPalAmount(unit.amount, payment.amountCents, payment.currency)) {
      throw new AppError(502, "PAYPAL_ORDER_MISMATCH", "PayPal could not confirm the requested deposit.");
    }
    return unit;
  }

  private async context(token: string, origin: PaymentLinkOrigin) {
    const hash = hashPublicToken(token);
    const context = origin === "offer" ? await this.repository.findDepositPaymentByOfferToken(hash)
      : await this.repository.findDepositPaymentByToken(hash);
    if (!context || context.inquiry.bookingCancelledAt) throw new AppError(404, "PAYMENT_LINK_NOT_FOUND", "This payment link is unavailable.");
    return context;
  }

  private async openContext(token: string, origin: PaymentLinkOrigin, now: Date, cancellationPolicyAccepted: boolean) {
    const context = await this.context(token, origin);
    if (context.payment.paidAt) return context;
    if (paymentLinkExpired(context.payment, now)) {
      throw new AppError(410, "PAYMENT_LINK_EXPIRED", "This payment link has expired.");
    }
    if (context.cancellationPolicy && !cancellationPolicyAccepted) {
      throw new AppError(400, "CANCELLATION_POLICY_NOT_ACCEPTED", "Accept the cancellation policy before choosing a payment method.");
    }
    return context;
  }
}


function captureOrderId(resource: z.infer<typeof paypalEvent>["resource"]) {
  const relatedId = resource.supplementary_data?.related_ids.order_id;
  if (relatedId) return relatedId;
  const parent = resource.links?.find(({ rel }) => rel === "up");
  if (!parent) return null;
  const path = URL.parse(parent.href)?.pathname;
  return path?.match(/^\/v2\/checkout\/orders\/([A-Za-z0-9-]{1,64})$/)?.[1] ?? null;
}
