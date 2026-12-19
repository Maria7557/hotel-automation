import { RoomTitle } from "../components/RoomTitle";
import { RefreshControl, TextInput } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel, locale } from "../i18n";
import { DetailLink } from "@/components/DetailLink";
import { CreateActionLink } from "@/components/CreateActionLink";
import { actionStyles } from "@/components/actionStyles";
import { RequestCard, ContactDetail, CopyValue } from "@/components/RequestCard";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { href, type Navigate } from "../navigation/routes";
import { Pressable } from "@/monitoring/Pressable";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, ChevronDown, ChevronUp, Mail, Phone, Plus, Search, SlidersHorizontal, Users, X } from "lucide-react-native";
import { theme } from "@hotel/design";
import { DEFAULT_GUEST_LANGUAGE } from "@hotel/contracts";
import type { ClientListGroup } from "@hotel/contracts/clients";
import { apiClient } from "@/api/client";
import type { ClientFilterOptions, ClientFilters, ClientHistory, ClientInput, ClientPage, ClientProfile, HotelProfile } from "@/api/types";
import { Button, EmptyState, Field, InlineState, uiStyles } from "@/components/ui";
import { demoChangeClientMembership, demoClientHistory, demoCreateClient, demoListClients, demoGetClient, demoClientFilterOptions } from "../clients/demo";
import { ClientBulkDelete } from "../clients/ClientBulkDelete";
import { ClientFilterPanel } from "../clients/ClientFilterPanel";
import { clientFilterSummary } from "../clients/filter-summary";
import { contactUrl } from "../requests/presentation";

type NavigationProps = { onOpenRequest: (id: string) => void; onOpenClient: (id: string) => void };

