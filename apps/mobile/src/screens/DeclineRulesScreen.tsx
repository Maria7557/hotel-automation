import { ArrowLeft } from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import { actionStyles } from "@/components/actionStyles";
import { uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { Pressable } from "@/monitoring/Pressable";
import { declineRuleSections } from "@/requests/automatic-offer-review";

export function DeclineRulesScreen({ onBack }: { onBack: () => void }) {
  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, styles.content]}>
    <View style={styles.heading}>
      <Pressable signalAction="ui.DeclineRulesScreen.onBack.press" signalPlacement="DeclineRulesScreen.onBack"
        accessibilityRole="button" accessibilityLabel={t("Back to requests")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={20} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={uiStyles.h1}>{t("Rules for Decline")}</Text>
    </View>
    <Text style={uiStyles.body}>{t("Ospio flags a request for staff review when it cannot prepare an offer or confirm that it was sent automatically.")}</Text>
    {declineRuleSections.map(({ title, description, reasons }) => <View key={title} style={[uiStyles.card, styles.section]}>
      <Text accessibilityRole="header" style={uiStyles.h3}>{t(title)}</Text>
      {description ? <Text style={uiStyles.body}>{t(description)}</Text> : null}
      <View accessibilityRole="list" style={styles.reasons}>
        {reasons.map((reason) => <View key={reason} accessibilityRole="listitem" style={styles.reason}>
          <Text aria-hidden style={uiStyles.body}>•</Text>
          <Text style={[uiStyles.body, styles.reasonText]}>{t(reason)}</Text>
        </View>)}
      </View>
    </View>)}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 920, alignSelf: "center", paddingTop: theme.spacing[6], gap: theme.spacing[4] },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  section: { gap: theme.spacing[3] },
  reasons: { gap: theme.spacing[2] },
  reason: { flexDirection: "row", gap: theme.spacing[2] },
  reasonText: { flex: 1 },
});
