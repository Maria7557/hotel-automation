import { ArrowLeft } from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import { actionStyles } from "@/components/actionStyles";
import { Button, uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { Pressable } from "@/monitoring/Pressable";
import { href, type Navigate } from "@/navigation/routes";
import { alternativeRuleSections, declineRuleSections } from "@/requests/automatic-offer-review";
import { RoomCapacityRuleForm } from "./RoomCapacityRuleForm";
import { automationSettingsStyles } from "./automationSettingsStyles";

export function OfferRuleGuideScreen({ alternative, demo, onBack, navigate }: {
  alternative: boolean; demo: boolean; onBack: () => void; navigate: Navigate;
}) {
  const sections = alternative ? alternativeRuleSections : declineRuleSections;
  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, automationSettingsStyles.content]} keyboardShouldPersistTaps="handled">
    <View style={automationSettingsStyles.heading}>
      <Pressable signalAction="ui.OfferRuleGuideScreen.onBack.press" signalPlacement="OfferRuleGuideScreen.onBack"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={theme.controls.helperIconSize} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h2, automationSettingsStyles.grow]}>{t(alternative ? "Rules for Alternative Proposition" : "Rules for Automatic stop")}</Text>
    </View>
    {alternative ? null : <>
      <Text style={automationSettingsStyles.body}>{t("Ospio flags a request for staff review when it cannot prepare an offer or confirm that it was sent automatically.")}</Text>
      <RoomCapacityRuleForm demo={demo} navigate={navigate} />
    </>}
    {sections.map(({ title, icon: SectionIcon, description, reasons, link }) => <View key={title} style={[uiStyles.card, automationSettingsStyles.section]}>
      <View style={automationSettingsStyles.heading}>
        {SectionIcon ? <View aria-hidden style={automationSettingsStyles.icon}>
          <SectionIcon size={theme.controls.helperIconSize} color={theme.colors.action} />
        </View> : null}
        <Text accessibilityRole="header" style={[automationSettingsStyles.sectionTitle, automationSettingsStyles.grow]}>{t(title)}</Text>
      </View>
      {description ? <Text style={automationSettingsStyles.body}>{t(description)}</Text> : null}
      {reasons ? <View accessibilityRole="list" style={styles.reasons}>
        {reasons.map(({ label, icon: Icon }) => <View key={label} accessibilityRole="listitem" style={styles.reason}>
          <View aria-hidden style={automationSettingsStyles.icon}>
            <Icon size={theme.controls.helperIconSize} color={theme.colors.action} />
          </View>
          <Text style={[automationSettingsStyles.body, automationSettingsStyles.grow]}>{t(label)}</Text>
        </View>)}
      </View> : null}
      {link ? <View style={styles.link}>
        <Button href={href(link.page)} variant="secondary" size="compact"
          signalAction="ui.OfferRuleGuideScreen.openRule.press" signalPlacement="OfferRuleGuideScreen.openRule"
          onPress={() => navigate(link.page)}>{t(link.label)}</Button>
      </View> : null}
    </View>)}
  </ScrollView>;
}

const styles = StyleSheet.create({
  reasons: { gap: theme.spacing[2] },
  reason: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  link: { alignSelf: "flex-start" },
});
