import { useEffect, useState } from "react";
import { ArrowDownWideNarrow, ArrowLeft, BedDouble, Filter, Repeat2, ShieldAlert, UsersRound, type LucideIcon } from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import { apiClient } from "@/api/client";
import { actionStyles } from "@/components/actionStyles";
import { Button, uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { Pressable } from "@/monitoring/Pressable";
import { href, type Navigate, type Page } from "@/navigation/routes";
import { automationSettingsStyles } from "./automationSettingsStyles";

const automaticStopPage = "settings/messages/rules/decline-rules";
const priorities = { exactCapacity: 1, largerRoom: 2, roomScore: 1 };

function RuleHeading({ priority, title, icon: Icon }: { priority: number; title: string; icon: LucideIcon }) {
  return <View style={automationSettingsStyles.heading}>
    <View aria-hidden style={automationSettingsStyles.icon}><Icon size={theme.controls.helperIconSize} color={theme.colors.action} /></View>
    <View style={styles.ruleHeading}>
      <Text style={styles.priority}>{t("Priority level {{number}}", { number: priority })}</Text>
      <Text accessibilityRole="header" style={automationSettingsStyles.ruleTitle}>{t(title)}</Text>
    </View>
  </View>;
}

export function AutomaticOfferRulesScreen({ demo, onBack, navigate }: { demo: boolean; onBack: () => void; navigate: Navigate }) {
  const [firstRoomId, setFirstRoomId] = useState<string>();
  useEffect(() => {
    if (demo) return;
    let active = true;
    void apiClient.listRooms().then(([room]) => {
      if (active) setFirstRoomId(room?.id);
    }).catch(() => { if (active) setFirstRoomId(undefined); });
    return () => { active = false; };
  }, [demo]);
  const roomSettingsPage: Page = !demo && firstRoomId ? { kind: "room", id: firstRoomId, view: "edit" } : "settings/rooms";

  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, automationSettingsStyles.content]} keyboardShouldPersistTaps="handled">
    <View style={automationSettingsStyles.heading}>
      <Pressable signalAction="ui.AutomaticOfferRulesScreen.onBack.press" signalPlacement="AutomaticOfferRulesScreen"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={theme.controls.helperIconSize} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h2, automationSettingsStyles.grow]}>{t("Room Preference Rules")}</Text>
    </View>
    <View style={[uiStyles.card, automationSettingsStyles.section]}>
      <View style={automationSettingsStyles.heading}>
        <View aria-hidden style={automationSettingsStyles.icon}>
          <Filter size={theme.controls.helperIconSize} color={theme.colors.action} />
        </View>
        <Text accessibilityRole="header" style={[automationSettingsStyles.sectionTitle, automationSettingsStyles.grow]}>{t("Filter")}</Text>
      </View>
      <RuleHeading priority={priorities.exactCapacity} title="Fit guest count to room capacity" icon={UsersRound} />
      <View style={styles.rule}>
        <RuleHeading priority={priorities.largerRoom} title="Propose other room" icon={Repeat2} />
        <View style={styles.link}><Button href={href(automaticStopPage)} variant="secondary" size="compact" icon={BedDouble}
          signalAction="ui.AutomaticOfferRulesScreen.capacityLimits.press" signalPlacement="AutomaticOfferRulesScreen"
          onPress={() => navigate(automaticStopPage)}>{t("Fewer guests than capacity")}</Button></View>
      </View>
      <View style={styles.rule}>
        <View style={styles.link}><Button href={href(automaticStopPage)} variant="secondary" size="compact" icon={ShieldAlert}
          signalAction="ui.AutomaticOfferRulesScreen.automaticStop.press" signalPlacement="AutomaticOfferRulesScreen"
          onPress={() => navigate(automaticStopPage)}>{t("If no room fits, stop")}</Button></View>
      </View>
    </View>
    <View style={[uiStyles.card, automationSettingsStyles.section]}>
      <View style={automationSettingsStyles.heading}>
        <View aria-hidden style={automationSettingsStyles.icon}>
          <ArrowDownWideNarrow size={theme.controls.helperIconSize} color={theme.colors.action} />
        </View>
        <Text accessibilityRole="header" style={[automationSettingsStyles.sectionTitle, automationSettingsStyles.grow]}>{t("Sorting")}</Text>
      </View>
      <RuleHeading priority={priorities.roomScore} title="Room priority score (P)" icon={BedDouble} />
      <Text style={automationSettingsStyles.body}>{t("Rooms with the highest score are proposed first within each filter level.")}</Text>
      <View style={styles.link}><Button href={href(roomSettingsPage)} variant="secondary" size="compact"
        signalAction="ui.AutomaticOfferRulesScreen.roomSettings.press" signalPlacement="AutomaticOfferRulesScreen"
        onPress={() => navigate(roomSettingsPage)}>{t("Room settings")}</Button></View>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  rule: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing[3], gap: theme.spacing[3] },
  ruleHeading: { flex: 1, gap: theme.spacing[1] },
  priority: { ...theme.typography.captionMedium, color: theme.colors.textMuted },
  link: { alignSelf: "flex-start" },
});
