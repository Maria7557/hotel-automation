import { StyleSheet } from "react-native";
import { theme } from "@hotel/design";

export const compactFilterSize = { width: 60, minHeight: 36 } as const;

export const selectStyles = StyleSheet.create({
  wrap: { gap: theme.spacing[2] },
  compactWrap: { width: compactFilterSize.width, gap: theme.spacing[1] },
  filterWrap: { gap: theme.spacing[1] },
  label: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  trigger: {
    flexDirection: "row", alignItems: "center", gap: theme.spacing[2],
    borderWidth: 1, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface,
  },
  field: { minHeight: theme.controls.inputHeight, paddingHorizontal: theme.spacing[4], borderColor: theme.colors.borderStrong },
  compact: { minHeight: compactFilterSize.minHeight, paddingHorizontal: theme.spacing[2],
    borderColor: theme.colors.borderStrong, borderRadius: theme.radii.sm },
  filter: { minHeight: theme.controls.minTarget, paddingHorizontal: theme.spacing[3],
    borderColor: theme.colors.borderStrong, borderRadius: theme.radii.sm },
  // Match a bordered toolbar containing the previous and next action buttons.
  toolbar: { minHeight: theme.controls.actionSize + 2, paddingHorizontal: theme.spacing[3], borderColor: theme.colors.border },
  value: { ...theme.typography.body, color: theme.colors.text, flex: 1 },
  compactValue: { ...theme.typography.captionMedium, color: theme.colors.text, flex: 1 },
  toolbarValue: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flex: 1 },
  popup: { position: "absolute", flexGrow: 0, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, elevation: 5,
    shadowColor: "#142132", shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } },
  error: { ...theme.typography.caption, color: theme.colors.danger },
});
