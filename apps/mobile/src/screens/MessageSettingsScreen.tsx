import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowLeft, ChevronDown, ChevronUp, Mail, MessageCircle, Send } from "lucide-react-native";
import { DEFAULT_GUEST_LANGUAGE, type HotelEmailTemplate, type HotelEmailTemplateKind, type HotelWhatsAppTemplate, type MessageTemplateReference, type TemplateLanguage } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { renderHotelMessageTemplates } from "@hotel/templates";

import { authErrorMessage, scopedApiClient } from "../api/client";
import { mockProfile } from "../api/mock";
import { EmailTemplatePreview } from "../components/EmailTemplatePreview";
import { SelectField } from "../components/SelectField";
import { Button, Field, InlineState, SectionTitle, uiStyles } from "../components/ui";
import { getLanguage, t } from "../i18n";
import { templateLanguageOptions } from "../i18n/template-languages";
import { monitoredAction } from "../monitoring/actions";
import { Pressable } from "../monitoring/Pressable";

type TemplateRow = (HotelEmailTemplate & { channel: "email" }) | (HotelWhatsAppTemplate & { channel: "whatsapp" });

export function MessageSettingsScreen({ onBack, demo, initialTemplate }: { onBack: () => void; demo: boolean; initialTemplate?: MessageTemplateReference }) {
  const [language, setLanguage] = useState<TemplateLanguage>(initialTemplate?.language ?? DEFAULT_GUEST_LANGUAGE);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [expanded, setExpanded] = useState<string | null>(initialTemplate ? `${initialTemplate.channel}:${initialTemplate.kind}` : null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [recipient, setRecipient] = useState("");
  const [sending, setSending] = useState(false);
  const sendInProgress = useRef(false);
  const [sendResult, setSendResult] = useState<{ tone: "success" | "danger"; message: string } | null>(null);
  const staffLanguage = getLanguage();

  useEffect(() => {
    let current = true;
    const load = monitoredAction("action.MessageSettingsScreen.load", "MessageSettingsScreen.load", async (signalScope) => {
      const client = scopedApiClient(signalScope);
      setLoading(true);
      setLoadError(null);
      try {
        const next = demo
          ? renderHotelMessageTemplates({ hotel: mockProfile, settings: null, language, staffLanguage })
          : await client.listMessageTemplates(language);
        if (current) setTemplates([
          ...next.templates.map((template) => ({ ...template, channel: "email" as const })),
          ...(next.whatsappTemplates ?? []).map((template) => ({ ...template, channel: "whatsapp" as const })),
        ]);
      } catch (error) {
        signalScope.fail(error);
        if (current) setLoadError(authErrorMessage(error));
      } finally {
        if (current) setLoading(false);
      }
    });
    void load();
    return () => { current = false; };
  }, [demo, language, loadAttempt, staffLanguage]);

  const send = monitoredAction("action.MessageSettingsScreen.sendTest", "MessageSettingsScreen.sendTest", async (signalScope, kind: HotelEmailTemplateKind) => {
    if (sendInProgress.current || demo) return;
    const client = scopedApiClient(signalScope);
    const to = recipient.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      setSendResult({ tone: "danger", message: t("Check the recipient email address.") });
      return;
    }
    sendInProgress.current = true;
    setSending(true);
    setSendResult(null);
    try {
      await client.sendTestEmail(kind, language, to);
      setSendResult({ tone: "success", message: t("Test email accepted for delivery to {{v0}}.", { v0: to }) });
    } catch (error) {
      signalScope.fail(error);
      setSendResult({ tone: "danger", message: authErrorMessage(error) });
    } finally {
      sendInProgress.current = false;
      setSending(false);
    }
  });

  const channels = initialTemplate ? [initialTemplate.channel] : ["email", "whatsapp"] as const;
  const visibleTemplates = initialTemplate
    ? templates.filter(({ kind, channel }) => kind === initialTemplate.kind && channel === initialTemplate.channel)
    : templates;

  return (
    <KeyboardAvoidingView style={uiStyles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Pressable signalAction="ui.MessageSettingsScreen.back.press" signalPlacement="MessageSettingsScreen.back"
            accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={styles.back}>
            <ArrowLeft size={22} color={theme.colors.text} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.headerTitle}>{t("Message templates")}</Text>
          <View style={styles.headerSpacer} />
        </View>

        <SelectField label={t("Guest email language")} value={language} options={templateLanguageOptions()} disabled={sending}
          onChange={(value) => {
            if (value === language) return;
            setLoading(true);
            setLanguage(value as TemplateLanguage);
            setSendResult(null);
          }} />

        {loading ? <ActivityIndicator size="large" color={theme.colors.action} accessibilityLabel={t("Loading templates…")} />
          : loadError ? <View style={styles.list}>
            <InlineState tone="danger">{loadError}</InlineState>
            <Button signalAction="ui.MessageSettingsScreen.load.press" signalPlacement="MessageSettingsScreen.load"
              variant="secondary" onPress={() => setLoadAttempt((attempt) => attempt + 1)}>{t("Try again")}</Button>
          </View>
          : <View style={styles.groups}>
            {channels.map((channel) => <View style={styles.list} key={channel}>
              <SectionTitle>{channel === "email" ? t("Email") : "WhatsApp"}</SectionTitle>
              {visibleTemplates.filter((template) => template.channel === channel).map((template) => {
                const key = `${template.channel}:${template.kind}`;
                const open = expanded === key;
                const Chevron = open ? ChevronUp : ChevronDown;
                const Icon = template.channel === "email" ? Mail : MessageCircle;
                return <View style={styles.card} key={key}>
                  <Pressable signalAction="ui.MessageSettingsScreen.expand.press" signalPlacement="MessageSettingsScreen.expand"
                    accessibilityRole="button" accessibilityState={{ expanded: open, disabled: sending }} disabled={sending}
                    onPress={() => {
                      setExpanded(open ? null : key);
                      setSendResult(null);
                    }} style={({ pressed }) => [styles.templateRow, pressed && styles.pressed]}>
                    <Icon size={18} color={theme.colors.action} />
                    <Text style={styles.templateTitle}>{template.channel === "email" ? template.subject : template.name}</Text>
                    <Chevron size={20} color={theme.colors.textMuted} />
                  </Pressable>
                  {open ? <View style={styles.expanded}>{template.channel === "whatsapp"
                    ? <Text selectable style={styles.whatsappText}>{template.text}</Text>
                    : <>
                    <EmailTemplatePreview template={template} />
                    {demo ? <InlineState tone="warning">{t("Test email is unavailable in demo mode.")}</InlineState>
                      : <>
                        <Field label={t("Recipient email")} accessibilityLabel={t("Recipient email")} value={recipient}
                          keyboardType="email-address" maxLength={320} editable={!sending}
                          onChangeText={(value) => { setRecipient(value); setSendResult(null); }} />
                        <Button signalAction="ui.MessageSettingsScreen.sendTest.press" signalPlacement="MessageSettingsScreen.sendTest"
                          variant="secondary" icon={Send} loading={sending} disabled={!recipient.trim()}
                          onPress={() => void send(template.kind)}>{t("Send test email")}</Button>
                        {sendResult ? <InlineState tone={sendResult.tone}>{sendResult.message}</InlineState> : null}
                      </>}
                    </>}
                  </View> : null}
                </View>;
              })}
            </View>)}
            {visibleTemplates.length === 0 ? <InlineState tone="warning">{t("This message template is unavailable.")}</InlineState> : null}
          </View>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[10], gap: theme.spacing[4] },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  back: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  headerTitle: { ...theme.typography.h3, flex: 1, color: theme.colors.text, textAlign: "center" },
  headerSpacer: { width: 44 },
  list: { gap: theme.spacing[2] },
  groups: { gap: theme.spacing[5] },
  card: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  templateRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: theme.spacing[3], padding: theme.spacing[3] },
  templateTitle: { ...theme.typography.bodySmallMedium, flex: 1, color: theme.colors.text },
  expanded: { padding: theme.spacing[3], gap: theme.spacing[3], borderTopWidth: 1, borderTopColor: theme.colors.border },
  whatsappText: { ...theme.typography.bodySmall, color: theme.colors.text, backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.md, padding: theme.spacing[4] },
  pressed: { opacity: 0.65 },
});
