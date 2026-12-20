import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel, getLanguage } from "../i18n";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { Switch } from "../monitoring/controls";
import { ArrowLeft, Building2, Check, ChevronDown, ChevronLeft, ChevronRight, Globe2, ImageIcon, Languages, MapPin, Trash2, X } from "lucide-react-native";
import { theme } from "@hotel/design";
import { hotelLocationLabels, hotelProposalMapEnabled, type HotelLocationLink } from "@hotel/contracts";
import { ApiError, authErrorMessage } from "@/api/client";
import { getDemoOfferSettings, saveDemoOfferSettings } from "@/api/demo-offers";
import type { HotelProfile, HotelProfileInput } from "@/api/types";
import { Button, Field, InlineState, SectionTitle, uiStyles } from "@/components/ui";
import { GuestTermsField } from "@/components/GuestTermsField";
import { italianMunicipalities } from "@/data/italian-municipalities";
import { pickProfileImages, readProfileImageFiles, type ProfileImage } from "./hotel-profile-images";
import { ProfileImageInput } from "./ProfileImageInput";

const MAX_HOTEL_PHOTOS = 20;
const locationLabelOptions = [
  { value: "", label: "No rating" },
  ...hotelLocationLabels.map((label) => ({ value: label, label })),
];

export function HotelProfileScreen({
  onBack,
  onSaved,
  initialProfile,
  demo,
}: {
  onBack: () => void;
  onSaved: (profile: HotelProfile) => void;
  initialProfile: HotelProfile;
  demo: boolean;
}) {
  const [profile, setProfile] = useState<HotelProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [uploadingImage, setUploadingImage] = useState<string | null>(null);
  const mediaBusy = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [activeSelector, setActiveSelector] = useState<"country" | "city" | "locale" | "location" | null>(null);

  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [locationDescription, setLocationDescription] = useState("");
  const [locationLabel, setLocationLabel] = useState<typeof hotelLocationLabels[number] | "">("");
  const [showProposalMap, setShowProposalMap] = useState(false);
  const [countryCode, setCountryCode] = useState("IT");
  const [locale, setLocale] = useState("en-GB");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [description, setDescription] = useState("");
  const [logo, setLogo] = useState<ProfileImage | null>(null);
  const [photos, setPhotos] = useState<ProfileImage[]>([]);
  const [termsText, setTermsText] = useState("");
  const [bookingMethod, setBookingMethod] = useState("");
  const [cancellationPolicy, setCancellationPolicy] = useState("");

  const applyProfile = (next: HotelProfile) => {
    setProfile(next);
    setName(next.name);
    setCity(next.city);
    setAddress(next.address);
    setLocationDescription(next.locationDescription);
    setLocationLabel(next.locationLink?.label ?? "");
    setShowProposalMap(hotelProposalMapEnabled(next.locationLink) && Boolean(next.address.trim()));
    setCountryCode(next.countryCode || "IT");
    setLocale(next.locale || "it-IT");
    setEmail(next.email);
    setPhone(next.phone);
    setWebsite(next.website);
    setDescription(next.description);
    setLogo(next.logoUrl ? { id: "saved-logo", uri: next.logoUrl } : null);
    setPhotos(next.photoUrls.map((uri, index) => ({ id: `saved-${index}`, uri })));
    setTermsText(next.termsText.replace(/\r\n?/g, "\n"));
    setBookingMethod(next.bookingMethod);
    setCancellationPolicy(next.cancellationPolicy);
  };

  const load = monitoredAction("action.HotelProfileScreen.load", "HotelProfileScreen.load", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    setLoading(true);
    setError(null);
    try { applyProfile(await apiClient.getHotel()); }
    catch (nextError) { signalScope.fail(nextError); setError(authErrorMessage(nextError)); }
    finally { setLoading(false); }
  });

  useEffect(() => {
    if (demo) {
      applyProfile({ ...initialProfile, cancellationPolicy: getDemoOfferSettings().cancellationPolicy });
      setLoading(false);
      return;
    }
    void load();
  }, [demo, initialProfile]);

  const countryOptions = getCountryOptions(countryCode, locale, city);
  const selectedCountry = countryOptions.find((country) => country.code === countryCode.toUpperCase()) ?? countryOptions[0]!;
  const cityOptions = getCityOptions(selectedCountry, city);
  const invalidWebsite = Boolean(website.trim()) && !isHttpUrl(website.trim());
  const savedLocationLink = profile?.locationLink;
  const locationLink: HotelLocationLink | null = locationLabel || showProposalMap ? {
    ...(locationLabel ? { label: locationLabel } : {}),
    showMap: showProposalMap,
  } : null;
  const locationLinkChanged = (locationLabel || undefined) !== savedLocationLink?.label ||
    (showProposalMap !== hotelProposalMapEnabled(savedLocationLink) && Boolean(address.trim() || profile?.address.trim()));
  const mapNeedsAddress = showProposalMap && !address.trim();
  const valid =
    name.trim().length >= 2 && city.trim().length >= 2 && /^[A-Za-z]{2}$/.test(countryCode.trim()) &&
    locale.trim().length >= 2 && (!email.trim() || email.includes("@")) && !invalidWebsite && !mapNeedsAddress &&
    photos.length <= MAX_HOTEL_PHOTOS;
  const mediaDisabled = saving || picking;

  const pickImages = monitoredAction("action.HotelProfileScreen.pickImages", "HotelProfileScreen.pickImages", async (signalScope, target: "logo" | "photos", files?: File[]) => {
    const multiple = target === "photos";
    const limit = multiple ? MAX_HOTEL_PHOTOS - photos.length : 1;
    if (mediaBusy.current || limit <= 0) return;
    mediaBusy.current = true;
    setPicking(true);
    setMediaError(null);
    try {
      const selected = files ? await readProfileImageFiles(files, limit) : await pickProfileImages(multiple, limit);
      if (!selected) return;
      if (multiple) {
        setPhotos((current) => [...current, ...selected.images]);
      } else if (selected.images[0]) {
        setLogo(selected.images[0]);
      }
      const messages = [];
      if (selected.skipped) messages.push(t("Some images could not be added. Choose JPEG, PNG or WebP files up to 5 MB each."));
      if (selected.overLimit) messages.push(t("You can add up to 20 photos"));
      if (messages.length) setMediaError(messages.join(" "));
    } catch (nextError) {
      signalScope.fail(nextError);
      setMediaError(t("Could not choose a photo. Try again."));
    } finally {
      mediaBusy.current = false;
      setPicking(false);
    }
  });

  const movePhoto = (from: number, to: number) => {
    setPhotos((current) => {
      const photo = current[from];
      if (!photo || to < 0 || to >= current.length) return current;
      const next = [...current];
      next.splice(from, 1);
      next.splice(to, 0, photo);
      return next;
    });
  };

  const save = monitoredAction("action.HotelProfileScreen.save", "HotelProfileScreen.save", async (signalScope) => {
    if (mediaBusy.current) return;
    const apiClient = scopedApiClient(signalScope);
    setSubmitted(true);
    setError(null);
    if (!valid) return;
    mediaBusy.current = true;
    setSaving(true);
    setMediaError(null);

    let activeUpload: string | null = null;
    async function upload(image: ProfileImage, label: string) {
      if (demo || !image.readUpload) return image;
      activeUpload = label;
      setUploadingImage(label);
      const uri = await apiClient.uploadImage(await image.readUpload());
      return { id: image.id, uri };
    }

    try {
      const uploadedLogo = logo ? await upload(logo, t("Hotel logo")) : null;
      if (uploadedLogo !== logo) setLogo(uploadedLogo);

      const photoUrls: string[] = [];
      for (const [index, photo] of photos.entries()) {
        const uploadedPhoto = await upload(photo, t("Photo {{v0}} of {{v1}}", { v0: index + 1, v1: photos.length }));
        if (uploadedPhoto !== photo) {
          setPhotos((current) => current.map((item) => item.id === photo.id ? uploadedPhoto : item));
        }
        photoUrls.push(uploadedPhoto.uri);
      }
      activeUpload = null;
      setUploadingImage(null);

      const input: HotelProfileInput = {
        name: name.trim(),
        city: city.trim(),
        address: address.trim(),
        ...(locationDescription.trim() !== profile?.locationDescription ? { locationDescription: locationDescription.trim() } : {}),
        ...(locationLinkChanged ? { locationLink } : {}),
        countryCode: countryCode.trim().toUpperCase(),
        locale: locale.trim(),
        email: email.trim(),
        phone: phone.trim(),
        website: website.trim(),
        description: description.trim(),
        logoUrl: uploadedLogo?.uri ?? "",
        photoUrls,
        termsText: termsText.trim(),
        bookingMethod: bookingMethod.trim(),
        ...(cancellationPolicy.trim() !== profile?.cancellationPolicy ? { cancellationPolicy: cancellationPolicy.trim() } : {}),
      };
      if (demo && input.cancellationPolicy !== undefined) {
        saveDemoOfferSettings({ ...getDemoOfferSettings(), cancellationPolicy: input.cancellationPolicy });
      }
      const next = demo
        ? { ...initialProfile, ...input, cancellationPolicy: getDemoOfferSettings().cancellationPolicy }
        : await apiClient.updateHotel(input);
      applyProfile(next);
      onSaved(next);
    } catch (nextError) {
      signalScope.fail(nextError);
      if (activeUpload) {
        const reason = nextError instanceof ApiError && nextError.code === "INVALID_IMAGE"
          ? t("Choose a valid JPEG, PNG or WebP image up to 5 MB.")
          : authErrorMessage(nextError);
        setError(t("Could not upload {{v0}}. {{v1}}", { v0: activeUpload, v1: reason }));
      } else {
        setError(authErrorMessage(nextError));
      }
    } finally {
      mediaBusy.current = false;
      setUploadingImage(null);
      setSaving(false);
    }
  });

  return (
    <KeyboardAvoidingView style={uiStyles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable signalAction="ui.HotelProfileScreen.onBack.press" signalPlacement="HotelProfileScreen.onBack" accessibilityRole="button" accessibilityLabel={t("Back")} disabled={saving} onPress={onBack} style={({ pressed }) => [styles.back, saving && styles.disabled, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={theme.colors.text} />
          </Pressable>
          <Text style={styles.headerTitle}>{t("Hotel profile")}</Text>
          <View style={{ width: 44 }} />
        </View>

        {error && !profile ? <InlineState tone="danger">{error}</InlineState> : null}
        {demo ? <InlineState tone="warning">{t("Demo mode: changes are kept only until you exit")}</InlineState> : null}
        {loading || !profile ? (
          <View style={styles.loading} accessibilityLabel={t("Loading hotel profile")}>
            <ActivityIndicator size="large" color={theme.colors.action} />
            <Text style={styles.loadingText}>{t("Loading profile…")}</Text>
            {error ? <Button signalAction="ui.HotelProfileScreen.load.press" signalPlacement="HotelProfileScreen.load" variant="secondary" onPress={() => void load()}>{t("Try again")}</Button> : null}
          </View>
        ) : (
          <>
            <View style={styles.identityPreview}>
              <ImagePreview image={logo} demo={demo} variant="logo" fallback={<Building2 size={30} color={theme.colors.action} />} />
              <View style={{ flex: 1 }}>
                <Text style={styles.previewName}>{name || t("Hotel name")}</Text>
                <Text style={styles.previewMeta}>{[city, countryCode.toUpperCase()].filter(Boolean).join(", ")}</Text>
              </View>
            </View>

            <View style={styles.section}>
              <SectionTitle>{t("Basic information")}</SectionTitle>
              <Field label={t("Name")} value={name} onChangeText={setName} editable={!saving} error={submitted && name.trim().length < 2 ? t("Enter a name") : undefined} />
              <View style={styles.fieldRow}>
                <View style={styles.fieldHalf}>
                  <SelectField
                    label={t("Country")}
                    value={`${selectedCountry.name} · ${selectedCountry.code}`}
                    icon={Globe2}
                    disabled={saving}
                    expanded={activeSelector === "country"}
                    error={submitted && !/^[A-Za-z]{2}$/.test(countryCode.trim()) ? t("Select a country") : undefined}
                    onPress={() => setActiveSelector("country")}
                  />
                </View>
                <View style={styles.fieldHalf}>
                  <SelectField
                    label={t("Locale")}
                    value={locale}
                    icon={Languages}
                    disabled={saving}
                    expanded={activeSelector === "locale"}
                    onPress={() => setActiveSelector("locale")}
                  />
                </View>
              </View>
              <SelectField
                label={t("City")}
                value={city || t("Select a city")}
                placeholder={!city}
                icon={MapPin}
                disabled={saving || !selectedCountry}
                expanded={activeSelector === "city"}
                error={submitted && city.trim().length < 2 ? t("Select a city") : undefined}
                onPress={() => setActiveSelector("city")}
              />
              <Field label={t("Description")} value={description} onChangeText={setDescription} multiline numberOfLines={5} editable={!saving} style={styles.textArea} />
            </View>

            <View style={styles.section}>
              <SectionTitle>{t("Contact details")}</SectionTitle>
              <Field label={t("Hotel address")} value={address} onChangeText={setAddress} maxLength={300} editable={!saving}
                error={submitted && mapNeedsAddress ? t("Enter the hotel address to show a map.") : undefined} />
              <SelectField
                label={t("Location rating")}
                value={t(locationLabel || "No rating")}
                icon={MapPin}
                disabled={saving}
                expanded={activeSelector === "location"}
                onPress={() => setActiveSelector("location")}
              />
              <View style={styles.mapSetting}>
                <View style={styles.mapSettingCopy}>
                  <Text style={styles.selectLabel}>{t("Show map on proposals")}</Text>
                  <Text style={styles.mediaHelper}>{t("Uses the hotel address to show a map at the bottom of guest proposals.")}</Text>
                </View>
                <Switch signalPlacement="HotelProfileScreen.showProposalMap" accessibilityLabel={t("Show map on proposals")}
                  value={showProposalMap} onValueChange={setShowProposalMap} disabled={saving} />
              </View>
              <Field label={t("Location description")} value={locationDescription} onChangeText={setLocationDescription} placeholder={t("30 meters from the sea")} maxLength={200} editable={!saving} />
              <Field label={t("Hotel email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" editable={!saving} error={submitted && email.trim() && !email.includes("@") ? t("Check the email address") : undefined} />
              <Field label={t("Phone")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" editable={!saving} placeholder="+39 055 000 0000" />
              <Field label={t("Website")} value={website} onChangeText={setWebsite} keyboardType="url" autoCapitalize="none" editable={!saving} placeholder="https://hotel.example" error={submitted && invalidWebsite ? t("Enter a complete URL starting with http:// or https://") : undefined} />
            </View>

            <View style={styles.section}>
              <SectionTitle>{t("Logo and photos")}</SectionTitle>
              <Text style={styles.mediaHelper}>{t("JPEG, PNG or WebP · up to 5 MB per image")}</Text>
              <View style={styles.mediaGroup}>
                <Text style={styles.selectLabel}>{t("Hotel logo")}</Text>
                <View style={styles.logoEditor}>
                  <ImagePreview image={logo} demo={demo} variant="logo" fallback={<ImageIcon size={23} color={theme.colors.textMuted} />} />
                  <View style={styles.mediaActions}>
                    <ProfileImageInput label={logo ? t("Replace logo") : t("Upload logo")} disabled={mediaDisabled} onSelect={(files) => pickImages("logo", files)} />
                    {logo ? <Button signalAction="ui.HotelProfileScreen.removeLogo.press" signalPlacement="HotelProfileScreen.removeLogo" variant="tertiary" icon={Trash2} disabled={mediaDisabled} onPress={() => setLogo(null)}>{t("Remove logo")}</Button> : null}
                  </View>
                </View>
              </View>
              <View style={styles.mediaGroup}>
                <View style={styles.galleryHeader}>
                  <View>
                    <Text style={styles.selectLabel}>{t("Hotel photos")}</Text>
                    <Text style={styles.mediaHelper}>{t("{{v0}} of {{v1}} photos", { v0: photos.length, v1: MAX_HOTEL_PHOTOS })}</Text>
                  </View>
                  <ProfileImageInput label={t("Upload photos")} multiple disabled={mediaDisabled || photos.length >= MAX_HOTEL_PHOTOS} onSelect={(files) => pickImages("photos", files)} />
                </View>
                {mediaError ? <InlineState tone="danger">{mediaError}</InlineState> : null}
                {photos.length ? (
                  <View style={styles.gallery}>
                    {photos.map((photo, index) => (
                      <View key={photo.id} style={styles.photoCard}>
                        <ImagePreview image={photo} demo={demo} variant="photo" fallback={<ImageIcon size={23} color={theme.colors.textMuted} />} />
                        <View style={styles.photoActions}>
                          <Pressable signalAction="ui.HotelProfileScreen.movePhotoLeft.press" signalPlacement="HotelProfileScreen.movePhotoLeft" accessibilityRole="button" accessibilityLabel={t("Move photo {{v0}} left", { v0: index + 1 })} disabled={mediaDisabled || index === 0} onPress={() => movePhoto(index, index - 1)} style={({ pressed }) => [styles.photoAction, (mediaDisabled || index === 0) && styles.disabled, pressed && styles.pressed]}>
                            <ChevronLeft size={18} color={theme.colors.textSecondary} />
                          </Pressable>
                          <Pressable signalAction="ui.HotelProfileScreen.movePhotoRight.press" signalPlacement="HotelProfileScreen.movePhotoRight" accessibilityRole="button" accessibilityLabel={t("Move photo {{v0}} right", { v0: index + 1 })} disabled={mediaDisabled || index === photos.length - 1} onPress={() => movePhoto(index, index + 1)} style={({ pressed }) => [styles.photoAction, (mediaDisabled || index === photos.length - 1) && styles.disabled, pressed && styles.pressed]}>
                            <ChevronRight size={18} color={theme.colors.textSecondary} />
                          </Pressable>
                          <Pressable signalAction="ui.HotelProfileScreen.removePhoto.press" signalPlacement="HotelProfileScreen.removePhoto" accessibilityRole="button" accessibilityLabel={t("Remove photo {{v0}}", { v0: index + 1 })} disabled={mediaDisabled} onPress={() => setPhotos((current) => current.filter((item) => item.id !== photo.id))} style={({ pressed }) => [styles.photoAction, mediaDisabled && styles.disabled, pressed && styles.pressed]}>
                            <Trash2 size={16} color={theme.colors.danger} />
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <View style={styles.noPhotos}><ImageIcon size={23} color={theme.colors.textMuted} /><Text style={styles.mediaHelper}>{t("No photos added yet")}</Text></View>
                )}
              </View>
            </View>

            <View style={styles.section}>
              <SectionTitle>{t("Offer terms")}</SectionTitle>
              <GuestTermsField value={termsText} onChangeText={setTermsText} disabled={saving} />
              <Field label={t("Booking method")} value={bookingMethod} onChangeText={setBookingMethod} multiline numberOfLines={6} maxLength={5000} editable={!saving} style={styles.textArea} />
              <Field label={t("Cancellation policies")} tooltip={t("New offers show this policy to guests. Sent offers keep their original terms.")} value={cancellationPolicy} onChangeText={setCancellationPolicy} multiline numberOfLines={6} maxLength={4000} editable={!saving} style={styles.textArea} />
            </View>

            {error ? <InlineState tone="danger">{error}</InlineState> : null}
            {uploadingImage ? <Text style={styles.mediaHelper} accessibilityLiveRegion="polite">{t("Uploading {{v0}}…", { v0: uploadingImage })}</Text> : null}
            <Button signalAction="ui.HotelProfileScreen.save.press" signalPlacement="HotelProfileScreen.save" onPress={() => void save()} disabled={picking} loading={saving} icon={Check}>{t("Save profile")}</Button>
          </>
        )}
      </ScrollView>
      <OptionModal
        visible={activeSelector === "country"}
        title={t("Select country")}
        subtitle={t("Italy is prioritised for the initial market.")}
        selected={countryCode.toUpperCase()}
        options={countryOptions.map((country) => ({ value: country.code, label: country.name, meta: country.code }))}
        onClose={() => setActiveSelector(null)}
        onSelect={(code) => {
          const next = countryOptions.find((country) => country.code === code);
          if (!next) return;
          setCountryCode(next.code);
          setLocale(next.locale);
          setCity(next.cities[0] ?? "");
        }}
      />
      <OptionModal
        visible={activeSelector === "city"}
        title={t("Select city")}
        subtitle={t("{{v0}} · offline list", { v0: selectedCountry.name })}
        selected={city}
        options={cityOptions}
        searchable
        onClose={() => setActiveSelector(null)}
        onSelect={setCity}
      />
      <OptionModal
        visible={activeSelector === "location"}
        title={t("Location rating")}
        selected={locationLabel}
        options={locationLabelOptions}
        onClose={() => setActiveSelector(null)}
        onSelect={(value) => setLocationLabel(hotelLocationLabels.find((label) => label === value) ?? "")}
      />
      <OptionModal
        visible={activeSelector === "locale"}
        title={t("Select locale")}
        selected={locale}
        options={getLocaleOptions(locale)}
        onClose={() => setActiveSelector(null)}
        onSelect={setLocale}
      />
    </KeyboardAvoidingView>
  );
}

type SelectOption = { value: string; label: string; meta?: string; searchText?: string };

function SelectField({
  label,
  value,
  placeholder = false,
  icon: Icon,
  disabled,
  expanded,
  error,
  onPress,
}: {
  label: string;
  value: string;
  placeholder?: boolean;
  icon: typeof MapPin;
  disabled: boolean;
  expanded: boolean;
  error?: string | undefined;
  onPress: () => void;
}) {
  return (
    <View style={styles.selectWrap}>
      <Text style={styles.selectLabel}>{translateLabel(label)}</Text>
      <Pressable signalAction="ui.SelectField.onPress.press" signalPlacement="SelectField.onPress"
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        accessibilityState={{ disabled }}
        aria-expanded={expanded}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.select, error && styles.selectError, pressed && styles.pressed, disabled && styles.selectDisabled]}
      >
        <Icon size={18} color={theme.colors.action} />
        <Text numberOfLines={1} style={[styles.selectValue, placeholder && styles.selectPlaceholder]}>{value}</Text>
        <ChevronDown size={18} color={theme.colors.textMuted} />
      </Pressable>
      {error ? <Text style={styles.selectErrorText}>{translateLabel(error)}</Text> : null}
    </View>
  );
}

function OptionModal({
  visible,
  title,
  subtitle,
  selected,
  options,
  searchable = false,
  onClose,
  onSelect,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  selected: string;
  options: readonly SelectOption[];
  searchable?: boolean;
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  const [query, setQuery] = useState("");
  const listRef = useRef<FlatList<SelectOption>>(null);
  const search = citySearchText(query);
  const results = search ? options.filter((option) => (option.searchText ?? citySearchText(option.label)).includes(search)) : options;
  const close = () => {
    setQuery("");
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable signalAction="ui.OptionModal.onClose.press" signalPlacement="OptionModal.onClose" accessibilityRole="button" accessibilityLabel={t("Close selector")} onPress={close} style={StyleSheet.absoluteFill} />
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>{translateLabel(title)}</Text>
              {subtitle ? <Text style={styles.sheetSubtitle}>{translateLabel(subtitle)}</Text> : null}
            </View>
            <Pressable signalAction="ui.OptionModal.onClose.press" signalPlacement="OptionModal.onClose" accessibilityRole="button" accessibilityLabel={t("Close")} onPress={close} style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <X size={22} color={theme.colors.text} />
            </Pressable>
          </View>
          {searchable ? <View style={styles.optionSearch}>
            <Field label={t("Search cities")} value={query} onChangeText={(text) => {
              setQuery(text);
              listRef.current?.scrollToOffset({ offset: 0, animated: false });
            }} autoCorrect={false} autoCapitalize="none" />
          </View> : null}
          <FlatList
            ref={listRef}
            data={results}
            keyExtractor={(option) => option.value}
            accessibilityRole="radiogroup"
            accessibilityLabel={title}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.optionList}
            {...(searchable ? { ListEmptyComponent: <Text style={styles.noCityResults}>{t("No matching cities")}</Text> } : {})}
            renderItem={({ item: option }) => {
              const isSelected = option.value === selected;
              return (
                <Pressable signalAction="ui.OptionModal.onSelect.press" signalPlacement="OptionModal.onSelect"
                  accessibilityRole="radio"
                  aria-checked={isSelected}
                  onPress={() => { onSelect(option.value); close(); }}
                  style={({ pressed }) => [styles.option, isSelected && styles.optionSelected, pressed && styles.optionPressed]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optionLabel, isSelected && styles.optionLabelSelected]}>{translateLabel(option.label)}</Text>
                    {option.meta ? <Text style={styles.optionMeta}>{option.meta}</Text> : null}
                  </View>
                  {isSelected ? <Check size={20} color={theme.colors.action} /> : null}
                </Pressable>
              );
            }}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type CountryOption = {
  code: string;
  name: string;
  locale: string;
  cities: string[];
};

const countries: CountryOption[] = [
  {
    code: "IT",
    name: "Italy",
    locale: "it-IT",
    cities: ["Roma"],
  },
  { code: "FR", name: "France", locale: "fr-FR", cities: ["Paris", "Nice", "Lyon", "Marseille", "Bordeaux", "Toulouse", "Strasbourg", "Cannes"] },
  { code: "ES", name: "Spain", locale: "es-ES", cities: ["Madrid", "Barcelona", "Valencia", "Seville", "Málaga", "Palma", "Bilbao", "Granada"] },
  { code: "DE", name: "Germany", locale: "de-DE", cities: ["Berlin", "Munich", "Hamburg", "Frankfurt", "Cologne", "Düsseldorf", "Stuttgart", "Dresden"] },
  { code: "AT", name: "Austria", locale: "de-AT", cities: ["Vienna", "Salzburg", "Innsbruck", "Graz", "Linz", "Kitzbühel"] },
  { code: "CH", name: "Switzerland", locale: "de-CH", cities: ["Zurich", "Geneva", "Basel", "Bern", "Lausanne", "Lucerne", "Lugano", "Interlaken"] },
  { code: "PT", name: "Portugal", locale: "pt-PT", cities: ["Lisbon", "Porto", "Faro", "Funchal", "Braga", "Coimbra"] },
  { code: "GR", name: "Greece", locale: "el-GR", cities: ["Athens", "Thessaloniki", "Heraklion", "Rhodes", "Chania", "Mykonos", "Santorini"] },
  { code: "HR", name: "Croatia", locale: "hr-HR", cities: ["Zagreb", "Dubrovnik", "Split", "Zadar", "Rovinj", "Pula"] },
  { code: "GB", name: "United Kingdom", locale: "en-GB", cities: ["London", "Edinburgh", "Manchester", "Birmingham", "Liverpool", "Bath", "Oxford"] },
  { code: "IE", name: "Ireland", locale: "en-IE", cities: ["Dublin", "Cork", "Galway", "Killarney", "Limerick"] },
  { code: "NL", name: "Netherlands", locale: "nl-NL", cities: ["Amsterdam", "Rotterdam", "The Hague", "Utrecht", "Maastricht"] },
  { code: "BE", name: "Belgium", locale: "nl-BE", cities: ["Brussels", "Bruges", "Antwerp", "Ghent", "Liège"] },
  { code: "US", name: "United States", locale: "en-US", cities: ["New York", "Los Angeles", "Miami", "San Francisco", "Chicago", "Las Vegas", "Boston"] },
];

function citySearchText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/['’]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
}

const municipalityNameCounts = new Map<string, number>();
for (const [name] of italianMunicipalities) {
  municipalityNameCounts.set(name, (municipalityNameCounts.get(name) ?? 0) + 1);
}
const italianCityOptions = italianMunicipalities.map(([name, province, alternateName]) => ({
  value: municipalityNameCounts.get(name) === 1 ? name : `${name} (${province})`,
  label: name,
  meta: province,
  searchText: citySearchText([name, province, alternateName].filter(Boolean).join(" ")),
}));

function getCityOptions(country: CountryOption, city: string): readonly SelectOption[] {
  const options = country.code === "IT" ? italianCityOptions : country.cities.map((value) => ({ value, label: value }));
  return !city || options.some(({ value }) => value === city) ? options : [{ value: city, label: city }, ...options];
}

const hotelLocales = [
  ...countries.map(({ locale }) => locale),
  "be-BY", "bg-BG", "cs-CZ", "da-DK", "en-AU", "en-CA", "et-EE", "fi-FI", "fr-BE", "fr-CA", "fr-CH",
  "hu-HU", "it-CH", "lt-LT", "lv-LV", "nb-NO", "pl-PL", "pt-BR", "ro-RO", "ru-BY", "ru-RU", "sk-SK",
  "sl-SI", "sr-RS", "sv-SE", "tr-TR", "uk-UA",
];

function getLocaleOptions(currentLocale: string): SelectOption[] {
  const language = getLanguage();
  const names = new Intl.DisplayNames([language], { type: "language", languageDisplay: "standard" });
  return Array.from(new Set([currentLocale, ...hotelLocales]), (value) => {
    let label = value;
    try { label = names.of(value.replaceAll("_", "-")) ?? value; } catch { /* Keep saved locale values selectable. */ }
    return label === value ? { value, label } : { value, label, meta: value };
  }).sort((left, right) => left.label.localeCompare(right.label, language));
}

function getCountryOptions(currentCode: string, currentLocale: string, currentCity: string): CountryOption[] {
  const normalized = currentCode.trim().toUpperCase();
  const displayNames = new Intl.DisplayNames([getLanguage()], { type: "region" });
  const translatedCountries = countries.map((country) => ({ ...country, name: displayNames.of(country.code) ?? country.name }));
  if (!normalized || countries.some((country) => country.code === normalized)) return translatedCountries;
  return [
    ...translatedCountries,
    {
      code: normalized,
      name: t("Current country ({{v0}})", { v0: normalized }),
      locale: currentLocale || "en-GB",
      cities: currentCity ? [currentCity] : [],
    },
  ];
}

function ImagePreview({ image, demo, variant, fallback }: { image: ProfileImage | null; demo: boolean; variant: "logo" | "photo"; fallback: ReactNode }) {
  const [failedUri, setFailedUri] = useState<string>();
  const frameStyle = variant === "logo" ? styles.logoFrame : styles.photoFrame;
  const uri = image && (image.readUpload || demo || isHttpUrl(image.uri)) ? image.uri : undefined;
  if (!uri || uri === failedUri) return <View style={[frameStyle, styles.imageFallback]}>{fallback}</View>;
  return <Image source={{ uri }} accessibilityLabel={variant === "logo" ? t("Hotel logo") : t("Hotel photo")} resizeMode={variant === "logo" ? "contain" : "cover"} onError={() => setFailedUri(uri)} style={frameStyle} />;
}

function isHttpUrl(value: string): boolean {
  try { const url = new URL(value); return url.protocol === "http:" || url.protocol === "https:"; }
  catch { return false; }
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[10], gap: theme.spacing[4] },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  back: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.45 },
  headerTitle: { ...theme.typography.h3, color: theme.colors.text },
  loading: { minHeight: 420, alignItems: "center", justifyContent: "center", gap: theme.spacing[4] },
  loadingText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  identityPreview: { flexDirection: "row", alignItems: "center", gap: theme.spacing[4], backgroundColor: theme.colors.actionTint, borderRadius: theme.radii.lg, padding: theme.spacing[4] },
  logoFrame: { width: 70, height: 70, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  photoFrame: { width: 132, height: 96, borderRadius: theme.radii.md, backgroundColor: theme.colors.surfaceMuted },
  imageFallback: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.border },
  previewName: { ...theme.typography.h3, color: theme.colors.text },
  previewMeta: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, marginTop: theme.spacing[1] },
  section: { gap: theme.spacing[4], marginTop: theme.spacing[3] },
  fieldRow: { flexDirection: "row", gap: theme.spacing[3] },
  fieldHalf: { flex: 1 },
  selectWrap: { gap: theme.spacing[2] },
  selectLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  mapSetting: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], minHeight: 44 },
  mapSettingCopy: { flex: 1, gap: theme.spacing[1] },
  select: { minHeight: theme.controls.inputHeight, flexDirection: "row", alignItems: "center", gap: theme.spacing[2], borderRadius: theme.radii.md, borderWidth: 1, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surface, paddingHorizontal: theme.spacing[4] },
  selectError: { borderWidth: 2, borderColor: theme.colors.danger },
  selectDisabled: { opacity: 0.5 },
  selectValue: { flex: 1, ...theme.typography.body, color: theme.colors.text },
  selectPlaceholder: { color: theme.colors.textMuted },
  selectErrorText: { ...theme.typography.captionMedium, color: theme.colors.danger },
  textArea: { minHeight: 116, paddingTop: theme.spacing[3], textAlignVertical: "top" },
  mediaGroup: { gap: theme.spacing[2] },
  mediaHelper: { ...theme.typography.bodySmall, color: theme.colors.textMuted },
  logoEditor: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3] },
  mediaActions: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  galleryHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[2] },
  gallery: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[3] },
  photoCard: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, backgroundColor: theme.colors.surface },
  photoActions: { flexDirection: "row", justifyContent: "space-between" },
  photoAction: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  noPhotos: { minHeight: 74, borderRadius: theme.radii.md, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.borderStrong, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing[2] },
  modalRoot: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(32,32,32,0.45)" },
  sheet: { maxHeight: "78%", backgroundColor: theme.colors.background, borderTopLeftRadius: theme.radii.xl, borderTopRightRadius: theme.radii.xl, paddingTop: theme.spacing[4], paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[8] },
  sheetHeader: { minHeight: 64, flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[3], paddingBottom: theme.spacing[3], borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  sheetTitle: { ...theme.typography.h3, color: theme.colors.text },
  sheetSubtitle: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: theme.spacing[1] },
  closeButton: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  optionList: { gap: theme.spacing[2], paddingTop: theme.spacing[3] },
  optionSearch: { paddingTop: theme.spacing[3] },
  noCityResults: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, paddingVertical: theme.spacing[3] },
  option: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: theme.spacing[3], paddingHorizontal: theme.spacing[4], paddingVertical: theme.spacing[2], borderRadius: theme.radii.md, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  optionSelected: { backgroundColor: theme.colors.actionTint, borderColor: theme.colors.action },
  optionPressed: { opacity: 0.7 },
  optionLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  optionLabelSelected: { color: theme.colors.action },
  optionMeta: { ...theme.typography.caption, color: theme.colors.textMuted, marginTop: 2 },
});
