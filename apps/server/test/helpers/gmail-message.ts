export function decodeGmailMessage(raw: string) {
  const mime = Buffer.from(raw, "base64url").toString("utf8");
  const [headers = "", body = ""] = splitPart(mime);
  const boundary = headers.match(/^Content-Type: multipart\/alternative; boundary="([^"]+)"/m)?.[1];
  const parts = boundary ? body.split(`--${boundary}`).slice(1, -1) : [mime];
  const content = new Map(parts.map((part) => {
    const [partHeaders, encoded] = splitPart(part);
    const type = partHeaders.match(/^Content-Type: ([^;\r\n]+)/m)?.[1];
    return [type, partHeaders.includes("Content-Transfer-Encoding: base64") ? Buffer.from(encoded, "base64").toString("utf8") : encoded];
  }));
  return { headers, html: content.get("text/html") ?? "", text: content.get("text/plain") ?? "" };
}

function splitPart(part: string): [string, string] {
  const [headers = "", ...body] = part.split("\r\n\r\n");
  return [headers, body.join("\r\n\r\n")];
}
