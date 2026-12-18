import { guestDeliveryRecipient } from "@hotel/contracts";
import { configuredSenderEmail } from "../lib/hotel-guest-contact.js";
import { sealPrivateValue, unsealPrivateValue } from "../lib/public-token.js";
import { renderGuestReminder } from "@hotel/templates";
import { GoogleProvider } from "../providers/google.js";
import { MicrosoftProvider } from "../providers/microsoft.js";
import { SmtpProvider } from "../providers/smtp.js";
import { ProviderError } from "../providers/http.js";
import { WahaProvider, type WahaConfig } from "../providers/waha.js";
import { BANK_TRANSFER_CONFIRMATION_KIND, HOTEL_PAYMENT_NOTICE_KIND, INQUIRY_CONFIRMATION_KIND, OFFER_REMINDER_KIND, PAYMENT_LINK_KIND, PAYMENT_REMINDER_KIND } from "../repositories/types.js";
import { offerIsActive } from "../lib/reservation-proposals.js";
import type {
  ChannelRepository,
  ClaimedDelivery,
  DeliveryRecord,
  DeliveryWorkerRepository,
} from "../repositories/types.js";
import { MailSender } from "./mail-sender.js";
import { renderInquiryConfirmationDelivery } from "./inquiry-confirmation.js";
import { renderBankTransferDelivery, renderHotelPaymentNotice, renderPaymentLinkDelivery } from "./payment-delivery-renderer.js";
import { renderOfferDelivery } from "./offer-delivery-renderer.js";
import type { NotificationService } from "./notifications.js";
import { jobContext } from "../monitoring/scope.js";
import { monitoredJob, jobOutcome, type Monitor } from "../monitoring/workflows.js";
import { isGuestReminder } from "../lib/guest-reminder.js";
import { deliveryTemplateLanguage, type SentMessageMetadata } from "../lib/offer-message-history.js";
import { paymentLinkExpired } from "../lib/payment-delivery.js";

type GoogleConfig = {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
};
type WahaPlatformConfig = { baseUrl?: string; apiKey?: string };
type MicrosoftConfig = { MICROSOFT_CLIENT_ID?: string; MICROSOFT_CLIENT_SECRET?: string; MICROSOFT_REDIRECT_URI?: string };

export type DeliveryWorkerLogger = {
  info(fields: Record<string, unknown>, message: string): void;
  error(fields: Record<string, unknown>, message: string): void;
};

const silentLogger: DeliveryWorkerLogger = { info: () => undefined, error: () => undefined };

function deliveryJobName(delivery: DeliveryRecord) {
  switch (delivery.kind) {
    case INQUIRY_CONFIRMATION_KIND: return "inquiry.confirmation";
    case PAYMENT_LINK_KIND: return "payment.link_delivery";
    case HOTEL_PAYMENT_NOTICE_KIND: return "payment.hotel_notice";
    case BANK_TRANSFER_CONFIRMATION_KIND: return "payment.bank_transfer_confirmation";
    case OFFER_REMINDER_KIND: return "offer.review_reminder";
    case PAYMENT_REMINDER_KIND: return "payment.reminder";
    default: return "offer.delivery";
  }
}

export class DeliveryWorker {
  constructor(
    private readonly repository: DeliveryWorkerRepository,
    private readonly channels: ChannelRepository,
    private readonly authSecret: string,
    private readonly googleConfig: GoogleConfig,
    private readonly googleProvider: GoogleProvider,
    private readonly wahaProvider: WahaProvider,
    private readonly maxAttempts = 5,
    private readonly logger: DeliveryWorkerLogger = silentLogger,
    private readonly wahaPlatform: WahaPlatformConfig = {},
    private readonly microsoftConfig: MicrosoftConfig = {},
    private readonly microsoftProvider = new MicrosoftProvider(fetch),
    private readonly smtpProvider = new SmtpProvider(),
    private readonly notifications?: NotificationService,
    private readonly monitor?: Monitor | null,
  ) {}

