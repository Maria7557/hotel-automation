import { RoomTitle } from "../components/RoomTitle";
import { staffRoomName } from "../i18n/room-name";
import { t, translateLabel, getLanguage } from "../i18n";
import { validationMessage } from "@hotel/i18n";

import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { BedDouble, CalendarDays, Check, ChevronDown, Users } from "lucide-react-native";
import { clientFiltersSchema } from "@hotel/contracts/clients";
import { theme } from "@hotel/design";
import type { ClientFilterOptions, ClientFilters } from "../api/types";
import { Button, Field, InlineState } from "../components/ui";
import { selectStyles } from "../components/selectStyles";
import { useDropdown } from "../components/useDropdown";
import { boardOptions, statusOptions } from "./filter-summary";
import { FilterDateField } from "./FilterDateField";

type Draft = Partial<Record<keyof ClientFilters, string>>;
type Props = { filters: ClientFilters; options: ClientFilterOptions; optionsLoading: boolean; optionsError: boolean; onRetryOptions: () => void; onApply: (filters: ClientFilters) => void };

export function ClientFilterPanel({ filters, options, optionsLoading, optionsError, onRetryOptions, onApply }: Props) {
  const [draft, setDraft] = useState<Draft>(() => Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, String(value)])));
  const [errors, setErrors] = useState<Draft>({});
  const update = (key: keyof ClientFilters, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors({});
  };
  const apply = () => {
    const result = clientFiltersSchema.safeParse(Object.fromEntries(Object.entries(draft).filter(([, value]) => value?.trim() !== "")));
    if (!result.success) {
      setErrors(Object.fromEntries(result.error.issues.map((issue) => [issue.path[0], issue.code === "custom" ? validationMessage(getLanguage(), issue) : String(issue.path[0]).includes("From") || String(issue.path[0]).includes("To") ? t("Enter a valid date.") : t("Enter a whole number from 0 to 1000.")])));
      return;
    }
    onApply(result.data);
  };
  const dateRange = (from: "stayFrom" | "addedFrom", to: "stayTo" | "addedTo", fromLabel: string, toLabel: string) => <View style={styles.row}>
    <View style={styles.column}><FilterDateField label={fromLabel} value={draft[from] ?? ""} onChange={(value) => update(from, value)} error={errors[from]} /></View>
    <View style={styles.column}><FilterDateField label={toLabel} value={draft[to] ?? ""} initialDate={draft[from]} onChange={(value) => update(to, value)} error={errors[to]} /></View>
  </View>;
  const countRange = (label: string, min: keyof ClientFilters, max: keyof ClientFilters) => <View style={styles.range}>
    <Text style={styles.label}>{translateLabel(label)}</Text>
    <View style={styles.row}>
      <View style={styles.column}><Field label={t("{{v0}} · minimum", { v0: label })} placeholder={t("Any")} value={draft[min] ?? ""} onChangeText={(value) => update(min, value)} keyboardType="number-pad" maxLength={4} error={errors[min]} /></View>
      <View style={styles.column}><Field label={t("{{v0}} · maximum", { v0: label })} placeholder={t("Any")} value={draft[max] ?? ""} onChangeText={(value) => update(max, value)} keyboardType="number-pad" maxLength={4} error={errors[max]} /></View>
    </View>
  </View>;
  const choice = (key: keyof ClientFilters, label: string, items: Array<{ value: string; label: string }>) => <ChoiceField roomTitles={key === "roomId"} label={translateLabel(label)} value={draft[key] ?? ""} options={items} onChange={(value) => update(key, value)} />;
  return <View style={styles.panel}>
    <View style={styles.sections}>
      <View style={styles.section}>
        <View style={styles.sectionTitle}><CalendarDays size={18} color={theme.colors.action} /><Text style={styles.sectionText}>{t("Request")}</Text></View>
        {dateRange("stayFrom", "stayTo", t("Stay from"), t("Stay until"))}
        {countRange(t("Total guests"), "minGuests", "maxGuests")}
        {choice("status", t("Request status"), statusOptions)}
        <View style={styles.sectionTitle}><BedDouble size={18} color={theme.colors.textMuted} /><Text style={styles.label}>{t("Room & board")}</Text></View>
        {optionsLoading ? <View style={styles.loading}><ActivityIndicator color={theme.colors.action} /><Text style={styles.hint}>{t("Loading rooms and languages…")}</Text></View> : null}
        {optionsError ? <><InlineState tone="danger">{t("Could not load rooms and languages.")}</InlineState><Button signalAction="ui.ClientFilterPanel.onRetryOptions.press" signalPlacement="ClientFilterPanel.onRetryOptions" variant="tertiary" onPress={onRetryOptions}>{t("Retry filter options")}</Button></> : null}
        {choice("roomId", t("Room category"), options.rooms.map((room) => ({ value: room.id, label: `${staffRoomName(room)}${room.archived ? t(" (archived)") : ""}` })))}
        {choice("mealPlan", t("Board basis"), boardOptions)}
        {countRange(t("Nights"), "minNights", "maxNights")}
      </View>
      <View style={styles.section}>
        <View style={styles.sectionTitle}><Users size={18} color={theme.colors.action} /><Text style={styles.sectionText}>{t("Guests")}</Text></View>
        <Text style={styles.hint}>{t("Total guests includes adults and children across all rooms in a request. Use the same minimum and maximum for an exact count.")}</Text>
        {countRange(t("Adults"), "minAdults", "maxAdults")}
        {countRange(t("Children"), "minChildren", "maxChildren")}
      </View>
      <View style={styles.section}>
        <Text style={styles.sectionText}>{t("Contact details")}</Text>
        {choice("source", t("Contact source"), [{ value: "inquiry", label: t("From request") }, { value: "manual", label: t("Added manually") }])}
        {choice("locale", t("Language"), options.locales.map((locale) => ({ value: locale, label: languageLabel(locale) })))}
        {choice("contact", t("Contact method"), [{ value: "email", label: t("Has email") }, { value: "phone", label: t("Has phone") }, { value: "both", label: t("Has email & phone") }])}
        {choice("reservations", t("Request history"), [{ value: "with", label: t("With requests") }, { value: "without", label: t("No requests") }])}
        {errors.reservations ? <Text style={styles.error}>{errors.reservations}</Text> : null}
        {choice("notes", t("Client notes"), [{ value: "with", label: t("Has notes") }, { value: "without", label: t("No notes") }])}
        {dateRange("addedFrom", "addedTo", t("Added from (UTC)"), t("Added until (UTC)"))}
      </View>
    </View>
    <View style={styles.footer}>
      {Object.keys(errors).length ? <Text accessibilityRole="alert" style={styles.error}>{t("Check the highlighted fields before applying.")}</Text> : null}
      <View style={styles.row}><View style={styles.column}><Button signalAction="ui.ClientFilterPanel.setDraft.press" signalPlacement="ClientFilterPanel.setDraft" variant="tertiary" onPress={() => { setDraft({}); setErrors({}); }}>{t("Reset filters")}</Button></View><View style={styles.column}><Button signalAction="ui.ClientFilterPanel.apply.press" signalPlacement="ClientFilterPanel.apply" onPress={apply}>{t("Apply filters")}</Button></View></View>
    </View>
  </View>;
}

