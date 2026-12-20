import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pencil, X } from "lucide-react-native";
import { hotelWeekdays, type HotelWeekday } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { scopedApiClient } from "../api/client";
import { actionStyles } from "../components/actionStyles";
import { Button, InlineState } from "../components/ui";
import { locale, t, translateLabel } from "../i18n";
import { monitoredAction } from "../monitoring/actions";
import { Pressable } from "../monitoring/Pressable";

export type AllowedCheckInDaysProps = {
  days: HotelWeekday[];
  demo: boolean;
  onSaved: (days: HotelWeekday[]) => void;
};

export function AllowedCheckInDays({ days, demo, onSaved }: AllowedCheckInDaysProps) {
  const [draft, setDraft] = useState<HotelWeekday[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = draft !== null;
  const daysDisabled = !editing || saving;
  const selectedDays = draft ?? days;
  const changed = hotelWeekdays.some((day) => selectedDays.includes(day) !== days.includes(day));
  const shortDay = new Intl.DateTimeFormat(locale(), { weekday: "short", timeZone: "UTC" });
  const fullDay = new Intl.DateTimeFormat(locale(), { weekday: "long", timeZone: "UTC" });

  const save = monitoredAction("action.AllowedCheckInDays.saveCheckInDays", "AllowedCheckInDays.saveCheckInDays", async (scope) => {
    if (!draft || !changed || saving) return;
    setSaving(true);
    setError(null);
    try {
      const next = demo ? draft : (await scopedApiClient(scope).updateHotel({ allowedCheckInDays: draft })).allowedCheckInDays;
      onSaved(next);
      setDraft(null);
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? translateLabel(cause.message) : t("Could not save allowed check-in days."));
    } finally {
      setSaving(false);
    }
  });

  return (
    <View style={styles.checkInSettings}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.settingTitle}>{t("Allowed check-in days")}</Text>
        <View style={styles.actions}>
          {editing ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Cancel")}
                accessibilityState={{ disabled: saving }}
                disabled={saving}
                signalAction="ui.AllowedCheckInDays.cancelEdit.press"
                signalPlacement="AllowedCheckInDays.cancelEdit"
                onPress={() => {
                  setDraft(null);
                  setError(null);
                }}
                style={({ pressed }) => [actionStyles.iconButton, pressed && styles.pressed]}
              >
                <X size={theme.controls.actionIconSize} color={theme.colors.textSecondary} aria-hidden />
              </Pressable>
              <Button
                size="compact"
                signalAction="ui.AllowedCheckInDays.saveCheckInDays.press"
                signalPlacement="AllowedCheckInDays.saveCheckInDays"
                onPress={() => void save()}
                loading={saving}
                disabled={!changed}
              >
                {t("Save changes")}
              </Button>
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Edit")}
              signalAction="ui.AllowedCheckInDays.editCheckInDays.press"
              signalPlacement="AllowedCheckInDays.editCheckInDays"
              onPress={() => {
                setDraft(days);
                setSaved(false);
              }}
              style={({ pressed }) => [actionStyles.iconButton, pressed && styles.pressed]}
            >
              <Pencil size={theme.controls.actionIconSize} color={theme.colors.action} aria-hidden />
            </Pressable>
          )}
        </View>
      </View>
      <View style={styles.weekdayRow}>
        {hotelWeekdays.map((day) => {
          const selected = selectedDays.includes(day);
          const date = Date.UTC(2026, 0, 4 + day);
          return (
            <Pressable
              key={day}
              accessibilityRole="checkbox"
              accessibilityLabel={fullDay.format(date)}
              aria-checked={selected}
              accessibilityState={{ disabled: daysDisabled }}
              disabled={daysDisabled}
              hitSlop={4}
              signalAction="ui.AllowedCheckInDays.toggleCheckInDay.press"
              signalPlacement="AllowedCheckInDays.allowedCheckInDays"
              onPress={() => {
                setDraft((current) => current && hotelWeekdays.filter((weekday) =>
                  weekday === day ? !current.includes(weekday) : current.includes(weekday)));
                setError(null);
              }}
              style={({ pressed }) => [styles.weekday, selected && styles.weekdaySelected, pressed && styles.pressed]}
            >
              <Text style={[styles.weekdayLabel, selected && styles.weekdayLabelSelected]}>{shortDay.format(date)}</Text>
            </Pressable>
          );
        })}
      </View>
      {error ? <InlineState tone="danger">{error}</InlineState> : null}
      {saved ? <Text accessibilityLiveRegion="polite" style={styles.settingSubtitle}>{t("Saved")}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  checkInSettings: { gap: theme.spacing[2] },
  heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.spacing[2] },
  actions: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1], marginLeft: "auto" },
  weekdayRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  weekday: {
    minWidth: 36,
    minHeight: 36,
    paddingHorizontal: theme.spacing[1],
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radii.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surface,
  },
  weekdaySelected: { borderColor: theme.colors.actionAccent, backgroundColor: theme.colors.actionFill },
  weekdayLabel: { ...theme.typography.captionMedium, color: theme.colors.textSecondary },
  weekdayLabelSelected: { color: theme.colors.onAction },
  settingTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1 },
  settingSubtitle: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 2 },
  pressed: { opacity: 0.7 },
});
