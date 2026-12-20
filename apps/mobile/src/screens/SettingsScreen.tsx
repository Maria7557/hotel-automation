import { RefreshControl } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel, getLanguage } from "../i18n";
import { LanguageSelector } from "../i18n/LanguageSelector";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Alert } from "../monitoring/dialogs";
import { NavigationLink } from "../components/NavigationLink";
import { href, type MainPage, type Navigate } from "../navigation/routes";
import { Pressable } from "@/monitoring/Pressable";
import {
  ArrowLeft,
  BedDouble,
  Bell,
  Building2,
  Check,
  ChevronRight,
  Clock,
  Code2,
  CreditCard,
  FileText,
  FlaskConical,
  Headphones,
  Landmark,
  Layers,
  ListChecks,
  LogOut,
  Plug,
  SlidersHorizontal,
  CalendarRange,
  Users,
} from "lucide-react-native";
import { theme } from "@hotel/design";
import type { HotelProfile } from "@/api/types";
import { actionStyles } from "@/components/actionStyles";
import { Button, InlineState, uiStyles } from "@/components/ui";
import { automationSettingsStyles } from "./automationSettingsStyles";

export function SettingsScreen({
  profile,
  demo,
  onLogout,
  logoutLoading,
  logoutError,
  navigate,
}: {
  profile: HotelProfile;
  demo: boolean;
  onLogout: () => Promise<void>;
  logoutLoading: boolean;
  logoutError: string | null;
  navigate: Navigate;
}) {
  const link = (target: MainPage) => ({ target, onPress: () => navigate(target) });
  const notReady = (title: string) => Alert.alert(title, t("This section will be connected to the API in the next iteration."));
  const [roomCount, setRoomCount] = useState(demo ? 2 : 0);
  const [hasRates, setHasRates] = useState(demo);
  const [setupLoading, setSetupLoading] = useState(!demo);
  const [refreshing, setRefreshing] = useState(false);

  const loadSetup = monitoredAction("action.SettingsScreen.loadSetup", "SettingsScreen.loadSetup", async (signalScope, refresh: boolean = false) => {
    const apiClient = scopedApiClient(signalScope);
    if (demo) return;
    refresh ? setRefreshing(true) : setSetupLoading(true);
    try {
      const rooms = await apiClient.listRooms().catch(() => []);
      const rates = await Promise.all(rooms.map((room) => apiClient.listRates(room.id).catch(() => [])));
      setRoomCount(rooms.length);
      setHasRates(rates.some((roomRates) => roomRates.some((rate) => rate.active)));
    } finally {
      refresh ? setRefreshing(false) : setSetupLoading(false);
    }
  });

  useEffect(() => { void loadSetup(); }, [demo]);

  const setupSteps = useMemo(() => {
    return [
      { title: t("Hotel profile"), detail: t("Name, location and photos"), complete: Boolean(profile.name && profile.city && profile.countryCode), icon: Building2, target: "settings/profile" as const },
      { title: t("Rooms & rates"), detail: roomCount > 0 ? t("Add prices for every room") : t("Add your first room and its prices"), complete: roomCount > 0 && hasRates, icon: BedDouble, target: "settings/rooms" as const },
      { title: t("Website form"), detail: t("Receive website requests"), complete: demo || profile.allowedOrigins.length > 0, icon: Code2, target: "settings/website" as const },
    ];
  }, [demo, hasRates, profile, roomCount, getLanguage()]);
  const completedSteps = setupSteps.filter((step) => step.complete).length;
  const setupProgress = `${Math.round((completedSteps / setupSteps.length) * 100)}%` as `${number}%`;

  return (
    <ScrollView
      style={uiStyles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl signalPlacement="SettingsScreen" refreshing={refreshing} onRefresh={() => void loadSetup(true)} tintColor={theme.colors.action} />}
      showsVerticalScrollIndicator={false}
    >
      <Text accessibilityRole="header" aria-level={1} style={styles.pageTitle}>{t("Settings")}</Text>

      {demo ? <InlineState tone="warning">{t("Demo mode: changes are not saved to the server")}</InlineState> : null}

      <View style={styles.section}>
        <View style={styles.setupHeading}>
          <Text accessibilityRole="header" aria-level={2} style={[automationSettingsStyles.sectionTitle, styles.setupTitle]}>{t("Hotel settings")}</Text>
          {setupLoading ? <ActivityIndicator color={theme.colors.action} /> : <Text style={styles.progressCount}>{completedSteps}/{setupSteps.length}</Text>}
        </View>
        {completedSteps < setupSteps.length && (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: setupLoading ? "0%" : setupProgress }]} />
          </View>
        )}
        <View style={styles.setupCard}>
          {setupSteps.map((step, index) => <SetupRow key={step.title} index={index + 1} {...step} onPress={() => navigate(step.target)} last={index === setupSteps.length - 1} />)}
        </View>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" aria-level={2} style={automationSettingsStyles.sectionTitle}>{t("Automation settings")}</Text>
        <View style={styles.automationGroup}>
          <Text accessibilityRole="header" aria-level={3} style={automationSettingsStyles.ruleTitle}>{t("Automated Offers")}</Text>
          <View style={styles.menuCard}>
            <SettingRow icon={Plug} title={t("Messages Connections")} subtitle={t("Manage email and WhatsApp")} {...link("settings/messages/connections")} />
            <SettingRow icon={FileText} title={t("Messages")} subtitle={t("Message templates")} {...link("settings/messages")} />
            <SettingRow icon={SlidersHorizontal} title={t("Offer rules")} {...link("settings/messages/rules")} last />
          </View>
        </View>
        <View style={styles.automationGroup}>
          <Text accessibilityRole="header" aria-level={3} style={automationSettingsStyles.ruleTitle}>{t("Automated Payment")}</Text>
          <View style={styles.menuCard}>
            <SettingRow icon={CreditCard} title={t("Payment Connections")} {...link("settings/payment/connections")} />
            <SettingRow icon={SlidersHorizontal} title={t("Payment Rules")} subtitle={t("Send offers with payment automatically")} {...link("settings/payment/rules")} last />
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" aria-level={2} style={automationSettingsStyles.sectionTitle}>{t("Platform settings")}</Text>
        <View style={styles.menuCard}>
          <View style={styles.languageSetting}>
            <Text style={styles.settingTitle}>{t("App language")}</Text>
            <LanguageSelector authenticated={!demo} />
          </View>
          <SettingRow icon={Bell} title={t("Notifications")} subtitle={t("Phone and email alerts")} {...link("settings/notifications")} />
          <SettingRow icon={Users} title={t("Team members")} subtitle={t("Invitations will be added later")} onPress={() => notReady(t("Team members"))} last />
        </View>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" aria-level={2} style={automationSettingsStyles.sectionTitle}>{t("Migration testing")}</Text>
        <View style={styles.menuCard}>
          <SettingRow icon={FlaskConical} title={t("Migration testing")} subtitle={t("Redirects")} {...link("settings/migration-testing")} last />
        </View>
      </View>

      <Pressable signalAction="ui.SettingsScreen.onLogout.press" signalPlacement="SettingsScreen.onLogout"
        accessibilityRole="button"
        accessibilityState={{ disabled: logoutLoading, busy: logoutLoading }}
        disabled={logoutLoading}
        onPress={() => void onLogout()}
        style={({ pressed }) => [styles.logout, pressed && styles.pressed, logoutLoading && { opacity: 0.55 }]}
      >
        {logoutLoading ? <ActivityIndicator color={theme.colors.danger} /> : <LogOut size={19} color={theme.colors.danger} />}
        <Text style={styles.logoutText}>{demo ? t("Exit demo") : t("Sign out")}</Text>
      </Pressable>
      {logoutError ? <Text style={styles.logoutError} accessibilityRole="alert">{translateLabel(logoutError)}</Text> : null}

      <View style={styles.section}>
        <Button href={href("settings/support")} signalAction="ui.SettingsScreen.onOpenSupport.press" signalPlacement="SettingsScreen.onOpenSupport"
          variant="secondary" icon={Headphones} onPress={() => navigate("settings/support")}>
          {t("Support")}
        </Button>
      </View>
      <Text style={styles.version}>{t("Hotel Staff · V0.1")}</Text>
    </ScrollView>
  );
}

