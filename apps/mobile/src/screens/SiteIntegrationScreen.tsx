import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel } from "../i18n";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import * as Clipboard from "expo-clipboard";
import { ArrowLeft, Check, ClipboardCheck, Copy, Globe2 } from "lucide-react-native";
import { theme } from "@hotel/design";
import { authErrorMessage } from "@/api/client";
import type { HotelIntakeSettings, HotelProfile } from "@/api/types";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";

type WebsiteFormSettings = Pick<HotelIntakeSettings, "publicKey" | "allowedOrigins">;

const apiUsageRules = [
  {
    title: "Request format",
    detail: "Send a POST with multipart/form-data and text fields only, up to 32 KiB. With fetch, pass FormData as the body so the browser sets the multipart boundary.",
  },
  {
    title: "Guest and stay fields",
    detail: "Send nome, cognome, email, telefono, data_arrivo, data_partenza and consenso=on for data-processing consent. Use YYYY-MM-DD for both dates, with check-out after check-in. language and messaggio are optional. The default language is Italian.",
  },
  {
    title: "Room fields",
    detail: "Send one room, plus up to five additional rooms if requested. For each room N, send TipoSoggiorno_N and NumAdulti_N (1–50). NumBambini_N can be blank for no children or 0–20. Send one age from 0 to 17 per child in EtaB1_N, EtaB2_N and so on. Room indices can skip numbers.",
  },
  {
    title: "Staff review",
    detail: "Use BB, HB or FB for pricing and an international phone number for WhatsApp. Requests with multiple rooms, a guest note, a local phone number or an unsupported meal plan such as All Inclusive go to staff review.",
  },
  {
    title: "Responses and retries",
    detail: "When requesting JSON, a new enquiry returns 202 with data.inquiryId and data.reservationNumber. A retry returns 200 with the same IDs and data.replayed set to true. Use the same Idempotency-Key (up to 154 characters) for retries of a submission. Without a key, identical normalized requests are deduplicated within the company. A 400 indicates invalid input, 403 a disallowed origin, 404 an unknown company URL, and 413 a request above the size limit.",
  },
  {
    title: "Website confirmation",
    detail: "For a native form submission, send urlback as a full URL on the form’s origin. The connection script fills in the current page if this field is empty. After saving, the browser posts NumeroPrenotazione and idsito to that page. The query contains res=sent and the Base64 reservation number under TnVtZXJvUHJlbm90YXppb25l.",
  },
] as const;

const originHelp = "Save the form page’s exact origin, including its scheme, host and any port. For https://www.hotel.it/booking, enter https://www.hotel.it. Enter one origin per line, up to 20.";
const connectionHelp = "Set your existing form’s action to the company URL, its method to POST, and its enctype to multipart/form-data. The connection script sets those attributes for #form_quoto. Change data-form if your form uses a different selector.";
const apiExampleTitle = "Website form submit example";
const apiExampleHelp = "Use a saved website as Origin and set urlback to its confirmation page. For one room, omit the fields ending in _3 and set adulti to 2. Use Accept: application/json for a JSON response.";