export function ClientsScreen({ demo, onOpenClient, reloadVersion, creating, navigate, onBack }: {
  creating: boolean; navigate: Navigate; onBack: () => void;
  demo: boolean; reloadVersion: number; onOpenClient: (id: string) => void }) {
  const list = useRef<FlatList<ClientProfile>>(null);
  const [page, setPage] = useState<ClientPage>({ clients: [], nextCursor: null });
  const [group, setGroup] = useState<ClientListGroup>("clients");
  const [updatingClient, setUpdatingClient] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [filters, setFilters] = useState<ClientFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [options, setOptions] = useState<ClientFilterOptions>({ rooms: [], locales: [] });
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState(false);
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [reload, setReload] = useState(0);
  const [loadedQuery, setLoadedQuery] = useState("");
  const queryKey = JSON.stringify([demo, group, search, filters, reload, reloadVersion]);
  const currentQuery = useRef(queryKey);
  currentQuery.current = queryKey;
  const morePending = useRef(false);
  const filterSummary = clientFilterSummary(filters, options);
  const hasQuery = Boolean(search.trim() || filterSummary.length);
  const waiting = loading || loadedQuery !== queryKey;
  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    const timer = setTimeout(() => {
      void (demo ? Promise.resolve(demoListClients(search, filters, group)) : apiClient.listClients(search, undefined, filters, group)).then((data) => {
        if (active && currentQuery.current === queryKey) setPage(data);
      }).catch(() => { if (active && currentQuery.current === queryKey) { setPage({ clients: [], nextCursor: null }); setError("Could not load clients. Please try again."); } })
        .finally(() => { if (active && currentQuery.current === queryKey) { setLoading(false); setLoadedQuery(queryKey); } });
    }, search ? 300 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [queryKey]);
  useEffect(() => {
    if (!filtersOpen) return;
    let active = true;
    setOptionsLoading(true); setOptionsError(false);
    void (demo ? Promise.resolve(demoClientFilterOptions()) : apiClient.getClientFilterOptions())
      .then((value) => { if (active) setOptions(value); })
      .catch(() => { if (active) setOptionsError(true); })
      .finally(() => { if (active) setOptionsLoading(false); });
    return () => { active = false; };
  }, [filtersOpen, demo, optionsRetry]);
  const loadMore = monitoredAction("action.ClientsScreen.loadMore", "ClientsScreen.loadMore", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    if (!page.nextCursor || waiting || morePending.current) return;
    const query = queryKey;
    morePending.current = true;
    setMoreLoading(true); setError(null);
    try {
      const next = await apiClient.listClients(search, page.nextCursor, filters, group);
      if (query === currentQuery.current) setPage((old) => ({ clients: [...old.clients, ...next.clients.filter((c) => !old.clients.some((o) => o.id === c.id))], nextCursor: next.nextCursor }));
    } catch { signalScope.fail(undefined); if (query === currentQuery.current) setError("Could not load more clients. Please try again."); }
    finally { morePending.current = false; setMoreLoading(false); }
  });
  const changeMembership = monitoredAction("action.ClientsScreen.changeMembership", "ClientsScreen.changeMembership", async (signalScope, id: string, action: "add" | "remove") => {
    if (updatingClient) return;
    setUpdatingClient(id);
    setError(null);
    setSuccess(null);
    try {
      if (demo) demoChangeClientMembership(id, action);
      else await scopedApiClient(signalScope).changeClientMembership(id, action);
      setSuccess(action === "add" ? "Client added to contacts." : "Contact removed from enquiries.");
      setReload((value) => value + 1);
    } catch (error) {
      signalScope.fail(error);
      setError(error instanceof Error ? error.message : "Could not update client. Try again.");
    } finally {
      setUpdatingClient(null);
    }
  });
  return <View style={uiStyles.screen}>
    <FlatList
      ref={list}
      contentContainerStyle={styles.content}
      data={waiting ? [] : page.clients}
      keyExtractor={(item) => item.id}
      extraData={updatingClient}
      renderItem={({ item }) => <ClientCard client={item} onOpenClient={onOpenClient}
        updating={updatingClient === item.id} actionsDisabled={updatingClient !== null}
        onAction={group === "enquiries" ? (action) => void changeMembership(item.id, action) : undefined} />}
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
      refreshControl={<RefreshControl signalPlacement="ClientsScreen" refreshing={waiting && page.clients.length > 0} onRefresh={() => setReload((v) => v + 1)} tintColor={theme.colors.action} />}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<>
        <View style={styles.heading}><View style={{ flex: 1 }}><Text style={styles.title}>{t("Clients")}</Text><Text style={styles.subtitle}>{t("Contacts and requests")}</Text></View>
          <CreateActionLink href={href("clients/new")} signalAction="ui.ClientsScreen.setSuccess.press" signalPlacement="ClientsScreen.setSuccess" accessibilityLabel={t("Create client")} label={t("Add client")} onPress={() => { setSuccess(null); navigate("clients/new"); }} />
        </View>
        <View style={styles.groups}>
          {(["clients", "enquiries"] as const).map((item) => <Pressable key={item} signalAction="ui.ClientsScreen.group.press" signalPlacement="ClientsScreen.group"
            accessibilityRole="tab" accessibilityState={{ selected: group === item }} style={[styles.filterButton, group === item && styles.filterButtonActive]}
            onPress={() => { setGroup(item); setSuccess(null); }}>
            <Text style={styles.filterButtonText}>{item === "clients" ? t("Clients") : t("Unaccepted enquiries")}</Text>
          </Pressable>)}
        </View>
        <View style={styles.search}><Search size={theme.controls.actionIconSize} color={theme.colors.textMuted} /><TextInput signalPlacement="ClientsScreen" accessibilityLabel={t("Search clients")} placeholder={t("Search name, email or phone")} placeholderTextColor={theme.colors.textMuted} value={search} onChangeText={setSearch} maxLength={160} style={styles.searchInput} />{search ? <Pressable signalAction="ui.ClientsScreen.setSearch.press" signalPlacement="ClientsScreen.setSearch" accessibilityRole="button" accessibilityLabel={t("Clear client search")} onPress={() => setSearch("")} style={actionStyles.iconButton}><X size={theme.controls.actionIconSize} color={theme.colors.textMuted} /></Pressable> : null}</View>
        <View style={styles.filterToolbar}>
          <Pressable signalAction="ui.ClientsScreen.setFiltersOpen.press" signalPlacement="ClientsScreen.setFiltersOpen" accessibilityRole="button" accessibilityLabel={t("Filter clients{{v0}}", { v0: filterSummary.length ? `, ${filterSummary.length} active` : "" })} accessibilityState={{ expanded: filtersOpen }} onPress={() => { Keyboard.dismiss(); setFiltersOpen((open) => !open); }} style={[styles.filterButton, (filtersOpen || filterSummary.length > 0) && styles.filterButtonActive]}>
            <SlidersHorizontal size={18} color={theme.colors.action} /><Text style={styles.filterButtonText}>{t("Filters")}</Text>{filterSummary.length ? <View style={styles.filterCount}><Text style={styles.filterCountText}>{filterSummary.length}</Text></View> : null}
            {filtersOpen ? <ChevronUp size={16} color={theme.colors.action} /> : <ChevronDown size={16} color={theme.colors.action} />}
          </Pressable>
          {filterSummary.length ? <Pressable signalAction="ui.ClientsScreen.setFilters.press" signalPlacement="ClientsScreen.setFilters" accessibilityRole="button" onPress={() => setFilters({})} accessibilityLabel={t("Clear all client filters")} style={actionStyles.control}><Text style={styles.clearText}>{t("Clear all")}</Text></Pressable> : null}
          {hasQuery && !filtersOpen ? <ClientBulkDelete query={{ ...filters, search: search.trim(), group }} demo={demo}
            disabled={waiting || Boolean(error) || !page.clients.length || updatingClient !== null}
            onDeleted={(count) => {
              setSuccess(count === 1 ? t("Deleted 1 contact.") : t("Deleted {{v0}} contacts.", { v0: count }));
              setReload((value) => value + 1);
            }} /> : null}
          <Text accessibilityLiveRegion="polite" style={styles.results}>{waiting ? t("Loading…") : `${page.clients.length}${page.nextCursor ? "+" : ""} ${group === "enquiries" ? t("contacts") : page.clients.length === 1 && !page.nextCursor ? t("client") : t("clients")}${hasQuery ? t(" found") : ""}`}</Text>
        </View>
        {filterSummary.length ? <View style={styles.activeFilters}>{filterSummary.map((item) => <Pressable signalAction="ui.ClientsScreen.setFilters.press" signalPlacement="ClientsScreen.setFilters" key={item.keys[0]} accessibilityRole="button" accessibilityLabel={t("Remove filter: {{v0}}", { v0: item.label })} onPress={() => setFilters((current) => { const next = { ...current }; for (const key of item.keys) delete next[key]; return next; })} style={styles.filterChip}><RoomTitle roomId={item.roomId} name={translateLabel(item.label)} style={styles.filterChipText} /><X size={14} color={theme.colors.action} /></Pressable>)}</View> : null}
        {filtersOpen ? <ClientFilterPanel key={JSON.stringify(filters)} filters={filters} options={options}
          optionsLoading={optionsLoading} optionsError={optionsError} onRetryOptions={() => setOptionsRetry((value) => value + 1)}
          onApply={(value) => {
            Keyboard.dismiss();
            list.current?.scrollToOffset({ offset: 0, animated: false });
            setFilters(value);
            setFiltersOpen(false);
          }} /> : null}
        <Text style={styles.helper}>{group === "clients" ? t("Guests who accepted a proposal or were added manually.") : t("Add guests to Clients or remove them from this view. Their requests stay available.")}</Text>
        {success ? <View style={styles.feedback}><InlineState tone="success">{translateLabel(success)}</InlineState></View> : null}
        {error ? <View style={styles.feedback}><InlineState tone="danger">{translateLabel(error)}</InlineState><Button signalAction="ui.ClientsScreen.setReload.press" signalPlacement="ClientsScreen.setReload" variant="tertiary" onPress={() => setReload((v) => v + 1)}>{t("Try again")}</Button></View> : null}
      </>}
      ListEmptyComponent={waiting ? <ActivityIndicator style={{ marginTop: 35 }} color={theme.colors.action} /> : error ? <View /> : <View style={{ gap: 8 }}><EmptyState title={group === "enquiries" ? t("No matching enquiries") : hasQuery ? t("No matching clients") : t("No clients")} description={hasQuery ? t("Change filters or search.") : group === "enquiries" ? t("New enquiry contacts appear here.") : t("Add a client or wait for a guest to accept a proposal.")} />{hasQuery ? <Button signalAction="ui.ClientsScreen.setFilters.press" signalPlacement="ClientsScreen.setFilters" variant="tertiary" onPress={() => { setFilters({}); setSearch(""); }}>{t("Clear all")}</Button> : null}</View>}
      ListFooterComponent={page.nextCursor && !waiting ? <View style={{ marginTop: 16 }}><Button signalAction="ui.ClientsScreen.loadMore.press" signalPlacement="ClientsScreen.loadMore" variant="secondary" loading={moreLoading} onPress={() => void loadMore()}>{t("Load more")}</Button></View> : undefined}
      initialNumToRender={12} maxToRenderPerBatch={15} windowSize={7}
    />
    {creating ? <CreateClientModal demo={demo} onClose={onBack} onCreated={() => { onBack(); setGroup("clients"); setSearch(""); setFilters({}); setSuccess("Client saved."); setReload((v) => v + 1); }} /> : null}
  </View>;
}

