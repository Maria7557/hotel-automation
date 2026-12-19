import { ArrowLeft } from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import { actionStyles } from "@/components/actionStyles";
import { uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { Pressable } from "@/monitoring/Pressable";
import { RoomCapacityRuleForm } from "./RoomCapacityRuleForm";

export function AutomaticOfferRulesScreen({ demo, onBack }: { demo: boolean; onBack: () => void }) {
  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, styles.content]} keyboardShouldPersistTaps="handled">
    <View style={styles.heading}>
      <Pressable signalAction="ui.AutomaticOfferRulesScreen.onBack.press" signalPlacement="AutomaticOfferRulesScreen"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={20} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h1, styles.grow]}>{t("Room Prefference Rules")}</Text>
    </View>
    <RoomCapacityRuleForm demo={demo} section="priorities" />
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 920, alignSelf: "center", paddingTop: theme.spacing[6], gap: theme.spacing[4] },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  grow: { flex: 1 },
});
