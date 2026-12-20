import { useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react-native";
import { localToday, pickerStart, pickerView, theme, type PickerLevel } from "@hotel/design";
import type { AppDatePickerProps } from "../calendar/picker-dropdown";
import { locale, t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { actionStyles } from "./actionStyles";
import { Button } from "./ui";

export function DatePicker(props: AppDatePickerProps) {
  const { label, value, today = localToday(), clearable, dropdown, showNextMonth, onSelect, onClose } = props;
  const [cursor, setCursor] = useState(() => pickerStart(props));
  const [level, setLevel] = useState<PickerLevel>("day");
  const { primary, following, next: nextDate } = pickerView(cursor, level, locale(), showNextMonth);
  const sideBySide = Boolean(following && dropdown && dropdown.width >= 640);
  const arrow = (next: boolean) => {
    const target = next ? nextDate : primary.previous;
    const Icon = next ? ChevronRight : ChevronLeft;
    return <Pressable signalPlacement={next ? "DatePicker.next" : "DatePicker.previous"} accessibilityRole="button"
      disabled={!target} accessibilityLabel={t(next ? primary.nextLabel : primary.previousLabel)}
      onPress={() => target && setCursor(target)} style={[actionStyles.iconButton, !target && styles.disabled]}>
      <Icon size={20} color={theme.colors.text} />
    </Pressable>;
  };
  const renderGrid = (page: typeof primary) => <>
    {level === "day" && <View style={styles.row}>
      {page.weekdays.map((day) => <Text style={styles.weekday} key={day}>{day}</Text>)}
    </View>}
    {Array.from({ length: page.cells.length / page.columns }, (_, row) => <View style={styles.row} key={row}>
      {page.cells.slice(row * page.columns, (row + 1) * page.columns).map((cell, index) => {
        if (!cell || (following && cell.outside)) return <View style={styles.cell} key={index} />;
        const selected = page.matches(cell.value, value);
        const current = page.matches(cell.value, today);
        return <Pressable key={cell.value} accessibilityRole="button" signalPlacement="DatePicker.select"
          accessibilityLabel={current && level === "day" ? t("Today") + ", " + cell.label : cell.label}
          accessibilityState={{ selected }} onPress={() => {
            if (level === "day") onSelect(cell.value);
            else { setCursor(cell.value); setLevel(page.down); }
          }} style={({ pressed }) => [styles.cell, level !== "day" && styles.choice, pressed && styles.pressed, selected && styles.selected]}>
          <Text style={[styles.text, cell.outside && styles.outside, current && styles.current, selected && styles.selectedText]}>{cell.text}</Text>
          {current && <View style={[styles.dot, selected && styles.selectedDot]} />}
        </Pressable>;
      })}
    </View>)}
  </>;
  const panel = <ScrollView onAccessibilityEscape={onClose} style={[styles.panel, sideBySide && styles.widePanel, dropdown && styles.dropdown, dropdown]} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    {!dropdown && <View style={[styles.row, styles.header]}>
      <CalendarDays size={18} color={theme.colors.action} />
      <Text accessibilityRole="header" style={styles.label}>{label}</Text>
      <Pressable accessibilityRole="button" signalPlacement="DatePicker.close" accessibilityLabel={t("Close")}
        onPress={onClose} style={actionStyles.iconButton}><X size={20} color={theme.colors.textSecondary} /></Pressable>
    </View>}
    <View style={following && (sideBySide ? styles.sideBySide : styles.stackedMonths)}>
      <View style={sideBySide && styles.month}>
        <View style={styles.row}>
          {arrow(false)}
          <Pressable signalPlacement="DatePicker.level" accessibilityRole="button" accessibilityLabel={primary.title}
            style={styles.title} onPress={() => setLevel(level === "year" ? "day" : primary.up)}>
            <Text accessibilityLiveRegion="polite" style={styles.titleText}>{primary.title}</Text>
            {level !== "year" && <ChevronDown size={16} color={theme.colors.text} />}
          </Pressable>
          {sideBySide ? <View style={styles.arrowSpace} /> : arrow(true)}
        </View>
        {renderGrid(primary)}
      </View>
      {following && <View style={sideBySide && styles.month}>
        <View style={[styles.row, styles.followingTitle]}>
          {sideBySide && <View style={styles.arrowSpace} />}
          <Text accessibilityRole="header" style={[styles.titleText, sideBySide && styles.centeredTitle]}>{following.title}</Text>
          {sideBySide && arrow(true)}
        </View>
        {renderGrid(following)}
      </View>}
    </View>
    <View style={[styles.row, styles.footer]}>
      {clearable && value ? <Button signalPlacement="DatePicker.clear" size="compact" variant="tertiary" onPress={() => onSelect("")}>{t("Clear date")}</Button> : null}
      <View style={styles.space} />
      <Button signalPlacement="DatePicker.today" size="compact" onPress={() => onSelect(today)}>{t("Today")}</Button>
    </View>
  </ScrollView>;
  if (dropdown) return panel;
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <Pressable signalPlacement="DatePicker.backdrop" accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
      {panel}
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  dropdown: { position: "absolute", borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.lg,
    elevation: 5, shadowColor: "#142132", shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 8, backgroundColor: "rgba(20,30,50,.32)" },
  panel: { flexGrow: 0, width: "100%", maxWidth: 384, maxHeight: "94%", borderRadius: theme.radii.xl, backgroundColor: theme.colors.surface },
  widePanel: { maxWidth: 660 },
  content: { padding: 12, paddingTop: 8 },
  sideBySide: { flexDirection: "row", gap: 12 },
  stackedMonths: { gap: 12 },
  month: { flex: 1 },
  followingTitle: { minHeight: theme.controls.minTarget, justifyContent: "center" },
  arrowSpace: { width: theme.controls.actionSize },
  centeredTitle: { flex: 1, textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  header: { gap: 8, paddingLeft: 8, paddingBottom: 6, marginBottom: 8, borderBottomWidth: 1, borderColor: theme.colors.border },
  label: { ...theme.typography.bodySmallMedium, flex: 1, color: theme.colors.textSecondary },
  title: { ...actionStyles.associated, minHeight: theme.controls.minTarget, flex: 1, justifyContent: "center" },
  titleText: { ...theme.typography.h4, color: theme.colors.text, textTransform: "capitalize" },
  weekday: { ...theme.typography.captionMedium, flex: 1, color: theme.colors.textMuted, lineHeight: 32, textAlign: "center" },
  cell: { flex: 1, minHeight: theme.controls.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.md },
  choice: { minHeight: 74 },
  text: { ...theme.typography.bodyMedium, color: theme.colors.text, textTransform: "capitalize" },
  outside: { color: theme.colors.textMuted },
  current: { color: theme.colors.actionPressed },
  dot: { position: "absolute", bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: theme.colors.actionPressed },
  pressed: { backgroundColor: theme.colors.actionTint },
  selected: { backgroundColor: theme.colors.actionPressed },
  selectedText: { color: theme.colors.onStrong },
  selectedDot: { backgroundColor: theme.colors.onStrong },
  disabled: { opacity: 0.35 },
  space: { flex: 1 },
  footer: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderColor: theme.colors.border },
});
