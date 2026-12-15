import { useRef, useState, type ComponentRef } from "react";
import { Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Check, ChevronDown } from "lucide-react-native";
import { theme } from "@hotel/design";
import { selectStyles } from "../components/selectStyles";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { stayTypes, toggleType, type StayType } from "./schedule";

export function StayTypeFilter({ value, onChange }: { value: StayType[]; onChange: (selection: StayType[]) => void }) {
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const { width, height } = useWindowDimensions();
  const [anchor, setAnchor] = useState<{ x: number; bottom: number; width: number } | null>(null);
  const summary = value.length ? value.map((type) => t(type)).join(", ") : t("All");
  const menuWidth = Math.min(width - 24, Math.max(212, anchor?.width ?? 0));
  const close = () => { setAnchor(null); trigger.current?.focus(); };
  return <>
    <Pressable ref={trigger} signalPlacement="StayTypeFilter.open" accessibilityRole="button"
      accessibilityLabel={t("Stay type") + " · " + summary} accessibilityState={{ expanded: !!anchor }}
      onPress={() => trigger.current?.measureInWindow((x, y, w, h) => setAnchor({ x, bottom: y + h, width: w }))}
      style={[selectStyles.trigger, selectStyles.toolbar]}>
      <Text style={selectStyles.toolbarValue} numberOfLines={2}>{value.length ? summary : t("All stay types")}</Text>
      <ChevronDown size={18} color={theme.colors.textMuted} />
    </Pressable>
    {anchor ? <Modal visible transparent onRequestClose={close}>
      <Pressable signalPlacement="StayTypeFilter.dismiss" accessibilityRole="button" accessibilityLabel={t("Close")}
        style={StyleSheet.absoluteFill} onPress={close} />
      <ScrollView keyboardShouldPersistTaps="handled" style={[styles.menu, {
        left: Math.max(12, Math.min(anchor.x, width - menuWidth - 12)), width: menuWidth,
        top: Math.max(12, Math.min(anchor.bottom + 4, height - 220)), maxHeight: height - 24,
      }]}>
        {(["All", ...stayTypes] as const).map((type) => {
          const checked = type === "All" ? !value.length : value.includes(type);
          return <Pressable key={type} signalPlacement="StayTypeFilter.option" accessibilityRole="checkbox"
            accessibilityLabel={t(type)} accessibilityState={{ checked }} onPress={() => onChange(toggleType(value, type))}
            style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
            <View style={[styles.box, checked && styles.checked]}>
              {checked ? <Check size={15} color={theme.colors.onAction} /> : null}
            </View>
            <Text style={selectStyles.value}>{t(type)}</Text>
          </Pressable>;
        })}
      </ScrollView>
    </Modal> : null}
  </>;
}

const styles = StyleSheet.create({
  menu: { position: "absolute", flexGrow: 0, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.borderStrong, elevation: 5, shadowColor: "#142132", shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 48 },
  pressed: { backgroundColor: theme.colors.actionTint },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1, borderColor: theme.colors.borderStrong, alignItems: "center", justifyContent: "center" },
  checked: { backgroundColor: theme.colors.actionFill, borderColor: theme.colors.actionAccent },
});
