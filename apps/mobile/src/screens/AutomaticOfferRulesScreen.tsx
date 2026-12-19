import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react-native";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { automaticOfferRulesSchema, type AutomaticOfferRules } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "@/api/client";
import { actionStyles } from "@/components/actionStyles";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";
import { t, translateLabel } from "@/i18n";
import { monitoredAction } from "@/monitoring/actions";
import { Switch } from "@/monitoring/controls";
import { Pressable } from "@/monitoring/Pressable";

const placement = "AutomaticOfferRulesScreen";

function ruleFields({ roomCapacity }: AutomaticOfferRules) {
  return {
    enabled: roomCapacity.enabled,
    maxEmptyPlaces: String(roomCapacity.maxEmptyPlaces),
    minDaysBeforeCheckIn: String(roomCapacity.minDaysBeforeCheckIn),
  };
}

export function AutomaticOfferRulesScreen({ demo, onBack }: { demo: boolean; onBack: () => void }) {
  const [fields, setFields] = useState<ReturnType<typeof ruleFields> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFields(null);
    setSaved(false);
    setError(null);
    void apiClient.getOfferSettings({ demo })
      .then(({ automaticRules }) => { if (active) setFields(ruleFields(automaticRules)); })
      .catch(() => { if (active) setError(t("Could not load offer rules.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [demo, reload]);

  const update = (patch: Partial<ReturnType<typeof ruleFields>>) => {
    setSaved(false);
    setError(null);
    setFields((current) => current && { ...current, ...patch });
  };
  const save = monitoredAction("action.AutomaticOfferRulesScreen.save", "AutomaticOfferRulesScreen.save", async (scope) => {
    if (!fields || saving) return;
    const result = automaticOfferRulesSchema.safeParse({ roomCapacity: {
      enabled: fields.enabled,
      maxEmptyPlaces: /^\d+$/.test(fields.maxEmptyPlaces) ? Number(fields.maxEmptyPlaces) : NaN,
      minDaysBeforeCheckIn: /^\d+$/.test(fields.minDaysBeforeCheckIn) ? Number(fields.minDaysBeforeCheckIn) : NaN,
    } });
    if (!result.success) {
      setError(t("Enter 0 to 50 empty places and 0 to 3650 days before check-in."));
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      setFields(ruleFields(await scopedApiClient(scope).saveAutomaticOfferRules(result.data, { demo })));
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save offer rules."));
    } finally {
      setSaving(false);
    }
  });

  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, styles.content]} keyboardShouldPersistTaps="handled">
    <View style={styles.heading}>
      <Pressable signalAction="ui.AutomaticOfferRulesScreen.onBack.press" signalPlacement={placement}
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={20} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h1, styles.grow]}>{t("Global Offer Rules")}</Text>
    </View>
    {loading ? <ActivityIndicator color={theme.colors.action} /> : fields ? <>
      <View style={[uiStyles.card, styles.section]}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[uiStyles.h3, styles.grow]}>{t("Room capacity")}</Text>
          <Switch signalPlacement={placement} accessibilityLabel={t("Apply the room capacity rule")}
            value={fields.enabled} disabled={saving} onValueChange={(enabled) => update({ enabled })} />
        </View>
        <Text style={uiStyles.body}>{t("Automatic offers prefer rooms whose capacity exactly matches the number of adults and children.")}</Text>
        <Field label={t("Maximum empty places per room")} value={fields.maxEmptyPlaces} keyboardType="number-pad"
          editable={!saving} onChangeText={(maxEmptyPlaces) => update({ maxEmptyPlaces })}
          helper={t("Set 0 to allow exact matches only.")} />
        <Field label={t("Minimum days before check-in")} value={fields.minDaysBeforeCheckIn} keyboardType="number-pad"
          editable={!saving} onChangeText={(minDaysBeforeCheckIn) => update({ minDaysBeforeCheckIn })}
          helper={t("Applies to rooms with empty places. Set 0 to allow same-day requests.")} />
      </View>
      {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
      {saved ? <InlineState tone="success">{demo ? t("Demo mode · changes stay in this preview.") : t("Offer rules saved.")}</InlineState> : null}
      <Button signalAction="ui.AutomaticOfferRulesScreen.save.press" signalPlacement={placement}
        loading={saving} onPress={() => void save()}>{t("Save offer rules")}</Button>
    </> : <>
      {error ? <InlineState tone="danger">{error}</InlineState> : null}
      <Button signalAction="ui.AutomaticOfferRulesScreen.reload.press" signalPlacement={placement}
        variant="secondary" onPress={() => setReload((value) => value + 1)}>{t("Reload settings")}</Button>
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 920, alignSelf: "center", paddingTop: theme.spacing[6], gap: theme.spacing[4] },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  grow: { flex: 1 },
  section: { gap: theme.spacing[3] },
});
