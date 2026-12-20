import { monitoredAction } from "src/monitoring/actions";
import { scopedApiClient } from "src/api/client";
import { t, translateLabel, getLanguage } from "./src/i18n";
import { useTranslation } from "react-i18next";
import { TranslationProvider, setLanguage } from "./src/i18n/Provider";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Pressable } from "./src/monitoring/Pressable";
import { FontDisplay, useFonts } from "expo-font";
import { Inter_300Light } from "@expo-google-fonts/inter/300Light";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { BedDouble, CalendarDays, ClipboardList, Settings, Users, type LucideIcon } from "lucide-react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { theme } from "@hotel/design";
import { ApiError, apiClient, authErrorMessage } from "@/api/client";
import { mockProfile } from "@/api/mock";
import type { HotelProfile, SessionUser } from "@/api/types";
import { getSocialIdentityToken } from "@/auth/social-auth";
import { AuthFlow } from "@/screens/AuthFlow";
import { ClientScreen, ClientsScreen } from "@/screens/ClientsScreen";
import { ReservationScreen } from "@/screens/ReservationScreen";
import { RequestClientStatusProvider } from "@/components/RequestClientStatus";
import { RoomNavigation } from "@/components/RoomLink";
import { RoomTitleProvider } from "@/components/RoomTitle";
import { TooltipProvider } from "@/components/Tooltip";
import { NavigationLink } from "@/components/NavigationLink";
import { useNavigation } from "@/navigation/use-navigation";
import { WebReleaseNotice } from "@/components/WebReleaseNotice";
import { href, isAuthPage, isInventoryPage } from "@/navigation/routes";
import { messageTemplateFromId } from "@/navigation/detail-href";
import { RequestsScreen } from "@/screens/RequestsScreen";
import { OfferRuleGuideScreen } from "@/screens/OfferRuleGuideScreen";
import { OfferOptionsScreen } from "@/screens/OfferOptionsScreen";
import { AutomaticOfferRulesScreen } from "@/screens/AutomaticOfferRulesScreen";
import { RoomAvailabilityScreen } from "@/screens/RoomAvailabilityScreen";
import { ReservationScheduleScreen } from "@/screens/ReservationScheduleScreen";
import { ScheduleItemScreen } from "@/screens/ScheduleItemScreen";
import { AutomationSettingsMenu, SettingsScreen } from "@/screens/SettingsScreen";
import { InventoryScreen, LinkedRoomScreen } from "@/screens/InventoryScreen";
import { HotelProfileScreen } from "@/screens/HotelProfileScreen";
import { MessageSettingsScreen } from "@/screens/MessageSettingsScreen";
import { ConnectionsScreen } from "@/screens/ConnectionsScreen";
import { SiteIntegrationScreen } from "@/screens/SiteIntegrationScreen";
import { SupportScreen } from "@/screens/SupportScreen";
import { NotificationSettingsScreen } from "@/screens/NotificationSettingsScreen";
import { PaymentAvailabilityScreen } from "@/screens/PaymentAvailabilityScreen";
import { ExpirationSettingsScreen } from "@/screens/ExpirationSettingsScreen";
import { MigrationTestingScreen } from "@/screens/MigrationTestingScreen";
import { OfferSettingsScreen } from "@/screens/OfferSettingsScreen";
import { DemoOfferPreviewScreen, isDemoOfferPreview } from "@/screens/DemoOfferPreviewScreen";
import { PasswordRecoveryScreen } from "@/screens/PasswordRecoveryScreen";
import { PasswordResetAdminScreen } from "@/screens/PasswordResetAdminScreen";
import { passwordResetTokenFromHash } from "@/auth/password-reset-link";
import { observe } from "@hotel/monitoring";
import { installMonitoring, monitor, screenViewed } from "./src/monitoring";
import { MonitoringErrorBoundary } from "./src/monitoring/ErrorBoundary";

type Tab = "requests" | "schedule" | "availability" | "clients" | "settings";
type AppState =
  | { status: "booting" }
  | { status: "signedOut"; error: string | null }
  | { status: "authenticated"; user: SessionUser; profile: HotelProfile | null }
  | { status: "demo"; profile: HotelProfile };

export default function App() {
  useEffect(() => installMonitoring(), []);
  return <MonitoringErrorBoundary><TranslationProvider><View style={styles.app}>
    <WebReleaseNotice />
    <AppContent />
  </View></TranslationProvider></MonitoringErrorBoundary>;
}