function ClientCard({ client, onOpenClient, onAction, updating, actionsDisabled }: {
  client: ClientProfile; onOpenClient: (id: string) => void; onAction: ((action: "add" | "remove") => void) | undefined;
  updating: boolean; actionsDisabled: boolean;
}) {
  const labels = [
    ...(client.acceptedProposal ? [t("Proposal accepted")] : []),
    ...(client.source === "manual" ? [t("Added manually")] : []),
  ];
  if (!labels.length) labels.push(t("No accepted proposal"));
  return <View style={styles.card}>
    <DetailLink kind="client" id={client.id} label={t("Open client {{v0}}", { v0: client.name })} onOpen={() => onOpenClient(client.id)} style={styles.cardHeader}>
      <View style={styles.clientIdentity}><View style={styles.avatar}><Users size={theme.controls.actionIconSize} color={theme.colors.action} /></View><View style={{ flex: 1 }}><Text style={styles.name}>{client.name}</Text><Text style={styles.meta}>{labels.join(" · ")} · {client.requestCount} {client.requestCount === 1 ? t("request") : t("requests")}</Text></View></View>
    </DetailLink>
    {onAction ? <View style={styles.cardActions}>
      <Button variant="secondary" size="compact" disabled={actionsDisabled} onPress={() => onAction("add")}
        signalAction="ui.ClientsScreen.addClient.press" signalPlacement="ClientsScreen.changeMembership">{t("Add to clients")}</Button>
      <Button variant="tertiary" size="compact" disabled={actionsDisabled} onPress={() => onAction("remove")}
        signalAction="ui.ClientsScreen.removeEnquiry.press" signalPlacement="ClientsScreen.changeMembership">{t("Remove from enquiries")}</Button>
      {updating ? <ActivityIndicator color={theme.colors.action} /> : null}
    </View> : null}
    {client.email ? <View style={styles.contactLine}><Mail size={theme.controls.actionIconSize} color={theme.colors.textMuted} /><Text selectable style={styles.contactText}>{client.email}</Text></View> : null}
    {client.phone ? <View style={styles.contactLine}><Phone size={theme.controls.actionIconSize} color={theme.colors.textMuted} /><Text selectable style={styles.contactText}>{client.phone}</Text></View> : null}
    <DetailLink kind="client" id={client.id} label={t("View requests for {{v0}}", { v0: client.name })} onOpen={() => onOpenClient(client.id)} style={styles.reservationLink}>
      <Text style={styles.reservationLinkText}>{t("View requests")}</Text>
    </DetailLink>
  </View>;
}