export function SiteIntegrationScreen({
  initialProfile,
  demo,
  onBack,
  onSaved,
}: {
  initialProfile: HotelProfile;
  demo: boolean;
  onBack: () => void;
  onSaved: (settings: WebsiteFormSettings) => void;
}) {
  const [settings, setSettings] = useState<WebsiteFormSettings | null>(null);
  const [originsText, setOriginsText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "url" | "guide" | null>(null);

  const applySettings = ({ publicKey, allowedOrigins }: WebsiteFormSettings) => {
    setSettings({ publicKey, allowedOrigins });
    setOriginsText(allowedOrigins.join("\n"));
  };

  const load = monitoredAction("action.SiteIntegrationScreen.load", "SiteIntegrationScreen.load", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    setLoading(true);
    setError(null);
    try {
      const profile = demo ? initialProfile : await apiClient.getHotel();
      applySettings(profile);
    } catch (nextError) { signalScope.fail(nextError);
      setError(authErrorMessage(nextError));
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => { void load(); }, [demo, initialProfile.id, initialProfile.publicKey]);
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(null), 2200);
    return () => clearTimeout(timeout);
  }, [copied]);

  const origins = parseOrigins(originsText);
  const validationError = validateOrigins(origins);
  const dirty = originsText !== (settings?.allowedOrigins.join("\n") ?? "");
  const apiOrigin = demo ? "https://api.example.com" : getApiOrigin();
  const publicKey = settings?.publicKey;
  const companyApiUrl = publicKey && apiOrigin
    ? `${apiOrigin}/v1/public/hotels/${encodeURIComponent(publicKey)}/inquiries`
    : "";
  const exampleEndpoint = companyApiUrl || "https://api.example.com/v1/public/hotels/YOUR_PUBLIC_KEY/inquiries";
  const exampleOrigin = settings?.allowedOrigins[0] ?? "https://www.hotel.it";
  const apiRequestExample = [
    "curl --request POST " + quoteShellArgument(exampleEndpoint),
    "  --header " + quoteShellArgument("Origin: " + exampleOrigin),
    "  --header 'Accept: text/html'",
    "  --form-string 'oggetto_email=Enquiry for OrganisationName'",
    "  --form-string 'id_sito=1000'",
    "  --form-string 'idsito=1000'",
    "  --form-string 'id_lingua=2'",
    "  --form-string 'language=en'",
    "  --form-string 'lang_dizionario=en'",
    "  --form-string 'id_lang=2'",
    "  --form-string 'captcha='",
    "  --form-string 'REMOTE_ADDR='",
    "  --form-string 'HTTP_USER_AGENT='",
    "  --form-string " + quoteShellArgument("urlback=" + exampleOrigin + "/en/rooms/"),
    "  --form-string 'adulti=5'",
    "  --form-string 'bambini=1'",
    "  --form-string 'utm_source='",
    "  --form-string 'utm_medium='",
    "  --form-string 'utm_campaign='",
    "  --form-string 'HTTP_REFERRER='",
    "  --form-string '_ga='",
    "  --form-string 'CLIENT_ID='",
    "  --form-string 'action=send'",
    "  --form-string 'hotel=OrganisationName'",
    "  --form-string 'nome=ClientFirstName'",
    "  --form-string 'cognome=ClientLastName'",
    "  --form-string 'email=client@example.test'",
    "  --form-string 'telefono=02079460958'",
    "  --form-string 'data_arrivo=2030-07-14'",
    "  --form-string 'data_partenza=2030-07-19'",
    "  --form-string 'DataArrivo='",
    "  --form-string 'DataPartenza='",
    "  --form-string 'TipoSoggiorno_1=All Inclusive'",
    "  --form-string 'NumAdulti_1=2'",
    "  --form-string 'NumBambini_1=1'",
    "  --form-string 'EtaB1_1=4'",
    "  --form-string 'EtaB2_1='",
    "  --form-string 'EtaB3_1='",
    "  --form-string 'EtaB4_1='",
    "  --form-string 'EtaB5_1='",
    "  --form-string 'EtaB6_1='",
    "  --form-string 'TipoSoggiorno_3=Half Board'",
    "  --form-string 'NumAdulti_3=3'",
    "  --form-string 'NumBambini_3='",
    "  --form-string 'EtaB1_3='",
    "  --form-string 'EtaB2_3='",
    "  --form-string 'EtaB3_3='",
    "  --form-string 'EtaB4_3='",
    "  --form-string 'EtaB5_3='",
    "  --form-string 'EtaB6_3='",
    "  --form-string 'messaggio=Please include availability for both rooms.'",
    "  --form-string 'consenso=on'",
    "  --form-string 'apbct_visible_fields='",
  ].join(" \\\n");
  const apiSnippet = companyApiUrl
    ? `<script defer src="${apiOrigin}/embed.js"
  data-public-key="${publicKey}"
  data-mode="multipart"
  data-form="#form_quoto"></script>`
    : "";
  const save = monitoredAction("action.SiteIntegrationScreen.save", "SiteIntegrationScreen.save", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    setError(null);
    setNotice(null);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!settings) return;
    setSaving(true);
    try {
      const updated = demo ? { ...settings, allowedOrigins: origins } : await apiClient.updateIntakeSettings({ allowedOrigins: origins });
      const next = { publicKey: updated.publicKey, allowedOrigins: updated.allowedOrigins };
      applySettings(next);
      onSaved(next);
      setNotice(demo ? t("Demo settings were updated locally. Nothing was sent to the server.") : t("Allowed websites saved."));
    } catch (nextError) { signalScope.fail(nextError);
      setError(authErrorMessage(nextError));
    } finally {
      setSaving(false);
    }
  });

  const copyIntegration = monitoredAction("action.SiteIntegrationScreen.copyIntegration", "SiteIntegrationScreen.copyIntegration", async (signalScope, kind: "code" | "url" | "guide") => {
    setError(null);
    const guide = () => [
      t("Website form API"),
      "POST " + exampleEndpoint,
      t("Allowed websites") + "\n" + t(originHelp),
      t("Website connection script") + "\n" + t(connectionHelp) + (apiSnippet ? "\n" + apiSnippet : ""),
      ...apiUsageRules.map(({ title, detail }) => t(title) + "\n" + t(detail)),
      t(apiExampleTitle) + "\n" + t(apiExampleHelp) + "\n" + apiRequestExample,
    ].join("\n\n");
    const value = kind === "guide" ? guide() : kind === "url" ? companyApiUrl : apiSnippet;
    if (!value) return;
    try {
      await Clipboard.setStringAsync(value);
      setCopied(kind);
    } catch { signalScope.fail(undefined);
      setError(t("Could not copy. Select the text manually."));
    }
  });

  return (
    <KeyboardAvoidingView style={uiStyles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenHeader title={t("Website form")} onBack={onBack} />
        {demo ? <InlineState tone="warning">{t("Demo mode. Website settings are saved for this session.")}</InlineState> : null}
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}

        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color={theme.colors.action} />
            <Text style={styles.loadingText}>{t("Loading website settings…")}</Text>
          </View>
        ) : !settings ? (
          <View style={styles.loadFailure}>
            <Globe2 size={28} color={theme.colors.textMuted} />
            <Text style={styles.loadFailureTitle}>{t("Settings were not loaded")}</Text>
            <Button signalAction="ui.SiteIntegrationScreen.load.press" signalPlacement="SiteIntegrationScreen.load" variant="secondary" onPress={() => void load()}>{t("Try again")}</Button>
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t("Website form API")}</Text>
              <Text style={styles.bodyText}>{t("POST the existing form as multipart/form-data. This URL routes requests to your company.")}</Text>
              {companyApiUrl ? (
                <Text selectable accessibilityLabel={t("Company API endpoint")} style={styles.codeText}>{companyApiUrl}</Text>
              ) : (
                <InlineState tone="danger">{t("The company API URL is unavailable. Check the API configuration and the hotel’s public key.")}</InlineState>
              )}
              <View style={styles.copyActions}>
                <Button signalAction="ui.SiteIntegrationScreen.copyApiUrl.press" signalPlacement="SiteIntegrationScreen.copyApiUrl"
                  variant="secondary" icon={copied === "url" ? ClipboardCheck : Copy} disabled={!companyApiUrl} onPress={() => void copyIntegration("url")}>
                  {copied === "url" ? t("Copied") : t("Copy API URL")}
                </Button>
                <Button signalAction="ui.SiteIntegrationScreen.copyApiGuide.press" signalPlacement="SiteIntegrationScreen.copyApiGuide"
                  variant="secondary" icon={copied === "guide" ? ClipboardCheck : Copy} onPress={() => void copyIntegration("guide")}>
                  {copied === "guide" ? t("Copied") : t("Copy API guide")}
                </Button>
              </View>
            </View>

            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t("Allowed websites")}</Text>
              <Text style={styles.bodyText}>{t(originHelp)}</Text>
              <Field
                label={t("Website addresses")}
                placeholder="https://www.hotel.it"
                value={originsText}
                onChangeText={(value) => { setOriginsText(value); setError(null); setNotice(null); }}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                numberOfLines={4}
                editable={!saving}
                error={validationError ?? undefined}
                style={styles.originsField}
              />
              <Button signalAction="ui.SiteIntegrationScreen.save.press" signalPlacement="SiteIntegrationScreen.save"
                icon={Check} loading={saving} disabled={!dirty || saving || !!validationError} onPress={() => void save()}>
                {dirty || !settings.allowedOrigins.length ? t("Save websites") : t("Websites saved")}
              </Button>
              {notice ? <InlineState tone="success">{translateLabel(notice)}</InlineState> : null}
            </View>

            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t("Website connection script")}</Text>
              <Text style={styles.bodyText}>{t(connectionHelp)}</Text>
              <Text selectable accessibilityLabel={t("Website integration code")} style={styles.codeText}>{apiSnippet || t("Code is not available yet")}</Text>
              <Button signalAction="ui.SiteIntegrationScreen.copySnippet.press" signalPlacement="SiteIntegrationScreen.copySnippet"
                variant="secondary" icon={copied === "code" ? ClipboardCheck : Copy} disabled={!apiSnippet} onPress={() => void copyIntegration("code")}>
                {copied === "code" ? t("Copied") : t("Copy connection script")}
              </Button>
            </View>

            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t("API usage")}</Text>
              {apiUsageRules.map(({ title, detail }) => (
                <View key={title} style={styles.apiRule}>
                  <Text accessibilityRole="header" style={styles.ruleTitle}>{t(title)}</Text>
                  <Text selectable style={styles.bodyText}>{t(detail)}</Text>
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t(apiExampleTitle)}</Text>
              <Text style={styles.bodyText}>{t(apiExampleHelp)}</Text>
              <Text selectable style={[styles.codeText, styles.apiExample]}>{apiRequestExample}</Text>
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ScreenHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.header}>
      <Pressable signalAction="ui.ScreenHeader.onBack.press" signalPlacement="ScreenHeader.onBack" accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
        <ArrowLeft size={22} color={theme.colors.text} />
      </Pressable>
      <Text style={styles.headerTitle}>{translateLabel(title)}</Text>
      <View style={{ width: 44 }} />
    </View>
  );
}

