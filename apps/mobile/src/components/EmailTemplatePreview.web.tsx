import type { HotelEmailTemplate } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { t } from "../i18n";

export function EmailTemplatePreview({ template }: { template: HotelEmailTemplate }) {
  const [height, setHeight] = useState(200);
  const resizeObserver = useRef<ResizeObserver | null>(null);
  useEffect(() => () => resizeObserver.current?.disconnect(), []);

  const onLoad = (event: SyntheticEvent<HTMLIFrameElement>) => {
    resizeObserver.current?.disconnect();
    const body = event.currentTarget.contentDocument?.body;
    if (!body) return;
    const measure = () => setHeight(Math.ceil(body.getBoundingClientRect().height) + 1);
    resizeObserver.current = new ResizeObserver(measure);
    resizeObserver.current.observe(body);
    measure();
  };

  const markup = template.html.replace(/(<a) href="[^"]*"/g, "$1");
  const document = markup.startsWith("<!doctype html>") ? markup
    : `<!doctype html><html><body style="margin:0;padding:16px;box-sizing:border-box;font:14px/1.5 Arial,sans-serif;overflow-wrap:anywhere">${markup}</body></html>`;

  return <iframe title={t("Email preview")} srcDoc={document} sandbox="allow-same-origin" onLoad={onLoad}
    style={{ display: "block", width: "100%", height, border: 0, borderRadius: theme.radii.md, background: theme.colors.surfaceMuted }} />;
}
