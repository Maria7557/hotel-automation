import { HotelPaymentMethods } from "./HotelPaymentMethods";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowLeft } from "lucide-react-native";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { actionStyles } from "../components/actionStyles";
import { Button, InlineState, uiStyles } from "../components/ui";
import { t, translateLabel } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";
import { Switch } from "../monitoring/controls";

export function PaymentAvailabilityScreen({ demo, onBack, section }: {
  demo: boolean;
  onBack: () => void;
  section: "rules" | "paypal" | "bank-transfer";
}) {
  const title = section === "rules" ? t("Payment Rules") : section === "paypal" ? "PayPal" : t("Bank transfer");
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.heading}>
      <Pressable signalAction="ui.PaymentAvailabilityScreen.back.press" signalPlacement="PaymentAvailabilityScreen.back"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={20} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={uiStyles.h1}>{title}</Text>
    </View>
    {section === "rules" ? <PaymentRules demo={demo} /> : <HotelPaymentMethods key={section} demo={demo} method={section} />}
  </ScrollView>;
}

function PaymentRules({ demo }: { demo: boolean }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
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
      setEnabled(result.rule.enabled);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : t("Could not load payment settings."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [demo, reload]);

  const update = (value: boolean) => {
    setEnabled(value);
    setSaved(false);
    setError(null);
  };

  const save = monitoredAction("action.PaymentAvailabilityScreen.save", "PaymentAvailabilityScreen.save", async (scope) => {
    if (enabled === null) return;
    setSaving(true);
    setError(null);
    try {
      const result = await scopedApiClient(scope).savePaymentAvailability({ enabled }, { demo });
      setEnabled(result.rule.enabled);
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save payment settings."));
    } finally { setSaving(false); }
  });

  return <>
    {loading ? <ActivityIndicator color={theme.colors.action} /> : enabled !== null ? <>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.label}>{t("Send offers with payment automatically")}</Text>
          <Switch signalPlacement="PaymentAvailabilityScreen" accessibilityLabel={t("Send offers with payment automatically")}
            value={enabled} disabled={saving} onValueChange={update} />
        </View>
        <Text style={styles.hint}>{t("Ospio checks its calendar for room availability and verifies capacity and rates for the full stay before sending an offer with payment.")}</Text>
      </View>
      <Button signalAction="ui.PaymentAvailabilityScreen.save.press" signalPlacement="PaymentAvailabilityScreen.save"
        loading={saving} onPress={() => void save()}>{t("Save settings")}</Button>
    </> : <Button signalAction="ui.PaymentAvailabilityScreen.retry.press" signalPlacement="PaymentAvailabilityScreen.retry"
      onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button>}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {saved ? <InlineState tone="success">{t("Payment settings saved.")}</InlineState> : null}
  </>;
}

const styles = StyleSheet.create({
  content: { padding: theme.controls.contentInset, gap: theme.spacing[4], paddingBottom: theme.spacing[8] },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], flexWrap: "wrap" },
  card: { padding: theme.spacing[4], gap: theme.spacing[4], borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3] },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text, flexShrink: 1 },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
});
