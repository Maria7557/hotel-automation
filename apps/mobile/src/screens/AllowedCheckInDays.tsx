import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { hotelWeekdays, type HotelWeekday } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { scopedApiClient } from "../api/client";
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
      <Text accessibilityRole="header" style={styles.settingTitle}>{t("Allowed check-in days")}</Text>
      <View style={styles.weekdayRow}>
        {hotelWeekdays.map((day) => {
          const selected = selectedDays.includes(day);
          const date = Date.UTC(2026, 0, 4 + day);
          return (
            <Pressable
              key={day}
              accessibilityRole="checkbox"
              accessibilityLabel={fullDay.format(date)}
              accessibilityState={{ checked: selected, disabled: saving }}
              disabled={saving}
              signalAction="ui.AllowedCheckInDays.toggleCheckInDay.press"
              signalPlacement="AllowedCheckInDays.allowedCheckInDays"
              onPress={() => {
                setDraft((current) => {
                  const active = current ?? days;
                  return hotelWeekdays.filter((weekday) =>
                    weekday === day ? !active.includes(weekday) : active.includes(weekday));
                });
                setSaved(false);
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
      {changed ? <Button signalAction="ui.AllowedCheckInDays.saveCheckInDays.press" signalPlacement="AllowedCheckInDays.saveCheckInDays"
        onPress={() => void save()} loading={saving} disabled={saving}>{t("Save changes")}</Button> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  checkInSettings: { gap: theme.spacing[2] },
  weekdayRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[1] },
  weekday: {
    minWidth: theme.controls.minTarget,
    minHeight: theme.controls.minTarget,
    paddingHorizontal: theme.spacing[1],
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radii.md,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surface,
  },
  weekdaySelected: { borderColor: theme.colors.actionPressed, backgroundColor: theme.colors.actionPressed },
  weekdayLabel: { ...theme.typography.button, color: theme.colors.textSecondary },
  weekdayLabelSelected: { color: theme.colors.onStrong },
  settingTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  settingSubtitle: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 2 },
  pressed: { opacity: 0.7 },
});
