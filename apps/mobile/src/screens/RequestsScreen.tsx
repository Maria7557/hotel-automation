import { RefreshControl, TextInput } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel, getLanguage, locale } from "../i18n";
import { canBulkDeleteRequest, requestStatusDescriptions } from "../requests/status";
import { DASHBOARD_PAGE_SIZE, dashboardActionStatuses, requestStatusLabels, type DashboardActionStatus, type DashboardQuery } from "@hotel/contracts";
import { RequestCard } from "@/components/RequestCard";
import { CreateActionLink } from "@/components/CreateActionLink";
import { actionStyles } from "@/components/actionStyles";
import { PAYMENT_LINK_POLL_INTERVAL_MS, PaymentLinkActions, paymentLinkQueued } from "@/components/PaymentLinkActions";
import { Tooltip } from "@/components/Tooltip";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { NavigationLink } from "../components/NavigationLink";
import { href, type Navigate, type MainPage } from "../navigation/routes";
import { Pressable } from "@/monitoring/Pressable";
import { ArrowDown, ArrowUp, BedDouble, Building2, Check, CheckCircle2, ChevronRight, Code2, ListChecks, Mail, MessageCircle, Search, SlidersHorizontal, Trash2, X } from "lucide-react-native";
import { requestStatusAppearance, theme, type StatusColors } from "@hotel/design";
import { apiClient } from "@/api/client";
import type { ConnectionStatus, DashboardSnapshot, HotelProfile, HotelRequest, RequestStatus } from "@/api/types";
import { Button, EmptyState, InlineState, uiStyles } from "@/components/ui";
import { ManualRequestModal } from "../requests/ManualRequestModal";
import { RequestBulkDeleteModal } from "../requests/RequestBulkDeleteModal";

type ViewMode = "actions" | "all";
type ActionFilter = "all" | DashboardActionStatus;
type AllFilter = "all" | RequestStatus;

const countColors = {
  neutral: { backgroundColor: theme.colors.border, color: theme.colors.textSecondary },
  action: { backgroundColor: "#F6D0D3", color: "#93323D" },
  waiting: { backgroundColor: "#F7DFAE", color: "#775016" },
  total: { backgroundColor: "#BFE7D3", color: "#176345" },
} as const satisfies Record<string, StatusColors>;
type CountTone = keyof typeof countColors;

const filterLabels = { ...requestStatusLabels, new: "New", attention: "Not delivered" };
const filterGroups = [
  { title: "Automatic", statuses: ["new"], countTone: "neutral" },
  { title: "Action needed", statuses: dashboardActionStatuses, countTone: "action" },
  { title: "Waiting for client", statuses: ["completed", "waiting"], countTone: "waiting" },
  { title: "Finalised", statuses: ["booked"], countTone: "neutral" },
  { title: "Cancelled", statuses: ["cancelled"], countTone: "neutral" },
] as const satisfies readonly { title: string; statuses: readonly RequestStatus[]; countTone: CountTone }[];
const searchHeight = 52;
const filterTitleSpace = theme.typography.captionMedium.lineHeight + theme.spacing[2];

type RequestsScreenProps = {
  page: MainPage;
  navigate: Navigate;
  onBack: () => void;
  profile: HotelProfile;
  demo: boolean;
  reloadVersion: number;
  onOpenProfile: () => void;
  onOpenInventory: () => void;
  onOpenConnections: () => void;
  onOpenSiteIntegration: () => void;
  onOpenRequest: (id: string) => void;
  onRequestsChanged: () => void;
  onOpenClient: (id: string) => void;
};

