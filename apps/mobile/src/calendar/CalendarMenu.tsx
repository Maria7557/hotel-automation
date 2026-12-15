import { useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Check, type LucideIcon } from "lucide-react-native";
import { theme } from "@hotel/design";
import { actionStyles } from "../components/actionStyles";
import { selectStyles } from "../components/selectStyles";
import { Tooltip } from "../components/Tooltip";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { pickerDropdown } from "./picker-dropdown";

type ControlProps = {
  icon: LucideIcon;
  label: string;
  placement: string;
  active?: boolean;
};

type Dropdown = ReturnType<typeof pickerDropdown>;

export function CalendarButton({ icon: Icon, label, placement, active, menuWidth, children }: ControlProps & {
  menuWidth?: number;
  children: (dropdown: Dropdown, close: () => void) => ReactNode;
}) {
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [dropdown, setDropdown] = useState<Dropdown | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    trigger.current?.measureInWindow((x, y, w, h) => {
      setDropdown(pickerDropdown({ x, y, width: w, height: h }, { width, height }, menuWidth));
    });
  }, [open, width, height, menuWidth]);

  function close() {
    setOpen(false);
    setDropdown(null);
    trigger.current?.focus();
  }

  return <>
    <Tooltip content={label}>{({ triggerProps }) => <Pressable ref={trigger}
      onHoverIn={triggerProps.onHoverIn} onHoverOut={triggerProps.onHoverOut}
      signalPlacement={placement} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }}
      onPress={() => setOpen(true)}
      style={({ pressed }) => [actionStyles.iconButton, styles.trigger, (open || active || pressed) && styles.active]}>
      <Icon size={theme.controls.actionIconSize} color={open || active ? theme.colors.actionPressed : theme.colors.text} />
    </Pressable>}</Tooltip>
    {open && dropdown && children(dropdown, close)}
  </>;
}

export function CalendarMenu<T extends string>({ label, value, options, onChange, ...control }: ControlProps & {
  value: T | T[];
  options: { value: T; label: string }[];
  onChange: (choice: T) => void;
}) {
  const multiple = Array.isArray(value);
  const selected = (choice: T) => multiple ? value.includes(choice) : value === choice;
  const summary = options.filter((option) => selected(option.value)).map((option) => option.label).join(", ");
  return <CalendarButton {...control} label={summary ? label + " · " + summary : label} menuWidth={240}>
    {(dropdown, close) => <Modal visible transparent onRequestClose={close}>
      <Pressable signalPlacement={control.placement + ".dismiss"} accessibilityRole="button" accessibilityLabel={t("Close")}
        style={StyleSheet.absoluteFill} onPress={close} />
      <ScrollView keyboardShouldPersistTaps="handled" accessibilityLabel={label} onAccessibilityEscape={close}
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
      </ScrollView>
    </Modal>}
  </CalendarButton>;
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
