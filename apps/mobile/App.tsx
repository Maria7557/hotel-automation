import { monitoredAction } from "src/monitoring/actions";
import { scopedApiClient } from "src/api/client";
import { t, translateLabel, getLanguage } from "./src/i18n";
import { useTranslation } from "react-i18next";
import { TranslationProvider, setLanguage } from "./src/i18n/Provider";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { Pressable } from "./src/monitoring/Pressable";
import { FontDisplay, useFonts } from "expo-font";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { ClipboardList, Settings, Users, type LucideIcon } from "lucide-react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { theme } from "@hotel/design";
import { ApiError, apiClient, authErrorMessage } from "@/api/client";
import type { HotelProfile, SessionUser } from "@/api/types";
import { getSocialIdentityToken } from "@/auth/social-auth";
import { AuthFlow } from "@/screens/AuthFlow";
import { ClientScreen, ClientsScreen } from "@/screens/ClientsScreen";
import { ReservationScreen } from "@/screens/ReservationScreen";
import { RequestClientStatusProvider } from "@/components/RequestClientStatus";
import { RoomNavigation } from "@/components/RoomLink";
import { TooltipProvider } from "@/components/Tooltip";
import { useDetailPages } from "@/navigation/detail-pages";
import { messageTemplateFromId } from "@/navigation/detail-href";
import { RequestsScreen } from "@/screens/RequestsScreen";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { InventoryScreen, LinkedRoomScreen } from "@/screens/InventoryScreen";
import { HotelProfileScreen } from "@/screens/HotelProfileScreen";
import { MessageSettingsScreen } from "@/screens/MessageSettingsScreen";
import { ConnectionsScreen } from "@/screens/ConnectionsScreen";
import { SiteIntegrationScreen } from "@/screens/SiteIntegrationScreen";
import { SupportScreen } from "@/screens/SupportScreen";
import { NotificationSettingsScreen } from "@/screens/NotificationSettingsScreen";
import { PaymentAvailabilityScreen } from "@/screens/PaymentAvailabilityScreen";
import { ExpirationSettingsScreen } from "@/screens/ExpirationSettingsScreen";
import { OfferSettingsScreen } from "@/screens/OfferSettingsScreen";
import { DemoOfferPreviewScreen, isDemoOfferPreview } from "@/screens/DemoOfferPreviewScreen";
import { PasswordRecoveryScreen } from "@/screens/PasswordRecoveryScreen";
import { passwordResetTokenFromHash } from "@/auth/password-reset-link";
import { observe } from "@hotel/monitoring";
import { installMonitoring, monitor, screenViewed } from "./src/monitoring";
import { MonitoringErrorBoundary } from "./src/monitoring/ErrorBoundary";

type Tab = "requests" | "clients" | "settings";
type AppState =
  | { status: "booting" }
  | { status: "signedOut"; error: string | null }
  | { status: "authenticated"; user: SessionUser; profile: HotelProfile | null }
  | { status: "demo"; profile: HotelProfile };

export default function App() {
  useEffect(() => installMonitoring(), []);
  return <MonitoringErrorBoundary><TranslationProvider><AppContent /></TranslationProvider></MonitoringErrorBoundary>;
}

function AppContent() {
  useTranslation();
  const readResetToken = () => Platform.OS === "web" ? passwordResetTokenFromHash(window.location.hash) : null;
  const [resetToken, setResetToken] = useState(readResetToken);
  const [startWithLogin, setStartWithLogin] = useState(false);
  useEffect(() => {
    if (resetToken !== null) screenViewed("PasswordRecovery");
    else if (isDemoOfferPreview()) screenViewed("DemoOfferPreview");
  }, [resetToken]);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const update = () => setResetToken(readResetToken());
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  if (resetToken !== null) {
    return <SafeAreaProvider><SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <PasswordRecoveryScreen key={resetToken} token={resetToken} onBack={() => {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
        setStartWithLogin(true);
        setResetToken(null);
      }} />
    </SafeAreaView></SafeAreaProvider>;
  }
  return isDemoOfferPreview() ? <DemoOfferPreviewScreen /> : <HotelApp startWithLogin={startWithLogin} />;
}

