import { z } from "zod";

export const bankTransferSettingsSchema = z.object({
  beneficiary: z.string().trim().min(1).max(160),
  iban: z.string().transform((value) => value.replace(/\s/g, "").toUpperCase())
    .pipe(z.string().regex(/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/))
    .refine((value) => {
      const rearranged = value.slice(4) + value.slice(0, 4);
      const digits = rearranged.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
      return BigInt(digits) % 97n === 1n;
    }, "Enter a valid IBAN."),
  bic: z.string().trim().toUpperCase().regex(/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/).or(z.literal("")),
  bank: z.string().trim().max(200),
  businessDays: z.number().int().min(1).max(30),
  referencePrefix: z.string().trim().max(100),
});

export const paypalConnectionInputSchema = z.object({
  environment: z.enum(["sandbox", "live"]),
  clientId: z.string().trim().min(1).max(256),
  clientSecret: z.string().trim().min(1).max(256),
  merchantId: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,32}$/),
  webhookId: z.string().trim().regex(/^[A-Za-z0-9-]{1,64}$/),
});

export const paypalPaymentEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const paypalEmailInputSchema = z.object({ paymentEmail: paypalPaymentEmailSchema });
export const paypalSetupInputSchema = z.union([paypalEmailInputSchema, paypalConnectionInputSchema]);

export type BankTransferSettings = z.infer<typeof bankTransferSettingsSchema>;
export type PayPalConnectionInput = z.infer<typeof paypalConnectionInputSchema>;
export type PayPalSetupInput = z.infer<typeof paypalSetupInputSchema>;
export type PayPalMode = "email" | "business";
export type PaymentMethodsSettings = {
  bankTransfer: BankTransferSettings | null;
  paypal: Omit<PayPalConnectionInput, "clientSecret"> | null;
  paypalBusiness?: Omit<PayPalConnectionInput, "clientSecret">;
  paypalWebhookUrl: string;
  paypalPaymentEmail?: string;
  paypalMode?: PayPalMode;
};
