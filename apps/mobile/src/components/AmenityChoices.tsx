import { Platform, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { theme } from "@hotel/design";
import { roomAmenityLabel } from "@hotel/i18n";
import { getLanguage } from "../i18n";
import { RoomFeatureIcon } from "./RoomFeatureIcon";
import { Pressable } from "../monitoring/Pressable";

type Props = {
  options: string[];
  selected: string[];
  onChange: (selection: string[]) => void;
  disabled?: boolean;
  limitReached?: boolean;
  placement: string;
};

export function AmenityChoices({ options, selected, onChange, disabled = false, limitReached, placement }: Props) {
  const language = getLanguage();
  return <View style={styles.choices}>
    {options.map((amenity) => {
      const checked = selected.includes(amenity);
      const blocked = disabled || (!!limitReached && !checked);
      const label = roomAmenityLabel(amenity, language);
      return <Pressable key={amenity} signalAction={`ui.${placement}.press`} signalPlacement={placement}
        accessibilityLabel={label} accessibilityState={{ checked, disabled: blocked }}
        accessibilityRole={Platform.OS === "web" ? "button" : "checkbox"}
        {...(Platform.OS === "web" && { "aria-pressed": checked })}
        disabled={blocked}
        onPress={() => onChange(checked ? selected.filter((value) => value !== amenity) : [...selected, amenity])}
        style={({ pressed }) => [styles.choice, checked && styles.selected, pressed && styles.pressed]}>
        <RoomFeatureIcon feature={amenity} color={checked ? theme.colors.onAction : theme.colors.textSecondary} />
        {checked && <Check size={15} color={theme.colors.onAction} />}
        <Text style={[styles.text, checked && styles.selectedText]}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  choices: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  choice: { minHeight: 42, maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: theme.spacing[1],
    borderRadius: theme.radii.pill, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[1] },
  selected: { backgroundColor: theme.colors.actionFill, borderColor: theme.colors.actionAccent },
  text: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary, minWidth: 0, flexShrink: 1 },
  selectedText: { color: theme.colors.onAction },
  pressed: { opacity: 0.65 },
});
