import type { ComponentProps } from "react";
import { StyleSheet, Text } from "react-native";
import { Plus } from "lucide-react-native";
import { theme } from "@hotel/design";
import { NavigationLink } from "./NavigationLink";
import { actionStyles } from "./actionStyles";

type Props = Pick<ComponentProps<typeof NavigationLink>, "href" | "onPress" | "signalAction" | "signalPlacement" | "accessibilityLabel"> & {
  label: string;
};

export function CreateActionLink({ label, accessibilityLabel = label, ...props }: Props) {
  return <NavigationLink {...props} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
    <Plus size={theme.controls.actionIconSize} color={theme.colors.text} />
    <Text style={styles.label}>{label}</Text>
  </NavigationLink>;
}

const styles = StyleSheet.create({
  button: {
    ...actionStyles.control,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    outlineColor: theme.colors.textSecondary,
    outlineOffset: 2,
  },
  label: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  pressed: { opacity: 0.7 },
});