function ClientHistoryPanel({ id, hotel, demo, onOpenRequest, onOpenClient, onRequestChanged }: {
  id: string; hotel: HotelProfile; demo: boolean; onRequestChanged: () => void;
} & NavigationProps) {
  const [history, setHistory] = useState<ClientHistory | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void (demo ? Promise.resolve(demoClientHistory(id)) : apiClient.getClientHistory(id)).then((data) => { if (active) { setHistory(data); setError(false); } }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [id, demo, retry]);
  const more = monitoredAction("action.ClientHistoryPanel.more", "ClientHistoryPanel.more", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    if (!history?.nextCursor || busy) return;
    setBusy(true);
    try { const next = await apiClient.getClientHistory(id, history.nextCursor); setHistory((old) => ({ requests: [...old!.requests, ...next.requests], nextCursor: next.nextCursor })); setError(false); }
    catch { signalScope.fail(undefined); setError(true); } finally { setBusy(false); }
  });
  return <View style={{ gap: 8 }}><Text style={styles.historyTitle}>{t("Requests")}</Text>
    {error ? <><Text style={styles.error}>{t("Could not load requests.")}</Text><Button signalAction="ui.ClientHistoryPanel.setRetry.press" signalPlacement="ClientHistoryPanel.setRetry" variant="tertiary" onPress={() => setRetry((v) => v + 1)}>{t("Retry requests")}</Button></> : null}
    {!history && !error ? <ActivityIndicator color={theme.colors.action} /> : null}
    {history?.requests.map((request) => <RequestCard key={request.id} request={request} hotel={hotel} demo={demo} onOpen={() => onOpenRequest(request.id)} onOpenClient={onOpenClient} onChanged={(updated) => {
      setHistory((current) => current ? { ...current, requests: current.requests.map((item) => item.id === updated.id ? updated : item) } : current);
      if (updated.whatsapp.recipient !== request.whatsapp.recipient) onRequestChanged();
    }} />)}
    {history && !history.requests.length ? <Text style={styles.meta}>{t("No requests yet.")}</Text> : null}
    {history?.nextCursor ? <Button signalAction="ui.ClientHistoryPanel.more.press" signalPlacement="ClientHistoryPanel.more" variant="tertiary" loading={busy} onPress={() => void more()}>{t("More requests")}</Button> : null}
  </View>;
}

