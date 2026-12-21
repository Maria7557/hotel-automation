import { RefreshControl, TextInput } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel, getLanguage, locale } from "../i18n";
import { canBulkDeleteRequest, requestStatusDescriptions } from "../requests/status";
import { DASHBOARD_PAGE_SIZE, dashboardActionStatuses, requestStatusLabels, type BulkRequestDeletionResult, type DashboardQuery } from "@hotel/contracts";
import { RequestCard } from "@/components/RequestCard";
import { CreateActionLink } from "@/components/CreateActionLink";
import { actionStyles } from "@/components/actionStyles";
import { PAYMENT_LINK_POLL_INTERVAL_MS, PaymentLinkActions, paymentLinkQueued } from "@/components/PaymentLinkActions";
import { Tooltip } from "@/components/Tooltip";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useDropdown } from "../components/useDropdown";
import { NavigationLink } from "../components/NavigationLink";
import { href, type Navigate, type MainPage } from "../navigation/routes";
import { Pressable } from "@/monitoring/Pressable";
import { ArrowDown, ArrowUp, BedDouble, Building2, Check, ChevronLeft, ChevronRight, Code2, Mail, MessageCircle, Search, Settings, SlidersHorizontal, Trash2, X } from "lucide-react-native";
import { requestStatusAppearance, theme, type StatusColors } from "@hotel/design";
import { apiClient } from "@/api/client";
import type { ConnectionStatus, DashboardSnapshot, HotelProfile, HotelRequest, RequestStatus } from "@/api/types";
import { Button, EmptyState, InlineState, uiStyles } from "@/components/ui";
import { ManualRequestModal } from "../requests/ManualRequestModal";
import { OfferEditor } from "../requests/ReservationOffers";
import { RequestBulkDeleteModal } from "../requests/RequestBulkDeleteModal";

type AllFilter = "all" | RequestStatus;

const countColors = {
  neutral: { backgroundColor: theme.colors.border, color: theme.colors.textSecondary },
  action: { backgroundColor: "#F6D0D3", color: "#93323D" },
  waiting: { backgroundColor: "#F7DFAE", color: "#775016" },
} as const satisfies Record<string, StatusColors>;
type CountTone = keyof typeof countColors;

