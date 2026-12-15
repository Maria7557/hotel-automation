import { forwardRef, useRef, type ComponentRef } from "react";
import { Platform, RefreshControl as NativeRefreshControl, StyleSheet, Switch as NativeSwitch, TextInput as NativeTextInput, type RefreshControlProps, type SwitchProps, type TextInputProps } from "react-native";
import { theme } from "@hotel/design";
import { actions } from "./actions";

type Placement = { signalPlacement?: string };
const switchColors = {
  trackColor: { false: theme.colors.borderStrong, true: theme.colors.actionAccent },
  ...(Platform.OS === "web" && { activeThumbColor: theme.colors.onStrong }),
};

export function Switch({ onValueChange, signalPlacement = "ui.Switch", ...props }: SwitchProps & Placement) {
  return <NativeSwitch {...switchColors} {...props} onValueChange={onValueChange ? (value) => actions.run("ui.switch.change", signalPlacement, () => onValueChange(value), "manual") : undefined} />;
}
export function RefreshControl({ onRefresh, signalPlacement = "ui.RefreshControl", ...props }: RefreshControlProps & Placement) {
  return <NativeRefreshControl {...props} onRefresh={onRefresh ? () => actions.run("ui.list.refresh", signalPlacement, () => onRefresh(), "manual") : undefined} />;
}
// Record a committed edit, never keystrokes, text, lengths, or native event data.
export const TextInput = forwardRef<ComponentRef<typeof NativeTextInput>, TextInputProps & Placement>(function MonitoredTextInput({ multiline, style, placeholderTextColor = theme.colors.textMuted, onChangeText, onEndEditing, onSubmitEditing, signalPlacement = "ui.TextInput", ...props }, ref) {
  const edited = useRef(false);
  return <NativeTextInput {...props} ref={ref}
    multiline={multiline}
    placeholderTextColor={placeholderTextColor}
    style={[styles.input, multiline ? styles.multiline : styles.singleLine, style]}
    onChangeText={(value) => { edited.current = true; onChangeText?.(value); }}
    onEndEditing={(event) => {
      if (edited.current) { edited.current = false; return actions.run("ui.field.commit", signalPlacement, () => onEndEditing?.(event), "manual"); }
      return onEndEditing?.(event);
    }}
    onSubmitEditing={(event) => { edited.current = false; return actions.run("ui.field.submit", signalPlacement, () => onSubmitEditing?.(event), "manual"); }} />;
});

const styles = StyleSheet.create({
  input: { ...theme.typography.body, color: theme.colors.text, minWidth: 0, includeFontPadding: false },
  singleLine: { paddingVertical: 0, textAlignVertical: "center" },
  multiline: { paddingVertical: theme.spacing[3], textAlignVertical: "top" },
});
