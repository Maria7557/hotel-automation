import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowLeft } from "lucide-react-native";
import { migrationTestingSettingsSchema, type MigrationTestingSettings } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { actionStyles } from "../components/actionStyles";
import { Button, Field, InlineState, uiStyles } from "../components/ui";
import { t, translateLabel } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";
import { Switch } from "../monitoring/controls";

type Draft = { enabled: boolean; email: string; phone: string };

function toDraft(settings: MigrationTestingSettings): Draft {
  return { enabled: settings.enabled, email: settings.email ?? "", phone: settings.phone ?? "" };
}

export function MigrationTestingScreen({ demo, onBack }: { demo: boolean; onBack: () => void }) {
  const [settings, setSettings] = useState<MigrationTestingSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<"email" | "phone", string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient.getMigrationTesting({ demo }).then((result) => {
      if (!active) return;
      setSettings(result);
      setDraft(toDraft(result));
    }).catch(() => {
      if (active) setError(t("Could not load migration testing settings."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [demo, reload]);

  const change = (update: Partial<Draft>) => {
    setDraft((current) => current && { ...current, ...update });
    setErrors({});
    setSaved(false);
  };

  const save = monitoredAction("action.MigrationTestingScreen.save", "MigrationTestingScreen.save", async (scope) => {
    if (!draft || saving) return;
    setError(null);
    const result = migrationTestingSettingsSchema.safeParse({
      ...draft, email: draft.email.trim() || null, phone: draft.phone.trim() || null,
    });
    if (!result.success) {
      const invalid = result.error.flatten().fieldErrors;
      setErrors({
        ...(invalid.email ? { email: t("Enter a valid test email address.") } : {}),
        ...(invalid.phone ? { phone: t("Enter a valid international WhatsApp number.") } : {}),
      });
      return;
    }
    setSaving(true);
    try {
      const updated = await scopedApiClient(scope).saveMigrationTesting(result.data, { demo });
      setSettings(updated);
      setDraft(toDraft(updated));
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save migration testing settings."));
    } finally {
      setSaving(false);
    }
  });

  const toggleLabel = t("Turn on migration testing");
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.row}>
      <Pressable signalAction="ui.MigrationTestingScreen.onBack.press" signalPlacement="MigrationTestingScreen.onBack"
        accessibilityRole="button" accessibilityLabel={t("Back to Settings")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={20} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={uiStyles.h1}>{t("Migration testing")}</Text>
    </View>
    {loading ? <ActivityIndicator color={theme.colors.action} /> : draft ? <>
      {settings?.enabled ? <InlineState tone="warning">{t("Guest messages are currently redirected.")}</InlineState> : null}
      <View style={styles.card}>
        <Text accessibilityRole="header" style={uiStyles.h2}>{t("Redirects")}</Text>
        <Text style={styles.hint}>{t("While migration testing is on, guest emails and WhatsApp messages go to the test contacts below. Hotel notifications continue to go to the hotel.")}</Text>
        <Text style={styles.hint}>{t("Queued messages use the setting in effect when sending starts.")}</Text>
        <Field label={t("Test email")} value={draft.email} error={errors.email} editable={!saving} autoCapitalize="none"
          autoCorrect={false} keyboardType="email-address" maxLength={320} onChangeText={(email) => change({ email })} />
        <Field label={t("Test phone / WhatsApp")} value={draft.phone} error={errors.phone} editable={!saving}
          helper={t("Use an international number with + or 00.")} keyboardType="phone-pad" maxLength={50}
          onChangeText={(phone) => change({ phone })} />
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{toggleLabel}</Text>
          <Switch signalPlacement="MigrationTestingScreen.enabled" accessibilityLabel={toggleLabel} disabled={saving}
            value={draft.enabled} onValueChange={(enabled) => change({ enabled })} />
        </View>
      </View>
      <Button signalAction="ui.MigrationTestingScreen.save.press" signalPlacement="MigrationTestingScreen.save"
        loading={saving} onPress={() => void save()}>{t("Save redirects")}</Button>
    </> : <Button signalAction="ui.MigrationTestingScreen.reload.press" signalPlacement="MigrationTestingScreen.reload"
      variant="secondary" onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button>}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {saved ? <InlineState tone="success">{t("Redirect settings saved.")}</InlineState> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: theme.controls.contentInset, paddingBottom: theme.spacing[8], gap: theme.spacing[5], width: "100%", maxWidth: 860, alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  card: { padding: theme.spacing[4], gap: theme.spacing[4], borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3] },
  switchLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1 },
});
