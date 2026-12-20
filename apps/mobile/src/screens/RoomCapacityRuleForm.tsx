import { useEffect, useRef, useState } from "react";
import { CalendarClock, CalendarDays, Pencil, Plus, Trash2 } from "lucide-react-native";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { DEFAULT_SHORT_ARRIVAL_MAX_EMPTY_PLACES, roomCapacityRuleUpdateSchema, type AutomaticOfferRules } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "@/api/client";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";
import { t, translateLabel } from "@/i18n";
import { monitoredAction } from "@/monitoring/actions";
import { Switch } from "@/monitoring/controls";
import { href, type Navigate } from "@/navigation/routes";
import { automationSettingsStyles } from "./automationSettingsStyles";

const placement = "RoomCapacityRuleForm";
type ShortArrivalDraft = { id: number; daysBeforeArrival: string; maxEmptyPlaces: string };
type LimitDraft = {
  enabled: boolean;
  maxEmptyPlaces: string;
  minDaysBeforeCheckIn: string;
  shortArrivalRules: ShortArrivalDraft[];
};
const emptyPlacesLabel = "Maximum empty places per room";

function wholeNumber(value: string) {
  return /^\d+$/.test(value) ? Number(value) : NaN;
}

function ruleFields({ roomCapacity }: AutomaticOfferRules): LimitDraft {
  return {
    enabled: roomCapacity.enabled,
    maxEmptyPlaces: String(roomCapacity.maxEmptyPlaces),
    minDaysBeforeCheckIn: String(roomCapacity.minDaysBeforeCheckIn),
    shortArrivalRules: roomCapacity.shortArrivalRules.map((rule, id) => ({
      id,
      daysBeforeArrival: String(rule.daysBeforeArrival),
      maxEmptyPlaces: String(rule.maxEmptyPlaces),
    })),
  };
}

function LimitField({ label, value, helper, saving, onChange }: {
  label: string; value: string; helper?: string; saving: boolean; onChange: ((value: string) => void) | undefined;
}) {
  return <View style={styles.field}>
    {onChange ? <Field label={t(label)} value={value} keyboardType="number-pad" helper={helper ? t(helper) : undefined}
      editable={!saving} onChangeText={onChange} /> : <View style={styles.previewField}>
      <Text style={styles.previewLabel}>{t(label)}</Text>
      <Text style={automationSettingsStyles.ruleTitle}>{value}</Text>
      {helper ? <Text style={styles.previewHint}>{t(helper)}</Text> : null}
    </View>}
  </View>;
}

