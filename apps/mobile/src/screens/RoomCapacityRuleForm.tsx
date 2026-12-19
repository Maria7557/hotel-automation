import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { roomCapacityRuleUpdateSchema, type AutomaticOfferRules } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "@/api/client";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";
import { t, translateLabel } from "@/i18n";
import { monitoredAction } from "@/monitoring/actions";
import { Switch } from "@/monitoring/controls";

const placement = "RoomCapacityRuleForm";

function ruleFields({ roomCapacity }: AutomaticOfferRules) {
  return {
    enabled: roomCapacity.enabled,
    allowLowerPriorityRooms: roomCapacity.allowLowerPriorityRooms ?? roomCapacity.maxEmptyPlaces > 0,
    maxEmptyPlaces: String(roomCapacity.maxEmptyPlaces),
    minDaysBeforeCheckIn: String(roomCapacity.minDaysBeforeCheckIn),
  };
}

export function RoomCapacityRuleForm({ demo, section }: { demo: boolean; section: "priorities" | "limits" }) {
  const limits = section === "limits";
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
  const save = monitoredAction("action.RoomCapacityRuleForm.save", "RoomCapacityRuleForm.save", async (scope) => {
    if (!fields || saving) return;
    const result = roomCapacityRuleUpdateSchema.safeParse(limits ? {
      maxEmptyPlaces: /^\d+$/.test(fields.maxEmptyPlaces) ? Number(fields.maxEmptyPlaces) : NaN,
      minDaysBeforeCheckIn: /^\d+$/.test(fields.minDaysBeforeCheckIn) ? Number(fields.minDaysBeforeCheckIn) : NaN,
    } : {
      enabled: fields.enabled,
      allowLowerPriorityRooms: fields.allowLowerPriorityRooms,
    });
    if (!result.success) {
      setError(t("Enter 0 to 50 empty places and 0 to 3650 days before check-in."));
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      setFields(ruleFields(await scopedApiClient(scope).saveRoomCapacityRule(result.data, { demo })));
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save offer rules."));
    } finally {
      setSaving(false);
    }
  });

  return <View style={[uiStyles.card, styles.section]}>
    <Text accessibilityRole="header" style={uiStyles.h3}>{t(limits ? "Room capacity limits" : "Room capacity")}</Text>
    {loading ? <ActivityIndicator color={theme.colors.action} /> : fields ? <>
      {limits ? <>
        <Text style={uiStyles.body}>{t("Turn on room capacity limits in Room Prefference Rules to apply these settings to larger rooms.")}</Text>
        <View style={styles.fields}>
          <View style={styles.field}>
            <Field label={t("Maximum empty places per room")} value={fields.maxEmptyPlaces} keyboardType="number-pad"
              editable={!saving} onChangeText={(maxEmptyPlaces) => update({ maxEmptyPlaces })}
              helper={t("Set 0 to allow exact matches only.")} />
          </View>
          <View style={styles.field}>
            <Field label={t("Minimum days before check-in")} value={fields.minDaysBeforeCheckIn} keyboardType="number-pad"
              editable={!saving} onChangeText={(minDaysBeforeCheckIn) => update({ minDaysBeforeCheckIn })}
              helper={t("Applies to rooms with empty places. Set 0 to allow same-day requests.")} />
          </View>
        </View>
      </> : <>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.ruleTitle}>{t("First priority · Exact capacity")}</Text>
          <Text style={uiStyles.body}>{t("Automatic offers always prefer rooms whose capacity exactly matches the number of adults and children.")}</Text>
        </View>
        <View style={styles.rule}>
          <Text accessibilityRole="header" style={styles.ruleTitle}>{t("Lower priority · Fewer guests than capacity")}</Text>
          <View style={styles.heading}>
            <Text style={[uiStyles.body, styles.grow]}>{t("Apply room capacity limits")}</Text>
            <Switch signalPlacement={placement} accessibilityLabel={t("Apply room capacity limits")}
              value={fields.enabled} disabled={saving} onValueChange={(enabled) => update({ enabled })} />
          </View>
          <View style={styles.heading}>
            <Text style={[uiStyles.body, styles.grow]}>{t("Allow lower-priority rooms")}</Text>
            <Switch signalPlacement="RoomCapacityRuleForm.allowLowerPriorityRooms" accessibilityLabel={t("Allow lower-priority rooms")}
              value={fields.enabled ? fields.allowLowerPriorityRooms : true} disabled={saving || !fields.enabled}
              onValueChange={(allowLowerPriorityRooms) => update({ allowLowerPriorityRooms })} />
          </View>
          <Text style={uiStyles.body}>{t("When capacity limits are on, larger rooms must meet the limits in Rules for Automatic stop.")}</Text>
        </View>
      </>}
      {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
      {saved ? <InlineState tone="success">{demo ? t("Demo mode · changes stay in this preview.") : t("Offer rules saved.")}</InlineState> : null}
      <Button signalAction="ui.RoomCapacityRuleForm.save.press" signalPlacement={placement}
        loading={saving} onPress={() => void save()}>{t(limits ? "Save capacity limits" : "Save offer rules")}</Button>
    </> : <>
      {error ? <InlineState tone="danger">{error}</InlineState> : null}
      <Button signalAction="ui.RoomCapacityRuleForm.reload.press" signalPlacement={placement}
        variant="secondary" onPress={() => setReload((value) => value + 1)}>{t("Reload settings")}</Button>
    </>}
  </View>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  grow: { flex: 1 },
  section: { gap: theme.spacing[3] },
  rule: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing[4], gap: theme.spacing[3] },
  ruleTitle: { ...theme.typography.h4, color: theme.colors.text },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[4] },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 250, minWidth: 0 },
});