export function ClientScreen({ id, hotel, demo, onBack, onOpenRequest, onOpenClient }: { id: string; hotel: HotelProfile; demo: boolean; onBack: () => void } & NavigationProps) {
  const [client, setClient] = useState<ClientProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    void (demo ? Promise.resolve().then(() => demoGetClient(id)) : apiClient.getClient(id))
      .then((value) => { if (active) setClient(value); })
      .catch(() => { if (active) setError("Could not load client. Please try again."); });
    return () => { active = false; };
  }, [id, demo, retry]);
  const phone = client?.phone ?? client?.requestPhone;
  const phoneRecipient = phone && contactUrl("whatsapp", phone) ? phone : undefined;
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content}>
    <View style={styles.heading}><Pressable signalAction="ui.ClientScreen.onBack.press" signalPlacement="ClientScreen.onBack" accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={styles.close}><ArrowLeft size={theme.controls.actionIconSize} color={theme.colors.text} /></Pressable><Text accessibilityRole="header" style={styles.title}>{t("Client")}</Text></View>
    {error ? <><InlineState tone="danger">{translateLabel(error)}</InlineState><Button signalAction="ui.ClientScreen.setRetry.press" signalPlacement="ClientScreen.setRetry" onPress={() => setRetry((value) => value + 1)}>{t("Try again")}</Button></> : null}
    {!client && !error ? <ActivityIndicator color={theme.colors.action} /> : null}
    {client ? <View style={{ gap: 16 }}>
      <View style={styles.card}>
        <CopyValue value={client.name} label={t("client name")} />
        {client.email ? <ContactDetail channel="email" hotel={hotel} demo={demo} guestLanguage={client.locale} detail={{ status: "unused", recipient: client.email }} showDeliveryStatus={false} /> : null}
        {phone ? <ContactDetail channel="whatsapp" demo={demo}
          detail={{ status: "unused", ...(phoneRecipient ? { recipient: phoneRecipient } : {}) }}
          fallbackPhone={phone} showDeliveryStatus={false} /> : null}
        <Text style={styles.meta}>{t("Language:")}{" "}{client.locale}</Text>
        <Text style={styles.meta}>{client.requestCount} {client.requestCount === 1 ? t("request") : t("requests")}</Text>
        {client.notes ? <Text style={styles.contactText}>{client.notes}</Text> : null}
      </View>
      <ClientHistoryPanel id={client.id} hotel={hotel} demo={demo} onOpenRequest={onOpenRequest} onOpenClient={onOpenClient}
        onRequestChanged={() => setRetry((value) => value + 1)} />
    </View> : null}
  </ScrollView>;
}