function AppContent() {
  useTranslation();
  const [hash, setHash] = useState(() => Platform.OS === "web" ? window.location.hash : "");
  const resetToken = passwordResetTokenFromHash(hash);
  const passwordResetAdmin = hash === "#/admin/passwords";
  useEffect(() => {
    if (resetToken !== null) screenViewed("PasswordRecovery");
    else if (passwordResetAdmin) screenViewed("PasswordResetAdmin");
    else if (isDemoOfferPreview()) screenViewed("DemoOfferPreview");
  }, [resetToken, passwordResetAdmin]);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  if (passwordResetAdmin) {
    return <SafeAreaProvider><SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <PasswordResetAdminScreen />
    </SafeAreaView></SafeAreaProvider>;
  }
  if (resetToken !== null) {
    return <SafeAreaProvider><SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <PasswordRecoveryScreen key={resetToken} token={resetToken} onBack={() => {
        window.history.replaceState(null, "", href("login"));
        setHash(href("login"));
      }} />
    </SafeAreaView></SafeAreaProvider>;
  }
  return isDemoOfferPreview() ? <DemoOfferPreviewScreen /> : <HotelApp />;
}

function HotelApp() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_300Light: { uri: Inter_300Light, display: FontDisplay.SWAP },
    Inter_400Regular: { uri: Inter_400Regular, display: FontDisplay.SWAP },
    Inter_500Medium: { uri: Inter_500Medium, display: FontDisplay.SWAP },
    Inter_600SemiBold: { uri: Inter_600SemiBold, display: FontDisplay.SWAP },
    Inter_700Bold: { uri: Inter_700Bold, display: FontDisplay.SWAP },
  });
  const [appState, setAppState] = useState<AppState>({ status: "booting" });
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const { page, base, source: sourceDetail, availabilitySearch, navigate, back } = useNavigation();
  const [demoAvailabilityEntry] = useState(() => availabilitySearch?.demo === true);
  const tab: Tab = base === "schedule" || base === "availability" ? base
    : base.startsWith("settings") ? "settings" : base.startsWith("clients") ? "clients" : "requests";
  const detail = typeof page !== "string" && page.kind !== "availabilitySearch" ? page : null;
  const roomPage = detail?.kind === "room" ? detail : null;
  const templatePage = detail?.kind === "messageTemplate" ? messageTemplateFromId(detail.id) : null;
  const ready = appState.status === "demo" || (appState.status === "authenticated" && !!appState.profile);
  useEffect(() => {
    if (ready && isAuthPage(page)) navigate("requests", true);
    else if (appState.status === "authenticated" && !appState.profile && page !== "setup") navigate("setup", true);
    else if (appState.status === "signedOut" && page === "welcome" && Platform.OS === "web" && window.location.hash) navigate("welcome", true);
  }, [ready, page, appState, navigate]);
  const [requestRevision, setRequestRevision] = useState(0);
  const refreshRequests = useCallback(() => setRequestRevision((value) => value + 1), []);
  const openRequest = (id: string) => navigate({ kind: "reservation", id });
  const openClient = (id: string) => navigate({ kind: "client", id });
  const currentScreen = appState.status === "booting" ? "Bootstrap"
    : appState.status === "signedOut" ? "Authentication"
    : appState.status === "authenticated" && !appState.profile ? "HotelSetup"
    : detail ? ({ client: "Client", reservation: "Reservation", scheduleItem: "ScheduleItem", room: "Room", messageTemplate: "MessageSettings" } as const)[detail.kind]
    : base === "settings/profile" ? "HotelProfile" : isInventoryPage(base) ? "Inventory" : base === "settings/offers" ? "OfferSettings"
    : base === "settings/messages/connections" ? "Connections" : base === "settings/messages/rules" ? "MessageRules"
    : base === "settings/messages/rules/decline-rules" ? "DeclineRules"
    : base === "settings/messages/rules/alternative-rules" ? "AlternativePropositionRules"
    : base === "settings/messages/rules/offer-rules" ? "AutomaticOfferRules"
    : base === "settings/messages/rules/options" ? "OfferOptions"
    : base === "settings/messages/rules/expirations" ? "ExpirationSettings" : base.startsWith("settings/messages") ? "MessageSettings"
    : base === "settings/payment/connections" ? "PaymentConnections" : base === "settings/payment/connections/paypal" ? "PayPalSettings"
    : base === "settings/payment/connections/bank-transfer" ? "BankTransferSettings" : base === "settings/payment/rules" ? "PaymentAvailability"
    : base === "settings/website" ? "SiteIntegration"
    : base === "settings/notifications" ? "Notifications" : base === "settings/migration-testing" ? "MigrationTesting" : base === "settings/support" ? "Support"
    : ({ requests: "Requests", schedule: "ReservationSchedule", availability: "RoomAvailability", clients: "Clients", settings: "Settings" } as const)[tab];
  useEffect(() => {
    if (currentScreen !== "Authentication" && currentScreen !== "Inventory") screenViewed(currentScreen);
  }, [currentScreen, detail]);
  const monitoringUser = appState.status === "authenticated" ? appState.user.id : "";
  const monitoringUserName = appState.status === "authenticated" ? appState.user.displayName ?? "" : "";
  const monitoringCompany = appState.status === "authenticated" ? appState.profile?.id ?? "" : "";
  const monitoringCompanyName = appState.status === "authenticated" && monitoringCompany ? appState.profile?.name ?? "" : "";
  const monitoringAuthState = monitoringUser ? "authenticated" : appState.status === "demo" || appState.status === "signedOut" && !appState.error ? "anonymous" : "unknown";
  useEffect(() => {
    observe(() => monitor?.setContext({ userId: monitoringUser, companyId: monitoringCompany, companyName: monitoringCompanyName, userName: monitoringUserName,
      authState: monitoringAuthState }));
  }, [monitoringUser, monitoringUserName, monitoringCompany, monitoringCompanyName, monitoringAuthState]);
  useEffect(() => {
    if (fontError) observe(() => monitor?.warn("app.fonts.unavailable", { placement: "app.bootstrap" }));
  }, [fontError]);

  useEffect(() => {
    let active = true;
    const restore = monitoredAction("action.HotelApp.restore", "HotelApp.restore", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
      try {
        const user = await apiClient.getSession();
        if (user?.uiLanguage) await setLanguage(user.uiLanguage);
        else if (user) void apiClient.updateLanguage(getLanguage()).catch(() => {});
        if (!active) return;
        if (!user) {
          setAppState(demoAvailabilityEntry ? { status: "demo", profile: mockProfile } : { status: "signedOut", error: null });
          return;
        }
        try {
          const profile = await apiClient.getHotel();
          if (active) setAppState({ status: "authenticated", user, profile });
        } catch (error) { signalScope.fail(error);
          if (error instanceof ApiError && error.code === "HOTEL_NOT_FOUND") {
            if (active) setAppState({ status: "authenticated", user, profile: null });
            return;
          }
          throw error;
        }
      } catch (error) { signalScope.fail(error);
        if (active) {
          setAppState({ status: "signedOut", error: authErrorMessage(error) });
        }
      }
    });
    void restore();
    return () => { active = false; };
  }, [demoAvailabilityEntry, sessionAttempt]);

  const handleLogout = monitoredAction("action.HotelApp.handleLogout", "HotelApp.handleLogout", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    if (appState.status === "demo") {
      setAppState({ status: "signedOut", error: null });
      navigate("welcome", true);
      return;
    }
    setLogoutLoading(true);
    setLogoutError(null);
    try {
      await apiClient.logout();
      navigate("welcome", true);
      setAppState({ status: "signedOut", error: null });
    } catch (error) { signalScope.fail(error);
      setLogoutError(t("{{v0}} The local session was cleared.", { v0: authErrorMessage(error) }));
      navigate("welcome", true);
      setAppState({ status: "signedOut", error: t("{{v0}} The local session was cleared.", { v0: authErrorMessage(error) }) });
    } finally {
      setLogoutLoading(false);
    }
  });

  const handleSocialAuth = monitoredAction("action.HotelApp.handleSocialAuth", "HotelApp.handleSocialAuth", async (signalScope, provider: "google" | "apple") => {
    const apiClient = scopedApiClient(signalScope);
    const idToken = await getSocialIdentityToken(provider);
    const session = await apiClient.socialLogin({ provider, idToken });
    try {
      const profile = await apiClient.getHotel();
      return { user: session.user, profile };
    } catch (error) { signalScope.fail(error);
      if (error instanceof ApiError && error.code === "HOTEL_NOT_FOUND") {
        return { user: session.user, profile: null };
      }
      throw error;
    }
  });

  // Web remains usable with fallback fonts while custom fonts load or if they fail.
  if (Platform.OS !== "web" && !fontsLoaded && !fontError) return <View style={styles.loadingCanvas} />;

  const profile = appState.status === "authenticated" ? appState.profile : appState.status === "demo" ? appState.profile : null;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <TooltipProvider>
      <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
        {appState.status === "booting" ? (
          <View style={styles.bootState} accessibilityLabel={t("Restoring session")}>
            <View style={styles.bootMark}><Text style={styles.bootMarkText}>H</Text></View>
            <ActivityIndicator color={theme.colors.action} />
            <Text style={styles.bootText}>{t("Checking your secure session…")}</Text>
          </View>
        ) : appState.status === "signedOut" || (appState.status === "authenticated" && !appState.profile) ? (
          <View style={{ flex: 1 }}>
            {appState.status === "signedOut" && appState.error ? (
              <View style={styles.restoreError} accessibilityRole="alert">
                <Text style={styles.restoreErrorText}>{translateLabel(appState.error)}</Text>
                <Pressable signalAction="ui.HotelApp.setAppState.press" signalPlacement="HotelApp.setAppState" accessibilityRole="button" onPress={() => {
                  setAppState({ status: "booting" });
                  setSessionAttempt((attempt) => attempt + 1);
                }} style={styles.restoreRetry}>
                  <Text style={styles.restoreErrorText}>{t("Try again")}</Text>
                </Pressable>
              </View>
            ) : null}
            <AuthFlow
              page={isAuthPage(page) ? page : "login"}
              navigate={navigate}
              onBack={isAuthPage(page) ? back : () => navigate("welcome", true)}
              initialUser={appState.status === "authenticated" ? appState.user : undefined}
              onSocialAuth={handleSocialAuth}
              onAuthenticated={(user, nextProfile) => {
                if (user.uiLanguage) void setLanguage(user.uiLanguage);
                else void apiClient.updateLanguage(getLanguage()).catch(() => {});
                setAppState({ status: "authenticated", user, profile: nextProfile });
              }}
              onDemo={(demoProfile) => {
                navigate("requests", true);
                setAppState({ status: "demo", profile: demoProfile });
              }}
            />
          </View>
        ) : profile ? (
          <RequestClientStatusProvider key={`${profile.id ?? "demo"}:${appState.status}`} demo={appState.status === "demo"}>
          <RoomTitleProvider demo={appState.status === "demo"}><RoomNavigation.Provider value={{ openRoom: (id) => navigate({ kind: "room", id }), roomOpen: !!roomPage }}><View style={styles.shell}>
            <View style={[styles.route, detail && styles.hiddenRoute]}>
              {base === "settings/profile" ? (
                <HotelProfileScreen
                  onBack={back}
                  initialProfile={profile}
                  demo={appState.status === "demo"}
                  onSaved={(nextProfile) => {
                    setAppState((current) => current.status === "authenticated" ? { ...current, profile: nextProfile } : current.status === "demo" ? { ...current, profile: nextProfile } : current);
                    back();
                  }}
                />
              ) : isInventoryPage(base) ? (
                !roomPage && <InventoryScreen
                  page={base}
                  navigate={navigate}
                  onBack={back}
                  servicePhotoSettings={{
                    urls: profile.servicePhotoUrls,
                    demo: appState.status === "demo",
                    onSaved: (servicePhotoUrls) => {
                      setAppState((current) => (current.status === "authenticated" || current.status === "demo") && current.profile
                        ? { ...current, profile: { ...current.profile, servicePhotoUrls } }
                        : current);
                    },
                  }}
                  checkInSettings={{
                    days: profile.allowedCheckInDays,
                    demo: appState.status === "demo",
                    onSaved: (allowedCheckInDays) => {
                      setAppState((current) => (current.status === "authenticated" || current.status === "demo") && current.profile
                        ? { ...current, profile: { ...current.profile, allowedCheckInDays } }
                        : current);
                    },
                  }}
                />
              ) : base === "settings/offers" ? (
                <OfferSettingsScreen demo={appState.status === "demo"} currency={profile.currency} onBack={back} />
              ) : base === "settings/messages/rules" || base === "settings/payment/connections" ? (
                <AutomationSettingsMenu page={base} navigate={navigate} onBack={back} />
              ) : base === "settings/payment/rules" || base === "settings/payment/connections/paypal" || base === "settings/payment/connections/bank-transfer" ? (
                <PaymentAvailabilityScreen demo={appState.status === "demo"} onBack={back}
                  section={base === "settings/payment/rules" ? "rules" : base === "settings/payment/connections/paypal" ? "paypal" : "bank-transfer"} />
              ) : base === "settings/messages/rules/expirations" ? (
                <ExpirationSettingsScreen demo={appState.status === "demo"} onBack={back} />
              ) : base === "settings/migration-testing" ? (
                <MigrationTestingScreen demo={appState.status === "demo"} onBack={back} />
              ) : base === "settings/messages/rules/decline-rules" || base === "settings/messages/rules/alternative-rules" ? (
                <OfferRuleGuideScreen alternative={base === "settings/messages/rules/alternative-rules"} demo={appState.status === "demo"} onBack={back} navigate={navigate} />
              ) : base === "settings/messages/rules/options" ? (
                <OfferOptionsScreen demo={appState.status === "demo"} onBack={back} />
              ) : base === "settings/messages/rules/offer-rules" ? (
                <AutomaticOfferRulesScreen demo={appState.status === "demo"} onBack={back} navigate={navigate} />
              ) : base === "settings/messages/connections" ? (
                <ConnectionsScreen onBack={back} demo={appState.status === "demo"} />
              ) : base.startsWith("settings/messages") ? (
                <MessageSettingsScreen hotel={profile} page={base} navigate={navigate} onBack={back} demo={appState.status === "demo"} />
              ) : base === "settings/website" ? (
                <SiteIntegrationScreen
                  initialProfile={profile}
                  demo={appState.status === "demo"}
                  onBack={back}
                  onSaved={(settings) => {
                    setAppState((current) => current.status === "authenticated"
                      ? { ...current, profile: current.profile ? { ...current.profile, ...settings } : null }
                      : current.status === "demo"
                        ? { ...current, profile: { ...current.profile, ...settings } }
                        : current);
                  }}
                />
              ) : base === "settings/notifications" ? (
                <NotificationSettingsScreen onBack={back} demo={appState.status === "demo"} />
              ) : base === "settings/support" ? (
                <SupportScreen onBack={back} />
              ) : tab === "requests" ? (
                <RequestsScreen
                  page={base} navigate={navigate} onBack={back}
                  reloadVersion={requestRevision}
                  onOpenRequest={openRequest}
                  onRequestsChanged={refreshRequests}
                  onOpenClient={openClient}
                  profile={profile}
                  demo={appState.status === "demo"}
                  onOpenProfile={() => navigate("settings/profile")}
                  onOpenInventory={() => navigate("settings/rooms")}
                  onOpenConnections={() => navigate("settings/messages/connections")}
                  onOpenSiteIntegration={() => navigate("settings/website")}
                />
              ) : tab === "schedule" ? (
                <ReservationScheduleScreen demo={appState.status === "demo"} timezone={profile.timezone} reloadVersion={requestRevision} onOpenStay={(id) => navigate({ kind: "scheduleItem", id })} />
              ) : tab === "availability" ? (
                <RoomAvailabilityScreen key={availabilitySearch ? href(availabilitySearch) : "availability"}
                  search={availabilitySearch} demo={appState.status === "demo"} timezone={profile.timezone} />
              ) : tab === "clients" ? (
                <ClientsScreen creating={base === "clients/new"} navigate={navigate} onBack={back} reloadVersion={requestRevision} demo={appState.status === "demo"} onOpenClient={openClient} />
              ) : (
                <SettingsScreen
                  profile={profile}
                  demo={appState.status === "demo"}
                  onLogout={handleLogout}
                  logoutLoading={logoutLoading}
                  logoutError={logoutError}
                  navigate={navigate}
                />
              )}
            </View>
            {sourceDetail ? <View style={[styles.route, (roomPage || templatePage) && styles.hiddenRoute]}>
              {sourceDetail.kind === "scheduleItem" ? <ScheduleItemScreen key={sourceDetail.id} id={sourceDetail.id} hotel={profile} demo={appState.status === "demo"} onBack={back} onChanged={refreshRequests} onOpenClient={openClient} onOpenRequest={openRequest} />
                : sourceDetail.kind === "reservation" ? <ReservationScreen key={`reservation:${sourceDetail.id}`} id={sourceDetail.id} hotel={profile} demo={appState.status === "demo"} onBack={back} onOpenClient={openClient} onOpenRequest={openRequest}
                onOpenAvailability={navigate} onOpenMessageTemplate={(id) => navigate({ kind: "messageTemplate", id })} onChanged={refreshRequests} />
                : <ClientScreen key={`client:${sourceDetail.id}`} id={sourceDetail.id} hotel={profile} demo={appState.status === "demo"} onBack={back} onOpenRequest={openRequest} onOpenClient={openClient} />}
            </View> : null}
            {roomPage ? <View style={styles.route}><LinkedRoomScreen key={roomPage.id} page={roomPage} navigate={navigate} demo={appState.status === "demo"} onBack={back} /></View> : null}
            {templatePage ? <View style={styles.route}><MessageSettingsScreen key={detail?.id} navigate={navigate} hotel={profile} initialTemplate={templatePage} demo={appState.status === "demo"} onBack={back} /></View> : null}
            <SafeAreaView edges={["bottom"]} style={styles.navSafeArea}>
              <View style={styles.nav} accessibilityRole="tablist">
                <NavItem label={t("Requests")} icon={ClipboardList} selected={tab === "requests"} target="requests" onPress={() => navigate("requests")} />
                <NavItem label={t("Schedule")} icon={CalendarDays} selected={tab === "schedule"} target="schedule" onPress={() => navigate("schedule")} />
                <NavItem label={t("Availability")} icon={BedDouble} selected={tab === "availability"} target="availability" onPress={() => navigate("availability")} />
                <NavItem label={t("Clients")} icon={Users} selected={tab === "clients"} target="clients" onPress={() => navigate("clients")} />
                <NavItem label={t("Settings")} icon={Settings} selected={tab === "settings"} target="settings" onPress={() => navigate("settings")} />
              </View>
            </SafeAreaView>
          </View></RoomNavigation.Provider></RoomTitleProvider></RequestClientStatusProvider>
        ) : null}
      </SafeAreaView>
      </TooltipProvider>
    </SafeAreaProvider>
  );
}

