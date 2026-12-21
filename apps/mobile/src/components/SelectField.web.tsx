import { translateLabel } from "../i18n";
import { useId } from "react";
import { Text, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import { theme } from "@hotel/design";
import { SelectMenu, type SelectFieldProps } from "./SelectMenu";
import { selectStyles } from "./selectStyles";
import { actions } from "../monitoring/actions";

export function SelectField(props: SelectFieldProps) {
  if (props.roomTitles) return <SelectMenu {...props} />;
  return <NativeWebSelect {...props} />;
}

function NativeWebSelect({ label, value, placeholder, options, onChange, toolbar = false, compact = false, filter = false, disabled = false, error }: SelectFieldProps) {
  const errorId = useId();
  const control = filter ? selectStyles.filter : toolbar ? selectStyles.toolbar : compact ? selectStyles.compact : selectStyles.field;
  const text = filter || toolbar ? selectStyles.toolbarValue : compact ? selectStyles.compactValue : selectStyles.value;
  return <View style={[selectStyles.wrap, compact && selectStyles.compactWrap, filter && selectStyles.filterWrap]}>
    {!toolbar && <Text style={selectStyles.label}>{translateLabel(label)}</Text>}
    <View>
      <select aria-label={translateLabel(label)} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} value={value} disabled={disabled} onChange={(event) => actions.run("ui.select.change", "SelectField.web", () => onChange(event.currentTarget.value), "manual")}
        onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }} onKeyUp={(event) => { if (event.key === "Escape") event.stopPropagation(); }} style={{
        appearance: "none", boxSizing: "border-box", minHeight: control.minHeight, width: "100%", minWidth: 0,
        paddingBlock: 0, paddingInlineStart: control.paddingHorizontal, paddingInlineEnd: control.paddingHorizontal + 20, textOverflow: "ellipsis",
        border: `${error ? 2 : 1}px solid ${error ? theme.colors.danger : control.borderColor}`, borderRadius: filter || compact ? theme.radii.sm : theme.radii.md,
        backgroundColor: theme.colors.surface, color: text.color, fontFamily: `${text.fontFamily}, sans-serif`,
        fontSize: text.fontSize, lineHeight: `${text.lineHeight}px`,
      }}>
        {placeholder && !options.some((option) => option.value === "") ? <option value="" disabled>{placeholder}</option> : null}
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <View aria-hidden style={{ position: "absolute", top: 0, bottom: 0, end: control.paddingHorizontal, justifyContent: "center", pointerEvents: "none" }}>
        <ChevronDown size={filter ? 16 : compact ? 14 : 18} color={theme.colors.textMuted} />
      </View>
    </View>
    {error ? <Text nativeID={errorId} accessibilityRole="alert" style={selectStyles.error}>{translateLabel(error)}</Text> : null}
  </View>;
}
