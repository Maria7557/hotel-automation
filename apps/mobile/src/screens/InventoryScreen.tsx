import { RoomTitle, useRefreshRoomTitles } from "@/components/RoomTitle";
import { staffRoomName } from "../i18n/room-name";
import { RefreshControl, Switch } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { getLanguage, locale as uiLocale, t, translateLabel } from "../i18n";
import { normalizeRoomAmenities, roomAmenityLabel, roomAmenityOptions } from "@hotel/i18n";
import { AmenityChoices } from "@/components/AmenityChoices";
import { RoomFeatureIcon } from "@/components/RoomFeatureIcon";
import { BoardBadge, BoardFilter, BoardSelector } from "@/components/BoardBadge";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import {
  ArrowLeft,
  BadgePercent,
  BedDouble,
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Coffee,
  Copy,
  Edit3,
  ImageIcon,
  ImagePlus,
  Info,
  Minus,
  Plus,
  Settings,
  Star,
  Trash2,
  Upload,
  Users,
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { DEFAULT_BOOKING_PREFERENCE, DEFAULT_ROOM_COUNT, DEFAULT_ROOM_CATEGORY, roomCategories, roomCategorySchema, MAX_BOOKING_PREFERENCE_NOTE_LENGTH, MAX_ROOM_DISCOUNT_NOTE_LENGTH, MAX_ROOM_DISCOUNTS, MAX_SERVICE_PHOTOS, bookingPreferenceSchema, mealPlanSchema, packagePricingSchema, roomChartImportSchema, roomCountSchema, roomDiscountReasonLabel, roomDiscountReasonSchema, roomDiscountsSchema, type PackagePricing, type RoomDiscount, type RoomNameTranslations } from "@hotel/contracts";
import { RoomNameTranslationFields } from "@/components/RoomNameTranslationFields";
import { RoomSummary, bedOptions, bedSummary } from "@/components/RoomSummary";
import { RoomNumberFields, RoomNumberList, useRoomNumbers } from "@/components/RoomNumbers";
import { applyRateDiscounts, dateToEpochDay, epochDayToDate, ratePackageNights, ratePackagePrice, sortRoomsByPriority, weeklyChartPricing } from "@hotel/domain";
import { SelectField } from "@/components/SelectField";
import { theme } from "@hotel/design";
import { ApiError, apiClient, authErrorMessage } from "@/api/client";
import type {
  BedType,
  LinkedRoom,
  MealPlan,
  RatePeriod,
  RatePreview,
  Room,
  RoomInput,
} from "@/api/types";
import { Button, EmptyState, Field, InlineState, SectionTitle, uiStyles } from "@/components/ui";
import { RateCalendar } from "@/components/RateCalendar";
import { RoomGuestFields } from "@/requests/EnquiryFields";
import { OfferDialog } from "@/requests/OfferActionDialog";
import { FilterDateField } from "@/clients/FilterDateField";
import { NumberSelectField } from "@/components/NumberSelectField";
import { ChildAgeField } from "@/components/ChildAgeField";
import { screenViewed } from "@/monitoring";

import { AllowedCheckInDays, type AllowedCheckInDaysProps } from "./AllowedCheckInDays";
import { pickProfileImages, readProfileImageFiles, type ProfileImage } from "./hotel-profile-images";
import { ProfileImageInput } from "./ProfileImageInput";
import { roomImportExample } from "./room-import-example";
import { NavigationLink } from "../components/NavigationLink";
import { CalendarMenu } from "../calendar/CalendarMenu";
import { href, type InventoryPage, type Navigate, type RoomPage } from "../navigation/routes";

type InventoryNavigation = { navigate: Navigate; onBack: () => void };
type RoomSort = "priority" | "capacity";
type RoomPhotoDraft = {
  id: string;
  uri: string;
  uploadedUrl?: string;
  base64?: string;
  mimeType?: "image/jpeg" | "image/png";
};

type BedCounts = Record<BedType, number>;

export function LinkedRoomScreen({ page, demo, onBack, navigate }: InventoryNavigation & { page: RoomPage; demo: boolean }) {
  const { id } = page;
  const [room, setRoom] = useState<LinkedRoom | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRoom = useCallback(monitoredAction("action.LinkedRoomScreen.loadRoom", "LinkedRoomScreen.loadRoom", async (signalScope) => {
    setError(null);
    try { setRoom(await scopedApiClient(signalScope).getRoom(id, { demo })); }
    catch (nextError) { signalScope.fail(nextError); setError(authErrorMessage(nextError)); }
  }), [id, demo]);

  useEffect(() => { void loadRoom(); }, [loadRoom]);

  if (room && !room.sample && !room.archived) return <InventoryScreen page={page} navigate={navigate} initialRoom={room} onRoomChanged={setRoom} onBack={onBack} />;
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.screenContent}>
    <ScreenHeader title={room ? staffRoomName(room) : t("Room")} roomId={room?.id} onBack={onBack} />
    {room ? <>
      {room.archived ? <InlineState tone="warning">{t("This room is archived.")}</InlineState> : null}
      <RoomOverview room={room} />
    </> : error ? <View style={styles.stateGap}>
      <InlineState tone="danger">{error}</InlineState>
      <Button signalAction="ui.LinkedRoomScreen.loadRoom.press" signalPlacement="LinkedRoomScreen.loadRoom" variant="secondary" onPress={() => void loadRoom()}>{t("Try again")}</Button>
    </View> : <LoadingState label={t("Loading room…")} />}
  </ScrollView>;
}

export function InventoryScreen({ initialRoom, onRoomChanged, checkInSettings, servicePhotoSettings, page, navigate, onBack }: InventoryNavigation & {
  page: InventoryPage | RoomPage;
  initialRoom?: Room;
  onRoomChanged?: (room: Room) => void;
  checkInSettings?: AllowedCheckInDaysProps;
  servicePhotoSettings?: ServicePhotoSettings;
}) {
  const { width } = useWindowDimensions();
  const compactRoomCards = width < 420;
  const view = typeof page !== "string" ? page.view ?? "detail"
    : page === "settings/rooms/new" ? "edit" : page === "settings/rooms/import" ? "import" : "list";
  useEffect(() => {
    screenViewed(({ list: "Inventory", edit: "RoomEditor", copy: "RoomCopy", import: "RoomImport",
      detail: "Room", rates: "Rates", "rates/new": "RateEditor", "rate-edit": "RateEditor", preview: "RatePreview" } as const)[view]);
  }, [view]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomSort, setRoomSort] = useState<RoomSort>("priority");
  const refreshRoomTitles = useRefreshRoomTitles();
  const selectedRoom = initialRoom ?? null;
  const selectedRoomId = selectedRoom?.id;
  const rateId = typeof page === "object" && "rateId" in page ? page.rateId : null;
  const [selectedRate, setSelectedRate] = useState<RatePeriod | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setRateError(null);
    setSelectedRate(null);
    if (!selectedRoomId || !rateId) return;
    const loadRate = monitoredAction("action.InventoryScreen.loadRate", "InventoryScreen.loadRate", async (scope) => {
      try {
        const rates = await scopedApiClient(scope).listRates(selectedRoomId);
        if (!current) return;
        const rate = rates.find(item => item.id === rateId && item.roomId === selectedRoomId);
        if (rate) setSelectedRate(rate);
        else setRateError(t("Rate unavailable"));
      } catch (error) {
        scope.fail(error);
        if (current) setRateError(authErrorMessage(error));
      }
    });
    void loadRate();
    return () => { current = false; };
  }, [selectedRoomId, rateId, view]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importedCount, setImportedCount] = useState(0);

  const loadRooms = useCallback(monitoredAction("action.InventoryScreen.loadRooms", "InventoryScreen.loadRooms", async (signalScope, refresh: boolean = false) => {
    const apiClient = scopedApiClient(signalScope);
    refresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      setRooms(await apiClient.listRooms());
    } catch (nextError) { signalScope.fail(nextError);
      setError(authErrorMessage(nextError));
    } finally {
      refresh ? setRefreshing(false) : setLoading(false);
    }
  }), []);

  const needsRooms = !initialRoom || view === "copy" || view === "edit";
  useEffect(() => { if (needsRooms) void loadRooms(); }, [needsRooms, loadRooms]);

  const handleRoomSaved = (room: Room) => {
    refreshRoomTitles();
    if (room.id === selectedRoom?.id) {
      onRoomChanged?.(room);
      onBack();
    } else {
      navigate({ kind: "room", id: room.id }, true);
    }
  };

  const discountEditor = selectedRoom && onRoomChanged
    ? <RoomDiscountEditor key={selectedRoom.id} room={selectedRoom} onSaved={onRoomChanged} /> : null;

  const openRate = (rate: RatePeriod) => {
    navigate(ratePage(rate));
  };

  if (view === "edit") {
    return <RoomForm room={selectedRoom} rooms={rooms} onBack={onBack} onSaved={handleRoomSaved} />;
  }

  if (view === "import") {
    return <RoomChartImportForm onBack={onBack} onImported={(added) => {
      refreshRoomTitles();
      setRooms((current) => [...current, ...added].sort((a, b) => a.name.localeCompare(b.name)));
      setImportedCount(added.length);
      onBack();
    }} />;
  }

  if (rateId && selectedRate?.id !== rateId) {
    return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.screenContent}>
      <ScreenHeader title={t("Rates")} onBack={onBack} />
      {rateError ? <InlineState tone="danger">{rateError}</InlineState> : <LoadingState label={t("Loading rates…")} />}
    </ScrollView>;
  }

  if ((view === "rate-edit" || view === "rates/new") && selectedRoom) {
    return <RateForm key={rateId ?? "new"} room={selectedRoom} rate={rateId ? selectedRate : null}
      onBack={onBack} onSaved={onBack} discountEditor={discountEditor} />;
  }

  if (view === "preview" && selectedRoom && selectedRate) {
    const target: RoomPage = { kind: "room", id: selectedRoom.id, rateId: selectedRate.id, view: "rate-edit" };
    return <RateForm key={`preview:${selectedRate.id}`} readOnly room={selectedRoom} rate={selectedRate} onBack={onBack}
      editAction={<HeaderAction target={target} icon={Edit3} label={t("Edit rate")} onPress={() => navigate(target)} />} />;
  }

  if (view === "copy" && selectedRoom) {
    return <CopyRoomForm room={selectedRoom} rooms={rooms} onBack={onBack} onSaved={handleRoomSaved} />;
  }

  if (view === "rates" && selectedRoom) {
    return (
      <RoomRatesView
        room={selectedRoom}
        onBack={onBack}
        onAddRate={() => navigate({ kind: "room", id: selectedRoom.id, view: "rates/new" })}
        onEditRate={openRate}
        discountEditor={discountEditor}
      />
    );
  }

  if (view === "detail" && selectedRoom) {
    return (
      <RoomDetail
        room={selectedRoom}
        onBack={onBack}
        onRemoved={() => {
          refreshRoomTitles();
          navigate("settings/rooms", true);
        }}
        onEdit={() => navigate({ kind: "room", id: selectedRoom.id, view: "edit" })}
        onCopy={() => navigate({ kind: "room", id: selectedRoom.id, view: "copy" })}
        onAddRate={() => navigate({ kind: "room", id: selectedRoom.id, view: "rates/new" })}
        onEditRate={openRate}
        discountEditor={discountEditor}
      />
    );
  }

  const sortedRooms = sortRoomsByPriority(rooms);
  if (roomSort === "capacity") {
    // Stable sorting preserves priority order among rooms with the same capacity.
    sortedRooms.sort((left, right) => left.maxGuests - right.maxGuests);
  }

  return (
    <ScrollView
      style={uiStyles.screen}
      contentContainerStyle={styles.screenContent}
      refreshControl={<RefreshControl signalPlacement="InventoryScreen" refreshing={refreshing} onRefresh={() => void loadRooms(true)} tintColor={theme.colors.action} />}
      showsVerticalScrollIndicator={false}
    >
      <ScreenHeader title={t("Rooms and rates")} onBack={onBack} />
      {checkInSettings ? <AllowedCheckInDays {...checkInSettings} /> : null}
      <NavigationLink
        href={href("settings/offers")}
        signalAction="ui.InventoryScreen.openOfferSettings.press"
        signalPlacement="InventoryScreen.openOfferSettings"
        accessibilityRole="link"
        onPress={() => navigate("settings/offers")}
        style={({ pressed }) => [uiStyles.card, styles.offerSettingsLink, pressed && styles.pressed]}
      >
        <Text accessibilityRole="header" style={[uiStyles.h3, styles.offerSettingsLabel]}>{t("Extras & Deposit")}</Text>
        <ChevronRight size={theme.controls.actionIconSize} color={theme.colors.textMuted} aria-hidden />
      </NavigationLink>
      <View style={[uiStyles.card, styles.list]}>
        <View style={styles.roomsToolbar}>
          <View style={styles.roomsHeading}>
            <Text accessibilityRole="header" style={uiStyles.h3}>{t("Room & rates")}</Text>
            {!loading && !error ? (
              <Text style={uiStyles.caption}>{t("{{v0}} total", { v0: rooms.length })}</Text>
            ) : null}
          </View>
          {!loading && !error ? (
            <View style={styles.roomsActions}>
              <Button href={href("settings/rooms/import")} signalAction="ui.InventoryScreen.importChart.press" signalPlacement="InventoryScreen.importChart"
                variant="tertiary" size="compact" icon={Upload} accessibilityHint={t("Import room categories")}
                onPress={() => navigate("settings/rooms/import")}>{t("Import")}</Button>
              <Button href={href("settings/rooms/new")} signalAction="ui.InventoryScreen.setSelectedRoom.press" signalPlacement="InventoryScreen.setSelectedRoom"
                size="compact" icon={Plus}
                onPress={() => navigate("settings/rooms/new")}>{t("Add room")}</Button>
              <CalendarMenu<RoomSort> icon={Settings} label={t("Sort rooms")} placement="InventoryScreen.sortRooms"
                value={roomSort} onChange={setRoomSort} options={[
                  { value: "priority", label: t("Priority, then capacity") },
                  { value: "capacity", label: t("Capacity, then priority") },
                ]} />
            </View>
          ) : null}
        </View>
        {importedCount > 0 ? <InlineState tone="success">{t("Imported categories · {{v0}}", { v0: importedCount })}</InlineState> : null}

        {error ? (
          <View style={styles.stateGap}>
            <InlineState tone="danger">{translateLabel(error)}</InlineState>
            <Button signalAction="ui.InventoryScreen.loadRooms.press" signalPlacement="InventoryScreen.loadRooms" variant="secondary" onPress={() => void loadRooms()}>{t("Try again")}</Button>
          </View>
        ) : loading ? (
          <LoadingState label={t("Loading rooms…")} />
        ) : rooms.length === 0 ? (
          <EmptyState title={t("Add your first room")} description={t("Set its capacity and beds, then add date-based rates.")} />
        ) : (
          <View style={styles.list}>
            {sortedRooms.map((room) => (
              <View key={room.id} style={[uiStyles.card, styles.roomCardShell, compactRoomCards && styles.roomCardCompact]}>
                <NavigationLink href={href({ kind: "room", id: room.id })} signalAction="ui.InventoryScreen.setSelectedRoom.press" signalPlacement="InventoryScreen.setSelectedRoom"
                  accessibilityRole="button"
                  accessibilityLabel={t("{{v0}}, up to {{v1}} guests, {{v2}}", {
                    v0: staffRoomName(room),
                    v1: room.maxGuests,
                    v2: t("{{count}} room", { count: room.roomCount }),
                  })}
                  onPress={() => navigate({ kind: "room", id: room.id })}
                  style={({ pressed }) => [styles.roomCardMain, !compactRoomCards && styles.roomCardMainWide, pressed && styles.pressed]}
                >
                  <RoomPhoto uri={room.photoUrls[0]} variant="card" />
                  <View style={{ flex: 1 }}>
                    <RoomTitle roomId={room.id} name={staffRoomName(room)} style={styles.roomName} />
                    {room.description?.trim() ? (
                      <Text numberOfLines={2} style={styles.roomDescription}>{room.description}</Text>
                    ) : null}
                    <RoomSummary room={room} />
                    <RoomNumberList numbers={room.roomNumbers} />
                  </View>
                  <ChevronRight size={20} color={theme.colors.textMuted} />
                </NavigationLink>
                <NavigationLink href={href({ kind: "room", id: room.id, view: "rates" })} signalAction="ui.InventoryScreen.setSelectedRoom.press" signalPlacement="InventoryScreen.setSelectedRoom"
                  accessibilityRole="button"
                  accessibilityLabel={t("Open rates calendar for {{v0}}", { v0: staffRoomName(room) })}
                  onPress={() => navigate({ kind: "room", id: room.id, view: "rates" })}
                  style={({ pressed }) => [styles.roomRatesButton, compactRoomCards && styles.roomRatesButtonCompact, pressed && styles.pressed]}
                >
                  <CalendarDays size={21} color={theme.colors.action} />
                  <Text style={styles.roomRatesButtonText}>{t("Rates")}</Text>
                </NavigationLink>
              </View>
            ))}
          </View>
        )}
      </View>
      {servicePhotoSettings ? <ServicePhotos {...servicePhotoSettings} /> : null}
    </ScrollView>
  );
}

