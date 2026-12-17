import type { BankTransferSettings, PayPalConnectionInput, PaymentMethodsSettings } from "@hotel/contracts";
import { AppError, errors } from "../lib/errors.js";
import { sealPrivateValue, unsealPrivateValue } from "../lib/public-token.js";
import type { ProviderFetch } from "../providers/http.js";
import { PayPalProvider, paypalConnectionSchema } from "../providers/paypal.js";
import type { HotelRepository } from "../repositories/types.js";

export class PaymentMethodSettingsService {
  private readonly providers = new Map<string, { ciphertext: string; provider: PayPalProvider }>();

  constructor(
    private readonly hotels: HotelRepository,
    private readonly secret: string,
    private readonly publicBaseUrl: string,
    private readonly transport: ProviderFetch,
    private readonly fallback: ReadonlyMap<string, PayPalProvider>,
  ) {}

  async paypalForHotel(hotelId: string) {
    return this.provider(hotelId, await this.hotels.findPayPalConnection(hotelId));
  }

  async get(userId: string): Promise<PaymentMethodsSettings> {
    const hotel = await this.hotels.findForUser(userId);
    if (!hotel) throw errors.hotelNotFound();
    const provider = await this.paypalForHotel(hotel.id);
    const config = provider?.connection;
    return {
      bankTransfer: hotel.bankTransfer ?? null,
      paypal: config ? {
        clientId: config.clientId, merchantId: config.merchantId, webhookId: config.webhookId, environment: config.environment,
      } : null,
      paypalWebhookUrl: this.webhookUrl(hotel.id),
    };
  }

  async saveBankTransfer(userId: string, bankTransfer: BankTransferSettings | null) {
    if (!await this.hotels.updateForUser(userId, { bankTransfer })) throw errors.hotelNotFound();
    return bankTransfer;
  }

  async connectPayPal(userId: string, input: PayPalConnectionInput) {
    const hotel = await this.hotels.findForUser(userId);
    if (!hotel) throw errors.hotelNotFound();
    const previous = await this.hotels.findPayPalConnection(hotel.id);
    const current = this.provider(hotel.id, previous)?.connection;
    if (current && (input.environment !== current.environment || input.merchantId !== current.merchantId || input.clientId !== current.clientId)) {
      throw new AppError(409, "PAYPAL_ACCOUNT_CHANGE", "Use the existing PayPal app and merchant to preserve payments in progress.");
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
    const ciphertext = sealPrivateValue(JSON.stringify(input), this.secret);
    if (!await this.hotels.savePayPalConnection(hotel.id, previous, ciphertext)) {
      throw new AppError(409, "PAYPAL_SETTINGS_CHANGED", "PayPal settings changed. Reload and try again.");
    }
    this.providers.set(hotel.id, { ciphertext, provider });
    return this.get(userId);
  }

  private provider(hotelId: string, ciphertext: string | null) {
    if (!ciphertext) return this.fallback.get(hotelId);
    const cached = this.providers.get(hotelId);
    if (cached?.ciphertext === ciphertext) return cached.provider;
    const connection = paypalConnectionSchema.parse(JSON.parse(unsealPrivateValue(ciphertext, this.secret)));
    const provider = new PayPalProvider(this.transport, connection);
    this.providers.set(hotelId, { ciphertext, provider });
    return provider;
  }

  private webhookUrl(hotelId: string) {
    return new URL(`/v1/public/paypal/${hotelId}/webhook`, this.publicBaseUrl).href;
  }
}