  async processNext(now = new Date()): Promise<boolean> {
    const job = await this.repository.claimNextDelivery(now);
    if (!job) return false;
    const context = jobContext(job.delivery.payload.monitoring);
    await monitoredJob(this.monitor, deliveryJobName(job.delivery), {
      ...context, companyId: job.delivery.hotelId, companyName: job.hotel?.name ?? "", placement: "deliveryWorker.processClaim",
      attributes: { ...context.attributes, jobId: job.delivery.id, attempt: job.delivery.attemptCount + 1, channel: job.delivery.channel },
    }, () => this.processClaim(job, now));
    return true;
  }

  private async processClaim(job: ClaimedDelivery, now: Date): Promise<void> {
    const { delivery, hotel: profile, inquiry, offer } = job;
    const nextAttempt = delivery.attemptCount + 1;
    let sent: { providerMessageId: string | null; connectionUpdateFailed?: boolean };
    let sentMessage: SentMessageMetadata;
    try {
      const confirmation = delivery.kind === INQUIRY_CONFIRMATION_KIND;
      const reminder = isGuestReminder(delivery.kind);
      if (inquiry?.bookingCancelledAt || (confirmation && job.suppressConfirmation) || (reminder && job.suppressReminder)
        || (delivery.kind === PAYMENT_LINK_KIND && job.payment && paymentLinkExpired(job.payment, now))) {
        await this.repository.settleClaimedDelivery({
          deliveryId: delivery.id,
          state: "cancelled",
          attemptCount: delivery.attemptCount,
          nextAttemptAt: now,
          providerMessageId: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          processedAt: now,
          now,
        });
        jobOutcome(this.monitor, deliveryJobName(delivery), "completed", { state: "cancelled", attempt: delivery.attemptCount });
        return;
      }
      const context = delivery.kind === "offer" ? offer : inquiry;
      if (!profile || context?.hotelId !== delivery.hotelId) {
        await this.fail(delivery, nextAttempt, now, "DELIVERY_CONTEXT_MISSING");
        return;
      }
      if (delivery.kind === "offer" && offer && !offerIsActive(offer, now)) {
        await this.fail(delivery, nextAttempt, now, "OFFER_NOT_ACTIVE");
        return;
      }
      if (!job.connection?.encryptedCredentials || job.connection.state !== "connected") {
        await this.deferWithoutAttempt(delivery, delivery.attemptCount, now, `${delivery.channel.toUpperCase()}_CONNECTION_NOT_READY`);
        return;
      }
      if (delivery.channel === "email") {
        try {
          this.mailSender().assertConfigured(job.connection.kind);
        } catch (error) {
          if (error instanceof ProviderError && error.code.endsWith("_CONFIG_REQUIRED")) {
            await this.deferWithoutAttempt(delivery, delivery.attemptCount, now, error.code);
            return;
          }
          throw error;
        }
      }

      const hotel = { ...profile, email: configuredSenderEmail(job.connection) };
      let rendered: ReturnType<typeof renderOfferDelivery> | ReturnType<typeof renderInquiryConfirmationDelivery>
        | ReturnType<typeof renderPaymentLinkDelivery> | ReturnType<typeof renderHotelPaymentNotice> | ReturnType<typeof renderBankTransferDelivery>;
      if (confirmation && inquiry) {
        rendered = renderInquiryConfirmationDelivery(hotel, inquiry, delivery);
      } else if (reminder && inquiry) {
        const { urlCiphertext, language } = delivery.payload;
        if (typeof urlCiphertext !== "string") {
          await this.fail(delivery, nextAttempt, now, "REMINDER_URL_MISSING");
          return;
        }
        const payment = delivery.kind === PAYMENT_REMINDER_KIND;
        const message = renderGuestReminder({
          hotel, guestName: inquiry.guestName,
          checkIn: inquiry.checkIn, checkOut: inquiry.checkOut, locale: typeof language === "string" ? language : inquiry.locale,
          url: unsealPrivateValue(urlCiphertext, this.authSecret), payment,
          ...(payment && job.payment ? {
            amountCents: job.payment.amountCents, currency: job.payment.currency, expiresAt: job.payment.expiresAt, timeZone: hotel.timezone,
          } : {}),
        });
        rendered = delivery.channel === "email" ? { channel: "email", ...message } : { channel: "whatsapp", text: message.whatsapp };
      } else if (delivery.kind === PAYMENT_LINK_KIND && inquiry) {
        rendered = renderPaymentLinkDelivery(hotel, inquiry, delivery, job.settings, this.authSecret, job.payment, Boolean(offer?.acceptedAt));
      } else if (delivery.kind === HOTEL_PAYMENT_NOTICE_KIND && inquiry) {
        rendered = renderHotelPaymentNotice(hotel, inquiry, delivery);
      } else if (delivery.kind === BANK_TRANSFER_CONFIRMATION_KIND && inquiry) {
        rendered = renderBankTransferDelivery(hotel, inquiry, delivery, this.authSecret);
      } else {
        const sealedUrl = delivery.payload.proposalUrlCiphertext;
        if (typeof sealedUrl !== "string" || !offer) {
          await this.fail(delivery, nextAttempt, now, "PROPOSAL_URL_MISSING");
          return;
        }
        rendered = renderOfferDelivery({
          snapshot: offer.snapshot,
          hotel,
          proposalUrl: unsealPrivateValue(sealedUrl, this.authSecret),
          channel: delivery.channel as "email" | "whatsapp",
          settings: job.settings,
        });
      }

      const hotelNotice = delivery.kind === HOTEL_PAYMENT_NOTICE_KIND;
      const recipient = hotelNotice ? delivery.recipient : guestDeliveryRecipient(rendered.channel, delivery.recipient, job.migrationTesting);
      sentMessage = {
        language: deliveryTemplateLanguage(delivery, hotel, inquiry, offer),
        ...(recipient === delivery.recipient ? {} : { redirectedRecipient: recipient }),
        ...(rendered.channel === "email" ? { subjectCiphertext: sealPrivateValue(rendered.subject, this.authSecret) } : {}),
      };
      if (rendered.channel === "email") {
        const { subject, html, text } = rendered;
        const originalReplyTo = "replyTo" in rendered ? rendered.replyTo?.trim() ?? null : null;
        const replyTo = hotelNotice && originalReplyTo
          ? guestDeliveryRecipient("email", originalReplyTo, job.migrationTesting)
          : originalReplyTo;
        sent = await this.mailSender().send(job.connection, {
          to: recipient, subject, html, text,
          ...(replyTo && replyTo.toLowerCase() !== recipient.trim().toLowerCase() ? { replyTo } : {}),
        });
      } else {
        sent = await this.wahaProvider.sendText(
          wahaConfig(job.connection, this.authSecret, this.wahaPlatform),
          recipient,
          rendered.text,
        );
      }
    } catch (error) {
      if (error instanceof ProviderError) {
        if (error.code === "EMAIL_CONNECTION_NOT_READY") {
          await this.deferWithoutAttempt(delivery, delivery.attemptCount, now, error.code);
          return;
        }
        if (error.ambiguous || error.code.endsWith("_NETWORK_ERROR")) {
          await this.unknown(delivery, nextAttempt, now, error.code);
          await this.notifyError(job, error.code);
          this.logOutcome(delivery.id, delivery.channel, "unknown", error.code);
          return;
        }
        if (error.retryable && nextAttempt < this.maxAttempts) {
          await this.retry(delivery, nextAttempt, now, error.code);
          this.logOutcome(delivery.id, delivery.channel, "scheduled", error.code);
          return;
        }
        await this.fail(
          delivery,
          nextAttempt,
          now,
          error.retryable ? `MAX_ATTEMPTS_${error.code}` : error.code,
        );
        await this.notifyError(job, error.code);
        this.logOutcome(delivery.id, delivery.channel, "failed", error.code);
        return;
      }
      await this.fail(delivery, nextAttempt, now, "DELIVERY_RENDER_OR_CREDENTIALS_INVALID");
      await this.notifyError(job, "DELIVERY_RENDER_OR_CREDENTIALS_INVALID");
      this.logOutcome(
        delivery.id,
        delivery.channel,
        "failed",
        "DELIVERY_RENDER_OR_CREDENTIALS_INVALID",
      );
      return;
    }

    // If settlement fails after the provider accepted, keep the claim for reconciliation.
    await this.succeed(delivery, nextAttempt, now, sent.providerMessageId, sentMessage);
    let connectionUpdateFailed = sent.connectionUpdateFailed;
    if (delivery.channel === "whatsapp") {
      try {
        await this.channels.updateConnectionForHotel({
          hotelId: delivery.hotelId,
          kind: "waha",
          state: "connected",
          lastCheckedAt: now,
          lastErrorCode: null,
        });
      } catch {
        connectionUpdateFailed = true;
      }
    }
    if (connectionUpdateFailed) {
      this.logger.error({ deliveryId: delivery.id, code: "CONNECTION_STATE_UPDATE_FAILED" }, "Provider accepted delivery but connection state update failed");
    }
    this.logger.info(
      { deliveryId: delivery.id, kind: delivery.kind, channel: delivery.channel, state: "provider_accepted" },
      "Delivery processed",
    );
  }

