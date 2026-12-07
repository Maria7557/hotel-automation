import { expirationSettingsSchema, offerSettingsSchema } from "@hotel/contracts";
import type { StoredOfferSettings } from "../repositories/types.js";

export function expirationSettingsFromStorage(settings: StoredOfferSettings = {}) {
  return settings.expirations ?? expirationSettingsSchema.parse({ offerLinkHours: settings.proposalDeadlineHours });
}

export function offerSettingsFromStorage(settings: StoredOfferSettings) {
  const { expirations, paymentAvailability: _paymentAvailability, ...offerSettings } = settings;
  return offerSettingsSchema.parse({
    ...offerSettings,
    proposalDeadlineHours: expirations?.offerLinkHours ?? offerSettings.proposalDeadlineHours,
  });
}
