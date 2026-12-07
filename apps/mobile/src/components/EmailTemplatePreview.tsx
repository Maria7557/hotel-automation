import type { HotelEmailTemplate } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { StyleSheet, Text } from "react-native";

export function EmailTemplatePreview({ template }: { template: HotelEmailTemplate }) {
  return <Text selectable style={styles.preview}>{template.text}</Text>;
}

const styles = StyleSheet.create({
  preview: { ...theme.typography.bodySmall, color: theme.colors.text, backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.md, padding: theme.spacing[4] },
});
