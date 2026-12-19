import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowLeft, ChevronDown, ChevronUp, Globe2, Mail, MessageCircle } from "lucide-react-native";
import { DEFAULT_GUEST_LANGUAGE, type HotelEmailTemplate, type HotelWhatsAppTemplate, type MessageTemplateReference, type TemplateLanguage } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { renderHotelMessageTemplates } from "@hotel/templates";

import { authErrorMessage, scopedApiClient } from "../api/client";
import { mockProfile } from "../api/mock";
import type { HotelProfile } from "../api/types";
import { EmailTemplatePreview } from "../components/EmailTemplatePreview";
import { SelectField } from "../components/SelectField";
import { Button, InlineState, SectionTitle, uiStyles } from "../components/ui";
import { getLanguage, t } from "../i18n";
import { messageTemplateTitle } from "../i18n/message-template-titles";
import { templateLanguageOptions } from "../i18n/template-languages";
import { monitoredAction } from "../monitoring/actions";
import { Pressable } from "../monitoring/Pressable";
import { href, type MainPage, type Navigate } from "../navigation/routes";
import { NavigationLink } from "../components/NavigationLink";
import { messageTemplateId } from "../navigation/detail-href";
import { PublicOfferPreviews } from "./PublicOfferPreviews";

type TemplateRow = (HotelEmailTemplate & { channel: "email" }) | (HotelWhatsAppTemplate & { channel: "whatsapp" });
const templateSections = [
  { id: "email", path: "settings/messages", label: "Email", icon: Mail },
  { id: "whatsapp", path: "settings/messages/whatsapp", label: "WhatsApp", icon: MessageCircle },
  { id: "public-offers", path: "settings/messages/public-offers", label: "Public offers", icon: Globe2 },
] as const;

export function MessageSettingsScreen({ onBack, demo, hotel, initialTemplate, page, navigate }: { page?: MainPage; navigate: Navigate; onBack: () => void; demo: boolean; hotel: HotelProfile; initialTemplate?: MessageTemplateReference }) {
  const section = initialTemplate?.channel ?? templateSections.find(tab => tab.path === page)?.id ?? "email";
  const [language, setLanguage] = useState<TemplateLanguage>(initialTemplate?.language ?? DEFAULT_GUEST_LANGUAGE);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [expanded, setExpanded] = useState<string | null>(initialTemplate ? `${initialTemplate.channel}:${initialTemplate.kind}` : null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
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

  const visibleTemplates = templates.filter(({ kind, channel }) => channel === section && (!initialTemplate || kind === initialTemplate.kind));

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Pressable signalAction="ui.MessageSettingsScreen.back.press" signalPlacement="MessageSettingsScreen.back"
          accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={styles.back}>
          <ArrowLeft size={22} color={theme.colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>{t(initialTemplate ? "Message templates" : "Messages")}</Text>
        <View style={styles.headerSpacer} />
      </View>

      {!initialTemplate ? <View accessibilityRole="tablist" style={styles.tabs}>
        {templateSections.map(({ id, path, label, icon: Icon }) => {
          const selected = id === section;
          return <NavigationLink href={href(path)} key={id} signalAction="ui.MessageSettingsScreen.section.press" signalPlacement="MessageSettingsScreen.section"
            accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => navigate(path)}
            style={({ pressed }) => [styles.tab, selected && styles.selectedTab, pressed && styles.pressed]}>
            <Icon size={16} color={selected ? theme.colors.action : theme.colors.textSecondary} />
            <Text style={[styles.tabLabel, selected && styles.selectedTabLabel]}>{t(label)}</Text>
          </NavigationLink>;
        })}
      </View> : null}

      {section === "public-offers" ? <PublicOfferPreviews hotel={hotel} demo={demo} /> : <>
        <SelectField label={t("Guest message language")} value={language} options={templateLanguageOptions()}
          onChange={(value) => {
            if (value === language) return;
            if (initialTemplate) {
              navigate({ kind: "messageTemplate", id: messageTemplateId({ ...initialTemplate, language: value as TemplateLanguage }) });
            } else {
              setLoading(true);
              setLanguage(value as TemplateLanguage);
            }
          }} />

        {loading ? <ActivityIndicator size="large" color={theme.colors.action} accessibilityLabel={t("Loading templates…")} />
          : loadError ? <View style={styles.list}>
            <InlineState tone="danger">{loadError}</InlineState>
            <Button signalAction="ui.MessageSettingsScreen.load.press" signalPlacement="MessageSettingsScreen.load"
              variant="secondary" onPress={() => setLoadAttempt((attempt) => attempt + 1)}>{t("Try again")}</Button>
          </View>
          : <View style={styles.list}>
            {initialTemplate ? <SectionTitle>{section === "email" ? t("Email") : "WhatsApp"}</SectionTitle> : null}
            {visibleTemplates.map((template) => {
              const key = `${template.channel}:${template.kind}`;
              const open = expanded === key;
              const Chevron = open ? ChevronUp : ChevronDown;
              const Icon = template.channel === "email" ? Mail : MessageCircle;
              return <View style={styles.card} key={key}>
                <Pressable signalAction="ui.MessageSettingsScreen.expand.press" signalPlacement="MessageSettingsScreen.expand"
                  accessibilityRole="button" accessibilityState={{ expanded: open }}
                  onPress={() => setExpanded(open ? null : key)} style={({ pressed }) => [styles.templateRow, pressed && styles.pressed]}>
                  <Icon size={18} color={theme.colors.action} />
                  <Text style={styles.templateTitle}>{messageTemplateTitle(template.kind)}</Text>
                  <Chevron size={20} color={theme.colors.textMuted} />
                </Pressable>
                {open ? <View style={styles.expanded}>{template.channel === "whatsapp"
                  ? <Text selectable style={styles.whatsappText}>{template.text}</Text>
                  : <>
                    <View style={styles.subject}>
                      <Text style={styles.subjectLabel}>{t("Email subject")}</Text>
                      <Text selectable style={styles.subjectText}>{template.subject}</Text>
                    </View>
                    <EmailTemplatePreview template={template} />
                  </>}
                </View> : null}
              </View>;
            })}
            {visibleTemplates.length === 0 ? <InlineState tone="warning">{t("This message template is unavailable.")}</InlineState> : null}
          </View>}
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[10], gap: theme.spacing[4] },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  back: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  headerTitle: { ...theme.typography.h3, flex: 1, color: theme.colors.text, textAlign: "center" },
  headerSpacer: { width: 44 },
  list: { gap: theme.spacing[2] },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  tab: { flex: 1, flexBasis: 94, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing[1], padding: theme.spacing[2], borderRadius: theme.radii.md, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  selectedTab: { borderColor: theme.colors.action, backgroundColor: theme.colors.actionTint },
  tabLabel: { ...theme.typography.bodySmallMedium, flexShrink: 1, color: theme.colors.textSecondary, textAlign: "center" },
  selectedTabLabel: { color: theme.colors.action },
  card: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  templateRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: theme.spacing[3], padding: theme.spacing[3] },
  templateTitle: { ...theme.typography.bodySmallMedium, flex: 1, color: theme.colors.text },
  expanded: { padding: theme.spacing[3], gap: theme.spacing[3], borderTopWidth: 1, borderTopColor: theme.colors.border },
  subject: { gap: theme.spacing[1] },
  subjectText: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  subjectLabel: { ...theme.typography.caption, color: theme.colors.textSecondary },
  whatsappText: { ...theme.typography.bodySmall, color: theme.colors.text, backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.md, padding: theme.spacing[4] },
  pressed: { opacity: 0.65 },
});
