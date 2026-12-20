import { ArrowLeft, Pencil } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { DEFAULT_GUEST_LANGUAGE, type AlternativeStayMessages, type AlternativeStayReason, type TemplateLanguage } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { defaultAlternativeStayReason } from "@hotel/templates";
import { apiClient, scopedApiClient } from "@/api/client";
import { actionStyles } from "@/components/actionStyles";
import { NavigationLink } from "@/components/NavigationLink";
import { SelectField } from "@/components/SelectField";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { templateLanguageOptions } from "@/i18n/template-languages";
import { monitoredAction } from "@/monitoring/actions";
import { Pressable } from "@/monitoring/Pressable";
import { href, type Navigate } from "@/navigation/routes";
import { alternativeRuleSections, declineRuleSections } from "@/requests/automatic-offer-review";
import { RoomCapacityRuleForm } from "./RoomCapacityRuleForm";
import { automationSettingsStyles } from "./automationSettingsStyles";

export function OfferRuleGuideScreen({ alternative, demo, onBack, navigate }: {
  alternative: boolean; demo: boolean; onBack: () => void; navigate: Navigate;
}) {
  const sections = alternative ? alternativeRuleSections : declineRuleSections;
  const [language, setLanguage] = useState<TemplateLanguage>(DEFAULT_GUEST_LANGUAGE);
  const [editingReason, setEditingReason] = useState<AlternativeStayReason["kind"] | null>(null);
  const [messages, setMessages] = useState<AlternativeStayMessages>({});
  const [edited, setEdited] = useState<ReadonlySet<TemplateLanguage>>(new Set());
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!alternative) return;
    let active = true;
    setLoading(true);
    setLoaded(false);
    setSaved(false);
    setError(null);
    setEdited(new Set());
    void apiClient.getOfferSettings({ demo }).then((settings) => {
      if (active) {
        setMessages(settings.alternativeStayMessages ?? {});
        setLoaded(true);
      }
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : t("Could not load offer settings.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [alternative, demo]);
  const save = monitoredAction("action.OfferRuleGuideScreen.save", "OfferRuleGuideScreen.save", async (scope) => {
    setSaving(true);
    setError(null);
    try {
      const alternativeStayMessages = Object.fromEntries([...edited].map((key) => [key, messages[key]]));
      const settings = await scopedApiClient(scope).saveOfferSettings({ alternativeStayMessages }, { demo });
      setMessages(settings.alternativeStayMessages ?? {});
      setEdited(new Set());
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save offer settings."));
    } finally {
      setSaving(false);
    }
  });
  return <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, automationSettingsStyles.content]} keyboardShouldPersistTaps="handled">
    <View style={automationSettingsStyles.heading}>
      <Pressable signalAction="ui.OfferRuleGuideScreen.onBack.press" signalPlacement="OfferRuleGuideScreen.onBack"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={theme.controls.helperIconSize} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h3, automationSettingsStyles.grow]}>{t(alternative ? "Rules for Alternative Proposition" : "Rules for Automatic stop")}</Text>
    </View>
    {!alternative ? <RoomCapacityRuleForm demo={demo} /> : null}
    <View style={styles.group}>
      {sections.map(({ title, icon: SectionIcon, description, reasons, link, messageVariants = [] }) => {
        const firstVariant = messageVariants[0];
        const activeVariant = messageVariants.find(({ reason }) => reason.kind === editingReason);
        return <View key={title}
          style={[uiStyles.card, alternative ? styles.alternativeRule : automationSettingsStyles.section]}>
          <View style={automationSettingsStyles.heading}>
            {SectionIcon ? <View aria-hidden style={automationSettingsStyles.icon}>
              <SectionIcon size={theme.controls.helperIconSize} color={theme.colors.action} />
            </View> : null}
            <Text accessibilityRole="header" style={[automationSettingsStyles.ruleTitle, automationSettingsStyles.grow]}>{t(title)}</Text>
            {firstVariant ? <Pressable
              signalAction="ui.OfferRuleGuideScreen.editMessage.press" signalPlacement="OfferRuleGuideScreen.editMessage"
              accessibilityRole="button" accessibilityLabel={`${t("Edit")} · ${t(title)}`}
              accessibilityState={{ expanded: !!activeVariant }}
              onPress={() => setEditingReason(activeVariant ? null : firstVariant.reason.kind)}
              style={actionStyles.helperIconButton}>
              <Pencil aria-hidden size={theme.controls.helperIconSize} color={theme.colors.action} />
            </Pressable> : null}
          </View>
          {description ? <Text style={[automationSettingsStyles.body, alternative && styles.indented]}>{t(description)}</Text> : null}
          {activeVariant ? <View style={styles.message}>
            {messageVariants.length > 1 ? <SelectField label={t("Message scenario")} value={activeVariant.reason.kind}
              options={messageVariants.map(({ label, reason }) => ({ label: t(label), value: reason.kind }))}
              onChange={(value) => setEditingReason(messageVariants.find(({ reason }) => reason.kind === value)?.reason.kind ?? null)} /> : null}
            <SelectField label={t("Guest message language")} value={language} options={templateLanguageOptions()}
              onChange={(value) => setLanguage(value as TemplateLanguage)} />
            <Field label={t("Custom guest message")} helper={t("Leave blank to use the default message.")}
              value={messages[language]?.[activeVariant.reason.kind] ?? ""} multiline maxLength={2000}
              editable={!loading && !saving && loaded} onChangeText={(value) => {
                setMessages((current) => ({ ...current, [language]: { ...current[language], [activeVariant.reason.kind]: value } }));
                setEdited((current) => new Set(current).add(language));
                setSaved(false);
              }} />
            <Text style={automationSettingsStyles.ruleTitle}>{t("Default message preview")}</Text>
            <Text selectable style={automationSettingsStyles.body}>{defaultAlternativeStayReason(activeVariant.reason, language)}</Text>
          </View> : null}
          {reasons ? <View accessibilityRole="list" style={styles.reasons}>
            {reasons.map(({ label, icon: Icon, link: reasonLink }) => <View key={label} accessibilityRole="listitem" style={styles.reason}>
              <View aria-hidden style={automationSettingsStyles.icon}>
                <Icon size={theme.controls.helperIconSize} color={theme.colors.action} />
              </View>
              <View style={styles.reasonCopy}>
                <Text style={styles.reasonText}>{t(label)}</Text>
                {reasonLink ? <NavigationLink href={href(reasonLink.page)} accessibilityRole="link"
                  signalAction="ui.OfferRuleGuideScreen.openRule.press" signalPlacement="OfferRuleGuideScreen.openRule"
                  onPress={() => navigate(reasonLink.page)}>
                  <Text style={styles.reasonLink}>{t(reasonLink.label)}</Text>
                </NavigationLink> : null}
              </View>
            </View>)}
          </View> : null}
          {link ? <View style={styles.link}>
            <Button href={href(link.page)} variant="secondary" size="compact"
              signalAction="ui.OfferRuleGuideScreen.openRule.press" signalPlacement="OfferRuleGuideScreen.openRule"
              onPress={() => navigate(link.page)}>{t(link.label)}</Button>
          </View> : null}
        </View>;
      })}
    </View>
    {alternative && loading ? <ActivityIndicator color={theme.colors.action} /> : null}
    {alternative && error ? <InlineState tone="danger">{error}</InlineState> : null}
    {alternative && saved ? <InlineState tone="success">{t("Saved")}</InlineState> : null}
    {alternative ? <Button signalAction="ui.OfferRuleGuideScreen.save.press" signalPlacement="OfferRuleGuideScreen.save"
      onPress={save} loading={saving} disabled={!loaded || edited.size === 0}>{t("Save messages")}</Button> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  group: { gap: theme.spacing[3] },
  alternativeRule: { gap: theme.spacing[1] },
  message: { gap: theme.spacing[2], paddingTop: theme.spacing[3] },
  indented: { marginStart: 24 + theme.spacing[2] },
  reasons: { gap: theme.spacing[2] },
  reason: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  reasonCopy: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: theme.spacing[2] },
  reasonText: { ...automationSettingsStyles.body, flexShrink: 1 },
  reasonLink: { ...theme.typography.captionMedium, color: theme.colors.action, textDecorationLine: "underline" },
  link: { alignSelf: "flex-start" },
});