const filterLabels = { ...requestStatusLabels, new: "New", attention: "Not delivered" };
const filterGroups = [
  { title: "Automatic", statuses: ["new"], countTone: "neutral" },
  { title: null, statuses: dashboardActionStatuses, countTone: "action" },
  { title: null, statuses: ["completed", "waiting"], countTone: "waiting" },
  { title: null, statuses: ["booked"], countTone: "neutral" },
  { title: "Cancelled", statuses: ["cancelled"], countTone: "neutral" },
] as const satisfies readonly { title: string | null; statuses: readonly RequestStatus[]; countTone: CountTone }[];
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
  const [status, setStatus] = useState<AllFilter>("all");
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
  const [offerRequest, setOfferRequest] = useState<HotelRequest | null>(null);

  const [selected, setSelected] = useState<Map<string, boolean> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ ids: string[]; archiveIds?: string[] } | { status: AllFilter } | null>(null);

  function toggleRequest(item: HotelRequest) {
    setSelected((current) => {
      if (!current) return current;
      const next = new Map(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, item.canArchiveFromRequests === true);
      return next;
    });
  }

  const selectedArchiveIds = [...(selected ?? [])].flatMap(([id, archive]) => archive ? [id] : []);

  function requestsDeleted({ deleted, archived }: BulkRequestDeletionResult) {
    setDeleteTarget(null);
    setSelected(null);
    setActionError(null);
    setCreatedMessage(archived
      ? deleted ? t("Deleted: {{v0}} · Archived from Requests: {{v1}}", { v0: deleted, v1: archived })
        : t("Archived from Requests: {{v0}}", { v0: archived })
      : deleted === 1 ? t("1 request deleted.") : t("Requests deleted: {{v0}}", { v0: deleted }));
    setPage(1);
    onRequestsChanged();
  }

  const load = useCallback(monitoredAction("action.RequestsScreen.load", "RequestsScreen.load", async (signalScope, refresh: boolean = false) => {
    const apiClient = scopedApiClient(signalScope);
    const sequence = ++requestSequence.current;
    setListLoading(!refresh);
    setRefreshing(refresh);
    setError(null);
    try {
      const nextDashboard = await apiClient.getDashboard({ demo, scope: "all", status, search: debouncedSearch, sort, page, limit: DASHBOARD_PAGE_SIZE });
      if (sequence === requestSequence.current) {
        setDashboard(nextDashboard);
        if (status !== "all" && nextDashboard.statusCounts[status] === 0) {
          setStatus("all");
          setPage(1);
        }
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
  }), [demo, status, debouncedSearch, sort, page]);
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
    navigate("requests", true);
    setStatus("all");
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

  return <><View style={[uiStyles.screen, styles.requestsScreen]}>
    <View style={styles.listHeader}>
      <DashboardHeader
        hotel={profile}
        dashboard={dashboard}
        connectionIssues={connectionIssues}
        status={status}
        onFilter={(value) => { setStatus((current) => current === value ? "all" : value); setPage(1); }}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        sort={sort}
        setSort={(value) => { setSort(value); setPage(1); }}
        onBulkDelete={dashboard.hasRequests && !selected ? () => setSelected(new Map()) : undefined}
        bulkDeleteDisabled={busyRequestId !== null}
        onCreateRequest={() => navigate("requests/new")}
      />
      {selected ? <View style={styles.bulkActions}>
          <Text style={styles.shownCount} accessibilityLiveRegion="polite">{t("Selected: {{v0}}", { v0: selected.size })}</Text>
          <Button signalPlacement="RequestsScreen.cancelSelection" size="compact" variant="tertiary" onPress={() => setSelected(null)}>{t("Cancel")}</Button>
          <Button signalPlacement="RequestsScreen.deleteSelected" size="compact" variant="danger" icon={Trash2}
            disabled={!selected.size} onPress={() => setDeleteTarget({ ids: [...selected.keys()], ...(selectedArchiveIds.length ? { archiveIds: selectedArchiveIds } : {}) })}>{t(selectedArchiveIds.length ? "Remove selected" : "Delete selected")}</Button>
          <Button signalPlacement="RequestsScreen.deleteByFilters" size="compact" variant="secondary" icon={SlidersHorizontal}
            onPress={() => setDeleteTarget({ status })}>{t("Delete by filters")}</Button>
      </View> : null}
      {createdMessage ? <View style={styles.requestAlert}><InlineState tone="success">{createdMessage}</InlineState></View> : null}
      {actionError ? <View style={styles.requestAlert}><InlineState tone="danger">{actionError}</InlineState></View> : null}
    </View>
    <FlatList
      ref={listRef}
      style={styles.list}
      contentContainerStyle={styles.content}
      data={visibleRequests}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => {
        if (selected) {
          const checked = selected.has(item.id);
          const disabled = !checked && !item.canArchiveFromRequests && !canBulkDeleteRequest(item);
          return <View style={styles.selectionRow}>
            <Pressable signalPlacement="RequestsScreen.selectRequest" accessibilityRole="checkbox"
              accessibilityLabel={disabled
                ? t("Request #{{v0}} cannot be deleted", { v0: item.reservationNumber })
                : t("Select request #{{v0}}", { v0: item.reservationNumber })}
              accessibilityState={{ checked, disabled }} disabled={disabled} onPress={() => toggleRequest(item)}
              style={styles.checkboxTarget}>
              <View style={[styles.checkbox, checked && styles.checkboxChecked, disabled && styles.checkboxDisabled]}>
                {checked ? <Check size={15} color={theme.colors.onAction} /> : null}
              </View>
            </Pressable>
            <View style={styles.selectionCard}>
              <RequestCard variant="list" request={item} hotel={profile} demo={demo} onOpenClient={onOpenClient} onOpenAvailability={navigate} />
              {item.canArchiveFromRequests ? <Text style={styles.shownCount}>{t("Removed room · Can be archived from Requests")}</Text> : null}
            </View>
          </View>;
        }
        return <RequestCard variant="list" request={item} hotel={profile} demo={demo} onOpen={() => onOpenRequest(item.id)}
          onCreateOffer={() => setOfferRequest(item)}
          onOpenClient={onOpenClient} onOpenAvailability={navigate} onChanged={() => { void latestLoad.current(true); }}>
          {item.status === "payment" ? <PaymentLinkActions request={item} busy={busyRequestId !== null} onMarkSent={() => void updatePaymentLink(item, false)} onSend={() => void updatePaymentLink(item, true)} /> : null}
        </RequestCard>;
      }}
      ItemSeparatorComponent={() => <View style={{ height: theme.spacing[3] }} />}
      ListEmptyComponent={listLoading ? <View style={styles.listState}><ActivityIndicator accessibilityLabel={t("Loading requests")} color={theme.colors.action} /></View>
        : error ? <View style={styles.listState}><InlineState tone="danger">{translateLabel(error)}</InlineState><Button signalAction="ui.RequestsScreen.load.press" signalPlacement="RequestsScreen.load" variant="secondary" onPress={() => void load()}>{t("Try again")}</Button></View>
        : <EmptyState title={t("No matching requests")} description={t("Try another filter or search.")} />}
      ListFooterComponent={!error && dashboard.pagination.total > 0 ? <RequestPagination shownCount={visibleRequests.length} total={dashboard.pagination.total} page={dashboard.pagination.page} limit={dashboard.pagination.limit} loading={listLoading} onPage={setPage} /> : undefined}
      refreshControl={<RefreshControl signalPlacement="RequestsScreen" refreshing={refreshing} onRefresh={() => void load(true)} tintColor={theme.colors.action} />}
      initialNumToRender={14}
      maxToRenderPerBatch={20}
      windowSize={8}
      removeClippedSubviews
    />
  </View>{createForm}
    {offerRequest ? <OfferEditor request={offerRequest} demo={demo} baseOfferId={null}
      onClose={() => setOfferRequest(null)}
      onSaved={(updated) => {
        setOfferRequest(null);
        setActionError(null);
        setCreatedMessage(demo ? t("Offer saved in this demo. No messages were sent.")
          : t("Offer queued for request #{{v0}}.", { v0: updated.reservationNumber }));
        void latestLoad.current(true);
      }} /> : null}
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
      <RequestsHeader hotel={profile} greeting={t("Welcome to")} onCreateRequest={onCreateRequest} />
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
  hotel: Pick<HotelProfile, "name" | "logoUrl">; dashboard: DashboardSnapshot; connectionIssues: ConnectionStatus[];
  status: AllFilter; onFilter: (filter: RequestStatus) => void;
  searchQuery: string; setSearchQuery: (value: string) => void;
  sort: DashboardQuery["sort"]; setSort: (value: DashboardQuery["sort"]) => void;
  onCreateRequest: () => void;
  onBulkDelete: (() => void) | undefined;
  bulkDeleteDisabled: boolean;
}) {
  const { hotel, dashboard, connectionIssues, status, onFilter, searchQuery, setSearchQuery, sort, setSort, onBulkDelete, bulkDeleteDisabled, onCreateRequest } = props;
  const [searchFocused, setSearchFocused] = useState(false);
  const settings = useDropdown({ menuWidth: 164 });
  const { width } = useWindowDimensions();
  const inlineSearch = width >= 768;
  const { statusCounts } = dashboard;
  const showTitles = filterGroups.some((group) => group.title && group.statuses.some((value) => statusCounts[value] > 0));
  const connectionNames = [...new Set(connectionIssues.map((connection) => connection.kind === "mail" ? t("Mail") : "WhatsApp"))];

  return <View>
    <RequestsHeader hotel={hotel} greeting={t("Today at")} onCreateRequest={onCreateRequest} />
    <View style={[styles.searchFilters, inlineSearch && styles.searchFiltersInline]}>
      <View style={[styles.searchField, inlineSearch && styles.searchFieldInline, inlineSearch && showTitles && styles.belowFilterTitles, searchFocused && styles.searchFieldFocused]}>
        <Search size={20} color={theme.colors.textMuted} />
        <TextInput signalPlacement="RequestsScreen" accessibilityLabel={t("Search requests by request number, guest, room or board")} value={searchQuery} onChangeText={setSearchQuery} onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)} maxLength={160} placeholder={inlineSearch ? t("Search") : t("Search #number, guest, room or board")} placeholderTextColor={theme.colors.textMuted} style={styles.searchInput} returnKeyType="search" />
        {searchQuery ? <Pressable signalAction="ui.DashboardHeader.setSearchQuery.press" signalPlacement="DashboardHeader.setSearchQuery" accessibilityRole="button" accessibilityLabel={t("Clear search")} onPress={() => setSearchQuery("")} style={styles.clearSearch}><X size={theme.controls.actionIconSize} color={theme.colors.textMuted} /></Pressable> : null}
      </View>
      <View style={[styles.filters, inlineSearch ? styles.filtersInline : styles.filtersCompact]}>
        {filterGroups.map(({ title, statuses, countTone }) => {
          const visibleStatuses = statuses.filter((status) => statusCounts[status] > 0);
          if (!visibleStatuses.length) return null;
          const chips = visibleStatuses.map((value) => <FilterChip key={value} countTone={countTone} selected={status === value}
            label={filterLabels[value]} count={statusCounts[value]} description={requestStatusDescriptions[value]} onPress={() => onFilter(value)} />);
          if (!title && !inlineSearch) return <Fragment key={statuses[0]}>{chips}</Fragment>;
          return <View key={statuses[0]} style={[styles.filterGroup, !title && showTitles && styles.belowFilterTitles]}>
            {title ? <Text accessibilityRole="header" style={styles.filterGroupTitle}>{t(title)}</Text> : null}
            <View style={styles.filterOptions}>{chips}</View>
          </View>;
        })}
        <Pressable ref={settings.trigger} signalPlacement="RequestsScreen.settings" accessibilityRole="button" accessibilityLabel={t("Settings")}
          accessibilityState={{ expanded: settings.open }} onPress={settings.toggle}
          style={({ pressed }) => [styles.settingsButton, settings.open && styles.sortSelected, pressed && styles.pressed]}>
          <Settings size={theme.controls.actionIconSize} color={theme.colors.text} aria-hidden />
        </Pressable>
      </View>
    </View>
    {settings.popup((position, close) => <ScrollView pointerEvents="auto" keyboardShouldPersistTaps="handled"
      accessibilityLabel={t("Settings")} onAccessibilityEscape={close} style={[styles.settingsPanel, position]}
      contentContainerStyle={styles.settingsOptions}>
        {(["desc", "asc"] as const).map((value) => {
          const Icon = value === "asc" ? ArrowUp : ArrowDown;
          const label = value === "asc" ? t("Oldest first") : t("Newest first");
          return <Pressable signalAction="ui.DashboardHeader.setSort.press" signalPlacement="DashboardHeader.setSort" key={value} accessibilityRole="button" accessibilityLabel={t("Time received: {{v0}}", { v0: label.toLowerCase() })} accessibilityState={{ selected: sort === value }} onPress={() => { close(); setSort(value); }} style={({ pressed }) => [styles.sortButton, sort === value && styles.sortSelected, pressed && styles.pressed]}>
            <Icon size={theme.controls.helperIconSize} color={sort === value ? theme.colors.action : theme.colors.textMuted} />
            <Text style={[styles.shownCount, sort === value && styles.sortSelectedText]}>{translateLabel(label)}</Text>
          </Pressable>;
        })}
        {onBulkDelete ? <Button signalPlacement="RequestsScreen.startBulkDelete" size="compact" variant="tertiary" icon={Trash2}
          disabled={bulkDeleteDisabled} onPress={() => { close(); onBulkDelete(); }}>{t("Bulk delete")}</Button> : null}
    </ScrollView>)}
    {connectionNames.length > 0 && (status === "all" || status === "attention") && statusCounts.attention > 0
      ? <View style={styles.requestAlert}><InlineState tone="danger">{t("Check sending channels:")}{" "}{connectionNames.join(" and ")}.</InlineState></View> : null}
  </View>;
}

