import { RoomTitle } from "../components/RoomTitle";
import { HotelPaymentMethods } from "./HotelPaymentMethods";
import { staffRoomName } from "../i18n/room-name";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowLeft } from "lucide-react-native";
import { paymentAvailabilitySettingsSchema, type PaymentAvailabilityData, type PaymentAvailabilitySettings } from "@hotel/contracts";
import { guestBoardLabel } from "@hotel/templates";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { actionStyles } from "../components/actionStyles";
import { Button, Field, InlineState, uiStyles } from "../components/ui";
import { getLanguage, t, translateLabel } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";
import { Switch } from "../monitoring/controls";

const numberFields = [
  ["minNights", "Minimum nights"],
  ["maxNights", "Maximum nights"],
  ["maxGuests", "Maximum guests"],
] as const;
const mealPlans = ["BB", "HB", "FB"] as const;

type NumberDraft = Record<typeof numberFields[number][0], string>;

function toNumberDraft(rule: PaymentAvailabilitySettings): NumberDraft {
  return { minNights: rule.minNights?.toString() ?? "", maxNights: rule.maxNights?.toString() ?? "", maxGuests: rule.maxGuests?.toString() ?? "" };
}

function optionalNumber(value: string) {
  return value.trim() ? (/^\d+$/.test(value.trim()) ? Number(value) : NaN) : null;
}

function toggleItem<T>(items: T[], item: T, enabled: boolean) {
  return enabled ? [...items, item] : items.filter((value) => value !== item);
}

export function PaymentAvailabilityScreen({ demo, onBack }: { demo: boolean; onBack: () => void }) {
  const [data, setData] = useState<PaymentAvailabilityData | null>(null);
  const [numbers, setNumbers] = useState<NumberDraft>({ minNights: "", maxNights: "", maxGuests: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient.getPaymentAvailability({ demo }).then((result) => {
      if (!active) return;
      setData(result);
      setNumbers(toNumberDraft(result.rule));
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : t("Could not load payment settings."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [demo, reload]);

  const update = (changes: Partial<PaymentAvailabilitySettings>) => {
    setData((current) => current && { ...current, rule: { ...current.rule, ...changes } });
    setSaved(false);
    setError(null);
  };

  const save = monitoredAction("action.PaymentAvailabilityScreen.save", "PaymentAvailabilityScreen.save", async (scope) => {
    if (!data) return;
    const parsed = paymentAvailabilitySettingsSchema.safeParse({
      ...data.rule,
      roomIds: data.rule.roomIds.filter((id) => data.rooms.some((room) => room.id === id)),
      minNights: optionalNumber(numbers.minNights), maxNights: optionalNumber(numbers.maxNights), maxGuests: optionalNumber(numbers.maxGuests),
    });
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      setError(first?.code === "custom" ? translateLabel(first.message) : t("Enter a positive whole number for each optional limit."));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await scopedApiClient(scope).savePaymentAvailability(parsed.data, { demo });
      setData(result);
      setNumbers(toNumberDraft(result.rule));
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save payment settings."));
    } finally { setSaving(false); }
  });

  const rule = data?.rule;
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.heading}>
      <Pressable signalAction="ui.PaymentAvailabilityScreen.back.press" signalPlacement="PaymentAvailabilityScreen.back"
        accessibilityRole="button" accessibilityLabel={t("Back to Settings")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={20} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={uiStyles.h1}>{t("Payment & availability")}</Text>
    </View>
    <HotelPaymentMethods demo={demo} />
    {loading ? <ActivityIndicator color={theme.colors.action} /> : rule ? <>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.label}>{t("Send offers with payment automatically")}</Text>
          <Switch signalPlacement="PaymentAvailabilityScreen" accessibilityLabel={t("Send offers with payment automatically")}
            value={rule.enabled} disabled={saving} onValueChange={(enabled) => update({ enabled })} />
        </View>
        <Text style={styles.hint}>{t("Use rooms and stay dates you’ve confirmed as available. Ospio also checks room capacity and rates for the entire stay.")}</Text>
      </View>
      {rule.enabled ? <View style={styles.card}>
        <Text accessibilityRole="header" style={uiStyles.h2}>{t("Available rooms")}</Text>
        {data.rooms.length ? data.rooms.map((room) => <View key={room.id} style={styles.row}>
          <RoomTitle roomId={room.id} name={staffRoomName(room)} style={styles.label} />
          <Switch signalPlacement="PaymentAvailabilityScreen.rooms" accessibilityLabel={staffRoomName(room)} value={rule.roomIds.includes(room.id)}
            disabled={saving} onValueChange={(enabled) => update({ roomIds: toggleItem(rule.roomIds, room.id, enabled) })} />
        </View>) : <Text style={styles.hint}>{t("Add active rooms in Rooms & rates.")}</Text>}
        <FilterDateField label={t("Check-in from")} value={rule.checkInFrom ?? ""} disabled={saving} onChange={(value) => update({ checkInFrom: value || null })} />
        <FilterDateField label={t("Check-out by")} value={rule.checkOutBy ?? ""} initialDate={rule.checkInFrom ?? undefined} disabled={saving} onChange={(value) => update({ checkOutBy: value || null })} />
        <Text accessibilityRole="header" style={uiStyles.h2}>{t("Optional request filters")}</Text>
        {numberFields.map(([key, label]) => <Field key={key} label={t(label)} value={numbers[key]} editable={!saving} keyboardType="number-pad"
          onChangeText={(value) => { setNumbers((current) => ({ ...current, [key]: value })); setSaved(false); setError(null); }} />)}
        <Text style={styles.label}>{t("Meal plans")}</Text>
        <Text style={styles.hint}>{t("Leave all meal plans off to allow any board.")}</Text>
        {mealPlans.map((plan) => <View key={plan} style={styles.row}>
          <Text style={styles.label}>{guestBoardLabel(plan, getLanguage())}</Text>
          <Switch signalPlacement="PaymentAvailabilityScreen.mealPlans" accessibilityLabel={guestBoardLabel(plan, getLanguage())}
            value={rule.mealPlans.includes(plan)} disabled={saving} onValueChange={(enabled) => update({ mealPlans: toggleItem(rule.mealPlans, plan, enabled) })} />
        </View>)}
      </View> : null}
      <Button signalAction="ui.PaymentAvailabilityScreen.save.press" signalPlacement="PaymentAvailabilityScreen.save"
        loading={saving} onPress={() => void save()}>{t("Save settings")}</Button>
    </> : <Button signalAction="ui.PaymentAvailabilityScreen.retry.press" signalPlacement="PaymentAvailabilityScreen.retry"
      onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button>}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {saved ? <InlineState tone="success">{t("Payment settings saved.")}</InlineState> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: theme.controls.contentInset, gap: theme.spacing[4], paddingBottom: theme.spacing[8] },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], flexWrap: "wrap" },
  card: { padding: theme.spacing[4], gap: theme.spacing[4], borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3] },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text, flexShrink: 1 },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
});
