import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CalendarDays } from "lucide-react-native";
import { formatPickerDay, isPickerDay, theme } from "@hotel/design";
import { DatePicker } from "../components/DatePicker";
import { selectStyles } from "../components/selectStyles";
import { locale, t, translateLabel } from "../i18n";
import { Pressable } from "../monitoring/Pressable";

export type FilterDateFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  initialDate?: string | undefined;
  today?: string;
  error?: string | undefined;
  disabled?: boolean;
};

export function FilterDateField({ label, value, onChange, initialDate, today, error, disabled = false }: FilterDateFieldProps) {
  const [open, setOpen] = useState(false);
  const title = translateLabel(label);
  const valid = isPickerDay(value);
  const text = valid ? formatPickerDay(value, locale()) : t("Select date");
  return <View style={selectStyles.wrap}>
    <Text style={selectStyles.label}>{title}</Text>
    <Pressable signalPlacement="FilterDateField.open" accessibilityRole="button" accessibilityLabel={title}
      accessibilityValue={{ text }} accessibilityState={{ disabled, expanded: open }} aria-invalid={Boolean(error)}
      disabled={disabled} onPress={() => setOpen(true)}
      style={({ pressed }) => [selectStyles.trigger, selectStyles.field, styles.input, (pressed || open) && styles.active,
        error && styles.invalid, disabled && styles.disabled]}>
      <Text style={[selectStyles.value, !valid && styles.placeholder]} numberOfLines={1} adjustsFontSizeToFit>{text}</Text>
      <CalendarDays size={18} color={theme.colors.action} />
    </Pressable>
    {error ? <Text accessibilityRole="alert" style={selectStyles.error}>{translateLabel(error)}</Text> : null}
    {open && !disabled && <DatePicker label={title} value={value} today={today} initialDate={initialDate} clearable
      onSelect={(date) => { setOpen(false); onChange(date); }} onClose={() => setOpen(false)} />}
  </View>;
}

const styles = StyleSheet.create({
  input: { paddingHorizontal: theme.spacing[3], gap: theme.spacing[1] },
  active: { borderColor: theme.colors.action },
  placeholder: { color: theme.colors.textMuted },
  invalid: { borderColor: theme.colors.danger },
  disabled: { opacity: 0.6 },
});
