import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { templateLanguageFor } from "@hotel/contracts";
import { theme } from "@hotel/design";
import {
  guestOfferCountdownScriptTag, guestPhotoGalleryScriptTag, installGuestOfferCountdown,
  installGuestPhotoGalleries, renderPublicOfferPreview,
} from "@hotel/templates";
import type { PublicOfferPreviewProps } from "./PublicOfferPreview";
import { apiClient } from "../api/client";

export function PublicOfferPreview({ selection, title, hotel, demo, onLanguageChange }: PublicOfferPreviewProps) {
  const previousFragment = useRef("");
  const [cancellationPolicy, setCancellationPolicy] = useState(hotel.cancellationPolicy);
  useEffect(() => {
    let active = true;
    apiClient.getOfferSettings({ demo }).then((settings) => {
      if (active) setCancellationPolicy(settings.cancellationPolicy);
    }).catch(() => {
      if (active) setCancellationPolicy(hotel.cancellationPolicy);
    });
    return () => { active = false; };
  }, [demo, hotel.cancellationPolicy]);
  const document = useMemo(() => {
    const apiOrigin = process.env.EXPO_PUBLIC_API_URL;
    const markup = renderPublicOfferPreview(selection, { ...hotel, cancellationPolicy }, apiOrigin);
    // The parent initializes the gallery and countdown after the sandboxed preview loads.
    // Fragment-only links in an iframe's srcdoc otherwise target the app URL.
    return markup.replace(guestPhotoGalleryScriptTag, "").replace(guestOfferCountdownScriptTag, "")
      .replaceAll('href="#', 'href="about:srcdoc#');
  }, [selection, hotel, cancellationPolicy]);
  const onLoad = ({ currentTarget }: SyntheticEvent<HTMLIFrameElement>) => {
    const frameDocument = currentTarget.contentDocument;
    const frameWindow = currentTarget.contentWindow;
    if (!frameDocument || !frameWindow) return;
    installGuestPhotoGalleries(frameDocument);
    installGuestOfferCountdown(frameDocument);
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
