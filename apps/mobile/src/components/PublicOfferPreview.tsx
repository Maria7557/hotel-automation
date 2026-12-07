import { useState } from "react";
import { Linking, View } from "react-native";
import { ExternalLink } from "lucide-react-native";
import type { TemplateLanguage } from "@hotel/contracts";
import type { PublicOfferPreviewHotel, PublicOfferPreviewSelection } from "@hotel/templates";
import { authErrorMessage, scopedApiClient } from "../api/client";
import { t } from "../i18n";
import { monitoredAction } from "../monitoring/actions";
import { Button, InlineState } from "./ui";

export type PublicOfferPreviewProps = {
  selection: PublicOfferPreviewSelection;
  title: string;
  hotel: PublicOfferPreviewHotel;
  demo: boolean;
  onLanguageChange: (language: TemplateLanguage) => void;
};

export function PublicOfferPreview({ selection, demo }: PublicOfferPreviewProps) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = monitoredAction("action.PublicOfferPreview.open", "PublicOfferPreview.open", async (signalScope) => {
    setOpening(true);
    setError(null);
    try {
      const url = await scopedApiClient(signalScope).getPublicOfferPreviewUrl(selection, demo);
      await Linking.openURL(url);
    } catch (error) {
      signalScope.fail(error);
      setError(authErrorMessage(error));
    } finally {
      setOpening(false);
    }
  });
  return <View style={{ gap: 8 }}>
    <Button signalAction="ui.PublicOfferPreview.open.press" signalPlacement="PublicOfferPreview.open"
      variant="secondary" icon={ExternalLink} loading={opening} onPress={() => void open()}>{t("Open guest page preview")}</Button>
    {error ? <InlineState tone="danger">{error}</InlineState> : null}
  </View>;
}