function RequestPagination({ shownCount, total, page, limit, loading, onPage }: { shownCount: number; total: number; page: number; limit: number; loading: boolean; onPage: (page: number) => void }) {
  const pages = Math.ceil(total / limit);
  if (pages <= 1) return null;

  return <View style={styles.pagination}>
    <Text accessibilityLiveRegion="polite" style={styles.shownCount}>{loading ? t("Loading…") : t("{{v0}} out of {{v1}}", { v0: shownCount, v1: total })}</Text>
    <View style={styles.paginationControls}>
      <PaginationArrow direction="previous" disabled={loading || page <= 1} onPress={() => onPage(page - 1)} />
      <Text style={styles.shownCount}>{t("Page")}{" "}{page} {" "}{t("of")}{" "}{pages}</Text>
      <PaginationArrow direction="next" disabled={loading || page >= pages} onPress={() => onPage(page + 1)} />
    </View>
  </View>;
}

function PaginationArrow({ direction, disabled, onPress }: { direction: "previous" | "next"; disabled: boolean; onPress: () => void }) {
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;
  return <Pressable
    signalAction="ui.RequestPagination.onPage.press"
    signalPlacement="RequestPagination.onPage"
    accessibilityRole="button"
    accessibilityLabel={t(direction === "previous" ? "Previous" : "Next")}
    accessibilityState={{ disabled }}
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => [styles.paginationButton, pressed && styles.pressed, disabled && styles.paginationButtonDisabled]}
  >
    <Icon size={theme.controls.actionIconSize} color={theme.colors.action} aria-hidden />
  </Pressable>;
}

