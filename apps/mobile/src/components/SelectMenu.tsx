import { RoomTitle } from "./RoomTitle";
import { translateLabel } from "../i18n";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { Check, ChevronDown } from "lucide-react-native";
import { theme } from "@hotel/design";
import { selectStyles } from "./selectStyles";

export type SelectFieldProps = {
  label: string;
  value: string;
  placeholder?: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  toolbar?: boolean;
  roomTitles?: boolean;
  disabled?: boolean;
  error?: string | undefined;
};

export function SelectMenu({ label, value, placeholder, options, onChange, toolbar = false, roomTitles = false, disabled = false, error }: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const selectedLabel = options.find((option) => option.value === value)?.label ?? (value || placeholder || "");
  return <View style={selectStyles.wrap}>
    {!toolbar && <Text style={selectStyles.label}>{translateLabel(label)}</Text>}
    <Pressable signalAction="ui.SelectField.setOpen.press" signalPlacement="SelectField.setOpen" accessibilityRole="button"
      accessibilityLabel={`${label}: ${selectedLabel}`} accessibilityState={{ disabled, expanded: open }} disabled={disabled}
      onPress={() => setOpen((current) => !current)}
      style={[selectStyles.trigger, toolbar ? selectStyles.toolbar : selectStyles.field, error && styles.invalid]}>
      <RoomTitle roomId={roomTitles ? value : undefined} name={selectedLabel} style={toolbar ? selectStyles.toolbarValue : selectStyles.value} lines={toolbar ? 1 : undefined} />
      <ChevronDown size={toolbar ? 18 : 20} color={theme.colors.textMuted} />
    </Pressable>
    {open && !disabled ? <ScrollView nestedScrollEnabled style={styles.options} keyboardShouldPersistTaps="handled">{options.map((option) => <Pressable signalAction="ui.SelectField.onChange.press" signalPlacement="SelectField.onChange" key={option.value} accessibilityRole="radio" accessibilityLabel={`${label}: ${option.label}`} accessibilityState={{ checked: value === option.value }} onPress={() => { onChange(option.value); setOpen(false); }} style={[styles.option, value === option.value && styles.selected]}>
      <RoomTitle roomId={roomTitles ? option.value : undefined} name={option.label} style={selectStyles.value} />{value === option.value ? <Check size={20} color={theme.colors.action} /> : null}
    </Pressable>)}</ScrollView> : null}
    {error ? <Text accessibilityRole="alert" style={selectStyles.error}>{translateLabel(error)}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  invalid: { borderColor: theme.colors.danger, borderWidth: 2 },
  options: { maxHeight: 240, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md },
  option: { minHeight: theme.controls.minTarget, flexDirection: "row", alignItems: "center", padding: theme.spacing[3], gap: theme.spacing[2] }, selected: { backgroundColor: theme.colors.actionTint },
});
