// Mail clients can turn visible contact details into links without an anchor.
// Insert invisible breaks while keeping the displayed wording and punctuation.
const linkBreak = "\u200B";
const linkLikeText = /(?:[a-z][a-z\d+.-]*:\/\/|mailto:|tel:)|@(?=[\p{L}\d-]+\.)|[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.[\p{L}]{2,}/giu;

export function emailDisplayText(text: string): string {
  return text.replace(linkLikeText, (value) => value.replace(/[@.:/]/g, (separator) => separator + linkBreak));
}

export function emailDisplayPhone(phone: string): string {
  return phone.replace(/\d(?=[\s().-]*\d)/g, "$&" + linkBreak);
}

export function emailDisplayHtml(html: string): string {
  // Layout fragments use trusted tags and escaped text. Leave attributes intact.
  return html.replace(/(<[^>]+>)|[^<]+/g, (part, tag) => tag ? part : emailDisplayText(part));
}