function CountBadge({ tone, value }: { tone: CountTone; value: string }) {
  const { backgroundColor, color } = countColors[tone];
  return <View style={[styles.countBadge, { backgroundColor }]}>
    <Text style={[styles.countText, { color }]}>{value}</Text>
  </View>;
}

function RequestsHeader({ hotel, greeting, onCreateRequest }: { hotel: Pick<HotelProfile, "name" | "logoUrl">; greeting: string; onCreateRequest: () => void }) {
  const [failedLogoUrl, setFailedLogoUrl] = useState<string>();
  const { name, logoUrl } = hotel;

  return <View style={styles.header}>
    {logoUrl && logoUrl !== failedLogoUrl
      ? <Image source={{ uri: logoUrl }} resizeMode="contain" style={styles.hotelBadge} accessible={false} onError={() => setFailedLogoUrl(logoUrl)} />
      : <View style={[styles.hotelBadge, styles.hotelAvatar]}><Text style={styles.hotelAvatarText}>{name.slice(0, 1).toUpperCase()}</Text></View>}
    <View style={styles.hotelIdentity}>
      <Text style={styles.greeting}>{greeting}</Text>
      <Text style={styles.hotelName} numberOfLines={1}>{name}</Text>
    </View>
    <CreateActionLink href={href("requests/new")} signalAction="ui.NewRequestButton.onPress.press" signalPlacement="NewRequestButton.onPress" label={t("New request")} onPress={onCreateRequest} />
  </View>;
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
  requestsScreen: { minHeight: 0 },
  listHeader: { paddingHorizontal: theme.controls.contentInset },
  list: { flex: 1, minHeight: 0 },
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[8] },
  requestAlert: { marginBottom: theme.spacing[3] },
  setupContent: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[8] },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: theme.spacing[3] }, loadingText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  errorState: { flex: 1, justifyContent: "center", padding: theme.spacing[5], gap: theme.spacing[3] },
  header: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], paddingTop: theme.spacing[3] },
  hotelIdentity: { flex: 1, minWidth: 0 },
  hotelBadge: { width: 40, height: 40, borderRadius: theme.radii.md },
  hotelAvatar: { backgroundColor: theme.colors.actionFill, alignItems: "center", justifyContent: "center" }, hotelAvatarText: { ...theme.typography.h4, color: theme.colors.onAction },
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
  countBadge: { minWidth: 22, minHeight: 22, borderRadius: theme.radii.pill, paddingHorizontal: theme.spacing[1], alignItems: "center", justifyContent: "center" },
  countText: { ...theme.typography.captionMedium, fontVariant: ["tabular-nums"] },
  settingsButton: { ...actionStyles.iconButton, alignSelf: "center", marginLeft: "auto", padding: 0, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md },
  settingsPanel: { position: "absolute", flexGrow: 0, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border,
    borderRadius: theme.radii.md, boxShadow: "0px 4px 12px rgba(20, 33, 50, 0.15)", elevation: 5 },
  settingsOptions: { padding: theme.spacing[1], gap: theme.spacing[1] },
  shownCount: { ...theme.typography.captionMedium, color: theme.colors.textMuted },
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
  paginationButton: {
    ...actionStyles.iconButton,
    padding: 0,
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.action,
  },
  paginationButtonDisabled: { opacity: 0.48 },
  searchFilters: { marginTop: theme.spacing[5], marginBottom: theme.spacing[3], gap: theme.spacing[3] },
  searchFiltersInline: { flexDirection: "row", alignItems: "flex-start" },
  searchField: { minHeight: searchHeight, flexDirection: "row", alignItems: "center", gap: theme.spacing[2], paddingHorizontal: theme.spacing[3], borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface },
  searchFieldInline: { width: "20%" },
  belowFilterTitles: { marginTop: filterTitleSpace },
  searchFieldFocused: { borderColor: theme.colors.textMuted },
  searchInput: { flex: 1, minWidth: 0, ...theme.typography.bodySmall, color: theme.colors.text, paddingVertical: theme.spacing[2], outlineWidth: 0 },
  clearSearch: { ...actionStyles.iconButton, borderRadius: theme.radii.pill, backgroundColor: theme.colors.surfaceMuted },
  filters: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: theme.spacing[3], rowGap: theme.spacing[2] },
  filtersCompact: { alignItems: "flex-end" },
  filtersInline: { flex: 1, minWidth: 0, paddingTop: (searchHeight - theme.controls.actionSize) / 2 },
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