function HotelApp({ startWithLogin = false }: { startWithLogin?: boolean }) {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular: { uri: Inter_400Regular, display: FontDisplay.SWAP },
    Inter_500Medium: { uri: Inter_500Medium, display: FontDisplay.SWAP },
    Inter_600SemiBold: { uri: Inter_600SemiBold, display: FontDisplay.SWAP },
    Inter_700Bold: { uri: Inter_700Bold, display: FontDisplay.SWAP },
  });
  const [appState, setAppState] = useState<AppState>({ status: "booting" });
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>("requests");
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [siteIntegrationOpen, setSiteIntegrationOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [expirationSettingsOpen, setExpirationSettingsOpen] = useState(false);
  const [paymentAvailabilityOpen, setPaymentAvailabilityOpen] = useState(false);
  const [offerSettingsOpen, setOfferSettingsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const details = useDetailPages();
  const [requestRevision, setRequestRevision] = useState(0);
  const refreshRequests = useCallback(() => setRequestRevision((value) => value + 1), []);
  const openRequest = (id: string) => details.open({ kind: "reservation", id });
  const openClient = (id: string) => details.open({ kind: "client", id });
  const roomPage = details.page?.kind === "room" ? details.page : undefined;
  const templatePage = details.page?.kind === "messageTemplate" ? messageTemplateFromId(details.page.id) : null;
  const sourceDetail = details.source;
  const currentScreen = appState.status === "booting" ? "Bootstrap"
    : appState.status === "signedOut" ? "Authentication"
    : appState.status === "authenticated" && !appState.profile ? "HotelSetup"
    : details.page ? ({ client: "Client", reservation: "Reservation", room: "Room", messageTemplate: "MessageSettings" } as const)[details.page.kind]
    : profileOpen ? "HotelProfile" : inventoryOpen ? "Inventory" : offerSettingsOpen ? "OfferSettings"
    : paymentAvailabilityOpen ? "PaymentAvailability" : expirationSettingsOpen ? "ExpirationSettings" : messagesOpen ? "MessageSettings" : connectionsOpen ? "Connections" : siteIntegrationOpen ? "SiteIntegration"
    : notificationsOpen ? "Notifications" : supportOpen ? "Support"
    : ({ requests: "Requests", clients: "Clients", settings: "Settings" } as const)[tab];
  useEffect(() => {
    if (currentScreen !== "Authentication" && currentScreen !== "Inventory") screenViewed(currentScreen);
  }, [currentScreen, details.page]);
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
          setAppState({ status: "signedOut", error: null });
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
  }, [sessionAttempt]);

  const handleLogout = monitoredAction("action.HotelApp.handleLogout", "HotelApp.handleLogout", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    details.clear();
    if (appState.status === "demo") {
      setAppState({ status: "signedOut", error: null });
      setTab("requests");
      return;
    }
    setLogoutLoading(true);
    setLogoutError(null);
    try {
      await apiClient.logout();
      setTab("requests");
      setAppState({ status: "signedOut", error: null });
    } catch (error) { signalScope.fail(error);
      setLogoutError(t("{{v0}} The local session was cleared.", { v0: authErrorMessage(error) }));
      setTab("requests");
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
  const openTab = (nextTab: Tab) => {
    details.clear();
    setProfileOpen(false);
    setInventoryOpen(false);
    setMessagesOpen(false);
    setConnectionsOpen(false);
    setSiteIntegrationOpen(false);
    setNotificationsOpen(false);
    setOfferSettingsOpen(false);
    setExpirationSettingsOpen(false);
    setPaymentAvailabilityOpen(false);
    setSupportOpen(false);
    setTab(nextTab);
  };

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
              startWithLogin={startWithLogin}
              initialUser={appState.status === "authenticated" ? appState.user : undefined}
              onSocialAuth={handleSocialAuth}
              onAuthenticated={(user, nextProfile) => {
                if (user.uiLanguage) void setLanguage(user.uiLanguage);
                else void apiClient.updateLanguage(getLanguage()).catch(() => {});
                setAppState({ status: "authenticated", user, profile: nextProfile });
              }}
              onDemo={(demoProfile) => {
                setTab("requests");
                setAppState({ status: "demo", profile: demoProfile });
              }}
            />
          </View>
        ) : profile ? (
          <RequestClientStatusProvider key={`${profile.id ?? "demo"}:${appState.status}`} demo={appState.status === "demo"}>
          <RoomNavigation.Provider value={{ openRoom: (id) => details.open({ kind: "room", id }), roomOpen: !!roomPage }}><View style={styles.shell}>
            <View style={[styles.route, details.page && styles.hiddenRoute]}>
              {profileOpen ? (
                <HotelProfileScreen
                  onBack={() => setProfileOpen(false)}
                  initialProfile={profile}
                  demo={appState.status === "demo"}
                  onSaved={(nextProfile) => {
                    setAppState((current) => current.status === "authenticated" ? { ...current, profile: nextProfile } : current.status === "demo" ? { ...current, profile: nextProfile } : current);
                    setProfileOpen(false);
                  }}
                />
              ) : inventoryOpen ? (
                <InventoryScreen onBack={() => setInventoryOpen(false)} />
              ) : offerSettingsOpen ? (
                <OfferSettingsScreen demo={appState.status === "demo"} currency={profile.currency} onBack={() => setOfferSettingsOpen(false)} />
              ) : paymentAvailabilityOpen ? (
                <PaymentAvailabilityScreen demo={appState.status === "demo"} onBack={() => setPaymentAvailabilityOpen(false)} />
              ) : expirationSettingsOpen ? (
                <ExpirationSettingsScreen demo={appState.status === "demo"} onBack={() => setExpirationSettingsOpen(false)} />
              ) : messagesOpen ? (
                <MessageSettingsScreen hotel={profile} onBack={() => setMessagesOpen(false)} demo={appState.status === "demo"} />
              ) : connectionsOpen ? (
                <ConnectionsScreen onBack={() => setConnectionsOpen(false)} demo={appState.status === "demo"} />
              ) : siteIntegrationOpen ? (
                <SiteIntegrationScreen
                  initialProfile={profile}
                  demo={appState.status === "demo"}
                  onBack={() => setSiteIntegrationOpen(false)}
                  onSaved={(settings) => {
                    setAppState((current) => current.status === "authenticated"
                      ? { ...current, profile: current.profile ? { ...current.profile, ...settings } : null }
                      : current.status === "demo"
                        ? { ...current, profile: { ...current.profile, ...settings } }
                        : current);
                  }}
                />
              ) : notificationsOpen ? (
                <NotificationSettingsScreen onBack={() => setNotificationsOpen(false)} demo={appState.status === "demo"} />
              ) : supportOpen ? (
                <SupportScreen onBack={() => setSupportOpen(false)} />
              ) : tab === "requests" ? (
                <RequestsScreen
                  reloadVersion={requestRevision}
                  onOpenRequest={openRequest}
                  onOpenClient={openClient}
                  profile={profile}
                  demo={appState.status === "demo"}
                  onOpenProfile={() => setProfileOpen(true)}
                  onOpenInventory={() => setInventoryOpen(true)}
                  onOpenConnections={() => setConnectionsOpen(true)}
                  onOpenSiteIntegration={() => setSiteIntegrationOpen(true)}
                />
              ) : tab === "clients" ? (
                <ClientsScreen reloadVersion={requestRevision} demo={appState.status === "demo"} onOpenClient={openClient} />
              ) : (
                <SettingsScreen
                  profile={profile}
                  demo={appState.status === "demo"}
                  onLogout={handleLogout}
                  logoutLoading={logoutLoading}
                  logoutError={logoutError}
                  onOpenInventory={() => setInventoryOpen(true)}
                  onOpenProfile={() => setProfileOpen(true)}
                  onOpenMessages={() => setMessagesOpen(true)}
                  onOpenConnections={() => setConnectionsOpen(true)}
                  onOpenSiteIntegration={() => setSiteIntegrationOpen(true)}
                  onOpenNotifications={() => setNotificationsOpen(true)}
                  onOpenOfferSettings={() => setOfferSettingsOpen(true)}
                  onOpenExpirationSettings={() => setExpirationSettingsOpen(true)}
                  onOpenPaymentAvailability={() => setPaymentAvailabilityOpen(true)}
                  onOpenSupport={() => setSupportOpen(true)}
                />
              )}
            </View>
            {sourceDetail ? <View style={[styles.route, (roomPage || templatePage) && styles.hiddenRoute]}>
              {sourceDetail.kind === "reservation" ? <ReservationScreen key={`reservation:${sourceDetail.id}`} id={sourceDetail.id} hotel={profile} demo={appState.status === "demo"} onBack={details.back} onOpenClient={openClient} onOpenRequest={openRequest}
                onOpenMessageTemplate={(id) => details.open({ kind: "messageTemplate", id })} onChanged={refreshRequests} />
                : <ClientScreen key={`client:${sourceDetail.id}`} id={sourceDetail.id} hotel={profile} demo={appState.status === "demo"} onBack={details.back} onOpenRequest={openRequest} onOpenClient={openClient} />}
            </View> : null}
            {roomPage ? <View style={styles.route}><LinkedRoomScreen key={roomPage.id} id={roomPage.id} demo={appState.status === "demo"} onBack={details.back} /></View> : null}
            {templatePage ? <View style={styles.route}><MessageSettingsScreen key={details.page?.id} hotel={profile} initialTemplate={templatePage} demo={appState.status === "demo"} onBack={details.back} /></View> : null}
            <SafeAreaView edges={["bottom"]} style={styles.navSafeArea}>
              <View style={styles.nav} accessibilityRole="tablist">
                <NavItem label={t("Requests")} icon={ClipboardList} selected={tab === "requests"} onPress={() => openTab("requests")} />
                <NavItem label={t("Clients")} icon={Users} selected={tab === "clients"} onPress={() => openTab("clients")} />
                <NavItem label={t("Settings")} icon={Settings} selected={tab === "settings"} onPress={() => openTab("settings")} />
              </View>
            </SafeAreaView>
          </View></RoomNavigation.Provider></RequestClientStatusProvider>
        ) : null}
      </SafeAreaView>
      </TooltipProvider>
    </SafeAreaProvider>
  );
}

