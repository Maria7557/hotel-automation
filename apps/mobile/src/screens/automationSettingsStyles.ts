import { StyleSheet } from "react-native";
import { theme } from "@hotel/design";

export const automationSettingsStyles = StyleSheet.create({
  content: { width: "100%", maxWidth: 920, alignSelf: "center", paddingTop: theme.spacing[4], gap: theme.spacing[3] },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  grow: { flex: 1 },
  section: { gap: theme.spacing[3] },
  sectionTitle: { ...theme.typography.h4, color: theme.colors.text },
  ruleTitle: { ...theme.typography.button, color: theme.colors.text },
  body: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  icon: {
    width: 24, height: 24, flexShrink: 0, alignItems: "center", justifyContent: "center",
    backgroundColor: theme.colors.actionTint, borderRadius: theme.radii.sm,
  },
});
