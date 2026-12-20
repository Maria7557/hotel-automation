import { useState, type ReactNode } from "react";
import { ArrowDownWideNarrow, ArrowLeft, ChevronRight, Filter, ShieldAlert, type LucideIcon } from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import type { Room } from "@/api/types";
import { actionStyles } from "@/components/actionStyles";
import { NavigationLink } from "@/components/NavigationLink";
import { uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { Pressable } from "@/monitoring/Pressable";
import { href, type Navigate, type Page } from "@/navigation/routes";
import { automationSettingsStyles as shared } from "./automationSettingsStyles";
import { CustomRoomCases } from "./CustomRoomCases";

const automaticStopPage = "settings/messages/rules/decline-rules";
const priorities = { exactCapacity: 1, largerRoom: 2, roomScore: 1 };

function SectionHeading({ title, icon: Icon }: { title: string; icon: LucideIcon }) {
  return <View style={shared.heading}>
    <View aria-hidden style={shared.icon}><Icon size={16} color={theme.colors.action} /></View>
    <Text accessibilityRole="header" style={shared.ruleTitle}>{t(title)}</Text>
  </View>;
}

function Rule({ priority, title, description, action }: {
  priority: number; title: string; description: string; action?: ReactNode;
}) {
  return <View style={styles.rule}>
    <Text accessibilityLabel={t("Priority level {{number}}", { number: priority })} style={styles.priority}>{priority}</Text>
    <View style={styles.ruleCopy}>
      <Text style={styles.ruleLabel}>{t(title)}</Text>
      <Text style={shared.body}>{t(description)}</Text>
      {action}
    </View>
  </View>;
}

function RuleLink({ page, label, signalAction, navigate }: { page: Page; label: string; signalAction: string; navigate: Navigate }) {
  return <NavigationLink href={href(page)} accessibilityRole="link" signalAction={signalAction}
    signalPlacement="AutomaticOfferRulesScreen" onPress={() => navigate(page)} style={styles.link}>
    <Text style={styles.linkLabel}>{t(label)}</Text>
    <ChevronRight aria-hidden size={14} color={theme.colors.action} />
  </NavigationLink>;
}

export function AutomaticOfferRulesScreen({ demo, onBack, navigate }: { demo: boolean; onBack: () => void; navigate: Navigate }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const firstRoomId = rooms[0]?.id;
  const roomSettingsPage: Page = !demo && firstRoomId ? { kind: "room", id: firstRoomId, view: "edit" } : "settings/rooms";

  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, shared.content]} keyboardShouldPersistTaps="handled">
    <View style={shared.heading}>
      <Pressable signalAction="ui.AutomaticOfferRulesScreen.onBack.press" signalPlacement="AutomaticOfferRulesScreen"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={theme.controls.helperIconSize} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h3, shared.grow]}>{t("Room Preference Rules")}</Text>
    </View>
    <CustomRoomCases demo={demo} onRooms={setRooms} stopLink={<RuleLink page={automaticStopPage}
      label="If no room is available for the custom case, stop" signalAction="ui.AutomaticOfferRulesScreen.customCasesStop.press" navigate={navigate} />} />
    <View style={[uiStyles.card, shared.section]}>
      <SectionHeading title="Filter rooms" icon={Filter} />
      <Rule priority={priorities.exactCapacity} title="Exact capacity"
        description="First, look for a room with exactly enough places for the guests." />
      <Rule priority={priorities.largerRoom} title="Larger room within capacity limits"
        description="If there is no exact match, try a room with spare places."
        action={<RuleLink page={automaticStopPage} label="Capacity limits in Automatic Stop"
          signalAction="ui.AutomaticOfferRulesScreen.capacityLimits.press" navigate={navigate} />} />
      <View style={[shared.heading, styles.outcome]}>
        <ShieldAlert aria-hidden size={16} color={theme.colors.textMuted} />
        <RuleLink page={automaticStopPage} label="If no room fits, stop"
          signalAction="ui.AutomaticOfferRulesScreen.automaticStop.press" navigate={navigate} />
      </View>
    </View>
    <View style={[uiStyles.card, shared.section]}>
      <SectionHeading title="Sort matching rooms" icon={ArrowDownWideNarrow} />
      <Rule priority={priorities.roomScore} title="Room priority score (P)" description="Within each filter level, offer the highest-scoring room first."
        action={<RuleLink page={roomSettingsPage} label="Edit room priority score"
          signalAction="ui.AutomaticOfferRulesScreen.roomSettings.press" navigate={navigate} />} />
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  rule: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[2] },
  ruleLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  ruleCopy: { flex: 1, minWidth: 0, gap: theme.spacing[1] },
  priority: { ...theme.typography.captionMedium, width: 24, textAlign: "center", color: theme.colors.textMuted },
  link: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: theme.spacing[1], minHeight: 28 },
  linkLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.action, flexShrink: 1, textDecorationLine: "underline" },
  outcome: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing[2] },
});
