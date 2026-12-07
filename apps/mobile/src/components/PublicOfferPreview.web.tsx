import { useMemo, useRef, type SyntheticEvent } from "react";
import { templateLanguageFor } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { renderPublicOfferPreview } from "@hotel/templates";
import type { PublicOfferPreviewProps } from "./PublicOfferPreview";

export function PublicOfferPreview({ selection, title, hotel, onLanguageChange }: PublicOfferPreviewProps) {
  const previousFragment = useRef("");
  const document = useMemo(() => {
    const apiOrigin = process.env.EXPO_PUBLIC_API_URL;
    const markup = renderPublicOfferPreview(selection, hotel, apiOrigin);
    // Fragment-only links in an iframe's srcdoc otherwise target the app URL.
    return markup.replaceAll('href="#', 'href="about:srcdoc#');
  }, [selection, hotel]);
  const onLoad = ({ currentTarget }: SyntheticEvent<HTMLIFrameElement>) => {
    const frameDocument = currentTarget.contentDocument;
    const frameWindow = currentTarget.contentWindow;
    if (!frameDocument || !frameWindow) return;
    if (previousFragment.current) {
      frameWindow.location.hash = previousFragment.current;
      previousFragment.current = "";
    }
    frameDocument.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.href.startsWith("about:srcdoc#")) return;
      event.preventDefault();
      const language = link.closest(".guest-page-language") ? templateLanguageFor(link.lang) : undefined;
      if (!language) return;
      if (language === selection.language) {
        const menu = link.closest("details");
        if (menu) menu.open = false;
        return;
      }
      previousFragment.current = frameWindow.location.hash;
      onLanguageChange(language);
    });
  };
  return <iframe title={title} srcDoc={document} sandbox="allow-same-origin" onLoad={onLoad}
    style={{ display: "block", width: "100%", height: "min(72vh, 760px)", minHeight: 420, border: `1px solid ${theme.colors.border}`, borderRadius: theme.radii.lg, background: theme.colors.surfaceMuted, boxSizing: "border-box" }} />;
}