function languageLabel(locale: string) {
  try { return `${new Intl.DisplayNames([getLanguage()], { type: "language" }).of(locale)} (${locale})`; } catch { return locale; }
}

function ChoiceField({ label, value, options, onChange, roomTitles }: { roomTitles?: boolean; label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void }) {
  const menu = useDropdown({ fieldHeight: 240 });
  const items = [{ value: "", label: t("Any") }, ...options];
  const selectedLabel = t(items.find((item) => item.value === value)?.label ?? value);
  return <View style={styles.choice}>
    <Text style={styles.label}>{translateLabel(label)}</Text>
    <Pressable ref={menu.trigger} signalAction="ui.ChoiceField.setOpen.press" signalPlacement="ChoiceField.setOpen" accessibilityRole="button"
      accessibilityLabel={`${label}: ${selectedLabel}`} accessibilityState={{ expanded: menu.open }} onPress={menu.toggle} style={styles.select}>
      <RoomTitle roomId={roomTitles ? value : undefined} name={selectedLabel} style={[styles.selectText, !value && styles.hint]} />
      <ChevronDown size={18} color={theme.colors.textMuted} />
    </Pressable>
    {menu.popup((position, close) =>
      <ScrollView pointerEvents="auto" style={[selectStyles.popup, position]} keyboardShouldPersistTaps="handled" onAccessibilityEscape={close}>
        {items.map((item) => <Pressable signalAction="ui.ChoiceField.onChange.press" signalPlacement="ChoiceField.onChange"
          key={item.value} accessibilityRole="radio" accessibilityState={{ checked: item.value === value }}
          accessibilityLabel={`${label}: ${t(item.label)}`} onPress={() => { close(); onChange(item.value); }}
          style={[styles.option, item.value === value && styles.optionSelected]}>
          <RoomTitle roomId={roomTitles ? item.value : undefined} name={translateLabel(item.label)} style={styles.selectText} />
          {item.value === value && <Check size={18} color={theme.colors.action} />}
        </Pressable>)}
      </ScrollView>)}
  </View>;
}

const styles = StyleSheet.create({
  panel: { marginTop: 12, padding: 16, gap: 16, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md },
  sections: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 24 },
  section: { flexBasis: 300, flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 16 }, sectionTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionText: { ...theme.typography.bodySmallMedium, color: theme.colors.text }, hint: { ...theme.typography.caption, color: theme.colors.textMuted },
  row: { flexDirection: "row", gap: 12 }, column: { flex: 1, minWidth: 0 }, range: { gap: 10 }, label: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  choice: { gap: 8 }, select: { minHeight: theme.controls.inputHeight, borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: theme.radii.md, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  selectText: { ...theme.typography.bodySmall, color: theme.colors.text, flex: 1 },
  option: { minHeight: theme.controls.minTarget, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 8 }, optionSelected: { backgroundColor: theme.colors.actionTint },
  loading: { flexDirection: "row", alignItems: "center", gap: 8 }, footer: { gap: 10, borderTopWidth: 1, borderColor: theme.colors.border, paddingTop: 16 }, error: { ...theme.typography.caption, color: theme.colors.danger },
});