  private async notifyError(job: ClaimedDelivery, code: string): Promise<void> {
    if (!this.notifications || !job.offer) return;
    const guest = job.offer.snapshot.guestSnapshot;
    const guestName = typeof guest === "object" && guest && "name" in guest ? String(guest.name) : "Guest";
    try {
      await this.notifications.notify({
        type: "error",
        hotelId: job.delivery.hotelId,
        inquiryId: job.delivery.inquiryId ?? job.offer.inquiryId,
        guestName,
        message: `Delivery failed (${code}).`,
      });
    } catch {
      // Delivery state is authoritative even when a secondary notification fails.
    }
  }

  private mailSender() {
    return new MailSender(this.channels, this.authSecret, { ...this.googleConfig, ...this.microsoftConfig }, this.googleProvider, this.microsoftProvider, this.smtpProvider);
  }

  private async deferWithoutAttempt(
    delivery: DeliveryRecord,
    attemptCount: number,
    now: Date,
    code: string,
  ) {
    await this.repository.settleClaimedDelivery({
      deliveryId: delivery.id,
      state: "scheduled",
      attemptCount,
      nextAttemptAt: new Date(now.getTime() + 5 * 60_000),
      providerMessageId: null,
      lastErrorCode: code,
      lastErrorMessage: "Delivery connection is not ready.",
      processedAt: null,
      now,
    });
    jobOutcome(this.monitor, deliveryJobName(delivery), "deferred", { failureCode: code, failedStep: "connection.ready", attempt: attemptCount });
  }

