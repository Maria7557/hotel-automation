const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (character) => HTML_ENTITIES[character] ?? character);
}

export function emailLink(email: string, label = email, style?: string): string {
  const address = encodeURIComponent(email).replace("%40", "@");
  return `<a href="mailto:${escapeHtml(address)}"${style ? ` style="${escapeHtml(style)}"` : ""}>${escapeHtml(label)}</a>`;
}

export function safeHeaderText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

export function standaloneEmailSubject(value: string): string {
  return safeHeaderText(value).replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i, "");
}

export function requirePublicOfferUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("publicOfferUrl must be an absolute HTTP(S) URL");
  }

  const languageOnlyQuery = url.searchParams.size === 1 && ["en", "it"].includes(url.searchParams.get("lang") ?? "");
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username !== "" ||
    url.password !== "" ||
    (url.search !== "" && !languageOnlyQuery) ||
    url.hash !== ""
  ) {
    throw new Error("publicOfferUrl must use an opaque path with only an optional supported language, without credentials or hash");
  }
  return url.toString();
}

export function requireAcceptActionPath(value: string): string {
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("?") ||
    value.includes("#") ||
    value.includes("\\") ||
    /[\u0000-\u0020\u007f]/.test(value)
  ) {
    throw new Error("acceptActionPath must be a same-origin path without query or hash");
  }
  return value;
}

export function safeImageUrl(value: string | null | undefined, mediaBaseUrl?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (mediaBaseUrl && ["http:", "https:"].includes(url.protocol) && /^\/media\/[0-9a-f-]+\.(?:jpg|png|webp)$/.test(url.pathname)) {
      const base = new URL(mediaBaseUrl);
      const legacyOspioUpload = url.hostname === "hotel.chatsocials.app" && base.hostname === "ospio.online";
      if (base.protocol === "https:" && (legacyOspioUpload || (url.host === base.host && url.protocol === "http:"))) {
        return new URL(url.pathname, base).href;
      }
      if (url.protocol === "http:" && url.origin === base.origin) return url.pathname;
    }
    if (url.protocol === "https:") return url.toString();
    return null;
  } catch {
    return null;
  }
}

export function safeWebsiteUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}
