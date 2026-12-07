import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronUp, Mail, MessageCircle } from "lucide-react-native";
import type { HotelEmailTemplateKind, OfferMessageHistoryEntry } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { DetailLink } from "../components/DetailLink";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { messageTemplateId } from "../navigation/detail-href";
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
  mail_connection_confirmation: "Your hotel mail connection is ready",
};

export function OfferMessageHistory({ history, onOpenTemplate }: {
  history: OfferMessageHistoryEntry[];
  onOpenTemplate: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <View style={styles.history}>
    <Pressable signalAction="ui.OfferMessageHistory.expand.press" signalPlacement="OfferMessageHistory.expand"
      accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={styles.toggle}>
      <Text style={styles.heading}>{t("History")}</Text>
      <Chevron size={18} color={theme.colors.textMuted} />
    </Pressable>
    {expanded ? <View style={styles.messages}>
      {history.length ? history.map(({ id, template, sentAt, subject, recipient }) => {
        const Icon = template.channel === "email" ? Mail : MessageCircle;
        const channel = template.channel === "email" ? t("Email") : "WhatsApp";
        const name = subject ?? t(templateNames[template.kind]);
        const templateId = messageTemplateId(template);
        return <View key={id} style={styles.message}>
          <Icon size={16} color={theme.colors.action} />
          <View style={styles.details}>
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.meta}>{channel} · {formatTimestamp(sentAt)}</Text>
            <Text style={styles.meta}>{recipient}</Text>
            <DetailLink kind="messageTemplate" id={templateId} label={t("View template for {{v0}}", { v0: name })} onOpen={() => onOpenTemplate(templateId)} style={styles.linkTarget}>
              <Text style={styles.link}>{t("View template")}</Text>
            </DetailLink>
          </View>
        </View>;
      }) : <Text style={styles.meta}>{t("No messages have been sent for this offer.")}</Text>}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  history: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  toggle: { minHeight: theme.controls.minTarget, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[2] },
  heading: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  messages: { gap: theme.spacing[2] },
  message: { flexDirection: "row", gap: theme.spacing[2], alignItems: "flex-start", backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.md, padding: theme.spacing[3] },
  details: { flex: 1, gap: theme.spacing[1] },
  name: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  meta: { ...theme.typography.caption, color: theme.colors.textSecondary },
  linkTarget: { alignSelf: "flex-start", justifyContent: "center", minHeight: theme.controls.minTarget },
  link: { ...theme.typography.bodySmallMedium, color: theme.colors.action, textDecorationLine: "underline" },
});