  private async retry(delivery: DeliveryRecord, attemptCount: number, now: Date, code: string) {
    await this.repository.settleClaimedDelivery({
      deliveryId: delivery.id,
      state: "scheduled",
      attemptCount,
      nextAttemptAt: new Date(now.getTime() + retryDelayMs(attemptCount)),
      providerMessageId: null,
      lastErrorCode: code,
      lastErrorMessage: "Provider request will be retried.",
      processedAt: null,
      now,
    });
    jobOutcome(this.monitor, deliveryJobName(delivery), "retry", { failureCode: code, failedStep: "provider.send", attempt: attemptCount });
  }

  private async succeed(
    delivery: DeliveryRecord,
    attemptCount: number,
    now: Date,
    providerMessageId: string | null,
    sentMessage: SentMessageMetadata,
  ) {
    await this.repository.settleClaimedDelivery({
      deliveryId: delivery.id,
      state: "provider_accepted",
      attemptCount,
      nextAttemptAt: now,
      providerMessageId,
      lastErrorCode: null,
      lastErrorMessage: null,
      processedAt: now,
      sentMessage,
      now,
    });
    jobOutcome(this.monitor, deliveryJobName(delivery), "completed", { state: "provider_accepted", attempt: attemptCount });
  }

  private async fail(delivery: DeliveryRecord, attemptCount: number, now: Date, code: string) {
    await this.repository.settleClaimedDelivery({
      deliveryId: delivery.id,
      state: "failed",
      attemptCount,
      nextAttemptAt: now,
      providerMessageId: null,
      lastErrorCode: code.slice(0, 100),
      lastErrorMessage: "Delivery cannot be completed automatically.",
      processedAt: now,
      now,
    });
    jobOutcome(this.monitor, deliveryJobName(delivery), "failed", { failureCode: code, failedStep: "delivery.process", attempt: attemptCount });
  }