type ServicePhotoSettings = {
  urls: readonly string[];
  demo: boolean;
  onSaved: (urls: string[]) => void;
};

function ServicePhotos({ urls, demo, onSaved }: ServicePhotoSettings) {
  const [draft, setDraft] = useState<ProfileImage[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const photoId = useRef(0);
  const savedPhotos = () => urls.map((uri, index) => ({ id: `saved-${index}`, uri }));
  const photos = draft ?? savedPhotos();

  const pick = monitoredAction("action.ServicePhotos.pick", "ServicePhotos.pick", async (scope, files?: File[]) => {
    const limit = MAX_SERVICE_PHOTOS - photos.length;
    if (!draft || busy.current || limit <= 0) return;
    busy.current = true;
    setPicking(true);
    setError(null);
    try {
      const selected = files ? await readProfileImageFiles(files, limit) : await pickProfileImages(true, limit);
      if (!selected) return;
      const added = selected.images.map((photo) => ({ ...photo, id: `picked-${photoId.current++}` }));
      setDraft((current) => current && [...current, ...added]);
      const messages = [];
      if (selected.skipped) messages.push(t("Some images could not be added. Choose JPEG, PNG or WebP files up to 5 MB each."));
      if (selected.overLimit) messages.push(t("You can add up to 20 photos"));
      if (messages.length) setError(messages.join(" "));
    } catch (cause) {
      scope.fail(cause);
      setError(t("Could not choose a photo. Try again."));
    } finally {
      busy.current = false;
      setPicking(false);
    }
  });

  const move = (from: number, to: number) => {
    setDraft((current) => {
      if (!current || to < 0 || to >= current.length) return current;
      const photo = current[from];
      if (!photo) return current;
      const next = [...current];
      next.splice(from, 1);
      next.splice(to, 0, photo);
      return next;
    });
  };

  const save = monitoredAction("action.ServicePhotos.save", "ServicePhotos.save", async (scope) => {
    if (!draft || busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const api = scopedApiClient(scope);
      const nextUrls: string[] = [];
      for (const photo of draft) {
        if (demo || !photo.readUpload) {
          nextUrls.push(photo.uri);
          continue;
        }
        const uri = await api.uploadImage(await photo.readUpload());
        nextUrls.push(uri);
        setDraft((current) => current?.map((item) => item.id === photo.id ? { id: item.id, uri } : item) ?? null);
      }
      onSaved(demo ? nextUrls : (await api.updateHotel({ servicePhotoUrls: nextUrls })).servicePhotoUrls);
      setDraft(null);
    } catch (cause) {
      scope.fail(cause);
      setError(authErrorMessage(cause));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  });

  const disabled = picking || saving;
  return (
    <View style={[uiStyles.card, styles.list]}>
      <View style={[styles.photoHeading, styles.servicePhotoHeading]}>
        <View style={styles.servicePhotoIntro}>
          <Text accessibilityRole="header" style={styles.servicePhotoTitle}>{t("Service photos")}</Text>
          <Text style={styles.servicePhotoCaption}>{t("Shown alongside room photos in every offer.")}</Text>
        </View>
        {!draft ? <Button signalAction="ui.ServicePhotos.edit.press" signalPlacement="ServicePhotos.edit" variant="tertiary" size="compact" icon={Edit3}
          onPress={() => setDraft(savedPhotos())}>{t("Edit photos")}</Button> : null}
      </View>
      {photos.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoStrip}>
          {photos.map((photo, index) => draft ? (
            <PhotoEditorCard key={photo.id} photo={photo} index={index} count={photos.length} disabled={disabled}
              onMoveLeft={() => move(index, index - 1)} onMoveRight={() => move(index, index + 1)}
              onRemove={() => setDraft((current) => current?.filter((item) => item.id !== photo.id) ?? null)} />
          ) : <RoomPhoto key={photo.id} uri={photo.uri} variant="preview" />)}
        </ScrollView>
      ) : <Text style={styles.servicePhotoCaption}>{t("No photos added yet")}</Text>}
      {error ? <InlineState tone="danger">{error}</InlineState> : null}
      {draft ? (
        <View style={styles.servicePhotoActions}>
          <ProfileImageInput label={t("Add photos")} placement="ServicePhotos.pick" multiple
            disabled={disabled || photos.length >= MAX_SERVICE_PHOTOS} onSelect={pick} />
          <Button signalAction="ui.ServicePhotos.cancel.press" signalPlacement="ServicePhotos.cancel" variant="tertiary" disabled={disabled}
            onPress={() => { setDraft(null); setError(null); }}>{t("Cancel")}</Button>
          <Button signalAction="ui.ServicePhotos.save.press" signalPlacement="ServicePhotos.save" icon={Check} disabled={disabled} loading={saving}
            onPress={() => void save()}>{t("Save changes")}</Button>
        </View>
      ) : null}
    </View>
  );
}

function RoomImportExample() {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copyState === "idle") return;
    const timer = setTimeout(() => setCopyState("idle"), 3000);
    return () => clearTimeout(timer);
  }, [copyState]);
  const copy = monitoredAction("action.RoomImportExample.copy", "RoomImportExample.copy", async (signalScope) => {
    try { setCopyState(await Clipboard.setStringAsync(roomImportExample) ? "copied" : "failed"); }
    catch { signalScope.fail(undefined); setCopyState("failed"); }
  });
  const copied = copyState === "copied";
  return <View style={styles.importExample}>
    <SectionTitle action={<HeaderAction icon={copied ? Check : Copy} label={copied ? t("Copied") : t("Copy")} onPress={() => void copy()} />}>
      {t("JSON example")}
    </SectionTitle>
    <Text style={styles.exampleHelp}>{t("Use the hotel name from your profile. Set mealPlan to BB, HB or FB. List weekly prices in euro cents for 1 guest, 2 guests and so on up to the highest capacity.")}</Text>
    {copyState === "failed" ? <InlineState tone="danger">{t("Could not copy. Select the text manually.")}</InlineState> : null}
    <Text selectable style={[styles.jsonText, styles.exampleCode]}>{roomImportExample}</Text>
  </View>;
}

