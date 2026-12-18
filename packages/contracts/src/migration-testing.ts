import { z } from "zod";

const email = z.string().trim().email().max(320);
const phone = z.string().trim().transform((value) => value.replace(/[\s().-]/g, "").replace(/^00/, "+"))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/));

export const migrationTestingSettingsSchema = z.discriminatedUnion("enabled", [
  z.object({ enabled: z.literal(true), email, phone }),
  z.object({ enabled: z.literal(false), email: email.nullable(), phone: phone.nullable() }),
]);

export type MigrationTestingSettings = z.infer<typeof migrationTestingSettingsSchema>;

export const defaultMigrationTestingSettings: MigrationTestingSettings = { enabled: false, email: null, phone: null };

export function guestDeliveryRecipient<T extends string | null>(
  channel: "email" | "whatsapp",
  recipient: T,
  settings: MigrationTestingSettings | null | undefined,
): T | string {
  if (!settings?.enabled) return recipient;
  return channel === "email" ? settings.email : settings.phone;
}
