const detailPaths = { reservation: "reservations", client: "clients", room: "rooms" } as const;
export type DetailPage = { kind: keyof typeof detailPaths; id: string };

export function detailHref(kind: DetailPage["kind"], id: string): string {
  return `#/${detailPaths[kind]}/${encodeURIComponent(id)}`;
}

export function detailFromHash(hash: string): DetailPage | null {
  const match = /^#\/([^/]+)\/([^/]+)$/.exec(hash);
  if (!match) return null;
  const kind = (Object.keys(detailPaths) as DetailPage["kind"][]).find((key) => detailPaths[key] === match[1]);
  if (!kind) return null;
  try { return { kind, id: decodeURIComponent(match[2]!) }; }
  catch { return null; }
}

export function shouldOpenInApp(event: { button?: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }): boolean {
  return (event.button === undefined || event.button === 0) && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
