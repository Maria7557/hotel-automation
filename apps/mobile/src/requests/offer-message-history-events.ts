import type { OfferMessageHistoryEntry } from "@hotel/contracts";

type HistoryEvent = {
  latest: OfferMessageHistoryEntry;
  email?: OfferMessageHistoryEntry;
  whatsapp?: OfferMessageHistoryEntry;
};

export function offerMessageHistoryEvents(history: readonly OfferMessageHistoryEntry[]): HistoryEvent[] {
  const events: HistoryEvent[] = [];
  const unmatched = new Map<string, HistoryEvent>();
  const newestFirst = [...history].sort((a, b) => b.sentAt.localeCompare(a.sentAt));

  for (const entry of newestFirst) {
    const { channel, kind } = entry.template;
    const key = `${kind}:${entry.groupId ?? ""}`;
    const event = unmatched.get(key);
    if (event && !event[channel]) {
      event[channel] = entry;
      unmatched.delete(key);
    } else {
      const next = { latest: entry, [channel]: entry };
      events.push(next);
      unmatched.set(key, next);
    }
  }
  return events;
}