  private async unknown(delivery: DeliveryRecord, attemptCount: number, now: Date, code: string) {
    await this.repository.settleClaimedDelivery({
      deliveryId: delivery.id,
      state: "unknown",
      attemptCount,
      nextAttemptAt: now,
      providerMessageId: null,
      lastErrorCode: code,
      lastErrorMessage: "Provider outcome is unknown; automatic retry is disabled to prevent duplicates.",
      processedAt: now,
      now,
    });
    jobOutcome(this.monitor, deliveryJobName(delivery), "unknown", { failureCode: code, failedStep: "provider.send", attempt: attemptCount });
  }

  private logOutcome(deliveryId: string, channel: string, state: string, code: string) {
    this.logger.info({ deliveryId, channel, state, code }, "Delivery processed");
  }
}

export class DeliveryWorkerLoop {
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<void> | null = null;
  private stopped = true;

  constructor(
    private readonly worker: DeliveryWorker,
    private readonly intervalMs: number,
    private readonly batchSize = 10,
    private readonly logger: DeliveryWorkerLogger = silentLogger,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.inFlight;
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.inFlight = this.tick().finally(() => {
        this.inFlight = null;
        this.schedule(this.intervalMs);
      });
    }, delay);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    try {
      for (let count = 0; count < this.batchSize; count += 1) {
        if (!(await this.worker.processNext())) break;
      }
    } catch {
      this.logger.error({ code: "DELIVERY_WORKER_TICK_FAILED" }, "Delivery worker tick failed");
    }
  }
}

export function retryDelayMs(attemptCount: number): number {
  return Math.min(6 * 60 * 60_000, 60_000 * 2 ** Math.max(0, attemptCount - 1));
}

function wahaConfig(
  connection: NonNullable<ClaimedDelivery["connection"]>,
  authSecret: string,
  platform: WahaPlatformConfig = {},
): WahaConfig {
  const { baseUrl, sessionName } = connection.metadata;
  if (
    typeof baseUrl !== "string" ||
    typeof sessionName !== "string"
  ) {
    throw new ProviderError("WAHA_CREDENTIALS_INVALID", false);
  }
  if (platform.baseUrl && platform.apiKey) {
    return { baseUrl: platform.baseUrl, sessionName, apiKey: platform.apiKey };
  }
  if (!connection.encryptedCredentials) {
    throw new ProviderError("WAHA_CREDENTIALS_INVALID", false);
  }
  try {
    const value = JSON.parse(
      unsealPrivateValue(connection.encryptedCredentials, authSecret),
    ) as unknown;
    if (
      typeof value !== "object" ||
      value === null ||
      !("apiKey" in value) ||
      typeof value.apiKey !== "string"
    ) {
      throw new Error("invalid");
    }
    return { baseUrl, sessionName, apiKey: value.apiKey };
  } catch {
    throw new ProviderError("WAHA_CREDENTIALS_INVALID", false);
  }
}
