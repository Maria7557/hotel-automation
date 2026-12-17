import { z } from "zod";
import { providerJson, ProviderError, type ProviderFetch } from "./http.js";

export const paypalConnectionSchema = z.object({
  environment: z.enum(["sandbox", "live"]),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  merchantId: z.string().regex(/^[A-Z0-9]+$/),
  webhookId: z.string().min(1),
});

export type PayPalConnection = z.infer<typeof paypalConnectionSchema>;

const money = z.object({ currency_code: z.string(), value: z.string() });
const captureSchema = z.object({ id: z.string().min(1).max(64), status: z.string(), amount: money });
const links = z.array(z.object({ rel: z.string(), href: z.string() })).default([]);
const orderResponse = z.object({ id: z.string().min(1).max(64), links });
const orderDetails = orderResponse.extend({
  status: z.string(),
  purchase_units: z.array(z.object({
    reference_id: z.string(),
    payee: z.object({ merchant_id: z.string() }),
    amount: money,
    payments: z.object({ captures: z.array(captureSchema).default([]) }).optional(),
  })),
});
export type PayPalOrder = z.infer<typeof orderDetails>;

const currencyCodes = new Set("AUD BRL CAD CNY CZK DKK EUR HKD HUF ILS JPY MYR MXN TWD NZD NOK PHP PLN GBP SGD SEK CHF THB USD".split(" "));
const noDecimals = new Set(["HUF", "JPY", "TWD"]);

export function paypalAmount(amountCents: number, currency: string) {
  if (!currencyCodes.has(currency)) return null;
  if (noDecimals.has(currency)) return amountCents % 100 === 0 ? String(amountCents / 100) : null;
  return (amountCents / 100).toFixed(2);
}

export function matchesPayPalAmount(actual: z.infer<typeof money>, amountCents: number, currency: string) {
  if (actual.currency_code !== currency || !/^\d{1,12}(?:\.\d{1,2})?$/.test(actual.value)) return false;
  const [whole = "0", fraction = ""] = actual.value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0")) === amountCents;
}

export class PayPalProvider {
  private access: { token: string; validUntil: number } | null = null;
  private readonly origin: string;

  constructor(private readonly request: ProviderFetch, readonly connection: PayPalConnection) {
    this.origin = connection.environment === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
  }

  async createOrder(input: {
    paymentId: string; attempt: number; amount: string; currency: string; returnUrl: string; cancelUrl: string;
    brandName: string; locale: string; description: string;
  }) {
    const order = orderResponse.parse(await this.post("/v2/checkout/orders", {
      intent: "CAPTURE",
      purchase_units: [{
        reference_id: input.paymentId,
        amount: { currency_code: input.currency, value: input.amount },
        description: input.description,
      }],
      payment_source: { paypal: { experience_context: {
        shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW",
        brand_name: Array.from(input.brandName).slice(0, 127).join(""), locale: input.locale,
        return_url: input.returnUrl, cancel_url: input.cancelUrl,
      } } },
    }, `create-${input.paymentId}-${input.attempt}`));
    const approvalLink = order.links.find(({ rel }) => rel === "payer-action" || rel === "approve");
    if (!approvalLink) throw new ProviderError("PAYPAL_APPROVAL_MISSING", true);
    const url = new URL(approvalLink.href);
    const expectedHost = this.connection.environment === "live" ? "www.paypal.com" : "www.sandbox.paypal.com";
    if (url.protocol !== "https:" || url.host !== expectedHost || url.username || url.password) {
      throw new ProviderError("PAYPAL_APPROVAL_INVALID", false);
    }
    return { id: order.id, approvalUrl: url.href };
  }

  async order(orderId: string) {
    return orderDetails.parse(await this.call(`/v2/checkout/orders/${encodeURIComponent(orderId)}`, { method: "GET" }));
  }

  async captureOrder(orderId: string, paymentId: string, attempt: number) {
    await this.post(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {}, `capture-${paymentId}-${attempt}`);
  }

  async hasCheckoutWebhook(url: string) {
    const result = await this.call(`/v1/notifications/webhooks/${encodeURIComponent(this.connection.webhookId)}`, { method: "GET" });
    const webhook = z.object({ url: z.string(), event_types: z.array(z.object({ name: z.string() })) }).parse(result);
    const events = new Set(webhook.event_types.map(({ name }) => name));
    return webhook.url === url && (events.has("*") || (events.has("CHECKOUT.ORDER.APPROVED") && events.has("PAYMENT.CAPTURE.COMPLETED")));
  }

  async verifyWebhook(headers: Record<string, string>, event: unknown) {
    const result = await this.post("/v1/notifications/verify-webhook-signature", {
      ...headers, webhook_id: this.connection.webhookId, webhook_event: event,
    });
    return z.object({ verification_status: z.string() }).parse(result).verification_status === "SUCCESS";
  }

  private post(path: string, payload: unknown, key?: string) {
    return this.call(path, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json", ...(key ? { "PayPal-Request-Id": key } : {}) },
    });
  }

  private async call(path: string, init: RequestInit) {
    const token = await this.getToken();
    const response = await providerJson(this.request, this.origin + path, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    }, "PAYPAL");
    if (!response.response.ok) {
      if (response.response.status === 401) this.access = null;
      throw new ProviderError(`PAYPAL_HTTP_${response.response.status}`, response.response.status >= 500 || response.response.status === 429);
    }
    return response.body;
  }

  private async getToken() {
    if (this.access && this.access.validUntil > Date.now()) return this.access.token;
    const basic = Buffer.from(`${this.connection.clientId}:${this.connection.clientSecret}`).toString("base64");
    const { response, body } = await providerJson(this.request, this.origin + "/v1/oauth2/token", {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    }, "PAYPAL");
    if (!response.ok) throw new ProviderError("PAYPAL_AUTH_FAILED", response.status >= 500);
    const data = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() }).parse(body);
    this.access = { token: data.access_token, validUntil: Date.now() + (data.expires_in - 30) * 1000 };
    return this.access.token;
  }
}
