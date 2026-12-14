import { hotelEmailTemplateKinds, hotelWhatsAppTemplateKinds, templateLanguages, type MessageTemplateReference } from "@hotel/contracts";

const detailPaths = { reservation: "reservations", scheduleItem: "schedule", client: "clients", room: "rooms", messageTemplate: "message-templates" } as const;
export type DetailPage = { [K in keyof typeof detailPaths]: { kind: K; id: string } }[keyof typeof detailPaths];

export function messageTemplateId({ channel, kind, language }: MessageTemplateReference) {
  return `${channel}:${kind}:${language}`;
}

export function messageTemplateFromId(id: string): MessageTemplateReference | null {
  const [channel, kind, rawLanguage, ...extra] = id.split(":");
  const language = templateLanguages.find((value) => value === rawLanguage);
  if (!language || extra.length) return null;
  if (channel === "email") {
    const emailKind = hotelEmailTemplateKinds.find((value) => value === kind);
    return emailKind ? { channel, kind: emailKind, language } : null;
  }
  if (channel === "whatsapp") {
    const whatsappKind = hotelWhatsAppTemplateKinds.find((value) => value === kind);
    return whatsappKind ? { channel, kind: whatsappKind, language } : null;
  }
  return null;
}

export function detailHref(kind: DetailPage["kind"], id: string): string {
  return `#/${detailPaths[kind]}/${encodeURIComponent(id)}`;
}

export function detailFromHash(hash: string): DetailPage | null {
  const match = /^#\/([^/]+)\/([^/]+)$/.exec(hash);
  if (!match) return null;
  const kind = (Object.keys(detailPaths) as DetailPage["kind"][]).find((key) => detailPaths[key] === match[1]);
  if (!kind) return null;
  try {
    const id = decodeURIComponent(match[2]!);
    return kind === "messageTemplate" && !messageTemplateFromId(id) ? null : { kind, id };
  }
  catch { return null; }
}

export function shouldOpenInApp(event: { button?: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }): boolean {
  return (event.button === undefined || event.button === 0) && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