function parseOrigins(value: string): string[] {
  return value.split(/\r?\n/).map((origin) => origin.trim()).filter(Boolean);
}

function quoteShellArgument(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

function validateOrigins(origins: string[]): string | null {
  if (origins.length > 20) return t("You can add up to 20 websites.");
  if (new Set(origins).size !== origins.length) return t("Remove duplicate origins.");
  for (let index = 0; index < origins.length; index += 1) {
    const origin = origins[index]!;
    try {
      const url = new URL(origin);
      if (!["http:", "https:"].includes(url.protocol) || origin !== url.origin) {
        return t("Line {{v0}}: keep only the scheme, domain and optional port.", { v0: index + 1 });
      }
    } catch {
      return t("Line {{v0}}: enter a complete origin, for example https://hotel.it.", { v0: index + 1 });
    }
  }
  return null;
}

function getApiOrigin(): string | null {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[10], gap: theme.spacing[4] },
  header: { minHeight: 60, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  back: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  pressed: { opacity: 0.65 },
  headerTitle: { ...theme.typography.h3, color: theme.colors.text },
  loading: { minHeight: 420, alignItems: "center", justifyContent: "center", gap: theme.spacing[4] },
  loadingText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  loadFailure: { minHeight: 300, alignItems: "center", justifyContent: "center", gap: theme.spacing[3], padding: theme.spacing[5], borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  loadFailureTitle: { ...theme.typography.h4, color: theme.colors.text, textAlign: "center" },
  card: { gap: theme.spacing[3], padding: theme.spacing[4], borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  sectionTitle: { ...theme.typography.h4, color: theme.colors.text },
  bodyText: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  originsField: { minHeight: 100, paddingTop: theme.spacing[3], textAlignVertical: "top" },
  codeText: { ...theme.typography.bodySmall, color: theme.colors.text, backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.md, padding: theme.spacing[3] },
  copyActions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  apiRule: { gap: theme.spacing[1] },
  ruleTitle: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  apiExample: { fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" },
});
