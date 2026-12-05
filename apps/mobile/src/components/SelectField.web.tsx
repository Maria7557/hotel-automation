import { translateLabel } from "../i18n";
import { useId } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { SelectFieldProps } from "./SelectField";
import { actions } from "../monitoring/actions";

export function SelectField({ label, value, options, onChange, disabled = false, error }: SelectFieldProps) {
  const errorId = useId();
  return <View style={styles.wrap}>
    <Text style={styles.label}>{translateLabel(label)}</Text>
    <View>
      <select aria-label={translateLabel(label)} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} value={value} disabled={disabled} onChange={(event) => actions.run("ui.select.change", "SelectField.web", () => onChange(event.currentTarget.value), "manual")}
        onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }} onKeyUp={(event) => { if (event.key === "Escape") event.stopPropagation(); }} style={{
        appearance: "none", boxSizing: "border-box", minHeight: theme.controls.inputHeight, width: "100%", minWidth: 0,
        paddingBlock: 0, paddingInlineStart: theme.spacing[4], paddingInlineEnd: theme.spacing[8] + theme.spacing[1], textOverflow: "ellipsis",
        border: `${error ? 2 : 1}px solid ${error ? theme.colors.danger : theme.colors.borderStrong}`, borderRadius: theme.radii.md,
        backgroundColor: theme.colors.surface, color: theme.colors.text, fontFamily: `${theme.typography.body.fontFamily}, sans-serif`,
        fontSize: theme.typography.body.fontSize, lineHeight: `${theme.typography.body.lineHeight}px`,
      }}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      <View aria-hidden style={styles.chevron}><ChevronDown size={18} color={theme.colors.textMuted} /></View>
    </View>
    {error ? <Text nativeID={errorId} accessibilityRole="alert" style={styles.error}>{translateLabel(error)}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: theme.spacing[2] },
  label: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  chevron: { position: "absolute", top: 0, bottom: 0, end: theme.spacing[4], justifyContent: "center", pointerEvents: "none" },
  error: { ...theme.typography.caption, color: theme.colors.danger },
});