function NavItem({ label, icon: Icon, selected, target, onPress }: { target: Tab; label: string; icon: LucideIcon; selected: boolean; onPress: () => void }) {
  const { width } = useWindowDimensions();
  return (
    <NavigationLink href={href(target)} signalAction="ui.NavItem.onPress.press" signalPlacement="NavItem.onPress"
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={translateLabel(label)}
      onPress={onPress}
      style={({ pressed }) => [styles.navItem, width < 400 && styles.compactItem, selected && styles.navItemSelected, pressed && styles.navItemPressed]}
    >
      <Icon size={22} color={selected ? theme.colors.action : theme.colors.textMuted} strokeWidth={selected ? 2.5 : 2} />
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.navLabel, width < 400 && styles.compactLabel, selected && styles.navLabelSelected]}>{translateLabel(label)}</Text>
    </NavigationLink>
  );
}

const styles = StyleSheet.create({
  loadingCanvas: { flex: 1, backgroundColor: theme.colors.background },
  app: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  shell: { flex: 1 },
  route: { flex: 1 },
  hiddenRoute: { display: "none" },
  bootState: { flex: 1, alignItems: "center", justifyContent: "center", gap: theme.spacing[4], padding: theme.spacing[5] },
  bootMark: { width: 62, height: 62, borderRadius: theme.radii.lg, backgroundColor: theme.colors.actionFill, alignItems: "center", justifyContent: "center", marginBottom: theme.spacing[2] },
  bootMarkText: { ...theme.typography.h1, color: theme.colors.onAction },
  bootText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  restoreError: { backgroundColor: theme.colors.dangerTint, paddingHorizontal: theme.spacing[4], paddingVertical: theme.spacing[3] },
  restoreErrorText: { ...theme.typography.bodySmallMedium, color: theme.colors.danger, textAlign: "center" },
  restoreRetry: { alignSelf: "center", paddingHorizontal: theme.spacing[4], paddingVertical: theme.spacing[3] },
  navSafeArea: { backgroundColor: theme.colors.surface, borderTopWidth: 1, borderTopColor: theme.colors.border },
  nav: { minHeight: 68, flexDirection: "row", paddingHorizontal: theme.spacing[1], paddingTop: theme.spacing[2], gap: 2 },
  navItem: { flex: 1, minHeight: 54, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", gap: theme.spacing[1] },
  navItemSelected: { backgroundColor: theme.colors.actionTint },
  navItemPressed: { opacity: 0.68 },
  navLabel: { ...theme.typography.captionMedium, color: theme.colors.textMuted, maxWidth: "100%" },
  compactItem: { flexBasis: "auto", minWidth: theme.controls.minTarget },
  compactLabel: { fontSize: 11 },
  navLabelSelected: { color: theme.colors.action },
});