function RoomChartImportForm({ onBack, onImported }: { onBack: () => void; onImported: (rooms: Room[]) => void }) {
  const [source, setSource] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = useMemo(() => {
    try { return roomChartImportSchema.safeParse(JSON.parse(source)); }
    catch { return null; }
  }, [source]);

  const save = monitoredAction("action.RoomChartImportForm.save", "RoomChartImportForm.save", async (signalScope) => {
    if (!parsed?.success) return;
    setSaving(true);
    setError(null);
    try { onImported(await scopedApiClient(signalScope).importRoomChart(parsed.data)); }
    catch (nextError) { signalScope.fail(nextError); setError(authErrorMessage(nextError)); }
    finally { setSaving(false); }
  });
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled">
    <ScreenHeader title={t("Import room categories")} titleLines={2} onBack={onBack} backDisabled={saving} />
    <Field label={t("Room and rate import")} multiline value={source} onChangeText={(value) => { setSource(value); setError(null); }}
      editable={!saving} autoCapitalize="none" autoCorrect={false} spellCheck={false} style={[styles.textArea, styles.jsonText]}
      helper={t("Paste your room categories and weekly rates as JSON. Categories with the same capacity use the same rates.")}
      error={source.trim() && !parsed?.success ? translateLabel(parsed?.error.issues[0]?.message ?? t("Enter valid room and rate data.")) : undefined} />
    {parsed?.success ? <View style={styles.section}>
      <SectionTitle>{parsed.data.hotelName}</SectionTitle>
      {parsed.data.categories.map(({ name, roomNumbers }) => (
        <Text key={name} style={styles.sectionHelper}>{name} · {t("{{count}} room", { count: roomNumbers.length })}</Text>
      ))}
    </View> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    <Button signalAction="ui.RoomChartImportForm.save.press" signalPlacement="RoomChartImportForm.save" icon={Check}
      disabled={!parsed?.success} loading={saving} onPress={() => void save()}>{t("Import categories and rates")}</Button>
    <RoomImportExample />
  </ScrollView>;
}

function CopyRoomForm({ room, rooms, onBack, onSaved }: { room: Room; rooms: Room[]; onBack: () => void; onSaved: (room: Room) => void }) {
  const [name, setName] = useState(() => t("Copy of {{v0}}", { v0: room.name }).slice(0, 120).replace(/[\uD800-\uDBFF]$/, "").trimEnd());
  const numbers = useRoomNumbers(rooms.length ? rooms : [room]);
  const [copyPhotos, setCopyPhotos] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const parsedNumbers = numbers.parsed;

  const copyRoom = monitoredAction("action.CopyRoomForm.copyRoom", "CopyRoomForm.copyRoom", async (signalScope) => {
    const copyName = name.trim();
    if (!copyName || !numbers.valid || !parsedNumbers.success || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      onSaved(await scopedApiClient(signalScope).copyRoom(room.id, { name: copyName, roomNumbers: parsedNumbers.data, copyPhotos }));
    } catch (nextError) {
      signalScope.fail(nextError);
      setError(authErrorMessage(nextError));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  });

  return (
    <KeyboardAvoidingView style={uiStyles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={t("Copy room")} onBack={onBack} backDisabled={saving} />
        <Text style={styles.lead}>{t("Room details and all rates will be copied.")}</Text>
        {error ? <InlineState tone="danger">{error}</InlineState> : null}
        <Field label={t("Name")} value={name} onChangeText={setName} maxLength={120} editable={!saving} />
        <RoomNumberFields numbers={numbers} disabled={saving} />
        {!!room.photoUrls.length && <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{t("Copy photos")}</Text>
          <Switch signalPlacement="CopyRoomForm.copyPhotos" accessibilityLabel={t("Copy photos")} value={copyPhotos} onValueChange={setCopyPhotos} disabled={saving} />
        </View>}
        <Button signalAction="ui.CopyRoomForm.copyRoom.press" signalPlacement="CopyRoomForm.copyRoom" icon={Copy} loading={saving} disabled={!name.trim() || !numbers.valid} onPress={() => void copyRoom()}>
          {t("Copy room")}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const roomCategoryLabels = {
  standard: "Standard",
  superior: "Superior",
  deluxe: "Deluxe",
  premium: "Premium",
} as const;

function RoomForm({ room, rooms, onBack, onSaved }: { room: Room | null; rooms: Room[]; onBack: () => void; onSaved: (room: Room) => void }) {
  const [name, setName] = useState(room?.name ?? "");
  const [translationDraft, setTranslationDraft] = useState<RoomNameTranslations>();
  const [description, setDescription] = useState(room?.description ?? "");
  const [internalDescriptionNote, setInternalDescriptionNote] = useState(room?.internalDescriptionNote ?? "");
  const [roomCount, setRoomCount] = useState(String(room?.roomCount ?? DEFAULT_ROOM_COUNT));
  const [category, setCategory] = useState(room?.category ?? DEFAULT_ROOM_CATEGORY);
  const [bookingPreference, setBookingPreference] = useState(String(room?.bookingPreference ?? DEFAULT_BOOKING_PREFERENCE));
  const [bookingPreferenceNote, setBookingPreferenceNote] = useState(room?.bookingPreferenceNote ?? "");
  const numbers = useRoomNumbers(rooms, room);
  const [maxAdults, setMaxAdults] = useState(String(room?.maxAdults ?? 2));
  const [maxChildren, setMaxChildren] = useState(String(room?.maxChildren ?? 0));
  const [maxChildAge, setMaxChildAge] = useState(String(room?.maxChildAge ?? ""));
  const [maxGuests, setMaxGuests] = useState(String(room?.maxGuests ?? 2));
  const [bedCounts, setBedCounts] = useState<BedCounts>(() => initialBedCounts(room));
  const [amenities, setAmenities] = useState(() => normalizeRoomAmenities(room?.amenities ?? ["Wi-Fi", "Air conditioning"]));
  const [photos, setPhotos] = useState<RoomPhotoDraft[]>(() =>
    (room?.photoUrls ?? []).map((url, index) => ({ id: `saved-${index}-${url}`, uri: url, uploadedUrl: url })),
  );
  const [uploadingPhoto, setUploadingPhoto] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedNumbers = numbers.parsed;
  const numberedCount = numbers.fields.length;
  const parsedRoomCount = roomCountSchema.safeParse(numberedCount || (/^\d+$/.test(roomCount.trim()) ? Number(roomCount) : undefined));
  const parsedBookingPreference = bookingPreferenceSchema.safeParse(
    /^-?\d+$/.test(bookingPreference.trim()) ? Number(bookingPreference) : undefined,
  );
  const adults = parseInteger(maxAdults);
  const children = parseInteger(maxChildren);
  const guests = parseInteger(maxGuests);
  const beds = bedOptions
    .map(({ value }) => ({ type: value, count: bedCounts[value] }))
    .filter((bed) => bed.count > 0);
  const bedCount = beds.reduce((total, bed) => total + bed.count, 0);
  const capacityValid = adults !== null && adults > 0 && children !== null && children >= 0 && guests !== null && guests >= adults && guests <= adults + children;
  const bedsValid = bedCount > 0 || room?.beds.length === 0;
  const valid = name.trim().length > 0 && capacityValid && bedsValid && photos.length <= 30;

  const pickPhotos = monitoredAction("action.RoomForm.pickPhotos", "RoomForm.pickPhotos", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    setError(null);
    const remaining = 30 - photos.length;
    if (remaining <= 0) {
      setError("You can add up to 30 room photos.");
      return;
    }

    if (Platform.OS !== "web") {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError("Allow photo library access in your device settings to add room photos.");
        return;
      }
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: remaining,
      quality: 0.85,
      base64: true,
    });
    if (result.canceled) return;

    const accepted: RoomPhotoDraft[] = [];
    let rejected = 0;
    result.assets.slice(0, remaining).forEach((asset, index) => {
      const mimeType = imageMimeType(asset);
      if (!mimeType || !asset.base64) {
        rejected += 1;
        return;
      }
      accepted.push({
        id: `picked-${Date.now()}-${index}-${asset.assetId ?? asset.uri}`,
        uri: asset.uri,
        base64: asset.base64,
        mimeType,
      });
    });
    setPhotos((current) => [...current, ...accepted].slice(0, 30));
    if (rejected > 0) {
      setError(t("{{count}} skipped photo", { count: rejected }));
    }
  });

  const movePhoto = (from: number, to: number) => {
    if (to < 0 || to >= photos.length || from === to) return;
    setPhotos((current) => {
      const next = [...current];
      const [photo] = next.splice(from, 1);
      if (!photo) return current;
      next.splice(to, 0, photo);
      return next;
    });
  };

  const save = monitoredAction("action.RoomForm.save", "RoomForm.save", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    setSubmitted(true);
    setError(null);
    if (!valid || !numbers.valid || !parsedNumbers.success || !parsedRoomCount.success || !parsedBookingPreference.success || adults === null || children === null || guests === null) return;
    setSaving(true);
    try {
      const uploadedPhotos: RoomPhotoDraft[] = [];
      for (let index = 0; index < photos.length; index += 1) {
        const photo = photos[index];
        if (!photo) continue;
        if (photo.uploadedUrl) {
          uploadedPhotos.push(photo);
          continue;
        }
        if (!photo.base64 || !photo.mimeType) throw new Error(t("One selected photo could not be prepared. Remove it and choose it again."));
        setUploadingPhoto(index + 1);
        let uploadedUrl: string;
        try {
          uploadedUrl = await apiClient.uploadImage({ base64: photo.base64, mimeType: photo.mimeType });
        } catch { signalScope.fail(undefined);
          throw new Error(t("Photo {{v0}} could not be uploaded. Remove that photo and choose it again as JPEG or PNG (up to 5 MB).", { v0: index + 1 }));
        }
        uploadedPhotos.push({ id: photo.id, uri: uploadedUrl, uploadedUrl });
        setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, uri: uploadedUrl, uploadedUrl } : item));
      }
      setPhotos(uploadedPhotos);
      const input: RoomInput = {
        name: name.trim(),
        ...(translationDraft && {
          nameTranslations: Object.fromEntries(Object.entries(translationDraft).filter(([, text]) => text.trim())),
        }),
        description: description.trim() || null,
        internalDescriptionNote: internalDescriptionNote.trim() || null,
        roomCount: parsedRoomCount.data,
        category,
        bookingPreference: parsedBookingPreference.data,
        bookingPreferenceNote: bookingPreferenceNote.trim() || null,
        roomNumbers: parsedNumbers.data,
        maxAdults: adults,
        maxChildren: children,
        maxChildAge: maxChildAge === "" ? null : Number(maxChildAge),
        maxGuests: guests,
        beds,
        amenities,
        photoUrls: uploadedPhotos.map((photo) => photo.uploadedUrl).filter((url): url is string => Boolean(url)),
        active: room?.active ?? true,
      };
      onSaved(room ? await apiClient.updateRoom(room.id, input) : await apiClient.createRoom(input));
    } catch (nextError) { signalScope.fail(nextError);
      setError(nextError instanceof ApiError ? authErrorMessage(nextError) : nextError instanceof Error ? nextError.message : authErrorMessage(nextError));
    } finally {
      setUploadingPhoto(null);
      setSaving(false);
    }
  });

  return (
    <KeyboardAvoidingView style={uiStyles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenHeader title={room ? t("Edit room") : t("New room")} onBack={onBack} />
        <Text style={styles.lead}>{t("Add the room details guests need to compare it with other options.")}</Text>
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
        <View style={styles.formSection}>
          <Field label={t("Name")} placeholder={t("Deluxe Room")} value={name} onChangeText={setName} editable={!saving} error={submitted && !name.trim() ? t("Enter a name") : undefined} />
          <SelectField label={t("Room category")} value={category} disabled={saving}
            options={roomCategories.map((value) => ({ value, label: t(roomCategoryLabels[value]) }))}
            onChange={(value) => setCategory(roomCategorySchema.parse(value))} />
          <RoomNameTranslationFields roomName={name} value={translationDraft ?? room?.nameTranslations ?? {}}
            onChange={setTranslationDraft} disabled={saving} />
          <RoomNumberFields numbers={numbers} disabled={saving} />
          <Field
            label={t("Rooms of this type")}
            value={numberedCount ? String(numberedCount) : roomCount}
            onChangeText={setRoomCount}
            inputMode="numeric"
            editable={!saving && !numberedCount}
            error={submitted && !parsedRoomCount.success ? t("Enter a valid whole number of rooms (at least 1).") : undefined}
          />
          <Field
            label={t("Preference for booking")}
            helper={t("The higher the number the more preferably the option with this room will be shown to user")}
            value={bookingPreference}
            onChangeText={setBookingPreference}
            keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"}
            editable={!saving}
            error={submitted && !parsedBookingPreference.success ? t("Enter a valid whole number.") : undefined}
          />
          <Field
            label={t("Booking preference note (optional)")}
            helper={t("Visible only to hotel staff.")}
            value={bookingPreferenceNote}
            onChangeText={setBookingPreferenceNote}
            maxLength={MAX_BOOKING_PREFERENCE_NOTE_LENGTH}
            multiline
            editable={!saving}
          />
          <Field label={t("Description")} placeholder={t("Spacious room with a garden view")} value={description} onChangeText={setDescription} multiline numberOfLines={4} style={styles.textArea} editable={!saving} />
          <Field
            label={t("Inner description note")}
            helper={t("Visible only to hotel staff.")}
            value={internalDescriptionNote}
            onChangeText={setInternalDescriptionNote}
            maxLength={3_000}
            multiline
            numberOfLines={4}
            style={styles.textArea}
            editable={!saving}
          />
        </View>
        <View style={styles.formSection}>
          <SectionTitle>{t("Capacity")}</SectionTitle>
          <View style={styles.fieldRow}>
            <View style={styles.fieldHalf}><NumberSelectField label={t("Adults")} value={maxAdults} onChange={setMaxAdults} disabled={saving} /></View>
            <View style={styles.fieldHalf}><NumberSelectField label={t("Children")} min={0} max={20} value={maxChildren} onChange={setMaxChildren} disabled={saving} /></View>
          </View>
          {children !== null && children > 0 ? (
            <NumberSelectField
              label={t("Child age up to")}
              min={0}
              max={17}
              emptyLabel={t("No age limit")}
              value={maxChildAge}
              onChange={setMaxChildAge}
              disabled={saving}
            />
          ) : null}
          <NumberSelectField
            label={t("Total guests")}
            max={70}
            value={maxGuests}
            onChange={setMaxGuests}
            disabled={saving}
            error={submitted && !capacityValid ? t("Total guests must include all adults and stay within the combined capacity") : undefined}
          />
        </View>
        <View style={styles.formSection}>
          <SectionTitle>{t("Beds")}</SectionTitle>
          <Text style={styles.sectionHelper}>{t("Add every sleeping arrangement available in this room.")}</Text>
          <BedPicker
            counts={bedCounts}
            disabled={saving}
            onChange={setBedCounts}
          />
          {submitted && !bedsValid ? <Text style={styles.validationSummary}>{t("Add at least one bed.")}</Text> : null}
        </View>
        <View style={styles.formSection}>
          <SectionTitle>{t("Features and amenities")}</SectionTitle>
          <Text style={styles.sectionHelper}>{t("Select everything included with this room, or add a custom feature.")}</Text>
          <AmenityPicker selected={amenities} onChange={setAmenities} disabled={saving} />
        </View>
        <View style={styles.formSection}>
          <View style={styles.photoHeading}>
            <View style={{ flex: 1 }}>
              <SectionTitle>{t("Room photos")}</SectionTitle>
              <Text style={styles.sectionHelper}>{photos.length}{t("/30 · the first photo is the cover.")}</Text>
            </View>
            <Button signalAction="ui.RoomForm.pickPhotos.press" signalPlacement="RoomForm.pickPhotos" variant="secondary" icon={ImagePlus} onPress={() => void pickPhotos()} disabled={saving || photos.length >= 30}>{t("Add photos")}</Button>
          </View>
          {photos.length === 0 ? (
            <Pressable signalAction="ui.RoomForm.pickPhotos.press" signalPlacement="RoomForm.pickPhotos" accessibilityRole="button" onPress={() => void pickPhotos()} disabled={saving} style={({ pressed }) => [styles.photoEmpty, pressed && styles.pressed]}>
              <View style={styles.photoEmptyIcon}><ImagePlus size={25} color={theme.colors.action} /></View>
              <Text style={styles.photoEmptyTitle}>{t("Choose photos from this device")}</Text>
              <Text style={styles.photoEmptyText}>{t("JPEG or PNG · select several at once")}</Text>
            </Pressable>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoStrip}>
              {photos.map((photo, index) => (
                <PhotoEditorCard
                  key={photo.id}
                  photo={photo}
                  index={index}
                  count={photos.length}
                  disabled={saving}
                  onCover={() => movePhoto(index, 0)}
                  onMoveLeft={() => movePhoto(index, index - 1)}
                  onMoveRight={() => movePhoto(index, index + 1)}
                  onRemove={() => setPhotos((current) => current.filter((item) => item.id !== photo.id))}
                />
              ))}
            </ScrollView>
          )}
        </View>
        {uploadingPhoto ? <InlineState tone="warning">{t("Uploading photo")}{" "}{uploadingPhoto} {" "}{t("of")}{" "}{photos.length}…</InlineState> : null}
        <Button signalAction="ui.RoomForm.save.press" signalPlacement="RoomForm.save" onPress={() => void save()} loading={saving} disabled={!numbers.valid} icon={Check}>{room ? t("Save changes") : t("Create room")}</Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function BedPicker({
  counts,
  disabled,
  onChange,
}: {
  counts: BedCounts;
  disabled: boolean;
  onChange: (next: BedCounts) => void;
}) {
  const update = (type: BedType, difference: number) => {
    const nextCount = Math.max(0, Math.min(10, counts[type] + difference));
    if (nextCount === counts[type]) return;
    onChange({ ...counts, [type]: nextCount });
  };

  return (
    <View style={styles.bedPickerGrid}>
      {bedOptions.map((option) => {
        const count = counts[option.value];
        return (
          <View key={option.value} style={[styles.bedPickerRow, count > 0 && styles.bedPickerRowSelected]}>
            <View style={styles.bedPickerCopy}>
              <Text style={styles.bedPickerLabel}>{translateLabel(option.label)}</Text>
              {count > 0 ? <Text style={styles.bedPickerSelectedText}>{count} {" "}{t("selected")}</Text> : null}
            </View>
            <View style={styles.stepper}>
              <Pressable signalAction="ui.BedPicker.update.press" signalPlacement="BedPicker.update"
                accessibilityRole="button"
                accessibilityLabel={t("Remove one {{v0}}", { v0: t(option.label).toLowerCase() })}
                accessibilityState={{ disabled: disabled || count === 0 }}
                disabled={disabled || count === 0}
                onPress={() => update(option.value, -1)}
                style={({ pressed }) => [styles.stepperButton, (disabled || count === 0) && styles.stepperButtonDisabled, pressed && styles.pressed]}
              >
                <Minus size={18} color={count === 0 ? theme.colors.textMuted : theme.colors.action} />
              </Pressable>
              <Text accessibilityLabel={`${count} ${t(option.label).toLowerCase()}`} style={styles.stepperValue}>{count}</Text>
              <Pressable signalAction="ui.BedPicker.update.press" signalPlacement="BedPicker.update"
                accessibilityRole="button"
                accessibilityLabel={t("Add one {{v0}}", { v0: t(option.label).toLowerCase() })}
                accessibilityState={{ disabled: disabled || count === 10 }}
                disabled={disabled || count === 10}
                onPress={() => update(option.value, 1)}
                style={({ pressed }) => [styles.stepperButton, (disabled || count === 10) && styles.stepperButtonDisabled, pressed && styles.pressed]}
              >
                <Plus size={18} color={count === 10 ? theme.colors.textMuted : theme.colors.action} />
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function AmenityPicker({ selected, onChange, disabled }: { selected: string[]; onChange: (next: string[]) => void; disabled: boolean }) {
  const [customFeature, setCustomFeature] = useState("");
  const options = [...new Set([...roomAmenityOptions, ...selected])];
  const featureLimitReached = selected.length >= 100;
  const addFeature = () => {
    const value = customFeature.trim();
    if (disabled || featureLimitReached || !value) return;
    if (!selected.some((feature) => feature.toLowerCase() === value.toLowerCase())) {
      onChange(normalizeRoomAmenities([...selected, value]));
    }
    setCustomFeature("");
  };

  return (
    <View style={styles.featurePicker}>
      <AmenityChoices placement="AmenityPicker.onChange" options={options} selected={selected}
        onChange={onChange} disabled={disabled} limitReached={featureLimitReached} />
      <Field
        label={t("Custom feature")}
        placeholder={t("e.g. Nespresso machine")}
        value={customFeature}
        onChangeText={setCustomFeature}
        maxLength={100}
        editable={!disabled && !featureLimitReached}
        returnKeyType="done"
        onSubmitEditing={addFeature}
        helper={featureLimitReached ? t("You can select up to 100 features per room.") : t("Add a feature to include it with this room.")}
      />
      <Button signalAction="ui.AmenityPicker.addFeature.press" signalPlacement="AmenityPicker.addFeature" variant="secondary" icon={Plus} onPress={addFeature} disabled={disabled || featureLimitReached || !customFeature.trim()}>{t("Add feature")}</Button>
    </View>
  );
}

function PhotoEditorCard({
  photo,
  index,
  count,
  disabled,
  onCover,
  onMoveLeft,
  onMoveRight,
  onRemove,
}: {
  photo: { uri: string };
  index: number;
  count: number;
  disabled: boolean;
  onCover?: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onRemove: () => void;
}) {
  return (
    <View style={styles.photoEditorCard}>
      <RoomPhoto uri={photo.uri} variant="preview" />
      {onCover && (index === 0 ? (
        <View style={styles.coverBadge}><Star size={12} color={theme.colors.onAction} /><Text style={styles.coverBadgeText}>{t("Cover")}</Text></View>
      ) : (
        <Pressable signalAction="ui.PhotoEditorCard.onCover.press" signalPlacement="PhotoEditorCard.onCover" accessibilityRole="button" accessibilityLabel={t("Make photo {{v0}} the cover", { v0: index + 1 })} disabled={disabled} onPress={onCover} style={({ pressed }) => [styles.makeCover, pressed && styles.pressed]}>
          <Star size={14} color={theme.colors.action} /><Text style={styles.makeCoverText}>{t("Set cover")}</Text>
        </Pressable>
      ))}
      <Pressable signalAction="ui.PhotoEditorCard.onRemove.press" signalPlacement="PhotoEditorCard.onRemove" accessibilityRole="button" accessibilityLabel={t("Remove photo {{v0}}", { v0: index + 1 })} disabled={disabled} onPress={onRemove} style={({ pressed }) => [styles.removePhoto, pressed && styles.pressed]}>
        <Trash2 size={16} color={theme.colors.danger} />
      </Pressable>
      <View style={styles.photoOrderRow}>
        <Pressable signalAction="ui.PhotoEditorCard.onMoveLeft.press" signalPlacement="PhotoEditorCard.onMoveLeft" accessibilityRole="button" accessibilityLabel={t("Move photo {{v0}} left", { v0: index + 1 })} disabled={disabled || index === 0} onPress={onMoveLeft} style={({ pressed }) => [styles.orderButton, (disabled || index === 0) && styles.orderButtonDisabled, pressed && styles.pressed]}>
          <ChevronLeft size={18} color={theme.colors.textSecondary} />
        </Pressable>
        <Text style={styles.photoPosition}>{index + 1} / {count}</Text>
        <Pressable signalAction="ui.PhotoEditorCard.onMoveRight.press" signalPlacement="PhotoEditorCard.onMoveRight" accessibilityRole="button" accessibilityLabel={t("Move photo {{v0}} right", { v0: index + 1 })} disabled={disabled || index === count - 1} onPress={onMoveRight} style={({ pressed }) => [styles.orderButton, (disabled || index === count - 1) && styles.orderButtonDisabled, pressed && styles.pressed]}>
          <ChevronRight size={18} color={theme.colors.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
}

function RoomRatesView({ room, onBack, onAddRate, onEditRate, discountEditor }: { room: Room; onBack: () => void; onAddRate: () => void; onEditRate: (rate: RatePeriod) => void; discountEditor: ReactNode }) {
  const [rates, setRates] = useState<RatePeriod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeRates = rates.filter((rate) => rate.active);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiClient.listRates(room.id)
      .then((nextRates) => { if (active) setRates(nextRates); })
      .catch((nextError) => { if (active) setError(authErrorMessage(nextError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [room.id]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={styles.screenContent} showsVerticalScrollIndicator={false}>
      <ScreenHeader title={t("{{v0}} rates", { v0: staffRoomName(room) })} roomId={room.id} onBack={onBack} action={<HeaderAction icon={Plus} label={t("Add rate")} target={{ kind: "room", id: room.id, view: "rates/new" }} onPress={onAddRate} />} />
      <View style={styles.calendarRoomSummary}>
        <RoomPhoto uri={room.photoUrls[0]} variant="card" />
        <View style={{ flex: 1 }}>
          <RoomTitle roomId={room.id} name={staffRoomName(room)} style={styles.roomName} />
          <Text style={styles.compactMetaText}>{t("Up to")}{" "}{room.maxGuests} {" "}{t("guests ·")}{" "}{bedSummary(room)}</Text>
        </View>
      </View>
      <View style={[styles.section, styles.pricingSectionDivider]}>
        <SectionTitle icon={CalendarDays}>{t("Rates")}</SectionTitle>
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : loading ? <LoadingState label={t("Loading rates…")} compact /> : (
          <RoomRatePeriods rates={rates} roomDiscounts={room.rateDiscounts ?? []} onEditRate={onEditRate} />
        )}
        {!loading && !error && activeRates.length === 0 ? (
          <View style={styles.emptyWrap}>
            <EmptyState title={t("No rates yet")} description={t("Choose a free date range and add the first nightly price.")} />
            <Button signalAction="ui.RoomRatesView.onAddRate.press" signalPlacement="RoomRatesView.onAddRate" href={href({ kind: "room", id: room.id, view: "rates/new" })} onPress={onAddRate} icon={Plus}>{t("Add first rate")}</Button>
          </View>
        ) : null}
      </View>
      {discountEditor}
      {activeRates.length > 0 ? <PreviewCalculator key={JSON.stringify(room.rateDiscounts)} room={room} rates={activeRates} /> : null}
    </ScrollView>
  );
}

function RoomDetail({ room, onBack, onEdit, onCopy, onAddRate, onEditRate, onRemoved, discountEditor }: { room: Room; onBack: () => void; onEdit: () => void; onCopy: () => void; onAddRate: () => void; onEditRate: (rate: RatePeriod) => void; onRemoved: () => void; discountEditor: ReactNode }) {
  const [rates, setRates] = useState<RatePeriod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeRates = rates.filter((rate) => rate.active);

  const loadRates = useCallback(monitoredAction("action.RoomDetail.loadRates", "RoomDetail.loadRates", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    setLoading(true);
    setError(null);
    try { setRates(await apiClient.listRates(room.id)); }
    catch (nextError) { signalScope.fail(nextError); setError(authErrorMessage(nextError)); }
    finally { setLoading(false); }
  }), [room.id]);

  useEffect(() => { void loadRates(); }, [loadRates]);

  return (
    <ScrollView style={uiStyles.screen} contentContainerStyle={styles.screenContent} showsVerticalScrollIndicator={false}>
      <ScreenHeader title={staffRoomName(room)} roomId={room.id} onBack={onBack} action={
        <View style={styles.roomActions}>
          <HeaderAction icon={Copy} label={t("Copy")} target={{ kind: "room", id: room.id, view: "copy" }} onPress={onCopy} />
          <HeaderAction icon={Edit3} label={t("Edit")} target={{ kind: "room", id: room.id, view: "edit" }} onPress={onEdit} />
        </View>
      } />
      <RoomOverview room={room} />

      <View style={[styles.section, styles.pricingSectionDivider]}>
        <SectionTitle icon={CalendarDays} action={<HeaderAction icon={Plus} label={t("Add rate")} target={{ kind: "room", id: room.id, view: "rates/new" }} onPress={onAddRate} />}>{t("Rates")}</SectionTitle>
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : loading ? <LoadingState label={t("Loading rates…")} compact /> : (
          <RoomRatePeriods rates={rates} roomDiscounts={room.rateDiscounts ?? []} onEditRate={onEditRate} />
        )}
        {!loading && !error && activeRates.length === 0 ? (
          <View style={styles.emptyWrap}>
            <EmptyState title={t("No rates yet")} description={t("Choose a free date range and add the first nightly price.")} />
            <Button signalAction="ui.RoomDetail.onAddRate.press" signalPlacement="RoomDetail.onAddRate" href={href({ kind: "room", id: room.id, view: "rates/new" })} onPress={onAddRate} icon={Plus}>{t("Add first rate")}</Button>
          </View>
        ) : null}
      </View>

      {discountEditor}
      {activeRates.length > 0 ? <PreviewCalculator key={JSON.stringify(room.rateDiscounts)} room={room} rates={activeRates} /> : null}
      <RoomRemoval room={room} onRemoved={onRemoved} />
    </ScrollView>
  );
}

function RoomRemoval({ room, onRemoved }: { room: Room; onRemoved: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (removing) return;
    setConfirming(false);
    setError(null);
  };

  const remove = monitoredAction("action.RoomRemoval.remove", "RoomRemoval.remove", async (scope) => {
    setRemoving(true);
    setError(null);
    try {
      await scopedApiClient(scope).deleteRoom(room.id);
    } catch (cause) {
      scope.fail(cause);
      setError(authErrorMessage(cause));
      setRemoving(false);
      return;
    }
    onRemoved();
  });

  return <>
    <Button variant="danger" icon={Trash2} signalPlacement="RoomRemoval.open" onPress={() => setConfirming(true)}>
      {t("Remove room category")}
    </Button>
    {confirming ? <Modal visible transparent animationType="fade" onRequestClose={close}>
      <OfferDialog title={t("Remove this room category?")} actions={<>
        <Button variant="secondary" disabled={removing} signalPlacement="RoomRemoval.cancel" onPress={close}>{t("Cancel")}</Button>
        <Button variant="danger" icon={Trash2} loading={removing} signalPlacement="RoomRemoval.confirm" onPress={() => void remove()}>
          {t("Remove room category")}
        </Button>
      </>}>
        <Text style={uiStyles.body}>{t("{{v0}} will be removed from inventory and unavailable for new offers.", { v0: staffRoomName(room) })}</Text>
        {error ? <InlineState tone="danger">{error}</InlineState> : null}
      </OfferDialog>
    </Modal> : null}
  </>;
}

function RoomOverview({ room }: { room: Room }) {
  const { width } = useWindowDimensions();
  const language = getLanguage();
  const amenities = normalizeRoomAmenities(room.amenities);
  const photos = room.photoUrls.slice(0, 4);
  return <View style={styles.detailHero}>
    {photos.length <= 1 ? <RoomPhoto uri={photos[0]} variant="hero" /> : (
      <View style={styles.roomGallery}>
        {photos.map((uri, index) => (
          <View key={`${index}-${uri}`} style={[styles.roomGalleryTile, width < 560 && styles.roomGalleryTileCompact]}>
            <RoomPhoto uri={uri} variant="gallery" />
          </View>
        ))}
      </View>
    )}
    {room.description?.trim() ? <Text style={styles.detailDescription}>{room.description}</Text> : null}
    <View style={styles.detailMetaRow}>
      <View style={styles.detailMeta}><Text style={styles.detailMetaText}>{t("{{count}} room", { count: room.roomCount })}</Text></View>
      <View style={styles.detailMeta}><Users size={18} color={theme.colors.action} /><Text style={styles.detailMetaText}>{t("up to")}{" "}{room.maxGuests} {" "}{t("guests")}</Text></View>
      <View style={styles.detailMeta}><BedDouble size={18} color={theme.colors.action} /><Text style={styles.detailMetaText}>{bedSummary(room)}</Text></View>
    </View>
    <RoomNumberList numbers={room.roomNumbers} />
    {amenities.length > 0 && <View style={styles.amenityList}>
      {amenities.map((feature) => <View key={feature} style={styles.amenityChip}>
        <RoomFeatureIcon feature={feature} />
        <Text style={styles.amenities}>{roomAmenityLabel(feature, language)}</Text>
      </View>)}
    </View>}
  </View>;
}

type RoomDiscountDraft = { id: number; reason: string; percent: string; note: string };

function RoomDiscountEditor({ room, onSaved }: { room: Room; onSaved: (room: Room) => void }) {
  const saved = room.rateDiscounts ?? [];
  const [rows, setRows] = useState<RoomDiscountDraft[]>(() =>
    saved.map(({ reason, percent, note }, id) => ({ id, reason: reason ?? "", percent: String(percent), note: note ?? "" })));
  const nextId = useRef(saved.length);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = roomDiscountsSchema.safeParse(rows.map(({ reason, percent, note }) => ({
    reason: reason || undefined, percent: parseRatePercent(percent), note: note.trim() || undefined,
  })));
  const dirty = !parsed.success || parsed.data.length !== saved.length || parsed.data.some(
    ({ reason, percent, note }, index) =>
      reason !== saved[index]?.reason || percent !== saved[index]?.percent || (note ?? "") !== (saved[index]?.note ?? ""),
  );
  const options = [
    { value: "", label: t("No reason") },
    ...roomDiscountReasonSchema.options.map((reason) => ({ value: reason, label: roomDiscountReasonLabel(reason, getLanguage()) })),
  ];
  const discounts = draftDiscountPercentages(rows);
  const changeRow = (id: number, patch: Partial<Omit<RoomDiscountDraft, "id">>) =>
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));

  const save = monitoredAction("action.RoomDiscountEditor.save", "RoomDiscountEditor.save", async (scope) => {
    if (!parsed.success || saving || !dirty) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await scopedApiClient(scope).updateRoom(room.id, { rateDiscounts: parsed.data }));
    } catch (nextError) {
      scope.fail(nextError);
      setError(authErrorMessage(nextError));
    } finally {
      setSaving(false);
    }
  });

  return <View style={[styles.section, styles.pricingSectionDivider]}>
    <SectionTitle icon={BadgePercent} action={<HeaderAction icon={Plus} label={t("Add room discount")} disabled={saving || rows.length >= MAX_ROOM_DISCOUNTS}
      onPress={() => {
        const id = nextId.current++;
        setRows((current) => [...current, { id, reason: "", percent: "", note: "" }]);
      }} />}>{t("Room discounts")}</SectionTitle>
    <Text style={styles.sectionHelper}>{t("These discounts apply to every rate for this room.")}</Text>
    {rows.map((row, index) => <View key={row.id} style={styles.supplements}>
      <View style={styles.supplementRow}>
        <View style={styles.fieldHalf}>
          <SelectField label={t("Discount reason {{v0}} (optional)", { v0: index + 1 })} value={row.reason} options={options} disabled={saving}
            onChange={(reason) => changeRow(row.id, { reason })} />
        </View>
        <View style={styles.fieldHalf}>
          <Field label={t("Discount {{v0}} (%)", { v0: index + 1 })} value={row.percent} keyboardType="decimal-pad" editable={!saving}
            error={(row.percent || row.reason || row.note) && parseRatePercent(row.percent) === null ? t("Enter a percentage from 0.01 to 100.") : undefined}
            onChangeText={(percent) => changeRow(row.id, { percent })} />
        </View>
        <HeaderAction icon={Minus} label={t("Remove discount {{v0}}", { v0: index + 1 })} disabled={saving}
          onPress={() => setRows((current) => current.filter(({ id }) => id !== row.id))} />
      </View>
      <Field label={t("Discount note {{v0}} (optional)", { v0: index + 1 })} value={row.note}
        editable={!saving} maxLength={MAX_ROOM_DISCOUNT_NOTE_LENGTH} onChangeText={(note) => changeRow(row.id, { note })} />
    </View>)}
    {discounts.length > 0 ? <Text style={styles.rateConditions}>{formatDiscountStack(discounts)}</Text> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {dirty ? <Button signalAction="ui.RoomDiscountEditor.save.press" signalPlacement="RoomDiscountEditor.save" variant="secondary"
      disabled={!parsed.success} loading={saving} onPress={() => void save()}>{t("Save room discounts")}</Button> : null}
  </View>;
}

function RoomRatePeriods({ rates, roomDiscounts, onEditRate }: { rates: RatePeriod[]; roomDiscounts: RoomDiscount[]; onEditRate: (rate: RatePeriod) => void }) {
  const [selected, setSelected] = useState<MealPlan[]>([]);
  const shownPlans = mealPlanSchema.options.filter((board) => selected.length === 0 || selected.includes(board));
  const shownRates = rates.filter((rate) => shownPlans.includes(rate.mealPlan));

  const toggleBoard = (board: MealPlan) => {
    setSelected((current) => current.includes(board) ? current.filter((value) => value !== board) : [...current, board]);
  };

  return (
    <>
      <Text style={styles.sectionHelper}>{t("Nightly prices in EUR. Highlighted dates or meal plans have no rate.")}</Text>
      <BoardFilter selected={selected} onToggle={toggleBoard} />
      <RateCalendar rates={shownRates} mealPlans={shownPlans} roomDiscounts={roomDiscounts} />
      {shownRates.length > 0 ? (
        <RatePeriodsList rates={shownRates} roomDiscounts={roomDiscounts} onEditRate={onEditRate} />
      ) : rates.length > 0 ? (
        <Text style={styles.ratesEmpty} accessibilityLiveRegion="polite">{t("No rates for the selected meal plans.")}</Text>
      ) : null}
    </>
  );
}

type RateFormProps = { room: Room; onBack: () => void } & (
  | { readOnly: true; rate: RatePeriod; editAction: ReactNode }
  | { readOnly?: false; rate: RatePeriod | null; onSaved: () => void; discountEditor: ReactNode }
);

function RateForm(props: RateFormProps) {
  const { room, rate, onBack, readOnly } = props;
  const [mealPlan, setMealPlan] = useState<MealPlan>(rate?.mealPlan ?? "BB");
  const [start, setStart] = useState(rate?.start ?? "");
  const [endInclusive, setEndInclusive] = useState(rate?.endInclusive ?? "");
  const chartPricing = rate ? weeklyChartPricing(rate) : undefined;
  const [pricing, setPricing] = useState(() => initialRatePricing(room, rate, chartPricing));
  const [retainedPricing, setRetainedPricing] = useState(() =>
    !!rate && !rate.packagePricing && !chartPricing && !canEditNightlyAsPackage(rate));
  const [minNights, setMinNights] = useState(String(rate?.minNights ?? 1));
  const [existingRates, setExistingRates] = useState<RatePeriod[]>([]);
  const [ratesLoading, setRatesLoading] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const disabled = readOnly || saving;

  useEffect(() => {
    let active = true;
    setRatesLoading(true);
    apiClient.listRates(room.id)
      .then((rates) => { if (active) setExistingRates(rates); })
      .catch((nextError) => { if (active) setError(authErrorMessage(nextError)); })
      .finally(() => { if (active) setRatesLoading(false); });
    return () => { active = false; };
  }, [room.id]);

  const datesValid = isIsoDate(start) && isIsoDate(endInclusive) && start <= endInclusive;
  const packageResult = parseRatePricing(pricing);
  const minimumNights = parseInteger(minNights);
  const pricingValid = packageResult.success && packageResult.data.guestsIncluded <= room.maxGuests;

  const save = monitoredAction("action.RateForm.save", "RateForm.save", async (signalScope) => {
    if (props.readOnly) return;
    const apiClient = scopedApiClient(signalScope);
    setSubmitted(true);
    setError(null);
    if (!datesValid || minimumNights === null || minimumNights < 1 || (!retainedPricing && !pricingValid)) return;
    const base = { mealPlan, start, endInclusive, minNights: minimumNights };
    const priceFields = !retainedPricing && packageResult.success ? {
      packagePricing: packageResult.data,
      nightlyBaseCents: Math.round(ratePackagePrice(packageResult.data).finalCents / ratePackageNights(packageResult.data.period)),
    } : null;
    setSaving(true);
    try {
      if (rate) await apiClient.updateRate(room.id, rate.id, { ...base, ...priceFields });
      else if (priceFields) {
        const existingPlan = existingRates.find((item) => item.active && item.mealPlan === mealPlan);
        await apiClient.createRate(room.id, {
          ...base, ...priceFields, currency: "EUR", active: true,
          planCode: existingPlan?.planCode ?? "standard", planName: existingPlan?.planName ?? "Standard",
        });
      }
      props.onSaved();
    } catch (nextError) {
      signalScope.fail(nextError);
      setError(authErrorMessage(nextError));
    } finally { setSaving(false); }
  });

  const setRateAvailability = monitoredAction("action.RateForm.setRateAvailability", "RateForm.setRateAvailability", async (signalScope) => {
    if (props.readOnly || !rate) return;
    setError(null);
    setSaving(true);
    try {
      await scopedApiClient(signalScope).updateRate(room.id, rate.id, { active: !rate.active });
      props.onSaved();
    } catch (nextError) {
      signalScope.fail(nextError);
      setError(authErrorMessage(nextError));
    } finally { setSaving(false); }
  });

  const minimumStayField = <NumberSelectField label={t("Minimum nights")} max={365} value={minNights}
    onChange={setMinNights} disabled={disabled} />;

  return (
    <KeyboardAvoidingView style={uiStyles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenHeader title={readOnly ? t("Rate preview") : rate ? t("Edit rate") : t("New rate")} titleLines={2} onBack={onBack}
          action={readOnly ? props.editAction : null} />
        {readOnly ? <View style={styles.rateTop}>
          <BoardBadge mealPlan={rate.mealPlan} />
          <View style={{ flex: 1 }}>
            <RoomTitle roomId={room.id} name={staffRoomName(room)} style={styles.rateName} />
            <Text style={styles.rateConditions}>{formatDate(rate.start)} — {formatDate(rate.endInclusive)}</Text>
          </View>
        </View> : <RoomTitle roomId={room.id} name={staffRoomName(room)} style={styles.lead} />}
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
        <View style={styles.formSection}>
          <SectionTitle>{t("Board basis")}</SectionTitle>
          <BoardSelector value={mealPlan} disabled={disabled} onChange={(value) => { setMealPlan(value); setCalendarError(null); }} />
          <View style={styles.boardPriceNotice}>
            <Info size={18} color={theme.colors.action} aria-hidden />
            <Text accessibilityLiveRegion="polite" style={styles.boardPriceNoticeText}>{t("This price applies only to {{board}} requests.", { board: mealPlan })}</Text>
          </View>
          <SectionTitle>{readOnly ? t("Rate dates") : t("Select dates")}</SectionTitle>
          <Text style={styles.sectionHelper}>{t("Grey dates already have a price for this board. Other boards can use the same dates.")}</Text>
          {ratesLoading ? <LoadingState label={t("Loading calendar…")} compact /> : (
            <RateCalendar
              rates={existingRates.filter((item) => item.active && item.mealPlan === mealPlan && item.planCode === (rate?.planCode ?? existingRates.find((item) => item.active && item.mealPlan === mealPlan)?.planCode ?? "standard"))}
              selectedStart={start || undefined}
              selectedEndInclusive={endInclusive || undefined}
              editingRateId={rate?.id}
              disabled={disabled}
              onRangeChange={(nextStart, nextEnd) => {
                setStart(nextStart);
                setEndInclusive(nextEnd ?? "");
                setCalendarError(null);
              }}
              onBlockedRange={() => setCalendarError("That range crosses dates that already have a rate. Choose a free period.")}
            />
          )}
          {calendarError ? <InlineState tone="warning">{calendarError}</InlineState> : null}
          {submitted && !datesValid ? <Text style={styles.validationSummary}>{t("Choose the first and last night on the calendar.")}</Text> : null}
        </View>
        <View style={styles.formSection}>
          <SectionTitle>{t("Rate pricing")}</SectionTitle>
          {retainedPricing ? <>
            {minimumStayField}
            {rate?.weeklyPrices ? <WeeklyChartFields prices={rate.weeklyPrices} maxChildAge={rate.maxChildAge} /> : <>
              <Text style={styles.sectionHelper}>{t("This daily rate uses its saved guest charges.")}</Text>
              {!readOnly ? <Button signalAction="ui.RateForm.editPricing.press" signalPlacement="RateForm.editPricing"
                variant="secondary" disabled={saving} onPress={() => setRetainedPricing(false)}>
                {t("Edit room price and guest charges")}
              </Button> : null}
            </>}
          </> : <RatePricingFields value={pricing} onChange={readOnly ? null : setPricing} maxGuests={room.maxGuests} saving={saving}
            minimumStayField={minimumStayField} />}
          {submitted && !retainedPricing && !pricingValid ? <InlineState tone="danger">{t("Check the prices, discounts and child age ranges.")}</InlineState> : null}
        </View>
        {!props.readOnly && props.discountEditor}
        {readOnly ? <PreviewCalculator room={room} rates={[rate]} selectedRate={rate} /> : <>
          <Button signalAction="ui.RateForm.save.press" signalPlacement="RateForm.save" onPress={() => void save()} loading={saving} icon={Check}>{rate ? t("Save rate changes") : t("Add rate period")}</Button>
          {rate ? <Button signalAction="ui.RateForm.setRateAvailability.press" signalPlacement="RateForm.setRateAvailability"
            variant="secondary" disabled={saving} onPress={() => void setRateAvailability()}>
            {rate.active ? t("Archive rate") : t("Restore rate")}
          </Button> : null}
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// Some imported charts have no equivalent set of package discounts and supplements.
function WeeklyChartFields({ prices, maxChildAge }: { prices: NonNullable<RatePeriod["weeklyPrices"]>; maxChildAge: number }) {
  return <>
    <Field label={t("Children stay free up to age")} value={String(maxChildAge)} editable={false} />
    <SectionTitle>{t("Weekly price")}</SectionTitle>
    {prices.map(({ listCents: priceCents, saleCents }, index) => (
      <View key={index} style={styles.rateTier}>
        <Text style={styles.rateName}>{t("{{count}} guest", { count: index + 1 })}</Text>
        <RateAmounts priceCents={priceCents} totalCents={saleCents} discounts={weeklyTierDiscounts(priceCents, saleCents)} />
      </View>
    ))}
  </>;
}

type RatePricingDraft = {
  period: PackagePricing["period"]["type"];
  customNights: string;
  roomPrice: string;
  roundDiscountOnTotal: boolean;
  discounts: Array<{ reason: string; percent: string }>;
  guestsIncluded: string;
  freeChildrenUnder: string;
  adults: string[];
  children: Array<{ fromAge: string; toAge: string; price: string }>;
};

function canEditNightlyAsPackage(rate: RatePeriod): boolean {
  return !rate.weeklyPrices && rate.includedAdults > 0 && rate.extraChildCents === 0 &&
    rate.boardAdultCents === 0 && rate.boardChildCents === 0;
}

function initialRatePricing(room: Room, rate: RatePeriod | null, chartPricing?: PackagePricing): RatePricingDraft {
  const saved = rate?.packagePricing ?? chartPricing;
  return {
    period: saved?.period.type ?? (rate?.weeklyPrices ? "weekly" : "daily"),
    customNights: saved?.period.type === "custom" ? String(saved.period.nights) : "3",
    roundDiscountOnTotal: saved?.roundDiscountOnTotal ?? false,
    roomPrice: moneyInput(saved?.roomPriceCents ?? rate?.nightlyBaseCents ?? 10_000),
    discounts: saved?.discounts.map(({ reason, percent }) => ({ reason, percent: String(percent) })) ?? [],
    guestsIncluded: String(saved?.guestsIncluded ?? Math.max(1, Math.min(rate?.includedAdults ?? 1, room.maxGuests))),
    freeChildrenUnder: String(saved?.freeChildrenUnder ?? (rate && canEditNightlyAsPackage(rate) ? rate.maxChildAge + 1 : 3)),
    adults: saved?.extraAdults.map(moneyInput) ?? [moneyInput(rate?.extraAdultCents ?? 0)],
    children: saved?.extraChildren.map(({ fromAge, toAge, priceCents }) => ({
      fromAge: String(fromAge), toAge: String(toAge), price: moneyInput(priceCents),
    })) ?? [],
  };
}

function parseRatePricing(draft: RatePricingDraft) {
  const age = (value: string) => value === "" ? null : parseInteger(value);
  return packagePricingSchema.safeParse({
    period: draft.period === "custom" ? { type: "custom", nights: parseInteger(draft.customNights) } : { type: draft.period },
    roomPriceCents: rateMoneyCents(draft.roomPrice),
    ...(draft.roundDiscountOnTotal ? { roundDiscountOnTotal: true } : {}),
    discounts: draft.discounts.map(({ reason, percent }) => ({ reason, percent: parseRatePercent(percent) })),
    guestsIncluded: parseInteger(draft.guestsIncluded),
    freeChildrenUnder: parseInteger(draft.freeChildrenUnder),
    extraAdults: draft.adults.map(rateMoneyCents),
    extraChildren: draft.children.map(({ fromAge, toAge, price }) => ({
      fromAge: age(fromAge), toAge: age(toAge), priceCents: rateMoneyCents(price),
    })),
  });
}

function rateMoneyCents(value: string): number | null {
  const amount = parseRateDecimal(value);
  return amount === null ? null : Math.round(amount * 100);
}

function parseRatePercent(value: string): number | null {
  const percent = parseRateDecimal(value);
  return percent !== null && percent > 0 && percent <= 100 ? percent : null;
}

function parseRateDecimal(value: string): number | null {
  const entered = value.trim();
  return /^\d+(?:[.,]\d{1,2})?$/.test(entered) ? Number(entered.replace(",", ".")) : null;
}

const pricingPeriods = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "custom", label: "Custom" },
] as const;

function RatePricingFields({ value, onChange, maxGuests, saving, minimumStayField }: {
  minimumStayField: ReactNode;
  value: RatePricingDraft;
  onChange: ((value: RatePricingDraft) => void) | null;
  maxGuests: number;
  saving: boolean;
}) {
  const disabled = !onChange || saving;
  const change = (patch: Partial<RatePricingDraft>) => onChange?.({ ...value, ...patch });
  const changeChild = (index: number, patch: Partial<RatePricingDraft["children"][number]>) =>
    change({ children: value.children.map((row, position) => position === index ? { ...row, ...patch } : row) });
  const changeDiscount = (index: number, patch: Partial<RatePricingDraft["discounts"][number]>) =>
    change({ discounts: value.discounts.map((row, position) => position === index ? { ...row, ...patch } : row) });
  const discounts = draftDiscountPercentages(value.discounts);
  const afterDiscount = (amount: string) => {
    const cents = rateMoneyCents(amount);
    if (cents === null || discounts.length === 0) return undefined;
    const discounted = applyRateDiscounts(cents, discounts);
    return t("{{v0}} after discounts {{v1}} ({{v2}})", {
      v0: formatCents(discounted),
      v1: formatDiscountStack(discounts),
      v2: formatCents(discounted - cents),
    });
  };
  return <>
    <SelectField label={t("Pricing period")} value={value.period} disabled={disabled}
      options={pricingPeriods.map(({ value, label }) => ({ value, label: t(label) }))}
      onChange={(option) => {
        const period = pricingPeriods.find(({ value }) => value === option);
        if (period) change({ period: period.value });
      }} />
    {value.period === "custom" ? <NumberSelectField label={t("Nights per pricing period")} min={2} max={365}
      value={value.customNights} disabled={disabled} onChange={(customNights) => change({ customNights })} /> : null}
    {minimumStayField}
    <Field label={t("Price, EUR")} keyboardType="decimal-pad"
      value={value.roomPrice} helper={afterDiscount(value.roomPrice)} editable={!disabled} onChangeText={(roomPrice) => change({ roomPrice })} />
    <View style={styles.supplements}>
      <SectionTitle action={onChange && <HeaderAction icon={Plus} label={t("Add discount")} disabled={disabled || value.discounts.length >= 20}
        onPress={() => change({ discounts: [...value.discounts, { reason: "", percent: "" }] })} />}>{t("Rate discounts")}</SectionTitle>
      {value.discounts.map((item, index) => <View key={index} style={styles.supplementRow}>
        <View style={styles.fieldHalf}><Field label={t("Discount reason {{v0}}", { v0: index + 1 })} value={item.reason}
          editable={!disabled} maxLength={120} onChangeText={(reason) => changeDiscount(index, { reason })} /></View>
        <View style={styles.fieldHalf}><Field label={t("Discount {{v0}} (%)", { v0: index + 1 })} value={item.percent} keyboardType="decimal-pad"
          editable={!disabled} onChangeText={(percent) => changeDiscount(index, { percent })} /></View>
        {onChange && <HeaderAction icon={Minus} label={t("Remove discount {{v0}}", { v0: index + 1 })} disabled={disabled}
          onPress={() => change({ discounts: value.discounts.filter((_, position) => position !== index) })} />}
      </View>)}
      {discounts.length > 0 ? <Text style={styles.rateConditions}>{formatDiscountStack(discounts)}</Text> : null}
    </View>
    <View style={styles.supplementRow}>
      <View style={styles.fieldHalf}><NumberSelectField label={t("Guests included")} max={maxGuests}
        value={value.guestsIncluded} disabled={disabled} onChange={(guestsIncluded) => change({ guestsIncluded })} /></View>
      <View style={styles.fieldHalf}><NumberSelectField label={t("Children stay free under age")} min={0} max={18}
        value={value.freeChildrenUnder} disabled={disabled} onChange={(freeChildrenUnder) => change({ freeChildrenUnder })} /></View>
    </View>
    {onChange && <Text style={styles.sectionHelper}>{t("Enter amounts before discounts for the selected pricing period. The last amount repeats for additional guests.")}</Text>}
    <View style={styles.supplements}>
      <SectionTitle action={onChange && <HeaderAction icon={Plus} label={t("Add extra adult price")} disabled={disabled || value.adults.length >= 20}
        onPress={() => change({ adults: [...value.adults, ""] })} />}>{t("Extra adult, EUR")}</SectionTitle>
      {value.adults.map((amount, index) => <View key={index} style={styles.supplementRow}>
        <View style={styles.fieldHalf}><Field label={t("Adult {{v0}}", { v0: index + 1 })} keyboardType="decimal-pad" value={amount} helper={afterDiscount(amount)}
          editable={!disabled} onChangeText={(price) => change({ adults: value.adults.map((row, position) => position === index ? price : row) })} /></View>
        {onChange && <HeaderAction icon={Minus} label={t("Remove adult price {{v0}}", { v0: index + 1 })} disabled={disabled}
          onPress={() => change({ adults: value.adults.filter((_, position) => position !== index) })} />}
      </View>)}
    </View>
    <View style={styles.supplements}>
      <SectionTitle action={onChange && <HeaderAction icon={Plus} label={t("Add extra child price")} disabled={disabled || value.children.length >= 40}
        onPress={() => {
          const previous = value.children.at(-1);
          change({ children: [...value.children, { fromAge: previous?.fromAge ?? String(Math.min(Number(value.freeChildrenUnder), 17)), toAge: previous?.toAge ?? "17", price: "" }] });
        }} />}>{t("Extra child, EUR")}</SectionTitle>
      <Text style={onChange ? styles.sectionHelper : styles.rateConditions}>{t("Children at or above the cutoff use the adult charge unless an age range has its own price.")}</Text>
      {onChange && value.children.length > 1 ? <Text style={styles.sectionHelper}>{t("Repeat an age range to price another child in that range.")}</Text> : null}
      {value.children.map((row, index) => <View key={index} style={styles.supplements}>
        <View style={styles.supplementRow}>
          <View style={styles.fieldHalf}><ChildAgeField label={t("Child {{v0}} from age", { v0: index + 1 })} value={row.fromAge}
            disabled={disabled} onChange={(fromAge) => changeChild(index, { fromAge })} /></View>
          <View style={styles.fieldHalf}><ChildAgeField label={t("Child {{v0}} through age", { v0: index + 1 })} value={row.toAge}
            disabled={disabled} onChange={(toAge) => changeChild(index, { toAge })} /></View>
        </View>
        <View style={styles.supplementRow}>
          <View style={styles.fieldHalf}><Field label={t("Child {{v0}}", { v0: index + 1 })} keyboardType="decimal-pad" value={row.price} helper={afterDiscount(row.price)}
            editable={!disabled} onChangeText={(price) => changeChild(index, { price })} /></View>
          {onChange && <HeaderAction icon={Minus} label={t("Remove child price {{v0}}", { v0: index + 1 })} disabled={disabled}
            onPress={() => change({ children: value.children.filter((_, position) => position !== index) })} />}
        </View>
      </View>)}
    </View>
  </>;
}

function PreviewCalculator({ room, rates, selectedRate }: { room: Room; rates: RatePeriod[]; selectedRate?: RatePeriod }) {
  const [expanded, setExpanded] = useState(Boolean(selectedRate));
  const [mealPlan, setMealPlan] = useState<MealPlan>(selectedRate?.mealPlan ?? rates[0]?.mealPlan ?? "BB");
  const boardRates = rates.filter((rate) => rate.mealPlan === mealPlan);
  const planCode = selectedRate?.planCode ?? boardRates.find((rate) => rate.planCode === "standard")?.planCode ?? boardRates[0]?.planCode ?? "standard";
  const initialDates = useMemo(() => selectedRate ? {
    checkIn: selectedRate.start,
    checkOut: epochDayToDate(dateToEpochDay(selectedRate.start) + 7 * Math.ceil(selectedRate.minNights / 7)),
  } : null, [selectedRate]);
  const [{ checkIn, checkOut }, setStayDates] = useState(() => {
    if (initialDates) return initialDates;
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    const day = today.getDate();
    return {
      checkIn: new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10),
      checkOut: new Date(Date.UTC(year, month, day + 7)).toISOString().slice(0, 10),
    };
  });
  const [adults, setAdults] = useState(selectedRate ? "1" : String(Math.min(room.maxAdults, 2)));
  const [childAges, setChildAges] = useState<string[]>([]);
  const [preview, setPreview] = useState<RatePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const breakdown = preview?.ok ? preview.price.nights.reduce(
    (sum, night) => ({
      room: sum.room + night.baseCents,
      guests: sum.guests + night.extraAdultCents + night.extraChildCents,
      board: sum.board + night.boardCents,
    }),
    { room: 0, guests: 0, board: 0 },
  ) : null;

  const roomDiscounts = preview?.ok ? preview.price.roomDiscountLines ?? [] : [];
  const rateDiscounts = preview?.ok ? preview.price.rateDiscountLines ?? [] : [];
  const tariffDiscountCents = preview?.ok
    ? (preview.price.rateDiscountCents ?? 0) - roomDiscounts.reduce((sum, { amountCents }) => sum + amountCents, 0)
    : 0;
  const legacyRateDiscountCents = tariffDiscountCents - rateDiscounts.reduce((sum, { amountCents }) => sum + amountCents, 0);

  const loadPrice = useCallback(monitoredAction("action.PreviewCalculator.calculate", "PreviewCalculator.calculate", async (
    signalScope, input: Parameters<typeof apiClient.previewRate>[1],
  ) => {
    const apiClient = scopedApiClient(signalScope);
    setError(null);
    setPreview(null);
    setLoading(true);
    try { setPreview(await apiClient.previewRate(room.id, input)); }
    catch (nextError) { signalScope.fail(nextError); setError(authErrorMessage(nextError)); }
    finally { setLoading(false); }
  }), [room.id]);

  useEffect(() => {
    if (selectedRate && initialDates) void loadPrice({
      ...initialDates, planCode: selectedRate.planCode, mealPlan: selectedRate.mealPlan, adults: 1, childAges: [],
    });
  }, [selectedRate, initialDates, loadPrice]);

  const calculate = () => {
    const adultCount = parseInteger(adults);
    const ages = childAges.map((age) => age === "" ? NaN : Number(age));
    if (!isIsoDate(checkIn) || !isIsoDate(checkOut) || checkIn >= checkOut || !adultCount || ages.some((age) => !Number.isInteger(age) || age < 0 || age > 17)) {
      setError("Check the dates, adult count and child ages.");
      return;
    }
    void loadPrice({ planCode, mealPlan, checkIn, checkOut, adults: adultCount, childAges: ages });
  };

  const Chevron = expanded ? ChevronUp : ChevronDown;

  return (
    <View style={[styles.section, styles.pricingSectionDivider]}>
      <Pressable signalAction="ui.PreviewCalculator.toggle.press" signalPlacement="PreviewCalculator.toggle"
        accessibilityRole="button" accessibilityState={{ expanded }} aria-expanded={expanded}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => pressed && styles.pressed}>
        <SectionTitle icon={Calculator} action={<Chevron size={20} color={theme.colors.action} aria-hidden />}>
          {t("Test a stay price")}
        </SectionTitle>
      </Pressable>
      {expanded ? <View style={styles.list}>
        {selectedRate ? null :
          <Text style={styles.previewIntro}>{t("Choose a board plan and sample stay. This does not create a request or change your rates.")}</Text>
        }
        <View style={[uiStyles.card, styles.previewCard]}>
          <View style={styles.fieldRow}>
            <View style={styles.fieldHalf}>
              <FilterDateField label={t("Check-in")} value={checkIn} disabled={loading} onChange={(value) => {
                setStayDates((dates) => ({ ...dates, checkIn: value }));
                setPreview(null);
                setError(null);
              }} />
            </View>
            <View style={styles.fieldHalf}>
              <FilterDateField label={t("Check-out")} value={checkOut} initialDate={checkIn} disabled={loading} onChange={(value) => {
                setStayDates((dates) => ({ ...dates, checkOut: value }));
                setPreview(null);
                setError(null);
              }} />
            </View>
          </View>
          <RoomGuestFields value={{ mealPlan, adults, childAges }} disabled={loading} showMealPlan={!selectedRate} onChange={(patch) => { if (patch.mealPlan) setMealPlan(patch.mealPlan); if (patch.adults !== undefined) setAdults(patch.adults); if (patch.childAges !== undefined) setChildAges(patch.childAges); setPreview(null); setError(null); }} />
          {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
          {preview?.ok && breakdown ? (
            <View style={styles.previewBreakdown}>
              <View style={styles.previewBreakdownHeader}>
                <View><Text style={styles.previewResultLabel}>{t("{{count}} night", { count: preview.price.nights.length })}</Text><Text style={styles.previewResultHint}>{t("Server calculation")}</Text></View>
                <Text style={styles.previewTotal}>{formatCents(preview.price.totalCents)}</Text>
              </View>
              <View style={styles.previewLine}><Text style={styles.previewLineLabel}>{t("Room")}</Text><Text style={styles.previewLineValue}>{formatCents(breakdown.room + tariffDiscountCents)}</Text></View>
              {legacyRateDiscountCents > 0 ? <View style={styles.previewLine}><Text style={styles.previewLineLabel}>{t("Discount")}</Text><Text style={styles.previewLineValue}>{formatCents(-legacyRateDiscountCents)}</Text></View> : null}
              {rateDiscounts.map(({ percent, amountCents }, index) => <View key={index} style={styles.previewLine}>
                <Text style={styles.previewLineLabel}>{t("Discount")} ({formatDiscountStack([{ percent }])})</Text>
                <Text style={styles.previewLineValue}>{formatCents(-amountCents)}</Text>
              </View>)}
              {roomDiscounts.map(({ reason, note, percent, amountCents }, index) => <View key={index} style={styles.previewLine}>
                <View style={styles.fieldHalf}>
                  <Text style={styles.previewLineLabel}>{reason ? roomDiscountReasonLabel(reason, getLanguage()) : t("Discount")} ({formatDiscountStack([{ percent }])})</Text>
                  {note ? <Text style={styles.previewLineLabel}>{note}</Text> : null}
                </View>
                <Text style={styles.previewLineValue}>{formatCents(-amountCents)}</Text>
              </View>)}
              {breakdown.guests > 0 ? <View style={styles.previewLine}><Text style={styles.previewLineLabel}>{t("Extra guests")}</Text><Text style={styles.previewLineValue}>{formatCents(breakdown.guests)}</Text></View> : null}
              {breakdown.board > 0 ? <View style={styles.previewLine}><Text style={styles.previewLineLabel}>{mealPlan} {" "}{t("board")}</Text><Text style={styles.previewLineValue}>{formatCents(breakdown.board)}</Text></View> : null}
            </View>
          ) : preview && !preview.ok ? (
            <InlineState tone="warning">{preview.issues.some(({ type }) => type === "weekly_stay_required")
              ? t("Choose a stay of 7, 14, 21 nights or another multiple of 7.")
              : `${t("No complete rate coverage:")} ${preview.issues.map((issue) => issue.date ?? issue.type).join(", ")}`}</InlineState>
          ) : null}
          <Button signalAction="ui.PreviewCalculator.calculate.press" signalPlacement="PreviewCalculator.calculate" variant="secondary" onPress={calculate} loading={loading}>{t("Calculate sample price")}</Button>
        </View>
      </View> : null}
    </View>
  );
}

const RATE_PREVIEW_LIMIT = 3;

function RatePeriodsList({ rates, roomDiscounts, onEditRate }: { rates: RatePeriod[]; roomDiscounts: RoomDiscount[]; onEditRate: (rate: RatePeriod) => void }) {
  const [showAll, setShowAll] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const { width } = useWindowDimensions();
  const plans = mealPlanSchema.options;
  const ordered = [...rates].sort((a, b) => a.start.localeCompare(b.start) ||
    a.endInclusive.localeCompare(b.endInclusive) || plans.indexOf(a.mealPlan) - plans.indexOf(b.mealPlan));
  const current = ordered.filter((rate) => rate.active);
  const archived = ordered.filter((rate) => !rate.active);
  const visible = showAll ? current : current.slice(0, RATE_PREVIEW_LIMIT);
  const grid = (items: RatePeriod[]) => <View style={styles.rateGrid}>
    {items.map((rate) => (
      <View key={rate.id} style={styles.rateCell}>
        <RateCard rate={rate} roomDiscounts={roomDiscounts} compact={width < 600} onPress={() => onEditRate(rate)} />
      </View>
    ))}
  </View>;

  return <View style={styles.list}>
    {visible.length > 0 ? <>
      {grid(visible)}
      <View style={styles.rateListFooter}>
        <Text accessibilityLiveRegion="polite" style={styles.rateConditions}>
          {t("{{v0}} out of {{v1}}", { v0: visible.length, v1: current.length })}
        </Text>
        {current.length > RATE_PREVIEW_LIMIT ? (
          <Pressable signalAction="ui.RatePeriodsList.showAll.press" signalPlacement="RatePeriodsList.showAll"
            accessibilityRole="button" accessibilityState={{ expanded: showAll }} aria-expanded={showAll}
            onPress={() => setShowAll((current) => !current)}
            style={({ pressed }) => [styles.headerActionButton, pressed && styles.pressed]}>
            <Text style={styles.headerActionLabel}>{showAll ? t("Show less") : t("Show all")}</Text>
          </Pressable>
        ) : null}
      </View>
    </> : null}
    {archived.length > 0 ? <Button signalAction="ui.RatePeriodsList.showArchived.press" signalPlacement="RatePeriodsList.showArchived"
      variant="secondary" onPress={() => setShowArchived(!showArchived)}>
      {showArchived ? t("Hide archived rates") : t("Show archived rates ({{count}})", { count: archived.length })}
    </Button> : null}
    {showArchived && archived.length > 0 ? <>
      <SectionTitle>{t("Archived rates")}</SectionTitle>
      {grid(archived)}
    </> : null}
  </View>;
}

function canPreviewImportedRate(rate: RatePeriod): boolean {
  return rate.active && !rate.packagePricing && !!rate.weeklyPrices;
}

function ratePage(rate: RatePeriod): RoomPage {
  return { kind: "room", id: rate.roomId, rateId: rate.id, view: canPreviewImportedRate(rate) ? "preview" : "rate-edit" };
}

function RateCard({ rate, roomDiscounts, compact, onPress }: { rate: RatePeriod; roomDiscounts: RoomDiscount[]; compact: boolean; onPress: () => void }) {
  const afterRoomDiscount = (cents: number) => applyRateDiscounts(cents, roomDiscounts);
  const pricing = rate.packagePricing;
  const price = pricing ? ratePackagePrice(pricing) : null;
  const opensPreview = canPreviewImportedRate(rate);
  const ActionIcon = opensPreview ? ChevronRight : Edit3;
  return (
    <NavigationLink href={href(ratePage(rate))}
      signalAction="ui.RateCard.onPress.press"
      signalPlacement="RateCard.onPress"
      accessibilityRole="button"
      accessibilityLabel={t(opensPreview ? "Preview {{v0}} rate from {{v1}} to {{v2}}" : "Edit {{v0}} rate from {{v1}} to {{v2}}", { v0: rate.mealPlan, v1: rate.start, v2: rate.endInclusive })}
      onPress={onPress}
      style={({ pressed }) => [uiStyles.card, styles.rateCard, compact && styles.rateCardCompact, pressed && styles.pressed]}
    >
      <View style={styles.rateTop}>
        <BoardBadge mealPlan={rate.mealPlan} />
        <ActionIcon size={compact ? 14 : 17} color={theme.colors.action} />
      </View>
      <View style={compact ? styles.rateSummaryCompact : styles.rateSummaryRow}>
        <Text style={compact ? styles.rateDatesCompact : styles.rateName}>{formatRateRange(rate.start, rate.endInclusive)}</Text>
        {pricing ? <Text style={styles.rateConditions}>{pricing.period.type === "custom"
          ? t("{{count}} night", { count: pricing.period.nights }) : t(pricing.period.type === "weekly" ? "Weekly price" : "Daily")}</Text>
          : rate.weeklyPrices ? <Text style={styles.rateConditions}>{t("Weekly price")}</Text>
          : <Text style={compact ? styles.rateName : styles.ratePrice}>{formatCents(afterRoomDiscount(rate.nightlyBaseCents), compact)}</Text>}
      </View>
      {price ? <View style={styles.rateTier}>
        <RateAmounts priceCents={price.roomCents} totalCents={afterRoomDiscount(price.finalCents)}
          discounts={[...price.discountLines, ...roomDiscounts]} compact={compact} />
      </View> : rate.weeklyPrices ? rate.weeklyPrices.map(({ listCents: priceCents, saleCents }, index) =>
        <View key={index} style={styles.rateTier}>
          <Text style={compact ? styles.rateConditions : styles.rateName}>{t("{{count}} guest", { count: index + 1 })}</Text>
          <RateAmounts priceCents={priceCents} totalCents={afterRoomDiscount(saleCents)}
            discounts={[...weeklyTierDiscounts(priceCents, saleCents), ...roomDiscounts]} compact={compact} />
        </View>
      ) : <View style={styles.rateTier}>
        {roomDiscounts.length > 0 ? <Text style={styles.rateConditions}>{formatDiscountStack(roomDiscounts)}</Text> : null}
        <Text style={styles.rateConditions}>{t("{{count}} adult", { count: rate.includedAdults })} {t("included · min.")} {t("{{count}} night", { count: rate.minNights })}</Text>
        {compact ? (rate.boardAdultCents > 0 || rate.boardChildCents > 0) && <>
          <Text style={styles.rateConditions}>{t("Board")}</Text>
          <Text style={styles.rateConditions}>+{formatCents(rate.boardAdultCents, true)} / {t("adult")}</Text>
          <Text style={styles.rateConditions}>+{formatCents(rate.boardChildCents, true)} / {t("child")}</Text>
        </> : <Text style={styles.rateConditions}>
          {t("{{v0}} · {{v1}}/adult · {{v2}}/child additional board charge", { v0: rate.mealPlan, v1: formatCents(rate.boardAdultCents), v2: formatCents(rate.boardChildCents) })}
        </Text>}
      </View>}
    </NavigationLink>
  );
}

function weeklyTierDiscounts(listCents: number, saleCents: number) {
  return listCents > saleCents ? [{ percent: (listCents - saleCents) / listCents * 100 }] : [];
}

function formatDiscountStack(discounts: readonly { percent: number }[]): string {
  const format = new Intl.NumberFormat(uiLocale(), { style: "percent", maximumFractionDigits: 2 });
  return discounts.map(({ percent }) => `−${format.format(percent / 100)}`).join(" ");
}

function draftDiscountPercentages(rows: readonly { percent: string }[]) {
  return rows.flatMap(({ percent }) => {
    const parsed = parseRatePercent(percent);
    return parsed === null ? [] : [{ percent: parsed }];
  });
}

function RateAmounts({ priceCents, totalCents, discounts, compact = false }: {
  priceCents: number;
  totalCents: number;
  discounts: readonly { percent: number }[];
  compact?: boolean;
}) {
  const total = <Text style={styles.rateName}>{formatCents(totalCents, compact)}</Text>;
  if (discounts.length === 0) return total;
  const percent = formatDiscountStack(discounts);
  const discount = formatCents(totalCents - priceCents, compact);
  return compact ? <>
    {total}
    <Text style={[styles.rateConditions, styles.previousRatePrice]}>{formatCents(priceCents, true)}</Text>
    <Text style={styles.rateConditions}>{`${percent}\n${discount}`}</Text>
  </> : <>
    <View style={styles.rateAmounts}>
      <Text style={styles.rateConditions}>{t("Price")} · {formatCents(priceCents)}</Text>
      <Text style={styles.rateConditions}>{t("Discount")} · {percent} ({discount})</Text>
    </View>
    {total}
  </>;
}

function RoomPhoto({ uri, variant }: { uri?: string | undefined; variant: "card" | "hero" | "gallery" | "preview" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [uri]);
  const imageStyle = {
    card: styles.roomImage,
    hero: styles.roomHeroImage,
    gallery: styles.roomGalleryImage,
    preview: styles.roomPreviewImage,
  }[variant];
  if (!uri || failed) {
    return <View style={[imageStyle, styles.roomImageFallback]}><ImageIcon size={variant === "hero" ? 30 : 23} color={theme.colors.action} /></View>;
  }
  return <Image source={{ uri }} resizeMode="cover" accessibilityLabel={t("Room photo")} onError={() => setFailed(true)} style={imageStyle} />;
}

function ScreenHeader({ title, roomId, titleLines, onBack, action, backDisabled = false }: { title: string; roomId?: string | undefined; titleLines?: number; onBack: () => void; action?: ReactNode; backDisabled?: boolean }) {
  const lines = titleLines ?? (action ? 1 : 2);
  return (
    <View style={styles.header}>
      <Pressable signalAction="ui.ScreenHeader.onBack.press" signalPlacement="ScreenHeader.onBack" accessibilityRole="button" accessibilityLabel={t("Back")} disabled={backDisabled} onPress={onBack} style={({ pressed }) => [styles.back, (pressed || backDisabled) && styles.pressed]}><ArrowLeft size={22} color={theme.colors.text} /></Pressable>
      {roomId ? <View style={styles.headerTitle}><RoomTitle roomId={roomId} name={title} lines={lines} style={styles.headerTitle} /></View>
        : <Text accessibilityRole="header" numberOfLines={lines} style={styles.headerTitle}>{translateLabel(title)}</Text>}
      {action ? <View style={styles.headerAction}>{action}</View> : null}
    </View>
  );
}

function HeaderAction({ icon: Icon, label, onPress, disabled = false, target }: { target?: RoomPage; icon: typeof Plus; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <NavigationLink href={target && href(target)} signalAction="ui.HeaderAction.onPress.press" signalPlacement="HeaderAction.onPress" accessibilityRole="button"
      disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.headerActionButton, (pressed || disabled) && styles.pressed]}>
      <Icon size={17} color={theme.colors.action} /><Text style={styles.headerActionLabel}>{translateLabel(label)}</Text>
    </NavigationLink>
  );
}

function ChoiceRow({ options, selected, onSelect }: { options: Array<{ value: string; label: string }>; selected: string; onSelect: (value: string) => void }) {
  return (
    <View style={styles.choices}>{options.map((option) => (
      <Pressable signalAction="ui.ChoiceRow.onSelect.press" signalPlacement="ChoiceRow.onSelect" key={option.value} accessibilityRole="button" accessibilityState={{ selected: option.value === selected }} onPress={() => onSelect(option.value)} style={({ pressed }) => [styles.choice, option.value === selected && styles.choiceSelected, pressed && styles.pressed]}>
        <Text style={[styles.choiceText, option.value === selected && styles.choiceTextSelected]}>{translateLabel(option.label)}</Text>
      </Pressable>
    ))}</View>
  );
}

function LoadingState({ label, compact = false }: { label: string; compact?: boolean }) {
  return <View style={[styles.loading, compact && styles.loadingCompact]}><ActivityIndicator color={theme.colors.action} /><Text style={styles.loadingText}>{translateLabel(label)}</Text></View>;
}

function parseInteger(value: string): number | null { const parsed = Number(value); return Number.isInteger(parsed) ? parsed : null; }
function initialBedCounts(room: Room | null): BedCounts {
  const counts = Object.fromEntries(bedOptions.map(({ value }) => [value, 0])) as BedCounts;
  if (!room) counts.double = 1;
  room?.beds.forEach((bed) => { counts[bed.type] = bed.count; });
  return counts;
}
function isIsoDate(value: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)); }
function imageMimeType(asset: ImagePicker.ImagePickerAsset): "image/jpeg" | "image/png" | null {
  const declared = asset.mimeType?.toLowerCase();
  if (declared === "image/jpeg" || declared === "image/jpg") return "image/jpeg";
  if (declared === "image/png") return "image/png";
  const fileName = (asset.fileName ?? asset.uri).toLowerCase().split("?")[0] ?? "";
  if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) return "image/jpeg";
  if (fileName.endsWith(".png")) return "image/png";
  return null;
}
function moneyInput(cents: number): string { return (cents / 100).toFixed(2).replace(/\.00$/, ""); }
function formatCents(cents: number, compact = false): string {
  return new Intl.NumberFormat(uiLocale(), {
    style: "currency", currency: "EUR", minimumFractionDigits: compact && cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
  }).format(cents / 100);
}
function formatDate(date: string): string { return new Intl.DateTimeFormat(uiLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)); }
function formatRateRange(start: string, end: string): string {
  const formatter = new Intl.DateTimeFormat(uiLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return formatter.formatRange?.(new Date(start), new Date(end)) ?? `${formatDate(start)} — ${formatDate(end)}`;
}
const styles = StyleSheet.create({
  screenContent: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[10], gap: theme.spacing[4] },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  back: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  headerTitle: { ...theme.typography.h3, color: theme.colors.text, flex: 1 },
  headerAction: { minWidth: 44, alignItems: "flex-end" },
  roomActions: { flexDirection: "row", gap: theme.spacing[1] },
  headerActionButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: theme.spacing[1], paddingHorizontal: theme.spacing[2] },
  headerActionLabel: { ...theme.typography.captionMedium, color: theme.colors.action },
  lead: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, marginBottom: theme.spacing[2] },
  offerSettingsLink: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  offerSettingsLabel: { flex: 1 },
  roomsToolbar: {
    flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
    gap: theme.spacing[2],
  },
  roomsHeading: { gap: theme.spacing[1], flexShrink: 1 },
  roomsActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing[2] },
  pressed: { opacity: 0.65 },
  stateGap: { gap: theme.spacing[3] },
  loading: { minHeight: 320, alignItems: "center", justifyContent: "center", gap: theme.spacing[3] },
  loadingCompact: { minHeight: 140 },
  loadingText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  importExample: { gap: theme.spacing[2] },
  exampleHelp: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  jsonText: { ...theme.typography.caption, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", color: theme.colors.text },
  exampleCode: { padding: theme.spacing[3], borderRadius: theme.radii.md, backgroundColor: theme.colors.surfaceMuted },
  section: { gap: theme.spacing[3], marginTop: theme.spacing[3] },
  pricingSectionDivider: { borderTopWidth: 1, borderTopColor: theme.colors.border, marginTop: 0, paddingTop: theme.spacing[3] },
  list: { gap: theme.spacing[3] },
  ratesEmpty: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  emptyWrap: { gap: theme.spacing[3] },
  roomCardShell: { flexDirection: "row", alignItems: "stretch", padding: 0, overflow: "hidden" },
  roomCardCompact: { flexDirection: "column" },
  roomCardMain: { minWidth: 0, flexDirection: "row", alignItems: "center", gap: theme.spacing[3], padding: theme.spacing[4] },
  roomCardMainWide: { flex: 1 },
  roomRatesButton: { width: 88, minHeight: 96, alignItems: "center", justifyContent: "center", gap: theme.spacing[1], borderLeftWidth: 1, borderLeftColor: theme.colors.border, backgroundColor: theme.colors.actionTint },
  roomRatesButtonCompact: {
    width: "100%", minHeight: theme.controls.minTarget, flexDirection: "row",
    borderLeftWidth: 0, borderTopWidth: 1, borderTopColor: theme.colors.border,
  },
  roomRatesButtonText: { ...theme.typography.captionMedium, color: theme.colors.action },
  calendarRoomSummary: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, padding: theme.spacing[3] },
  roomImage: { width: 72, height: 72, borderRadius: theme.radii.md, backgroundColor: theme.colors.actionTint },
  roomHeroImage: { width: "100%", height: 190, borderRadius: theme.radii.lg, backgroundColor: theme.colors.actionTint },
  roomGallery: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  roomGalleryTile: { flexBasis: 0, flexGrow: 1, height: 190 },
  roomGalleryTileCompact: { flexBasis: "45%", height: 120 },
  roomGalleryImage: { width: "100%", height: "100%", borderRadius: theme.radii.md, backgroundColor: theme.colors.actionTint },
  roomPreviewImage: { width: 120, height: 88, borderRadius: theme.radii.md, backgroundColor: theme.colors.actionTint },
  roomImageFallback: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.border },
  roomName: { ...theme.typography.h4, color: theme.colors.text },
  roomDescription: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 2 },
  compactMetaText: { ...theme.typography.captionMedium, color: theme.colors.textSecondary },
  formSection: { gap: theme.spacing[4], marginBottom: theme.spacing[3] },
  textArea: { minHeight: 108, paddingTop: theme.spacing[3], textAlignVertical: "top" },
  servicePhotoHeading: { flexWrap: "wrap" },
  servicePhotoIntro: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0, gap: theme.spacing[1] },
  servicePhotoTitle: { ...theme.typography.button, color: theme.colors.text },
  servicePhotoCaption: { ...theme.typography.bodySmall, color: theme.colors.textMuted },
  sectionHelper: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: -theme.spacing[3] },
  boardPriceNotice: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2], padding: theme.spacing[3], borderRadius: theme.radii.sm, backgroundColor: theme.colors.actionTint },
  boardPriceNoticeText: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flex: 1 },
  photoHeading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  servicePhotoActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[3] },
  photoStrip: { gap: theme.spacing[3], paddingRight: theme.spacing[2] },
  photoEmpty: { minHeight: 156, alignItems: "center", justifyContent: "center", gap: theme.spacing[2], backgroundColor: theme.colors.actionTint, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.action, borderRadius: theme.radii.lg, padding: theme.spacing[4] },
  photoEmptyIcon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.pill, backgroundColor: theme.colors.surface },
  photoEmptyTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  photoEmptyText: { ...theme.typography.caption, color: theme.colors.textMuted },
  photoEditorCard: { width: 120, gap: theme.spacing[2] },
  coverBadge: { position: "absolute", top: theme.spacing[2], left: theme.spacing[2], minHeight: 28, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: theme.radii.pill, backgroundColor: theme.colors.actionFill, paddingHorizontal: theme.spacing[2] },
  coverBadgeText: { ...theme.typography.captionMedium, color: theme.colors.onAction },
  makeCover: { position: "absolute", top: theme.spacing[2], left: theme.spacing[2], minHeight: 28, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: theme.radii.pill, backgroundColor: theme.colors.surface, paddingHorizontal: theme.spacing[2] },
  makeCoverText: { ...theme.typography.captionMedium, color: theme.colors.action },
  removePhoto: { position: "absolute", top: theme.spacing[2], right: theme.spacing[2], width: 30, height: 30, borderRadius: theme.radii.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface },
  photoOrderRow: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  orderButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.md, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  orderButtonDisabled: { opacity: 0.3 },
  photoPosition: { ...theme.typography.captionMedium, color: theme.colors.textSecondary },
  fieldRow: { flexDirection: "row", gap: theme.spacing[3] },
  fieldHalf: { flex: 1 },
  fieldLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  featurePicker: { gap: theme.spacing[3] },
  bedPickerGrid: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[3] },
  bedPickerRow: { width: Platform.OS === "web" ? "48%" : "100%", minWidth: 280, minHeight: 72, flexGrow: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3], borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[2] },
  bedPickerRowSelected: { borderColor: theme.colors.action, backgroundColor: theme.colors.actionTint },
  bedPickerCopy: { flex: 1 },
  bedPickerLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  bedPickerSelectedText: { ...theme.typography.caption, color: theme.colors.action, marginTop: 2 },
  stepper: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  stepperButton: { width: 40, height: 40, borderRadius: theme.radii.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.borderStrong },
  stepperButtonDisabled: { opacity: 0.45 },
  stepperValue: { ...theme.typography.bodySmallMedium, color: theme.colors.text, minWidth: 22, textAlign: "center" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  choice: { minHeight: 40, justifyContent: "center", borderRadius: theme.radii.pill, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, paddingHorizontal: theme.spacing[3] },
  choiceSelected: { backgroundColor: theme.colors.actionFill, borderColor: theme.colors.actionAccent },
  choiceText: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary },
  choiceTextSelected: { color: theme.colors.onAction },
  validationSummary: { ...theme.typography.captionMedium, color: theme.colors.danger },
  mealCard: { gap: theme.spacing[3], borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.background, padding: theme.spacing[4] },
  mealHelper: { ...theme.typography.caption, color: theme.colors.textSecondary },
  detailHero: { borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, padding: theme.spacing[4], gap: theme.spacing[3] },
  detailDescription: { ...theme.typography.body, color: theme.colors.textSecondary },
  detailMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  detailMeta: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2], backgroundColor: theme.colors.actionTint, borderRadius: theme.radii.pill, paddingHorizontal: theme.spacing[3], minHeight: 36 },
  detailMetaText: { ...theme.typography.captionMedium, color: theme.colors.action },
  amenityList: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[1] },
  amenityChip: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1], maxWidth: "100%",
    paddingHorizontal: theme.spacing[2], paddingVertical: theme.spacing[1], borderWidth: 1,
    borderColor: theme.colors.border, borderRadius: theme.radii.pill },
  amenities: { ...theme.typography.caption, color: theme.colors.textMuted, flexShrink: 1 },
  rateGrid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -theme.spacing[1], rowGap: theme.spacing[2] },
  rateListFooter: { alignItems: "center" },
  rateCell: { width: "33.3333%", paddingHorizontal: theme.spacing[1] },
  rateCard: { flexGrow: 1, gap: theme.spacing[2] },
  rateCardCompact: { padding: theme.spacing[2], borderRadius: theme.radii.md },
  rateTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[2] },
  rateSummaryRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: theme.spacing[1] },
  rateSummaryCompact: { gap: theme.spacing[1] },
  rateName: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  supplements: { gap: theme.spacing[2] },
  supplementRow: { flexDirection: "row", alignItems: "flex-end", gap: theme.spacing[2] },
  rateDatesCompact: { ...theme.typography.captionMedium, minHeight: theme.typography.captionMedium.lineHeight * 2, color: theme.colors.text },
  ratePrice: { ...theme.typography.h4, color: theme.colors.text },
  previousRatePrice: { textDecorationLine: "line-through" },
  rateConditions: { ...theme.typography.caption, color: theme.colors.textMuted },
  rateTier: { gap: theme.spacing[1], borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing[2] },
  rateAmounts: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: theme.spacing[3], rowGap: theme.spacing[1] },
  rateRuleCard: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[3], backgroundColor: theme.colors.actionTint, borderRadius: theme.radii.lg, padding: theme.spacing[4] },
  rateRuleIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.md, backgroundColor: theme.colors.surface },
  rateRuleTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  rateRuleText: { ...theme.typography.caption, color: theme.colors.textSecondary, marginTop: 3 },
  rateSummary: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[2], backgroundColor: theme.colors.successTint, borderRadius: theme.radii.md, padding: theme.spacing[3] },
  rateSummaryPeriod: { ...theme.typography.captionMedium, color: theme.colors.success },
  rateSummaryPrice: { ...theme.typography.bodySmallMedium, color: theme.colors.success },
  previewCard: { gap: theme.spacing[4] },
  previewIntro: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  previewBreakdown: { gap: theme.spacing[2], backgroundColor: theme.colors.successTint, borderRadius: theme.radii.md, padding: theme.spacing[3] },
  previewBreakdownHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: theme.spacing[3] },
  previewResultLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.success },
  previewResultHint: { ...theme.typography.caption, color: theme.colors.textMuted },
  previewLine: { flexDirection: "row", justifyContent: "space-between", gap: theme.spacing[3] },
  previewLineLabel: { ...theme.typography.caption, color: theme.colors.textSecondary },
  previewLineValue: { ...theme.typography.captionMedium, color: theme.colors.text },
  previewTotal: { ...theme.typography.h3, color: theme.colors.success },
});
