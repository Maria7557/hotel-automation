import { useEffect, useRef, useState } from "react";
import { CalendarClock, CalendarDays, Pencil, Plus, Trash2 } from "lucide-react-native";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { DEFAULT_SHORT_ARRIVAL_MAX_EMPTY_PLACES, roomCapacityRuleUpdateSchema, type AutomaticOfferRules } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "@/api/client";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";
import { t, translateLabel } from "@/i18n";
import { Pressable } from "@/monitoring/Pressable";
import { monitoredAction } from "@/monitoring/actions";
import { Switch } from "@/monitoring/controls";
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

function SummaryRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.summaryRow}>
    <Text style={[automationSettingsStyles.ruleTitle, styles.summaryLabel]}>{label}</Text>
    <Text style={[automationSettingsStyles.body, styles.summaryValue]}>{value}</Text>
  </View>;
}

function emptyPlacesSummary(value: string) {
  return value === "0" ? t("Exact capacity only") : t(value === "1" ? "Up to 1 empty place per room" : "Up to {{number}} empty places per room", { number: Number(value) });
}

export function RoomCapacityRuleForm({ demo }: { demo: boolean }) {
  const [fields, setFields] = useState<LimitDraft | null>(null);
  const [limitDraft, setLimitDraft] = useState<LimitDraft | null>(null);
  const [editMode, setEditMode] = useState<"all" | "short" | null>(null);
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
    setEditMode(null);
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
      ...(editMode === "all" ? {
        enabled: limitDraft.enabled,
        maxEmptyPlaces: wholeNumber(limitDraft.maxEmptyPlaces),
        minDaysBeforeCheckIn: wholeNumber(limitDraft.minDaysBeforeCheckIn),
      } : {}),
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
      setEditMode(null);
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save offer rules."));
    } finally {
      setSaving(false);
    }
  });

  const values = limitDraft ?? fields;
  const editingAll = editMode === "all";
  return <View style={[uiStyles.card, automationSettingsStyles.section]}>
    <View style={automationSettingsStyles.heading}>
      <Text accessibilityRole="header" style={[automationSettingsStyles.ruleTitle, automationSettingsStyles.grow]}>{t("Room capacity limits")}</Text>
      {values && !editingAll ? <Text style={styles.status}>{t(values.enabled ? "On" : "Off")}</Text> : null}
      {fields && !limitDraft ? <Pressable accessibilityRole="button" accessibilityLabel={t("Edit room capacity limits")}
        signalAction="ui.RoomCapacityRuleForm.editLimits.press" signalPlacement={placement} style={styles.textAction}
        onPress={() => {
          setLimitDraft(fields);
          setEditMode("all");
          setSaved(false);
        }}>
        <Pencil aria-hidden size={15} color={theme.colors.action} />
        <Text style={styles.actionLabel}>{t("Edit")}</Text>
      </Pressable> : null}
    </View>
    {loading ? <ActivityIndicator color={theme.colors.action} /> : values ? <>
      <Text style={automationSettingsStyles.body}>{t("Applies when offering a room with spare places.")}</Text>
      {editingAll ? <View style={styles.editor}>
        <View style={automationSettingsStyles.heading}>
          <Text style={[automationSettingsStyles.body, automationSettingsStyles.grow]}>{t("Apply room capacity limits")}</Text>
          <Switch signalPlacement={placement} accessibilityLabel={t("Apply room capacity limits")}
            value={values.enabled} disabled={saving} onValueChange={(enabled) => updateDraft((draft) => ({ ...draft, enabled }))} />
        </View>
        <View style={styles.fields}>
          <View style={styles.field}>
            <Field label={t("Minimum days before check-in")} value={values.minDaysBeforeCheckIn} keyboardType="number-pad"
              helper={t("Shared by both rules. Use 0 for same-day arrivals.")} editable={!saving}
              onChangeText={(minDaysBeforeCheckIn) => updateDraft((draft) => ({ ...draft, minDaysBeforeCheckIn }))} />
          </View>
          <View style={styles.field}>
            <Field label={t("Standard rule: maximum empty places")} value={values.maxEmptyPlaces} keyboardType="number-pad"
              editable={!saving} onChangeText={(maxEmptyPlaces) => updateDraft((draft) => ({ ...draft, maxEmptyPlaces }))} />
          </View>
        </View>
      </View> : <View style={styles.summary}>
        <SummaryRow label={t("Minimum notice")} value={values.minDaysBeforeCheckIn === "0" ? t("Same-day arrivals allowed") :
          t(values.minDaysBeforeCheckIn === "1" ? "1 day before check-in" : "{{number}} days before check-in", { number: Number(values.minDaysBeforeCheckIn) })} />
        <SummaryRow label={t("Standard rules")} value={emptyPlacesSummary(values.maxEmptyPlaces)} />
      </View>}
      <View style={styles.shortSection}>
        <View style={automationSettingsStyles.heading}>
          <CalendarClock aria-hidden size={16} color={theme.colors.textMuted} />
          <Text accessibilityRole="header" style={[automationSettingsStyles.ruleTitle, automationSettingsStyles.grow]}>{t("Short arrival rules")}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Add short arrival rule")}
            signalAction="ui.RoomCapacityRuleForm.addShortArrival.press" signalPlacement={placement} style={styles.textAction}
            disabled={saving} onPress={() => {
              const rule = { id: --nextRuleId.current, daysBeforeArrival: "", maxEmptyPlaces: String(DEFAULT_SHORT_ARRIVAL_MAX_EMPTY_PLACES) };
              setLimitDraft((current) => {
                const draft = current ?? values;
                return { ...draft, shortArrivalRules: [...draft.shortArrivalRules, rule] };
              });
              setEditMode((current) => current ?? "short");
              setError(null);
              setSaved(false);
            }}>
            <Plus aria-hidden size={16} color={theme.colors.action} />
            <Text style={styles.actionLabel}>{t("Add")}</Text>
          </Pressable>
        </View>
        {limitDraft ? values.shortArrivalRules.map((rule) => <View key={rule.id} style={styles.shortEditRow}>
          <View style={[styles.fields, automationSettingsStyles.grow]}>
            <View style={styles.field}>
              <Field label={t("Check-in within (days)")} value={rule.daysBeforeArrival} keyboardType="number-pad"
                editable={!saving} onChangeText={(daysBeforeArrival) => updateShortArrival(rule.id, { daysBeforeArrival })} />
            </View>
            <View style={styles.field}>
              <Field label={t(emptyPlacesLabel)} value={rule.maxEmptyPlaces} keyboardType="number-pad"
                editable={!saving} onChangeText={(maxEmptyPlaces) => updateShortArrival(rule.id, { maxEmptyPlaces })} />
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Remove short arrival rule")} disabled={saving}
            signalAction="ui.RoomCapacityRuleForm.removeShortArrival.press" signalPlacement={placement}
            style={styles.remove} onPress={() => updateDraft((draft) => ({
              ...draft, shortArrivalRules: draft.shortArrivalRules.filter(({ id }) => id !== rule.id),
            }))}>
            <Trash2 aria-hidden size={16} color={theme.colors.textMuted} />
          </Pressable>
        </View>) : [...values.shortArrivalRules].sort((left, right) => Number(left.daysBeforeArrival) - Number(right.daysBeforeArrival))
          .map((rule) => <SummaryRow key={rule.id} label={rule.daysBeforeArrival === "0" ? t("Same-day check-in") :
            t(rule.daysBeforeArrival === "1" ? "Check-in within 1 day" : "Check-in within {{number}} days", { number: Number(rule.daysBeforeArrival) })} value={emptyPlacesSummary(rule.maxEmptyPlaces)} />)}
      </View>
      {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
      {saved ? <Text accessibilityLiveRegion="polite" style={automationSettingsStyles.body}>{t("Offer rules saved.")}</Text> : null}
      {limitDraft ? <View style={styles.actions}>
        <Pressable accessibilityRole="button" signalAction="ui.RoomCapacityRuleForm.cancelEdit.press" signalPlacement={placement}
          style={styles.textAction} disabled={saving} onPress={() => {
            setLimitDraft(null);
            setEditMode(null);
            setError(null);
          }}><Text style={styles.actionLabel}>{t("Cancel")}</Text></Pressable>
        <Button signalAction="ui.RoomCapacityRuleForm.save.press" signalPlacement={placement} size="compact"
          loading={saving} onPress={() => void save()}>{t("Save")}</Button>
      </View> : null}
    </> : <>
      {error ? <InlineState tone="danger">{error}</InlineState> : null}
      <Button signalAction="ui.RoomCapacityRuleForm.reload.press" signalPlacement={placement}
        variant="secondary" onPress={() => setReload((value) => value + 1)}>{t("Reload settings")}</Button>
    </>}
  </View>;
}

const styles = StyleSheet.create({
  status: { ...theme.typography.captionMedium, color: theme.colors.textMuted },
  summary: { gap: theme.spacing[1] },
  summaryRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: theme.spacing[3], rowGap: theme.spacing[1] },
  summaryLabel: { width: 155, maxWidth: "100%" },
  summaryValue: { flexShrink: 1 },
  shortSection: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing[2], gap: theme.spacing[2] },
  editor: { gap: theme.spacing[2] },
  shortEditRow: { flexDirection: "row", alignItems: "flex-end", gap: theme.spacing[2] },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  field: { flexGrow: 1, flexBasis: 175, minWidth: 0 },
  textAction: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing[1], minHeight: 32, paddingHorizontal: theme.spacing[2] },
  actionLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.action },
  remove: { width: 32, height: 40, alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: theme.spacing[2] },
});