export function RequestsScreen({ page: route, navigate, onBack, profile, demo, reloadVersion, onOpenProfile, onOpenInventory, onOpenConnections, onOpenSiteIntegration, onOpenRequest, onOpenClient, onRequestsChanged }: RequestsScreenProps) {
  const [dashboard, setDashboard] = useState<DashboardSnapshot | null>(null);
  const [connections, setConnections] = useState<ConnectionStatus[]>([]);
  const [roomCount, setRoomCount] = useState(demo ? 2 : 0);
  const [hasRates, setHasRates] = useState(demo);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const viewMode: ViewMode = route === "requests/all" ? "all" : "actions";
  const [actionFilter, setActionFilter] = useState<ActionFilter>("all");
  const [allFilter, setAllFilter] = useState<AllFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState<DashboardQuery["sort"]>("desc");
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(true);
  const requestSequence = useRef(0);
  const listRef = useRef<FlatList<HotelRequest>>(null);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const creating = route === "requests/new";
  const [createdMessage, setCreatedMessage] = useState<string | null>(null);

  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ ids: string[] } | { status: AllFilter } | null>(null);

  function toggleRequest(id: string) {
    setSelected((current) => {
      if (!current) return current;
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function requestsDeleted(count: number) {
    setDeleteTarget(null);
    setSelected(null);
    setActionError(null);
    setCreatedMessage(count === 1 ? t("1 request deleted.") : t("Requests deleted: {{v0}}", { v0: count }));
    setPage(1);
    onRequestsChanged();
  }

  const scope: DashboardQuery["scope"] = viewMode;
  const status = viewMode === "actions" ? actionFilter : allFilter;
  const search = viewMode === "all" ? debouncedSearch : "";
  const load = useCallback(monitoredAction("action.RequestsScreen.load", "RequestsScreen.load", async (signalScope, refresh: boolean = false) => {
    const apiClient = scopedApiClient(signalScope);
    const sequence = ++requestSequence.current;
    setListLoading(!refresh);
    setRefreshing(refresh);
    setError(null);
    try {
      const nextDashboard = await apiClient.getDashboard({ demo, scope, status, search, sort, page, limit: DASHBOARD_PAGE_SIZE });
      if (sequence === requestSequence.current) {
        setDashboard(nextDashboard);
        setActionFilter((current) => current !== "all" && nextDashboard.statusCounts[current] === 0 ? "all" : current);
        setAllFilter((current) => current !== "all" && nextDashboard.statusCounts[current] === 0 ? "all" : current);
        if (status !== "all" && nextDashboard.statusCounts[status] === 0) setPage(1);
      }
    } catch { signalScope.fail(undefined);
      if (sequence === requestSequence.current) setError("Could not load requests. Check your connection and try again.");
    } finally {
      if (sequence === requestSequence.current) {
        setLoading(false);
        setListLoading(false);
        setRefreshing(false);
      }
    }
  }), [demo, scope, status, search, sort, page]);
  const latestLoad = useRef(load);
  latestLoad.current = load;

  useEffect(() => {
    const deadline = Date.parse(dashboard?.nextProcessingDeadlineAt ?? "");
    if (!Number.isFinite(deadline)) return;
    const timer = setTimeout(() => { void latestLoad.current(true); }, Math.max(250, deadline - Date.now() + 50));
    return () => clearTimeout(timer);
  }, [dashboard?.nextProcessingDeadlineAt]);

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    void load();
    return () => { requestSequence.current++; };
  }, [load, reloadVersion]);
  useEffect(() => {
    const timer = setTimeout(() => { setDebouncedSearch(searchQuery.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    let cancelled = false;
    const inventory = demo
      ? Promise.resolve({ roomCount: 2, hasRates: true })
      : apiClient.listRooms()
          .then(async (rooms) => {
            const rates = await Promise.all(rooms.map((room) => apiClient.listRates(room.id).catch(() => [])));
            return { roomCount: rooms.length, hasRates: rates.some((roomRates) => roomRates.some((rate) => rate.active)) };
          })
          .catch(() => ({ roomCount: 0, hasRates: false }));
    void Promise.all([
      demo ? Promise.resolve([]) : apiClient.getConnections().catch(() => []),
      inventory,
    ]).then(([nextConnections, nextInventory]) => {
      if (cancelled) return;
      setConnections(nextConnections);
      setRoomCount(nextInventory.roomCount);
      setHasRates(nextInventory.hasRates);
    });
    return () => { cancelled = true; };
  }, [demo, reloadVersion]);

  const connectionIssues = useMemo(
    () => connections.filter((connection) => connection.configured && connection.state !== "connected"),
    [connections, getLanguage()],
  );
  const visibleRequests = listLoading || error ? [] : dashboard?.requests ?? [];

  useEffect(() => {
    const pending = dashboard?.requests.filter(paymentLinkQueued) ?? [];
    if (!pending.length || listLoading || refreshing || busyRequestId !== null) return;
    const interval = pending.some(({ status }) => status === "payment") ? PAYMENT_LINK_POLL_INTERVAL_MS : 10_000;
    const timer = setTimeout(() => { void latestLoad.current(true); }, interval);
    return () => clearTimeout(timer);
  }, [dashboard?.requests, listLoading, refreshing, busyRequestId]);

  const updatePaymentLink = monitoredAction("action.RequestsScreen.updatePaymentLink", "RequestsScreen.updatePaymentLink", async (signalScope, request: HotelRequest, send: boolean) => {
    const apiClient = scopedApiClient(signalScope);
    setBusyRequestId(request.id);
    setActionError(null);
    setCreatedMessage(null);
    try {
      if (send) await apiClient.sendPaymentLink(request.id, { demo });
      else await apiClient.markPaymentLinkSent(request.id, { demo });
      if (send && demo) setCreatedMessage(t("Payment link simulated. No messages were sent."));
      await latestLoad.current(true);
    } catch (error) {
      signalScope.fail(error);
      setActionError(error instanceof Error ? error.message : t("Could not update the payment link. Try again."));
    } finally {
      setBusyRequestId(null);
    }
  });

  const createForm = creating ? <ManualRequestModal demo={demo} onClose={onBack} onCreated={(result) => {
    navigate("requests/all", true);
    setAllFilter("all");
    setSearchQuery(`#${result.reservationNumber}`);
    setDebouncedSearch(`#${result.reservationNumber}`);
    setPage(1);
    setCreatedMessage(demo ? t("Request #{{v0}} added to this demo. No messages were sent.", { v0: result.reservationNumber })
      : result.roomProposalCount && result.deliveriesScheduled > 0 ? t("Request #{{v0}} created. {{v1}} room proposals are queued for delivery.", { v0: result.reservationNumber, v1: result.roomProposalCount })
      : result.deliveriesScheduled > 0 ? t("Request #{{v0}} created. The offer is queued for delivery.", { v0: result.reservationNumber })
      : t("Request #{{v0}} saved for review. No guest message was sent.", { v0: result.reservationNumber }));
  }} /> : null;

  if (loading) return <View style={[uiStyles.screen, styles.loading]} accessibilityLabel={t("Loading requests")}><ActivityIndicator color={theme.colors.action} size="large" /><Text style={styles.loadingText}>{t("Loading requests…")}</Text></View>;
  if (!dashboard) return <View style={[uiStyles.screen, styles.errorState]}><EmptyState title={t("Requests unavailable")} description={error ?? t("Try loading again.")} /><Button signalAction="ui.RequestsScreen.load.press" signalPlacement="RequestsScreen.load" onPress={() => void load()}>{t("Try again")}</Button></View>;

  const setupComplete = Boolean(profile.name && profile.city && profile.countryCode)
    && roomCount > 0
    && hasRates
    && connections.some((connection) => connection.kind === "mail" && connection.state === "connected")
    && connections.some((connection) => connection.kind === "waha" && connection.state === "connected")
    && profile.allowedOrigins.length > 0;

  if (!demo && !dashboard.hasRequests && !setupComplete) {
    return <><SetupPath
      profile={profile}
      connections={connections}
      roomCount={roomCount}
      hasRates={hasRates}
      refreshing={refreshing}
      onRefresh={() => void load(true)}
      onOpenProfile={onOpenProfile}
      onOpenInventory={onOpenInventory}
      onOpenConnections={onOpenConnections}
      onOpenSiteIntegration={onOpenSiteIntegration}
      onCreateRequest={() => navigate("requests/new")}
    />{createForm}</>;
  }

  return <><FlatList
    ref={listRef}
    style={uiStyles.screen}
    contentContainerStyle={styles.content}
    data={visibleRequests}
    keyExtractor={(item) => item.id}
    renderItem={({ item }) => {
      if (selected) {
        const checked = selected.has(item.id);
        const disabled = !checked && !canBulkDeleteRequest(item);
        return <View style={styles.selectionRow}>
          <Pressable signalPlacement="RequestsScreen.selectRequest" accessibilityRole="checkbox"
            accessibilityLabel={disabled
              ? t("Request #{{v0}} cannot be deleted", { v0: item.reservationNumber })
              : t("Select request #{{v0}}", { v0: item.reservationNumber })}
            accessibilityState={{ checked, disabled }} disabled={disabled} onPress={() => toggleRequest(item.id)}
            style={styles.checkboxTarget}>
            <View style={[styles.checkbox, checked && styles.checkboxChecked, disabled && styles.checkboxDisabled]}>
              {checked ? <Check size={15} color={theme.colors.onAction} /> : null}
            </View>
          </Pressable>
          <View style={styles.selectionCard}><RequestCard request={item} hotel={profile} demo={demo} onOpenClient={onOpenClient} /></View>
        </View>;
      }
      return <RequestCard request={item} hotel={profile} demo={demo} onOpen={() => onOpenRequest(item.id)} onOpenClient={onOpenClient} onChanged={() => { void latestLoad.current(true); }}>
        {viewMode === "actions" && item.status === "payment" ? <PaymentLinkActions request={item} busy={busyRequestId !== null} onMarkSent={() => void updatePaymentLink(item, false)} onSend={() => void updatePaymentLink(item, true)} /> : null}
      </RequestCard>;
    }}
    ItemSeparatorComponent={() => <View style={{ height: theme.spacing[3] }} />}
    ListHeaderComponent={<>
      <DashboardHeader
        hotelName={profile.name}
        dashboard={dashboard}
        connectionIssues={connectionIssues}
        viewMode={viewMode}
        setViewMode={(value) => { navigate(value === "all" ? "requests/all" : "requests"); setPage(1); }}
        actionFilter={actionFilter}
        setActionFilter={(value) => { setActionFilter(value); setPage(1); }}
        allFilter={allFilter}
        setAllFilter={(value) => { setAllFilter(value); setPage(1); }}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        sort={sort}
        setSort={(value) => { setSort(value); setPage(1); }}
        onCreateRequest={() => navigate("requests/new")}
        onOpenDeclineRules={() => navigate("requests/decline-rules")}
      />
      {dashboard.hasRequests ? <View style={styles.bulkActions}>
        {selected ? <>
          <Text style={styles.shownCount} accessibilityLiveRegion="polite">{t("Selected: {{v0}}", { v0: selected.size })}</Text>
          <Button signalPlacement="RequestsScreen.cancelSelection" size="compact" variant="tertiary" onPress={() => setSelected(null)}>{t("Cancel")}</Button>
          <Button signalPlacement="RequestsScreen.deleteSelected" size="compact" variant="danger" icon={Trash2}
            disabled={!selected.size} onPress={() => setDeleteTarget({ ids: [...selected] })}>{t("Delete selected")}</Button>
          <Button signalPlacement="RequestsScreen.deleteByFilters" size="compact" variant="secondary" icon={SlidersHorizontal}
            onPress={() => setDeleteTarget({ status })}>{t("Delete by filters")}</Button>
        </> : <Button signalPlacement="RequestsScreen.startBulkDelete" size="compact" variant="tertiary" icon={Trash2}
          disabled={busyRequestId !== null} onPress={() => setSelected(new Set())}>{t("Bulk delete")}</Button>}
      </View> : null}
      {createdMessage ? <View style={styles.requestAlert}><InlineState tone="success">{createdMessage}</InlineState></View> : null}
      {actionError ? <View style={styles.requestAlert}><InlineState tone="danger">{actionError}</InlineState></View> : null}
    </>}
    ListEmptyComponent={listLoading ? <View style={styles.listState}><ActivityIndicator accessibilityLabel={t("Loading requests")} color={theme.colors.action} /></View>
      : error ? <View style={styles.listState}><InlineState tone="danger">{translateLabel(error)}</InlineState><Button signalAction="ui.RequestsScreen.load.press" signalPlacement="RequestsScreen.load" variant="secondary" onPress={() => void load()}>{t("Try again")}</Button></View>
      : viewMode === "actions" ? <ActionEmptyState /> : <EmptyState title={t("No matching requests")} description={t("Try another filter or search.")} />}
    ListFooterComponent={!error && dashboard.pagination.total > 0 ? <RequestPagination shownCount={visibleRequests.length} total={dashboard.pagination.total} page={dashboard.pagination.page} limit={dashboard.pagination.limit} loading={listLoading} onPage={setPage} /> : undefined}
    refreshControl={<RefreshControl signalPlacement="RequestsScreen" refreshing={refreshing} onRefresh={() => void load(true)} tintColor={theme.colors.action} />}
    initialNumToRender={14}
    maxToRenderPerBatch={20}
    windowSize={8}
    removeClippedSubviews
    showsVerticalScrollIndicator={false}
  />{createForm}
    {deleteTarget ? <RequestBulkDeleteModal target={deleteTarget} statusLabels={filterLabels} demo={demo}
      onClose={() => setDeleteTarget(null)} onDeleted={requestsDeleted} /> : null}
  </>;
}

function SetupPath(props: {
  profile: HotelProfile;
  connections: ConnectionStatus[];
  roomCount: number;
  hasRates: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenProfile: () => void;
  onOpenInventory: () => void;
  onOpenConnections: () => void;
  onOpenSiteIntegration: () => void;
  onCreateRequest: () => void;
}) {
  const { profile, connections, roomCount, hasRates, refreshing, onRefresh, onOpenProfile, onOpenInventory, onOpenConnections, onOpenSiteIntegration, onCreateRequest } = props;
  const mailConnected = connections.some((connection) => connection.kind === "mail" && connection.state === "connected");
  const whatsappConnected = connections.some((connection) => connection.kind === "waha" && connection.state === "connected");
  const steps = [
    { title: t("Hotel profile"), detail: t("Name, location and photos"), complete: Boolean(profile.name && profile.city && profile.countryCode), icon: Building2, target: "settings/profile" as const, onPress: onOpenProfile },
    { title: t("Rooms & rates"), detail: roomCount ? t("Add prices for your rooms") : t("Add your first room and its prices"), complete: roomCount > 0 && hasRates, icon: BedDouble, target: "settings/rooms" as const, onPress: onOpenInventory },
    { title: t("Mail"), detail: t("Send offers from your hotel address"), complete: mailConnected, icon: Mail, target: "settings/messages/connections" as const, onPress: onOpenConnections },
    { title: "WhatsApp", detail: t("Send offers from your hotel number"), complete: whatsappConnected, icon: MessageCircle, target: "settings/messages/connections" as const, onPress: onOpenConnections },
    { title: t("Website form"), detail: t("Receive website requests"), complete: profile.allowedOrigins.length > 0, icon: Code2, target: "settings/website" as const, onPress: onOpenSiteIntegration },
  ];
  const completed = steps.filter((step) => step.complete).length;
  const progress = `${Math.round((completed / steps.length) * 100)}%` as `${number}%`;

  return <FlatList
    style={uiStyles.screen}
    contentContainerStyle={styles.setupContent}
    data={steps}
    keyExtractor={(item) => item.title}
    refreshControl={<RefreshControl signalPlacement="RequestsScreen" refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.action} />}
    ListHeaderComponent={<>
      <RequestsHeader hotelName={profile.name} greeting={t("Welcome to")} onCreateRequest={onCreateRequest} />
      <View style={styles.setupIntro}>
        <Text style={styles.setupTitle}>{completed === steps.length ? t("Ready for your first request") : t("Set up your hotel")}</Text>
        <Text style={styles.setupSubtitle}>{completed === steps.length ? t("Your form and sending channels are ready.") : t("Complete these steps to receive and send offers automatically.")}</Text>
        <View style={styles.setupProgressRow}><Text style={styles.setupProgressLabel}>{completed} {" "}{t("of")}{" "}{steps.length}</Text><Text style={styles.setupProgressPercent}>{progress}</Text></View>
        <View style={styles.setupProgressTrack}><View style={[styles.setupProgressFill, { width: progress }]} /></View>
      </View>
    </>}
    renderItem={({ item, index }) => <SetupStep index={index + 1} {...item} />}
    ItemSeparatorComponent={() => <View style={styles.setupSeparator} />}
    ListFooterComponent={<Text style={styles.setupFooter}>{completed === steps.length ? t("Website requests appear here.") : t("Choose the next step.")}</Text>}
    showsVerticalScrollIndicator={false}
  />;
}

function SetupStep({ index, title, detail, complete, icon: Icon, target, onPress }: { target: MainPage; index: number; title: string; detail: string; complete: boolean; icon: typeof Building2; onPress: () => void }) {
  return <NavigationLink href={href(target)} signalAction="ui.SetupStep.onPress.press" signalPlacement="SetupStep.onPress" accessibilityRole="button" accessibilityLabel={`${index}. ${title}. ${complete ? t("Completed") : t(detail)}`} onPress={onPress} style={({ pressed }) => [styles.setupStep, pressed && styles.pressed]}>
    <View style={[styles.setupStepNumber, complete && styles.setupStepNumberComplete]}>{complete ? <Check size={18} color={theme.colors.onStrong} strokeWidth={3} /> : <Text style={styles.setupStepNumberText}>{index}</Text>}</View>
    <View style={styles.setupStepIcon}><Icon size={20} color={complete ? theme.colors.success : theme.colors.action} /></View>
    <View style={styles.setupStepCopy}><Text style={styles.setupStepTitle}>{translateLabel(title)}</Text><Text style={styles.setupStepDetail}>{complete ? t("Completed") : t(detail)}</Text></View>
    <ChevronRight size={20} color={theme.colors.textMuted} />
  </NavigationLink>;
}

function DashboardHeader(props: {
  hotelName: string; dashboard: DashboardSnapshot; connectionIssues: ConnectionStatus[];
  viewMode: ViewMode; setViewMode: (mode: ViewMode) => void;
  actionFilter: ActionFilter; setActionFilter: (filter: ActionFilter) => void;
  allFilter: AllFilter; setAllFilter: (filter: AllFilter) => void;
  searchQuery: string; setSearchQuery: (value: string) => void;
  sort: DashboardQuery["sort"]; setSort: (value: DashboardQuery["sort"]) => void;
  onCreateRequest: () => void;
  onOpenDeclineRules: () => void;
}) {
  const { hotelName, dashboard, connectionIssues, viewMode, setViewMode, actionFilter, setActionFilter, allFilter, setAllFilter, searchQuery, setSearchQuery, sort, setSort, onCreateRequest, onOpenDeclineRules } = props;
  const [searchFocused, setSearchFocused] = useState(false);
  const { width } = useWindowDimensions();
  const inlineSearch = width >= 768;
  const { statusCounts } = dashboard;
  const allCount = Object.values(statusCounts).reduce((total, count) => total + count, 0);
  const actionableCount = dashboardActionStatuses.reduce((total, status) => total + statusCounts[status], 0);
  const connectionNames = [...new Set(connectionIssues.map((connection) => connection.kind === "mail" ? t("Mail") : "WhatsApp"))];

  return <View>
    <RequestsHeader hotelName={hotelName} greeting={t("Today at")} onCreateRequest={onCreateRequest} />
    <View style={styles.modeSwitch}>
      <ModeButton target="requests" selected={viewMode === "actions"} label={t("To do")} count={actionableCount} countTone="action" onPress={() => setViewMode("actions")} />
      <ModeButton target="requests/all" selected={viewMode === "all"} label={t("All")} count={allCount} countTone="total" onPress={() => setViewMode("all")} />
    </View>

    {viewMode === "actions" ? <>
      {actionableCount > 0 ? <View style={styles.actionMetrics}>
        {dashboardActionStatuses.filter((status) => statusCounts[status] > 0).map((status) =>
          <ActionMetric key={status} selected={actionFilter === status} status={status} count={statusCounts[status]}
            onPress={() => setActionFilter(actionFilter === status ? "all" : status)} />)}
      </View> : null}
      {connectionNames.length > 0 && actionFilter !== "payment" && statusCounts.attention > 0 ? <View style={styles.requestAlert}><InlineState tone="danger">{t("Check sending channels:")}{" "}{connectionNames.join(" and ")}.</InlineState></View> : null}
    </> : <View style={[styles.searchFilters, inlineSearch && styles.searchFiltersInline]}>
      <View style={[styles.searchField, inlineSearch && styles.searchFieldInline, inlineSearch && allCount > 0 && styles.searchFieldBelowTitles, searchFocused && styles.searchFieldFocused]}>
        <Search size={20} color={theme.colors.textMuted} />
        <TextInput signalPlacement="RequestsScreen" accessibilityLabel={t("Search requests by request number, guest, room or board")} value={searchQuery} onChangeText={setSearchQuery} onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)} maxLength={160} placeholder={inlineSearch ? t("Search") : t("Search #number, guest, room or board")} placeholderTextColor={theme.colors.textMuted} style={styles.searchInput} returnKeyType="search" />
        {searchQuery ? <Pressable signalAction="ui.DashboardHeader.setSearchQuery.press" signalPlacement="DashboardHeader.setSearchQuery" accessibilityRole="button" accessibilityLabel={t("Clear search")} onPress={() => setSearchQuery("")} style={styles.clearSearch}><X size={theme.controls.actionIconSize} color={theme.colors.textMuted} /></Pressable> : null}
      </View>
      <View style={[styles.filters, inlineSearch && styles.filtersInline]}>
        <View style={allCount > 0 ? styles.allFilterBelowTitles : undefined}>
          <FilterChip countTone="neutral" selected={allFilter === "all"} label="All" count={allCount}
            description={t("All requests, regardless of their status.")} onPress={() => setAllFilter("all")} />
        </View>
        {filterGroups.map(({ title, statuses, countTone }) => {
          const visibleStatuses = statuses.filter((status) => statusCounts[status] > 0);
          if (!visibleStatuses.length) return null;
          return <View key={title} style={styles.filterGroup}>
            <Text accessibilityRole="header" style={styles.filterGroupTitle}>{t(title)}</Text>
            <View style={styles.filterOptions}>
              {visibleStatuses.map((status) => <FilterChip key={status} countTone={countTone} selected={allFilter === status}
                label={filterLabels[status]} count={statusCounts[status]} description={requestStatusDescriptions[status]} onPress={() => setAllFilter(status)} />)}
            </View>
          </View>;
        })}
      </View>
    </View>}
    {(viewMode === "actions" ? actionFilter !== "payment" : allFilter === "attention") ? <View style={styles.declineRulesAction}>
      <Button href={href("requests/decline-rules")} signalAction="ui.DashboardHeader.onOpenDeclineRules.press"
        signalPlacement="DashboardHeader.onOpenDeclineRules" variant="secondary" size="compact" icon={ListChecks}
        onPress={onOpenDeclineRules}>{t("Rules for Decline")}</Button>
    </View> : null}
    <View style={styles.listHeading}>
      <Text style={styles.listTitle}>{t("Requests")}</Text>
      <View accessibilityLabel={t("Sort by time received")} style={styles.sortControls}>
        {(["asc", "desc"] as const).map((value) => {
          const Icon = value === "asc" ? ArrowUp : ArrowDown;
          const label = value === "asc" ? t("Oldest first") : t("Newest first");
          return <Pressable signalAction="ui.DashboardHeader.setSort.press" signalPlacement="DashboardHeader.setSort" key={value} accessibilityRole="button" accessibilityLabel={t("Time received: {{v0}}", { v0: label.toLowerCase() })} accessibilityState={{ selected: sort === value }} onPress={() => setSort(value)} style={({ pressed }) => [styles.sortButton, sort === value && styles.sortSelected, pressed && styles.pressed]}>
            <Icon size={theme.controls.helperIconSize} color={sort === value ? theme.colors.action : theme.colors.textMuted} />
            <Text style={[styles.shownCount, sort === value && styles.sortSelectedText]}>{translateLabel(label)}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  </View>;
}

function RequestPagination({ shownCount, total, page, limit, loading, onPage }: { shownCount: number; total: number; page: number; limit: number; loading: boolean; onPage: (page: number) => void }) {
  const pages = Math.ceil(total / limit);
  if (pages <= 1) return null;

  return <View style={styles.pagination}>
    <Text accessibilityLiveRegion="polite" style={styles.shownCount}>{loading ? t("Loading…") : t("{{v0}} out of {{v1}}", { v0: shownCount, v1: total })}</Text>
    <View style={styles.paginationControls}>
      <View style={styles.paginationButton}><Button signalAction="ui.RequestPagination.onPage.press" signalPlacement="RequestPagination.onPage" variant="secondary" disabled={loading || page <= 1} onPress={() => onPage(page - 1)}>{t("Previous")}</Button></View>
      <Text style={styles.shownCount}>{t("Page")}{" "}{page} {" "}{t("of")}{" "}{pages}</Text>
      <View style={styles.paginationButton}><Button signalAction="ui.RequestPagination.onPage.press" signalPlacement="RequestPagination.onPage" variant="secondary" disabled={loading || page >= pages} onPress={() => onPage(page + 1)}>{t("Next")}</Button></View>
    </View>
  </View>;
}

function CountBadge({ tone, value, large = false }: { tone: CountTone; value: string; large?: boolean }) {
  const { backgroundColor, color } = countColors[tone];
  return <View style={[styles.countBadge, large && styles.modeCount, { backgroundColor }]}>
    <Text style={[styles.countText, { color }]}>{value}</Text>
  </View>;
}

function ModeButton({ target, selected, label, count, countTone, onPress }: { target: MainPage; selected: boolean; label: string; count: number; countTone: CountTone; onPress: () => void }) {
  const formattedCount = new Intl.NumberFormat(locale()).format(count);
  return <NavigationLink href={href(target)} signalAction="ui.ModeButton.onPress.press" signalPlacement="ModeButton.onPress"
    accessibilityRole="tab" accessibilityLabel={count > 0 ? t("{{v0}}: {{v1}}", { v0: label, v1: formattedCount }) : label} accessibilityState={{ selected }}
    onPress={onPress} style={({ pressed }) => [styles.filter, styles.modeButton, selected && styles.filterSelected, pressed && styles.pressed]}>
    <Text style={[styles.filterText, selected && styles.filterSelectedText]}>{label}</Text>
    {count > 0 ? <CountBadge tone={countTone} value={formattedCount} large /> : null}
  </NavigationLink>;
}

function ActionMetric({ selected, status, count, onPress }: { selected: boolean; status: DashboardActionStatus; count: number; onPress: () => void }) {
  const compact = status === "attention";
  const label = t(filterLabels[status]);
  const { color, backgroundColor } = requestStatusAppearance.deliveryFailed;
  const formattedCount = new Intl.NumberFormat(locale()).format(count);
  return <Pressable signalAction="ui.ActionMetric.onPress.press" signalPlacement="ActionMetric.onPress" accessibilityRole="button"
    accessibilityLabel={t("{{v0}}: {{v1}}", { v0: label, v1: formattedCount })} accessibilityState={{ selected }}
    onPress={onPress} style={({ pressed }) => [
      compact ? [styles.filter, styles.filterChip] : styles.actionMetric,
      selected && (compact ? styles.filterSelected : { borderColor: color, backgroundColor }),
      pressed && styles.pressed,
    ]}>
    {compact ? <>
      <Text style={[styles.filterText, selected && styles.filterSelectedText]}>{label}</Text>
      <CountBadge tone="action" value={formattedCount} />
    </> : <>
      <View style={styles.metricTop}><CheckCircle2 size={20} color={color} /><Text style={[styles.metricCount, { color }]}>{formattedCount}</Text></View>
      <Text style={styles.metricLabel}>{label}</Text>
    </>}
  </Pressable>;
}

function RequestsHeader({ hotelName, greeting, onCreateRequest }: { hotelName: string; greeting: string; onCreateRequest: () => void }) {
  return <View style={styles.header}>
    <View style={styles.hotelAvatar}><Text style={styles.hotelAvatarText}>{hotelName.slice(0, 1).toUpperCase()}</Text></View>
    <View style={styles.hotelIdentity}>
      <Text style={styles.greeting}>{greeting}</Text>
      <Text style={styles.hotelName} numberOfLines={1}>{hotelName}</Text>
    </View>
    <CreateActionLink href={href("requests/new")} signalAction="ui.NewRequestButton.onPress.press" signalPlacement="NewRequestButton.onPress" label={t("New request")} onPress={onCreateRequest} />
  </View>;
}

function ActionEmptyState() {
  return <EmptyState title={t("No requests to act on")} description={t("Payment links to send and delivery issues will appear here.")} />;
}

function FilterChip({ selected, label, count, description, onPress, countTone }: { selected: boolean; label: string; count: number; description: string; onPress: () => void; countTone: CountTone }) {
  const translatedLabel = t(label);
  const formattedCount = new Intl.NumberFormat(locale()).format(count);
  return <Tooltip content={translateLabel(description)}>{({ triggerProps, toggle }) => <Pressable signalAction="ui.FilterChip.onPress.press" signalPlacement="FilterChip.onPress"
    {...triggerProps}
    accessibilityRole="button"
    accessibilityLabel={count > 0 ? t("{{v0}}: {{v1}}", { v0: translatedLabel, v1: formattedCount }) : translatedLabel}
    accessibilityState={{ selected }}
    onPress={onPress}
    onLongPress={toggle}
    style={[styles.filter, styles.filterChip, selected && styles.filterSelected]}
  >
    <Text style={[styles.filterText, selected && styles.filterSelectedText]}>{translatedLabel}</Text>
    {count > 0 ? <CountBadge tone={countTone} value={formattedCount} /> : null}
  </Pressable>}</Tooltip>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[8] },
  requestAlert: { marginBottom: theme.spacing[3] },
  setupContent: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[8] },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: theme.spacing[3] }, loadingText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  errorState: { flex: 1, justifyContent: "center", padding: theme.spacing[5], gap: theme.spacing[3] },
  header: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], paddingTop: theme.spacing[3] },
  hotelIdentity: { flex: 1, minWidth: 0 },
  hotelAvatar: { width: 40, height: 40, borderRadius: theme.radii.md, backgroundColor: theme.colors.actionFill, alignItems: "center", justifyContent: "center" }, hotelAvatarText: { ...theme.typography.h4, color: theme.colors.onAction },
  greeting: { ...theme.typography.caption, color: theme.colors.textMuted }, hotelName: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  setupIntro: { marginTop: theme.spacing[8], marginBottom: theme.spacing[5] },
  setupTitle: { ...theme.typography.h2, color: theme.colors.text },
  setupSubtitle: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, marginTop: theme.spacing[2] },
  setupProgressRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: theme.spacing[5], marginBottom: theme.spacing[2] },
  setupProgressLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  setupProgressPercent: { ...theme.typography.captionMedium, color: theme.colors.action },
  setupProgressTrack: { height: 7, overflow: "hidden", borderRadius: theme.radii.pill, backgroundColor: theme.colors.border },
  setupProgressFill: { height: "100%", borderRadius: theme.radii.pill, backgroundColor: theme.colors.actionAccent },
  setupStep: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: theme.spacing[3], paddingVertical: theme.spacing[3], paddingHorizontal: theme.spacing[3], backgroundColor: theme.colors.surface },
  setupSeparator: { height: 1, marginLeft: 88, backgroundColor: theme.colors.border },
  setupStepNumber: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.actionTint },
  setupStepNumberComplete: { backgroundColor: theme.colors.success },
  setupStepNumberText: { ...theme.typography.captionMedium, color: theme.colors.action },
  setupStepIcon: { width: 34, height: 34, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surfaceMuted },
  setupStepCopy: { flex: 1 },
  setupStepTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  setupStepDetail: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 3 },
  setupFooter: { ...theme.typography.caption, color: theme.colors.textMuted, textAlign: "center", marginTop: theme.spacing[5], paddingHorizontal: theme.spacing[4] },
  modeSwitch: { flexDirection: "row", gap: theme.spacing[2], marginTop: theme.spacing[5] },
  modeButton: { flex: 1, justifyContent: "center", gap: theme.controls.actionGap, borderRadius: theme.radii.md },
  countBadge: { minWidth: 22, minHeight: 22, borderRadius: theme.radii.pill, paddingHorizontal: theme.spacing[1], alignItems: "center", justifyContent: "center" },
  modeCount: { minWidth: 25, minHeight: 25, paddingHorizontal: 7 },
  countText: { ...theme.typography.captionMedium, fontVariant: ["tabular-nums"] },
  actionMetrics: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[3], marginTop: theme.spacing[5], marginBottom: theme.spacing[2] },
  declineRulesAction: { alignSelf: "flex-start", marginTop: theme.spacing[3] },
  actionMetric: { flex: 1, minWidth: 140, minHeight: 92, padding: theme.spacing[3], borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }, metricTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: theme.spacing[2] }, metricCount: { ...theme.typography.h2 }, metricLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  listHeading: { marginTop: theme.spacing[5], marginBottom: theme.spacing[3], flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2], alignItems: "center", justifyContent: "space-between" }, listTitle: { ...theme.typography.h3, color: theme.colors.text }, shownCount: { ...theme.typography.captionMedium, color: theme.colors.textMuted },
  sortControls: { flexDirection: "row", flexWrap: "wrap", gap: theme.controls.actionGap },
  sortButton: { ...actionStyles.control, gap: theme.controls.helperGap, paddingHorizontal: theme.spacing[2], borderRadius: theme.radii.md },
  sortSelected: { backgroundColor: theme.colors.actionTint }, sortSelectedText: { color: theme.colors.action },
  bulkActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing[2], marginBottom: theme.spacing[3] },
  selectionRow: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[1] },
  selectionCard: { flex: 1, minWidth: 0 },
  checkboxTarget: { width: theme.controls.minTarget, height: theme.controls.minTarget, alignItems: "center", justifyContent: "center" },
  checkbox: { width: 22, height: 22, borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: theme.radii.sm, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface },
  checkboxChecked: { backgroundColor: theme.colors.actionFill, borderColor: theme.colors.actionFill },
  checkboxDisabled: { opacity: 0.45 },
  listState: { alignItems: "center", paddingVertical: theme.spacing[6], gap: theme.spacing[3] },
  pagination: { alignItems: "center", gap: theme.spacing[3], marginTop: theme.spacing[5] },
  paginationControls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: theme.spacing[3] },
  paginationButton: { width: 112 },
  searchFilters: { marginTop: theme.spacing[5], gap: theme.spacing[3] },
  searchFiltersInline: { flexDirection: "row", alignItems: "flex-start" },
  searchField: { minHeight: searchHeight, flexDirection: "row", alignItems: "center", gap: theme.spacing[2], paddingHorizontal: theme.spacing[3], borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface },
  searchFieldInline: { width: "20%" },
  searchFieldBelowTitles: { marginTop: filterTitleSpace },
  searchFieldFocused: { borderColor: theme.colors.textMuted },
  searchInput: { flex: 1, minWidth: 0, ...theme.typography.bodySmall, color: theme.colors.text, paddingVertical: theme.spacing[2], outlineWidth: 0 },
  clearSearch: { ...actionStyles.iconButton, borderRadius: theme.radii.pill, backgroundColor: theme.colors.surfaceMuted },
  filters: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: theme.spacing[3], rowGap: theme.spacing[2] },
  filtersInline: { flex: 1, minWidth: 0, paddingTop: (searchHeight - theme.controls.actionSize) / 2 },
  allFilterBelowTitles: { marginTop: filterTitleSpace },
  filterGroup: { maxWidth: "100%", gap: theme.spacing[2] },
  filterGroupTitle: { ...theme.typography.captionMedium, color: theme.colors.textSecondary, marginHorizontal: theme.spacing[1] },
  filterOptions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[1] },
  filter: { minHeight: theme.controls.actionSize, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, outlineColor: theme.colors.textSecondary, outlineOffset: 2 },
  filterChip: { maxWidth: "100%", alignSelf: "flex-start", gap: theme.spacing[2], borderRadius: theme.radii.pill, paddingHorizontal: theme.spacing[3] },
  filterSelected: { borderColor: theme.colors.textSecondary },
  filterText: { ...actionStyles.label, flexShrink: 1, color: theme.colors.textSecondary },
  filterSelectedText: { color: theme.colors.text },
  pressed: { opacity: 0.7 },
});