function CreateClientModal({ demo, onClose, onCreated }: { demo: boolean; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [phone, setPhone] = useState("");
  const [language, setLanguage] = useState<string>(DEFAULT_GUEST_LANGUAGE); const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  const save = monitoredAction("action.CreateClientModal.save", "CreateClientModal.save", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    if (!name.trim() || (!email.trim() && !phone.trim())) { setError("Enter a name and at least one email or phone number."); return; }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Enter a valid email address."); return; }
    if (phone.trim() && !/^\+[1-9]\d{6,14}$/.test(phone.trim().replace(/[\s().-]/g, "").replace(/^00/, "+"))) { setError("Include the phone country code, for example +39 333 1234567."); return; }
    const input: ClientInput = { name: name.trim(), email: email.trim() || null, phone: phone.trim() || null, locale: language.trim() || DEFAULT_GUEST_LANGUAGE, notes: notes.trim() };
    setSaving(true); setError(null);
    try { if (demo) demoCreateClient(input); else await apiClient.createClient(input); onCreated(); }
    catch (e) { signalScope.fail(e); setError(e instanceof Error ? e.message : t("Could not create client. Try again.")); }
    finally { setSaving(false); }
  });
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!saving) onClose(); }}>
    <SafeAreaView style={uiStyles.screen}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.modalHeading}><Text style={styles.modalTitle}>{t("Add client")}</Text><Pressable signalAction="ui.CreateClientModal.onClose.press" signalPlacement="CreateClientModal.onClose" accessibilityRole="button" accessibilityLabel={t("Close client form")} disabled={saving} onPress={onClose} style={styles.close}><X size={theme.controls.actionIconSize} color={theme.colors.text} /></Pressable></View>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Text style={styles.subtitle}>{t("Add a contact without creating a reservation request.")}</Text>
        <Field accessibilityLabel={t("Client name")} label={t("Name")} value={name} onChangeText={setName} maxLength={160} editable={!saving} autoCapitalize="words" autoComplete="name" textContentType="name" />
        <Field accessibilityLabel={t("Client email")} label={t("Email")} value={email} onChangeText={setEmail} maxLength={320} keyboardType="email-address" autoCapitalize="none" editable={!saving} />
        <Field accessibilityLabel={t("Client phone")} label={t("Phone")} value={phone} onChangeText={setPhone} maxLength={50} keyboardType="phone-pad" placeholder="+39 333 1234567" editable={!saving} />
        <Text style={styles.meta}>{t("Provide at least one contact method.")}</Text>
        <Field accessibilityLabel={t("Client language")} label={t("Language")} value={language} onChangeText={setLanguage} maxLength={16} autoCapitalize="none" editable={!saving} placeholder={DEFAULT_GUEST_LANGUAGE} helper={t("Defaults to Italian (it).")} />
        <Field accessibilityLabel={t("Client notes")} label={t("Notes")} value={notes} onChangeText={setNotes} maxLength={2000} multiline numberOfLines={4} editable={!saving} style={{ minHeight: 100, textAlignVertical: "top" }} />
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
        <Button signalAction="ui.CreateClientModal.save.press" signalPlacement="CreateClientModal.save" icon={Plus} loading={saving} onPress={() => void save()}>{t("Save client")}</Button>
        <Button signalAction="ui.CreateClientModal.onClose.press" signalPlacement="CreateClientModal.onClose" variant="tertiary" disabled={saving} onPress={onClose}>{t("Cancel")}</Button>
      </ScrollView>
    </KeyboardAvoidingView></SafeAreaView>
  </Modal>;
}
const styles = StyleSheet.create({
  groups: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  cardActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[8] },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 24, marginBottom: 22 }, title: { ...theme.typography.h2, color: theme.colors.text }, subtitle: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, marginTop: 4 },
  search: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: theme.controls.actionGap, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface }, searchInput: { flex: 1, ...theme.typography.bodySmall, color: theme.colors.text, paddingVertical: 12 },
  filterToolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 12 }, filterButton: { ...actionStyles.control, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface }, filterButtonActive: { borderColor: theme.colors.action, backgroundColor: theme.colors.actionTint }, filterButtonText: { ...theme.typography.bodySmallMedium, color: theme.colors.action }, filterCount: { backgroundColor: theme.colors.actionFill, borderRadius: theme.radii.pill, minWidth: 22, height: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 }, filterCountText: { ...theme.typography.captionMedium, color: theme.colors.onAction }, clearText: { ...theme.typography.captionMedium, color: theme.colors.action }, results: { ...theme.typography.caption, color: theme.colors.textMuted, marginLeft: "auto" }, activeFilters: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }, filterChip: { minHeight: theme.controls.minTarget, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.colors.actionTint, paddingHorizontal: 12, borderRadius: theme.radii.pill, maxWidth: "100%" }, filterChipText: { ...theme.typography.captionMedium, color: theme.colors.action, flexShrink: 1 },
  reservationLink: { alignSelf: "flex-start", minHeight: theme.controls.actionSize, justifyContent: "center" }, reservationLinkText: { ...theme.typography.captionMedium, color: theme.colors.action, textDecorationLine: "underline" },
  helper: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 10, marginBottom: 20 }, feedback: { marginBottom: 16, gap: 4 },
  card: { ...uiStyles.card, gap: 8 }, cardHeader: { ...actionStyles.content, marginBottom: 4 }, avatar: { ...actionStyles.iconButton, backgroundColor: theme.colors.actionTint, borderRadius: theme.radii.pill }, name: { ...theme.typography.bodySmallMedium, color: theme.colors.text }, meta: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 3 },
  clientIdentity: { ...actionStyles.associated, flex: 1 },
  contactLine: { ...actionStyles.associated, minHeight: theme.controls.actionSize }, contactText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, flexShrink: 1, minWidth: 0 }, details: { gap: 10, borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 12, marginTop: 6 }, historyTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text }, historyRow: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: theme.radii.sm, backgroundColor: theme.colors.surfaceMuted }, error: { ...theme.typography.caption, color: theme.colors.danger },
  modalHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: theme.controls.contentInset, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.colors.border }, modalTitle: { ...theme.typography.h3, color: theme.colors.text }, close: { ...actionStyles.iconButton }, form: { padding: theme.controls.contentInset, gap: 18, maxWidth: 640, width: "100%", alignSelf: "center" },
});