export function AutomationSettingsMenu({ page, navigate, onBack }: {
  page: "settings/messages/rules" | "settings/payment/connections";
  navigate: Navigate;
  onBack: () => void;
}) {
  const messageRules = page === "settings/messages/rules";
  const link = (target: MainPage) => ({ target, onPress: () => navigate(target) });
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content}>
    <View style={[automationSettingsStyles.heading, styles.menuHeading]}>
      <Pressable signalAction="ui.AutomationSettingsMenu.back.press" signalPlacement="AutomationSettingsMenu.back"
        accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={theme.controls.helperIconSize} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[uiStyles.h2, automationSettingsStyles.grow]}>{t(messageRules ? "Offer rules" : "Payment Connections")}</Text>
    </View>
    <View style={styles.menuCard}>
      {messageRules ? <>
        <SettingRow icon={Clock} title={t("Expirations")} subtitle={t("Offer and payment links and reminders")} {...link("settings/messages/rules/expirations")} />
        <SettingRow icon={ListChecks} title={t("Rules for Automatic stop")} {...link("settings/messages/rules/decline-rules")} />
        <SettingRow icon={SlidersHorizontal} title={t("Room Preference Rules")} {...link("settings/messages/rules/offer-rules")} />
        <SettingRow icon={Layers} title={t("Offers amount per req")} {...link("settings/messages/rules/options")} />
        <SettingRow icon={CalendarRange} title={t("Rules for Alternative Proposition")} {...link("settings/messages/rules/alternative-rules")} last />
      </> : <>
        <SettingRow icon={CreditCard} title="PayPal" {...link("settings/payment/connections/paypal")} />
        <SettingRow icon={Landmark} title={t("Bank transfer")} {...link("settings/payment/connections/bank-transfer")} last />
      </>}
    </View>
  </ScrollView>;
}

