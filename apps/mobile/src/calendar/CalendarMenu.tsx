import type { ComponentRef, Ref } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, type LucideIcon } from "lucide-react-native";
import { theme } from "@hotel/design";
import { actionStyles } from "../components/actionStyles";
import { selectStyles } from "../components/selectStyles";
import { Tooltip } from "../components/Tooltip";
import { useDropdown } from "../components/useDropdown";
import { Pressable } from "../monitoring/Pressable";

type ControlProps = {
  icon: LucideIcon;
  label: string;
  placement: string;
  active?: boolean;
};

export function CalendarIconButton({ icon: Icon, label, placement, active, expanded, selected, onPress, ref }: ControlProps & {
  expanded?: boolean;
  selected?: boolean;
  onPress: () => void;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}) {
  return <Tooltip content={label} preferBelow passive>{({ triggerProps, dismiss }) => <Pressable ref={ref}
    onHoverIn={expanded ? undefined : triggerProps.onHoverIn} onHoverOut={triggerProps.onHoverOut}
    signalPlacement={placement} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ expanded, selected }} aria-expanded={expanded} {...(selected !== undefined && { "aria-pressed": selected })}
    onPress={() => { dismiss(); onPress(); }}
    style={({ pressed }) => [actionStyles.iconButton, styles.trigger, (expanded || selected || active || pressed) && styles.active]}>
    <Icon pointerEvents="none" size={theme.controls.actionIconSize} color={expanded || selected || active ? theme.colors.actionPressed : theme.colors.text} />
  </Pressable>}</Tooltip>;
}

export function CalendarMenu<T extends string>({ label, value, options, onChange, ...control }: ControlProps & {
  value: T | T[];
  options: { value: T; label: string }[];
  onChange: (choice: T) => void;
}) {
  const menu = useDropdown({ menuWidth: 240 });
  const multiple = Array.isArray(value);
  const selected = (choice: T) => multiple ? value.includes(choice) : value === choice;
  const summary = options.filter((option) => selected(option.value)).map((option) => option.label).join(", ");
  return <>
    <CalendarIconButton {...control} label={summary ? label + " · " + summary : label}
      ref={menu.trigger} expanded={menu.open} onPress={menu.toggle} />
    {menu.popup((dropdown, close) =>
      <ScrollView pointerEvents="auto" keyboardShouldPersistTaps="handled" accessibilityLabel={label} onAccessibilityEscape={close}
        style={[styles.menu, dropdown]}>
        {options.map((option) => {
          const checked = selected(option.value);
          return <Pressable key={option.value} signalPlacement={control.placement + ".option"}
            accessibilityRole={multiple ? "checkbox" : "radio"} accessibilityLabel={option.label} accessibilityState={{ checked }}
            onPress={() => {
              onChange(option.value);
              if (!multiple) close();
            }}
            style={({ pressed }) => [styles.option, (pressed || (!multiple && checked)) && styles.highlight]}>
            {multiple && <View style={[styles.box, checked && styles.checked]}>
              {checked && <Check size={15} color={theme.colors.onAction} />}
            </View>}
            <Text style={selectStyles.value}>{option.label}</Text>
            {!multiple && checked && <Check size={18} color={theme.colors.action} />}
          </Pressable>;
        })}
      </ScrollView>)}
  </>;
}

const styles = StyleSheet.create({
  trigger: { padding: 0, borderRadius: theme.radii.md, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  active: { backgroundColor: theme.colors.actionTint, borderColor: theme.colors.actionAccent },
  menu: { position: "absolute", flexGrow: 0, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.border, elevation: 5, shadowColor: "#142132", shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 8, minHeight: 48 },
  highlight: { backgroundColor: theme.colors.actionTint },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1, borderColor: theme.colors.borderStrong, alignItems: "center", justifyContent: "center" },
  checked: { backgroundColor: theme.colors.actionFill, borderColor: theme.colors.actionAccent },
});
