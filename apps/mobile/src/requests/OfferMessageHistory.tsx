import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronUp, Mail } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import type { HotelEmailTemplateKind, MessageTemplateReference, OfferMessageHistoryEntry } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { DetailLink } from "../components/DetailLink";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { messageTemplateId } from "../navigation/detail-href";
import { offerMessageHistoryEvents } from "./offer-message-history-events";
import { formatTimestamp } from "./presentation";

const templateNames: Record<HotelEmailTemplateKind, string> = {
  stay_proposal: "Stay proposal",
  offer_review_reminder: "Reminder to review your offer",
  payment_link: "Payment link",
  payment_reminder: "Payment reminder",
  bank_transfer_confirmation: "Bank transfer confirmation",
  hotel_payment_request: "Payment request",
  inquiry_confirmation: "Inquiry confirmation",
  new_request_notification: "New request",
};

export function OfferMessageHistory({ history, onOpenTemplate }: {
  history: OfferMessageHistoryEntry[];
  onOpenTemplate: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const events = expanded ? offerMessageHistoryEvents(history) : [];
  return <View style={styles.history}>
    <Pressable signalAction="ui.OfferMessageHistory.expand.press" signalPlacement="OfferMessageHistory.expand"
      accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={styles.toggle}>
      <Text style={styles.heading}>{t("History")}</Text>
      <Chevron size={18} color={theme.colors.textMuted} />
    </Pressable>
    {expanded ? <View style={styles.messages}>
      {events.length ? events.map(({ latest, email, whatsapp }) => {
        const name = email?.subject ?? t(templateNames[latest.template.kind]);
        const templates = [email?.template, whatsapp?.template].filter((template) => template !== undefined);
        return <View key={latest.id} style={styles.message}>
          <View style={styles.title}>
            {templates.map(({ channel }) => <ChannelIcon key={channel} channel={channel} size={16} />)}
            <Text style={styles.name}>{name}</Text>
          </View>
          <Text style={styles.meta}>{formatTimestamp(latest.sentAt)}</Text>
          <View style={styles.links}>
            {templates.map((template) => {
              const { channel } = template;
              const templateId = messageTemplateId(template);
              const label = t("View {{v0}} template for {{v1}}", { v0: channel === "email" ? t("Email") : "WhatsApp", v1: name });
              return <DetailLink key={templateId} kind="messageTemplate" id={templateId} label={label} onOpen={() => onOpenTemplate(templateId)} style={styles.linkTarget}>
                <Text numberOfLines={1} style={styles.link}>{t("View template")}</Text>
                <ChannelIcon channel={channel} size={14} />
              </DetailLink>;
            })}
          </View>
        </View>;
      }) : <Text style={styles.meta}>{t("No messages have been sent for this offer.")}</Text>}
    </View> : null}
  </View>;
}

function ChannelIcon({ channel, size }: { channel: MessageTemplateReference["channel"]; size: number }) {
  if (channel === "email") return <Mail size={size} color={theme.colors.action} />;
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={theme.colors.action} strokeWidth={2} strokeLinejoin="round">
    <Path d="M3 21l1.5-4A9 9 0 1 1 8 20z" />
    <Path d="M8 8c0 4 4 8 8 8l1-2-3-1.5-1 1a7 7 0 0 1-2.5-2.5l1-1L10 7z" fill={theme.colors.action} strokeWidth={1} />
  </Svg>;
}

const styles = StyleSheet.create({
  history: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  toggle: { minHeight: theme.controls.minTarget, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[2] },
  heading: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  messages: { gap: theme.spacing[2] },
  message: { gap: theme.spacing[1], backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.md, padding: theme.spacing[3] },
  title: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1] },
  name: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1 },
  meta: { ...theme.typography.caption, color: theme.colors.textSecondary },
  links: { flexDirection: "row", gap: theme.spacing[3] },
  linkTarget: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1], minHeight: theme.controls.minTarget, flexShrink: 1 },
  link: { ...theme.typography.caption, color: theme.colors.action, textDecorationLine: "underline", flexShrink: 1 },
});
