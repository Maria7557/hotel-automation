import { paypalEmailInputSchema, paypalPaymentEmailSchema, type BankTransferSettings, type PayPalMode, type PayPalSetupInput, type PaymentMethodsSettings } from "@hotel/contracts";
import { AppError, errors } from "../lib/errors.js";
import { sealPrivateValue, unsealPrivateValue } from "../lib/public-token.js";
import type { ProviderFetch } from "../providers/http.js";
import { PayPalProvider, paypalConnectionSchema, type PayPalConnection } from "../providers/paypal.js";
import type { HotelRepository } from "../repositories/types.js";

const storedPayPalEmail = paypalEmailInputSchema.extend({ savedBusiness: paypalConnectionSchema.optional() });
const storedPayPalBusiness = paypalConnectionSchema.extend({ savedEmail: paypalPaymentEmailSchema.optional() });
type StoredPayPalSettings = { paymentEmail: string; savedBusiness?: PayPalConnection } | (PayPalConnection & { savedEmail?: string });
type PayPalCheckout = { mode: PayPalMode | undefined; paymentEmail: string | undefined; provider: PayPalProvider | undefined };

export class PaymentMethodSettingsService {
  private readonly connections = new Map<string, { ciphertext: string; checkout: PayPalCheckout }>();

  constructor(
    private readonly hotels: HotelRepository,
    private readonly secret: string,
    private readonly publicBaseUrl: string,
    private readonly transport: ProviderFetch,
    private readonly fallback: ReadonlyMap<string, PayPalProvider>,
  ) {}

  async paypalForHotel(hotelId: string) {
    return (await this.paypalCheckout(hotelId)).provider;
  }

  async paypalCheckout(hotelId: string) {
    return this.checkout(hotelId, await this.hotels.findPayPalConnection(hotelId));
  }

  async get(userId: string): Promise<PaymentMethodsSettings> {
    const hotel = await this.hotels.findForUser(userId);
    if (!hotel) throw errors.hotelNotFound();
    const { mode, paymentEmail, provider } = await this.paypalCheckout(hotel.id);
    const config = provider?.connection;
    const business = config ? {
      clientId: config.clientId, merchantId: config.merchantId, webhookId: config.webhookId, environment: config.environment,
    } : null;
    return {
      bankTransfer: hotel.bankTransfer ?? null,
      paypal: mode === "business" ? business : null,
      ...(mode === "email" && business ? { paypalBusiness: business } : {}),
      paypalWebhookUrl: this.webhookUrl(hotel.id),
      ...(paymentEmail ? { paypalPaymentEmail: paymentEmail } : {}),
      ...(mode ? { paypalMode: mode } : {}),
    };
  }

  async saveBankTransfer(userId: string, bankTransfer: BankTransferSettings | null) {
    if (!await this.hotels.updateForUser(userId, { bankTransfer })) throw errors.hotelNotFound();
    return bankTransfer;
  }

  async connectPayPal(userId: string, input: PayPalSetupInput) {
    const hotel = await this.hotels.findForUser(userId);
    if (!hotel) throw errors.hotelNotFound();
    const previous = await this.hotels.findPayPalConnection(hotel.id);
    const { paymentEmail, provider: existing } = this.checkout(hotel.id, previous);
    const current = existing?.connection;
    if ("paymentEmail" in input) {
      await this.savePayPalSettings(hotel.id, previous, current
        ? { paymentEmail: input.paymentEmail, savedBusiness: current }
        : input);
      return this.get(userId);
    }
    if (current && (input.environment !== current.environment || input.merchantId !== current.merchantId || input.clientId !== current.clientId)) {
      this.accountChange();
    }
    const provider = new PayPalProvider(this.transport, input);
    try {
      if (!await provider.hasCheckoutWebhook(this.webhookUrl(hotel.id))) {
        throw new AppError(422, "PAYPAL_WEBHOOK_SETUP_INVALID", "Check the PayPal webhook URL and subscribed events.");
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(422, "PAYPAL_CONNECTION_INVALID", "PayPal could not verify these credentials and webhook.");
    }
    const ciphertext = await this.savePayPalSettings(hotel.id, previous, paymentEmail
      ? { ...input, savedEmail: paymentEmail }
      : input);
    this.connections.set(hotel.id, { ciphertext, checkout: { mode: "business", paymentEmail, provider } });
    return this.get(userId);
  }

  private accountChange(): never {
    throw new AppError(409, "PAYPAL_ACCOUNT_CHANGE", "Use the existing PayPal app and merchant to preserve payments in progress.");
  }

  private async savePayPalSettings(hotelId: string, previous: string | null, input: StoredPayPalSettings) {
    const ciphertext = sealPrivateValue(JSON.stringify(input), this.secret);
    if (!await this.hotels.savePayPalConnection(hotelId, previous, ciphertext)) {
      throw new AppError(409, "PAYPAL_SETTINGS_CHANGED", "PayPal settings changed. Reload and try again.");
    }
    return ciphertext;
  }

  private checkout(hotelId: string, ciphertext: string | null): PayPalCheckout {
    if (!ciphertext) {
      const provider = this.fallback.get(hotelId);
      return { mode: provider ? "business" : undefined, provider, paymentEmail: undefined };
    }
    const cached = this.connections.get(hotelId);
    if (cached?.ciphertext === ciphertext) return cached.checkout;
    const checkout = this.readCheckout(ciphertext);
    this.connections.set(hotelId, { ciphertext, checkout });
    return checkout;
  }

  private readCheckout(ciphertext: string): PayPalCheckout {
    const saved: unknown = JSON.parse(unsealPrivateValue(ciphertext, this.secret));
    const email = storedPayPalEmail.safeParse(saved);
    if (email.success) {
      const { paymentEmail, savedBusiness } = email.data;
      return { mode: "email", paymentEmail, provider: savedBusiness ? new PayPalProvider(this.transport, savedBusiness) : undefined };
    }
    const { savedEmail, ...connection } = storedPayPalBusiness.parse(saved);
    return { mode: "business", paymentEmail: savedEmail, provider: new PayPalProvider(this.transport, connection) };
  }

  private webhookUrl(hotelId: string) {
    return new URL(`/v1/public/paypal/${hotelId}/webhook`, this.publicBaseUrl).href;
  }
}