export function RoomCapacityRuleForm({ demo, navigate }: { demo: boolean; navigate: Navigate }) {
  const [fields, setFields] = useState<LimitDraft | null>(null);
  const [limitDraft, setLimitDraft] = useState<LimitDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const nextRuleId = useRef(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFields(null);
    setLimitDraft(null);
    setSaved(false);
    setError(null);
    void apiClient.getOfferSettings({ demo })
      .then(({ automaticRules }) => { if (active) setFields(ruleFields(automaticRules)); })
      .catch(() => { if (active) setError(t("Could not load offer rules.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [demo, reload]);

  const updateDraft = (update: (draft: LimitDraft) => LimitDraft) => {
    setLimitDraft((current) => current && update(current));
    setError(null);
  };

  const updateShortArrival = (id: number, patch: Partial<Pick<ShortArrivalDraft, "daysBeforeArrival" | "maxEmptyPlaces">>) => {
    updateDraft((draft) => ({ ...draft, shortArrivalRules: draft.shortArrivalRules.map((rule) =>
      rule.id === id ? { ...rule, ...patch } : rule) }));
  };

  const save = monitoredAction("action.RoomCapacityRuleForm.save", "RoomCapacityRuleForm.save", async (scope) => {
    if (saving || !limitDraft) return;
    const result = roomCapacityRuleUpdateSchema.safeParse({
      enabled: limitDraft.enabled,
      maxEmptyPlaces: wholeNumber(limitDraft.maxEmptyPlaces),
      minDaysBeforeCheckIn: wholeNumber(limitDraft.minDaysBeforeCheckIn),
      shortArrivalRules: limitDraft.shortArrivalRules.map(({ daysBeforeArrival, maxEmptyPlaces }) => ({
        daysBeforeArrival: wholeNumber(daysBeforeArrival), maxEmptyPlaces: wholeNumber(maxEmptyPlaces),
      })),
    });
    if (!result.success) {
      const duplicateCutoff = result.error.issues.find(({ code, path }) => code === "custom" && path[0] === "shortArrivalRules");
      setError(t(duplicateCutoff?.message ?? "Enter whole numbers from 0 to 50 for empty places and 0 to 3650 for days."));
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      setFields(ruleFields(await scopedApiClient(scope).saveRoomCapacityRule(result.data, { demo })));
      setLimitDraft(null);
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save offer rules."));
    } finally {
      setSaving(false);
    }
  });

  const values = limitDraft ?? fields;
  const editing = limitDraft !== null;
  return <View style={[uiStyles.card, automationSettingsStyles.section]}>
    <View style={automationSettingsStyles.heading}>
      <Text accessibilityRole="header" style={[automationSettingsStyles.sectionTitle, automationSettingsStyles.grow]}>{t("Room capacity limits")}</Text>
      {fields && !limitDraft ? <Button variant="secondary" size="compact" icon={Pencil}
        signalAction="ui.RoomCapacityRuleForm.editLimits.press" signalPlacement={placement}
        onPress={() => {
          setLimitDraft(fields);
          setSaved(false);
        }}>{t("Edit")}</Button> : null}
    </View>
    {loading ? <ActivityIndicator color={theme.colors.action} /> : values ? <>
      <Text style={automationSettingsStyles.body}>{t("These limits apply when proposing a larger room at priority level 2.")}</Text>
      <View style={automationSettingsStyles.heading}>
        <Text style={[automationSettingsStyles.body, automationSettingsStyles.grow]}>{t("Apply room capacity limits")}</Text>
        {editing ? <Switch signalPlacement={placement} accessibilityLabel={t("Apply room capacity limits")}
          value={values.enabled} disabled={saving} onValueChange={(enabled) => updateDraft((draft) => ({ ...draft, enabled }))} />
          : <Text style={styles.previewLabel}>{t(values.enabled ? "On" : "Off")}</Text>}
      </View>
      <View style={styles.fields}>
        <LimitField label="Minimum days before check-in" value={values.minDaysBeforeCheckIn} saving={saving}
          helper="Applies to standard and short arrival rules. Set 0 to allow same-day requests."
          onChange={editing ? (minDaysBeforeCheckIn) => updateDraft((draft) => ({ ...draft, minDaysBeforeCheckIn })) : undefined} />
      </View>
      <View style={styles.ruleSection}>
        <View style={automationSettingsStyles.heading}>
          <View aria-hidden style={automationSettingsStyles.icon}>
            <CalendarDays size={theme.controls.helperIconSize} color={theme.colors.action} />
          </View>
          <Text accessibilityRole="header" style={[automationSettingsStyles.ruleTitle, automationSettingsStyles.grow]}>{t("Standard rules")}</Text>
        </View>
        <View style={styles.fields}>
          <LimitField label={emptyPlacesLabel} value={values.maxEmptyPlaces} saving={saving}
            helper="Set 0 to skip larger rooms at priority level 2."
            onChange={editing ? (maxEmptyPlaces) => updateDraft((draft) => ({ ...draft, maxEmptyPlaces })) : undefined} />
        </View>
      </View>
      <View style={styles.ruleSection}>
        <View style={styles.actions}>
          <View style={[automationSettingsStyles.heading, styles.shortArrivalHeading]}>
            <View aria-hidden style={automationSettingsStyles.icon}>
              <CalendarClock size={theme.controls.helperIconSize} color={theme.colors.action} />
            </View>
            <Text accessibilityRole="header" style={[automationSettingsStyles.ruleTitle, styles.shortArrivalTitle]}>{t("Short arrival rules")}</Text>
          </View>
          <Button variant="secondary" size="compact" icon={Plus} disabled={saving}
            signalAction="ui.RoomCapacityRuleForm.addShortArrival.press" signalPlacement={placement}
            onPress={() => {
              const rule = { id: --nextRuleId.current, daysBeforeArrival: "", maxEmptyPlaces: String(DEFAULT_SHORT_ARRIVAL_MAX_EMPTY_PLACES) };
              setLimitDraft((current) => ({ ...(current ?? values), shortArrivalRules: [...(current ?? values).shortArrivalRules, rule] }));
              setError(null);
              setSaved(false);
            }}>{t("Add short arrival rule")}</Button>
        </View>
        <Text style={styles.previewHint}>{t("A rule applies when check-in is this many days away or sooner. If several rules match, use the shortest cutoff.")}</Text>
        {values.shortArrivalRules.length === 0 ? <Text style={automationSettingsStyles.body}>{t("No short arrival rules added.")}</Text> : null}
        {values.shortArrivalRules.map((rule) => <View key={rule.id} style={styles.shortArrivalRule}>
          <View style={styles.fields}>
            <LimitField label="Days before arrival" value={rule.daysBeforeArrival} saving={saving}
              onChange={editing ? (daysBeforeArrival) => updateShortArrival(rule.id, { daysBeforeArrival }) : undefined} />
            <LimitField label={emptyPlacesLabel} value={rule.maxEmptyPlaces} saving={saving}
              onChange={editing ? (maxEmptyPlaces) => updateShortArrival(rule.id, { maxEmptyPlaces }) : undefined} />
          </View>
          {editing ? <View style={styles.link}>
            <Button variant="secondary" size="compact" icon={Trash2} disabled={saving}
              signalAction="ui.RoomCapacityRuleForm.removeShortArrival.press" signalPlacement={placement}
              onPress={() => updateDraft((draft) => ({ ...draft, shortArrivalRules: draft.shortArrivalRules.filter(({ id }) => id !== rule.id) }))}>
              {t("Remove short arrival rule")}
            </Button>
          </View> : null}
        </View>)}
      </View>
      {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
      {saved ? <InlineState tone="success">{demo ? t("Demo mode · changes stay in this preview.") : t("Offer rules saved.")}</InlineState> : null}
      {limitDraft ? <View style={styles.actions}>
        <Button signalAction="ui.RoomCapacityRuleForm.save.press" signalPlacement={placement}
          loading={saving} onPress={() => void save()}>{t("Save capacity limits")}</Button>
        <Button signalAction="ui.RoomCapacityRuleForm.cancelEdit.press" signalPlacement={placement}
          variant="secondary" disabled={saving} onPress={() => {
            setLimitDraft(null);
            setError(null);
          }}>{t("Cancel")}</Button>
      </View> : null}
      <View style={styles.link}>
        <Button href={href("settings/messages/rules/offer-rules")} variant="secondary" size="compact"
          signalAction="ui.RoomCapacityRuleForm.openRelatedRules.press" signalPlacement="RoomCapacityRuleForm.openRelatedRules"
          onPress={() => navigate("settings/messages/rules/offer-rules")}>{t("Room Preference Rules")}</Button>
      </View>
    </> : <>
      {error ? <InlineState tone="danger">{error}</InlineState> : null}
      <Button signalAction="ui.RoomCapacityRuleForm.reload.press" signalPlacement={placement}
        variant="secondary" onPress={() => setReload((value) => value + 1)}>{t("Reload settings")}</Button>
    </>}
  </View>;
}

const styles = StyleSheet.create({
  ruleSection: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing[3], gap: theme.spacing[3] },
  shortArrivalRule: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.sm, padding: theme.spacing[3], gap: theme.spacing[3] },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[4] },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 250, minWidth: 0 },
  previewField: { gap: theme.spacing[1] },
  previewLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  previewHint: { ...theme.typography.bodySmall, color: theme.colors.textMuted },
  shortArrivalHeading: { flexGrow: 1, maxWidth: "100%" },
  shortArrivalTitle: { flexShrink: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  link: { alignSelf: "flex-start" },
});
