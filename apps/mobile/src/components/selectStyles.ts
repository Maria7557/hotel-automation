import { StyleSheet } from "react-native";
import { theme } from "@hotel/design";

export const selectStyles = StyleSheet.create({
  wrap: { gap: theme.spacing[2] },
  label: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  trigger: {
    flexDirection: "row", alignItems: "center", gap: theme.spacing[2],
    borderWidth: 1, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface,
  },
  field: { minHeight: theme.controls.inputHeight, paddingHorizontal: theme.spacing[4], borderColor: theme.colors.borderStrong },
  // Match a bordered toolbar containing the previous and next action buttons.
  toolbar: { minHeight: theme.controls.actionSize + 2, paddingHorizontal: theme.spacing[3], borderColor: theme.colors.border },
  value: { ...theme.typography.body, color: theme.colors.text, flex: 1 },
  toolbarValue: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flex: 1 },
  error: { ...theme.typography.caption, color: theme.colors.danger },
});
