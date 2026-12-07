import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowLeft } from "lucide-react-native";
import { expirationSettingsSchema, proposalDeadlineHoursSchema, type ExpirationSettings } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { actionStyles } from "../components/actionStyles";
import { Button, Field, InlineState, uiStyles } from "../components/ui";
import { locale, t, translateLabel } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";

type SettingsDraft = Record<keyof ExpirationSettings, string>;
const fields = [
  { key: "offerLinkHours", label: "Offer link expiration (hours)" },
  { key: "paymentLinkHours", label: "Payment link expiration (hours)" },
  { key: "offerReminderHours", label: "Offer review reminder (hours)", helper: "Hours after sending the offer if the guest has not accepted. Leave blank to turn off." },
  { key: "paymentReminderHours", label: "Payment reminder (hours)", helper: "Hours after sending the payment link if the guest has not chosen a payment method or paid. Leave blank to turn off." },
] as const;

function toDraft(settings: ExpirationSettings): SettingsDraft {
  return {
    offerLinkHours: String(settings.offerLinkHours),
    paymentLinkHours: String(settings.paymentLinkHours),
    offerReminderHours: settings.offerReminderHours?.toString() ?? "",
    paymentReminderHours: settings.paymentReminderHours?.toString() ?? "",
  };
}

function hours(value: string) {
  return /^\d+$/.test(value.trim()) ? Number(value) : NaN;
}

export function ExpirationSettingsScreen({ demo, onBack }: { demo: boolean; onBack: () => void }) {
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [errors, setErrors] = useState<Partial<SettingsDraft>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient.getExpirationSettings({ demo }).then((settings) => {
      if (active) setDraft(toDraft(settings));
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : t("Could not load expiration settings."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [demo, reload]);

  const save = monitoredAction("action.ExpirationSettingsScreen.save", "ExpirationSettingsScreen.save", async (scope) => {
    if (!draft) return;
    const result = expirationSettingsSchema.safeParse({
      offerLinkHours: hours(draft.offerLinkHours),
      paymentLinkHours: hours(draft.paymentLinkHours),
      offerReminderHours: draft.offerReminderHours.trim() ? hours(draft.offerReminderHours) : null,
      paymentReminderHours: draft.paymentReminderHours.trim() ? hours(draft.paymentReminderHours) : null,
    });
    if (!result.success) {
      const nextErrors: Partial<SettingsDraft> = {};
      for (const { path, code } of result.error.issues) {
        const key = path[0] as keyof SettingsDraft;
        nextErrors[key] = code === "custom" ? t("Set the reminder before the link expires.") : t("Enter a positive whole number of hours.");
      }
      setErrors(nextErrors);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      setDraft(toDraft(await scopedApiClient(scope).saveExpirationSettings(result.data, { demo })));
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save expiration settings."));
    } finally {
      setSaving(false);
    }
  });

  const dayFormat = new Intl.NumberFormat(locale(), { style: "unit", unit: "day", unitDisplay: "long", maximumFractionDigits: 2 });
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.heading}>
      <Pressable signalAction="ui.ExpirationSettingsScreen.onBack.press" signalPlacement="ExpirationSettingsScreen.onBack" accessibilityRole="button"
        accessibilityLabel={t("Back to Settings")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={20} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={uiStyles.h1}>{t("Expirations")}</Text>
    </View>
    <Text style={styles.hint}>{t("These settings apply across the hotel. Existing links keep their current expiration dates.")}</Text>
    {loading ? <ActivityIndicator color={theme.colors.action} /> : draft ? <View style={styles.card}>
      {fields.map((field) => {
        const value = draft[field.key];
        const duration = proposalDeadlineHoursSchema.safeParse(hours(value));
        const helper = [];
        if (duration.success) {
          const days = duration.data / 24;
          const formattedDays = dayFormat.format(days);
          helper.push(days === Math.round(days * 100) / 100 ? formattedDays : t("Approximately {{v0}}", { v0: formattedDays }));
        }
        if ("helper" in field) helper.push(t(field.helper));
        return <Field key={field.key} label={t(field.label)} value={value}
          helper={helper.join("\n")} error={errors[field.key]}
          editable={!saving} keyboardType="number-pad" maxLength={10} onChangeText={(nextValue) => {
            setDraft({ ...draft, [field.key]: nextValue });
            setErrors({});
            setSaved(false);
          }} />;
      })}
    </View> : <Button signalAction="ui.ExpirationSettingsScreen.reload.press" signalPlacement="ExpirationSettingsScreen.reload"
      variant="secondary" onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button>}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {saved ? <InlineState tone="success">{t("Expiration settings saved.")}</InlineState> : null}
    {draft ? <Button signalAction="ui.ExpirationSettingsScreen.save.press" signalPlacement="ExpirationSettingsScreen.save"
      loading={saving} onPress={() => void save()}>{t("Save expirations")}</Button> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: theme.controls.contentInset, paddingBottom: theme.spacing[8], gap: theme.spacing[5], width: "100%", maxWidth: 860, alignSelf: "center" },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  card: { padding: theme.spacing[4], gap: theme.spacing[4], borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
});