function NavItem({ label, icon: Icon, selected, onPress }: { label: string; icon: LucideIcon; selected: boolean; onPress: () => void }) {
  return (
    <Pressable signalAction="ui.NavItem.onPress.press" signalPlacement="NavItem.onPress"
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={translateLabel(label)}
      onPress={onPress}
      style={({ pressed }) => [styles.navItem, selected && styles.navItemSelected, pressed && styles.navItemPressed]}
    >
      <Icon size={22} color={selected ? theme.colors.action : theme.colors.textMuted} strokeWidth={selected ? 2.5 : 2} />
      <Text style={[styles.navLabel, selected && styles.navLabelSelected]}>{translateLabel(label)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loadingCanvas: { flex: 1, backgroundColor: theme.colors.background },
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  shell: { flex: 1 },
  route: { flex: 1 },
  hiddenRoute: { display: "none" },
  bootState: { flex: 1, alignItems: "center", justifyContent: "center", gap: theme.spacing[4], padding: theme.spacing[5] },
  bootMark: { width: 62, height: 62, borderRadius: theme.radii.lg, backgroundColor: theme.colors.action, alignItems: "center", justifyContent: "center", marginBottom: theme.spacing[2] },
  bootMarkText: { ...theme.typography.h1, color: theme.colors.onAction },
  bootText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  restoreError: { backgroundColor: theme.colors.dangerTint, paddingHorizontal: theme.spacing[4], paddingVertical: theme.spacing[3] },
  restoreErrorText: { ...theme.typography.bodySmallMedium, color: theme.colors.danger, textAlign: "center" },
  restoreRetry: { alignSelf: "center", paddingHorizontal: theme.spacing[4], paddingVertical: theme.spacing[3] },
  navSafeArea: { backgroundColor: theme.colors.surface, borderTopWidth: 1, borderTopColor: theme.colors.border },
  nav: { minHeight: 68, flexDirection: "row", paddingHorizontal: theme.spacing[4], paddingTop: theme.spacing[2], gap: theme.spacing[2] },
  navItem: { flex: 1, minHeight: 54, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", gap: theme.spacing[1] },
  navItemSelected: { backgroundColor: theme.colors.actionTint },
  navItemPressed: { opacity: 0.68 },
  navLabel: { ...theme.typography.captionMedium, color: theme.colors.textMuted },
  navLabelSelected: { color: theme.colors.action },
});