function SetupRow({
  index,
  icon: Icon,
  title,
  detail,
  complete,
  onPress,
  target,
  last,
}: {
  index: number;
  icon: typeof Building2;
  title: string;
  detail: string;
  complete: boolean;
  onPress: () => void;
  target: MainPage;
  last: boolean;
}) {
  return <NavigationLink href={href(target)} signalAction="ui.SetupRow.onPress.press" signalPlacement="SetupRow.onPress" accessibilityRole="button" accessibilityLabel={`${title}. ${complete ? t("Completed") : t(detail)}`} onPress={onPress} style={({ pressed }) => [styles.setupRow, !last && styles.settingDivider, pressed && styles.rowPressed]}>
    <View style={[styles.setupStatus, !complete && styles.setupNumber]}>
      {complete ? <Check size={14} color={theme.colors.success} strokeWidth={2} /> : <Text style={styles.setupNumberText}>{index}</Text>}
    </View>
    <View style={styles.settingIcon}><Icon size={20} color={complete ? theme.colors.success : theme.colors.action} /></View>
    <View style={{ flex: 1 }}><Text style={styles.settingTitle}>{translateLabel(title)}</Text><Text style={styles.settingSubtitle}>{complete ? t("Completed") : t(detail)}</Text></View>
    <ChevronRight size={18} color={theme.colors.textMuted} />
  </NavigationLink>;
}

function SettingRow({
  icon: Icon,
  title,
  subtitle,
  badge,
  onPress,
  target,
  last = false,
}: {
  icon: typeof BedDouble;
  title: string;
  subtitle?: string;
  badge?: string;
  onPress: () => void;
  target?: MainPage;
  last?: boolean;
}) {
  return (
    <NavigationLink href={target && href(target)} signalAction="ui.SettingRow.onPress.press" signalPlacement="SettingRow.onPress"
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.settingRow, !last && styles.settingDivider, pressed && styles.rowPressed]}
    >
      <View style={styles.settingIcon}>
        <Icon size={20} color={theme.colors.action} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.settingTitle}>{translateLabel(title)}</Text>
        {subtitle ? <Text style={styles.settingSubtitle}>{translateLabel(subtitle)}</Text> : null}
      </View>
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
      <ChevronRight size={18} color={theme.colors.textMuted} />
    </NavigationLink>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: theme.controls.contentInset, paddingTop: theme.spacing[5], paddingBottom: theme.spacing[10] },
  pageTitle: { ...uiStyles.h2, marginBottom: theme.spacing[2] },
  section: { gap: theme.spacing[2], marginTop: theme.spacing[4] },
  setupHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3] },
  setupTitle: { flexShrink: 1 },
  automationGroup: { gap: theme.spacing[2] },
  languageSetting: { padding: theme.spacing[4], gap: theme.spacing[3] },
  menuHeading: { marginBottom: theme.spacing[3] },
  progressCount: { ...theme.typography.bodySmallMedium, color: theme.colors.action },
  progressTrack: { height: 7, overflow: "hidden", borderRadius: theme.radii.pill, backgroundColor: theme.colors.border },
  progressFill: { height: "100%", borderRadius: theme.radii.pill, backgroundColor: theme.colors.actionAccent },
  setupCard: { overflow: "hidden", borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  setupRow: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: theme.spacing[3], paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[3] },
  setupStatus: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  setupNumber: { borderRadius: 15, backgroundColor: theme.colors.actionTint },
  setupNumberText: { ...theme.typography.captionMedium, color: theme.colors.action },
  menuCard: { backgroundColor: theme.colors.surface, borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.border, overflow: "hidden" },
  settingRow: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: theme.spacing[3], paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[3] },
  settingDivider: { borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  rowPressed: { backgroundColor: theme.colors.actionTint },
  settingIcon: { width: 40, height: 40, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.actionTint },
  settingTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  settingSubtitle: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 2 },
  badge: { ...theme.typography.captionMedium, color: theme.colors.action },
  logout: { minHeight: theme.controls.buttonHeight, marginTop: theme.spacing[8], borderRadius: theme.radii.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing[2], backgroundColor: theme.colors.dangerTint },
  logoutText: { ...theme.typography.button, color: theme.colors.danger },
  logoutError: { ...theme.typography.captionMedium, color: theme.colors.danger, textAlign: "center", marginTop: theme.spacing[2] },
  pressed: { opacity: 0.7 },
  version: { ...theme.typography.caption, color: theme.colors.textMuted, textAlign: "center", marginTop: theme.spacing[5] },
});
