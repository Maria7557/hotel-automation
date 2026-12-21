import { useEffect, useState } from "react";
import { ArrowLeft, Check, Pencil } from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { multiCategoryOfferSchema, type OfferSettings } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "@/api/client";
import { actionStyles } from "@/components/actionStyles";
import { Button, InlineState, uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { monitoredAction } from "@/monitoring/actions";
import { Switch, TextInput } from "@/monitoring/controls";
import { Pressable } from "@/monitoring/Pressable";
import { automationSettingsStyles as shared } from "./automationSettingsStyles";

type Rule = OfferSettings["multiCategoryOffer"];

const categoryLabel = "Propose rooms in different categories";
const categoryDescription = "Offer one room per category for the same dates. With a limit of 2, guests can choose between a Standard room and a Premium room, for example, if both are available and meet your booking rules. When off, guests see only the best match.";

export function OfferOptionsScreen({ demo, onBack }: { demo: boolean; onBack: () => void }) {
  const [rule, setRule] = useState<Rule | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setRule(null);
    setDraft(null);
    setError("");
    void apiClient.getOfferSettings({ demo }).then((settings) => {
      if (active) setRule(settings.multiCategoryOffer);
    }).catch(() => {
      if (active) setError(t("Could not load offer rules."));
    });
    return () => { active = false; };
  }, [demo, reload]);

  const save = monitoredAction("action.OfferOptionsScreen.save", "OfferOptionsScreen.save", async (scope, next: Rule) => {
    setSaving(true);
    setError("");
    try {
      const settings = await scopedApiClient(scope).saveOfferSettings({ multiCategoryOffer: next }, { demo });
      setRule(settings.multiCategoryOffer);
      setDraft(null);
    } catch (cause) {
      scope.fail(cause);
      setError(t("Could not save offer rules."));
    } finally {
      setSaving(false);
    }
  });

  const editing = draft !== null;
  const parsed = multiCategoryOfferSchema.safeParse({ enabled: true, maxOptions: Number(draft) });
  const saveLimit = () => {
    if (parsed.success && !saving) void save(parsed.data);
  };

  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, shared.content]} keyboardShouldPersistTaps="handled">
    <View style={shared.heading}>
      <Pressable signalAction="ui.OfferOptionsScreen.back.press" signalPlacement="OfferOptionsScreen.back"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={theme.controls.helperIconSize} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h3, shared.grow]}>{t("Offers amount per req")}</Text>
    </View>
    {rule ? <View style={[uiStyles.card, styles.card]}>
      <View style={styles.row}>
        <Text style={styles.label}>{t(categoryLabel)}</Text>
        <Text style={styles.detail}>{t(rule.enabled ? "Yes" : "No")}</Text>
        <Switch signalPlacement="OfferOptionsScreen.multiCategoryOffer" accessibilityLabel={t(categoryLabel)} accessibilityHint={t(categoryDescription)}
          value={rule.enabled} disabled={saving} onValueChange={(enabled) => void save({ ...rule, enabled })} />
      </View>
      <Text style={shared.body}>{t(categoryDescription)}</Text>
      {rule.enabled && <View style={[styles.row, styles.limitRow]}>
        {editing ? <View style={actionStyles.associated}>
          <Text style={styles.detail}>{t("Maximum room options")}</Text>
          <TextInput autoFocus selectTextOnFocus inputMode="numeric" maxLength={1} returnKeyType="done"
            signalPlacement="OfferOptionsScreen.maxOptions" accessibilityLabel={t("Maximum room options")}
            value={draft} onChangeText={setDraft} onSubmitEditing={saveLimit} editable={!saving} style={styles.input} />
        </View> : <Text style={styles.detail}>{t("Maximum room options")} {rule.maxOptions}</Text>}
        <Pressable signalAction="ui.OfferOptionsScreen.editLimit.press" signalPlacement="OfferOptionsScreen.editLimit"
          accessibilityRole="button" accessibilityLabel={t(editing ? "Save maximum room options" : "Edit maximum room options")}
          disabled={saving || (editing && !parsed.success)} style={styles.iconButton}
          onPress={editing ? saveLimit : () => setDraft(String(rule.maxOptions))}>
          {editing ? <Check size={16} color={parsed.success ? theme.colors.action : theme.colors.textMuted} />
            : <Pencil size={15} color={theme.colors.action} />}
        </Pressable>
      </View>}
      {error ? <InlineState tone="danger">{error}</InlineState> : null}
    </View> : error ? <>
      <InlineState tone="danger">{error}</InlineState>
      <Button variant="secondary" signalAction="ui.OfferOptionsScreen.reload.press" signalPlacement="OfferOptionsScreen.reload"
        onPress={() => setReload((value) => value + 1)}>{t("Reload settings")}</Button>
    </> : <Text style={shared.body}>{t("Loading…")}</Text>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[2], gap: theme.spacing[2] },
  row: { minHeight: theme.controls.minTarget, flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  limitRow: { justifyContent: "flex-end" },
  label: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flex: 1, minWidth: 0 },
  detail: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, flexShrink: 0 },
  input: {
    width: 30, height: 32, textAlign: "center", borderWidth: 1,
    borderColor: theme.colors.action, borderRadius: theme.radii.sm,
  },
  iconButton: { ...actionStyles.helperIconButton, padding: 0 },
});
