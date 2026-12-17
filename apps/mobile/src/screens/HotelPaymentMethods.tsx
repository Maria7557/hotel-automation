import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import { bankTransferSettingsSchema, paypalConnectionInputSchema, paypalEmailInputSchema, type BankTransferSettings, type PayPalConnectionInput, type PaymentMethodsSettings } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { monitoredAction } from "../monitoring/actions";
import { Button, Field, InlineState, uiStyles } from "../components/ui";
import { t, translateLabel } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { Switch } from "../monitoring/controls";

const emptyBankDraft = { beneficiary: "", iban: "", bic: "", bank: "", businessDays: "3", referencePrefix: "" };
const bankFields = [
  ["beneficiary", "Account holder", 160],
  ["iban", "IBAN", 42],
  ["bic", "BIC / SWIFT", 11],
  ["bank", "Bank and branch", 200],
  ["referencePrefix", "Transfer reference prefix", 100],
] as const;
const emptyPayPalDraft: PayPalConnectionInput = { environment: "live", clientId: "", clientSecret: "", merchantId: "", webhookId: "" };
const paypalFields = [
  ["clientId", "Client ID", 256],
  ["clientSecret", "Client secret", 256],
  ["merchantId", "Merchant ID", 32],
  ["webhookId", "Webhook ID", 64],
] as const;

let demoBankTransfer: BankTransferSettings | null = null;

function bankDraft(settings: BankTransferSettings | null) {
  return settings ? { ...settings, businessDays: String(settings.businessDays) } : emptyBankDraft;
}

function BankTransferCard({ initial, demo }: { initial: BankTransferSettings | null; demo: boolean }) {
  const [settings, setSettings] = useState(initial);
  const [enabled, setEnabled] = useState(Boolean(initial));
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [draft, setDraft] = useState(() => bankDraft(initial));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; message: string } | null>(null);

  const save = monitoredAction("action.HotelPaymentMethods.bank.save", "HotelPaymentMethods.bankTransfer", async (scope) => {
    const parsed = bankTransferSettingsSchema.safeParse({ ...draft, businessDays: Number(draft.businessDays) });
    if (enabled && !parsed.success) {
      setDetailsExpanded(true);
      setStatus({ error: true, message: t("Enter a valid account holder, IBAN, optional BIC and a deadline of 1–30 business days.") });
      return;
    }
    const value = enabled && parsed.success ? parsed.data : null;
    setSaving(true);
    setStatus(null);
    try {
      const result = demo ? (demoBankTransfer = value) : await scopedApiClient(scope).saveBankTransfer(value);
      setSettings(result);
      setDraft(bankDraft(result));
      setStatus({ error: false, message: t("Bank transfer settings saved.") });
    } catch (error) {
      scope.fail(error);
      setStatus({ error: true, message: error instanceof Error ? translateLabel(error.message) : t("Could not save payment settings.") });
    } finally { setSaving(false); }
  });

  return <View style={styles.card}>
    <Text accessibilityRole="header" style={uiStyles.h2}>{t("Bank transfer")}</Text>
    <View style={styles.row}>
      <Text style={styles.label}>{t("Show bank transfer instructions")}</Text>
      <Switch signalPlacement="HotelPaymentMethods.bankTransfer" accessibilityLabel={t("Show bank transfer instructions")}
        value={enabled} disabled={saving} onValueChange={(value) => {
          setEnabled(value);
          setDetailsExpanded(value && !settings);
          setStatus(null);
        }} />
    </View>
    <Text style={styles.hint}>{t("Guests see these instructions after choosing bank transfer. The app adds their reservation number to the transfer reference.")}</Text>
    {enabled ? <Pressable signalAction="ui.HotelPaymentMethods.bank.details.press" signalPlacement="HotelPaymentMethods.bankTransfer"
      accessibilityRole="button" accessibilityState={{ expanded: detailsExpanded }} aria-expanded={detailsExpanded}
      style={styles.detailsToggle} onPress={() => setDetailsExpanded((expanded) => !expanded)}>
      <Text style={styles.label}>{t("Bank transfer details")}</Text>
      {detailsExpanded ? <ChevronUp size={20} color={theme.colors.action} /> : <ChevronDown size={20} color={theme.colors.action} />}
    </Pressable> : null}
    {enabled && detailsExpanded ? <>
      {bankFields.map(([key, label, maxLength]) => <Field key={key} label={label} value={draft[key]} maxLength={maxLength}
        autoCapitalize={key === "iban" || key === "bic" ? "characters" : "sentences"} autoCorrect={false} editable={!saving}
        onChangeText={(value) => { setDraft((current) => ({ ...current, [key]: value })); setStatus(null); }} />)}
      <Field label="Payment deadline in business days" value={draft.businessDays} keyboardType="number-pad" maxLength={2}
        editable={!saving} onChangeText={(value) => { setDraft((current) => ({ ...current, businessDays: value })); setStatus(null); }} />
    </> : null}
    {status ? <InlineState tone={status.error ? "danger" : "success"}>{status.message}</InlineState> : null}
    {enabled || settings ? <Button signalAction="ui.HotelPaymentMethods.bank.save" signalPlacement="HotelPaymentMethods.bankTransfer"
      loading={saving} onPress={() => void save()}>{t("Save bank transfer")}</Button> : null}
  </View>;
}

function PayPalCard({ initial, demo }: { initial: PaymentMethodsSettings; demo: boolean }) {
  const [settings, setSettings] = useState(initial);
  const [draft, setDraft] = useState<PayPalConnectionInput>({ ...emptyPayPalDraft, ...initial.paypal });
  const [paymentEmail, setPaymentEmail] = useState(initial.paypalPaymentEmail ?? "");
  const [advanced, setAdvanced] = useState(Boolean(initial.paypal));
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; message: string } | null>(null);

  const save = monitoredAction("action.HotelPaymentMethods.paypal.save", "HotelPaymentMethods.paypal", async (scope) => {
    const parsed = advanced ? paypalConnectionInputSchema.safeParse(draft) : paypalEmailInputSchema.safeParse({ paymentEmail });
    if (!parsed.success) {
      setStatus({ error: true, message: t(advanced ? "Enter valid PayPal credentials and webhook details." : "Enter a valid PayPal business email.") });
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const result = await scopedApiClient(scope).connectPayPal(parsed.data);
      setSettings(result);
      setDraft({ ...emptyPayPalDraft, ...result.paypal });
      setPaymentEmail(result.paypalPaymentEmail ?? "");
      setEditing(false);
      setStatus({ error: false, message: t(advanced ? "PayPal connection saved." : "PayPal email saved.") });
    } catch (error) {
      scope.fail(error);
      setStatus({ error: true, message: error instanceof Error ? translateLabel(error.message) : t("Could not save payment settings.") });
    } finally { setSaving(false); }
  });

  return <View style={styles.card}>
    <Text accessibilityRole="header" style={uiStyles.h2}>PayPal</Text>
    <Text style={styles.hint}>{demo ? t("Connect PayPal from a hotel account.") : settings.paypal
      ? t(settings.paypal.environment === "live" ? "Live PayPal account connected" : "PayPal sandbox connected")
      : settings.paypalPaymentEmail || t("Use the hotel’s PayPal business email to accept deposits.")}</Text>
    {!demo && !editing ? <Button signalAction="ui.HotelPaymentMethods.paypal.edit" signalPlacement="HotelPaymentMethods.paypal"
      variant="secondary" onPress={() => { setEditing(true); setStatus(null); }}>{t(settings.paypal || settings.paypalPaymentEmail ? "Update PayPal connection" : "Set up PayPal")}</Button> : null}
    {editing ? <>
      {!settings.paypal && !settings.paypalPaymentEmail ? <View style={styles.row}>
        <Text style={styles.label}>{t("Connect a PayPal REST app")}</Text>
        <Switch signalPlacement="HotelPaymentMethods.paypalSetupType" accessibilityLabel={t("Connect a PayPal REST app")}
          value={advanced} disabled={saving} onValueChange={(value) => { setAdvanced(value); setStatus(null); }} />
      </View> : null}
      {advanced ? <>
        {!settings.paypal ? <View style={styles.row}>
          <Text style={styles.label}>{t("Use PayPal sandbox")}</Text>
          <Switch signalPlacement="HotelPaymentMethods.paypalSandbox" accessibilityLabel={t("Use PayPal sandbox")}
            value={draft.environment === "sandbox"} disabled={saving}
            onValueChange={(sandbox) => setDraft((current) => ({ ...current, environment: sandbox ? "sandbox" : "live" }))} />
        </View> : null}
        <Text style={styles.label}>{t("PayPal webhook URL")}</Text>
        <Text selectable style={styles.hint}>{settings.paypalWebhookUrl}</Text>
        <Text style={styles.hint}>{t("In the PayPal REST app, register this URL for CHECKOUT.ORDER.APPROVED and PAYMENT.CAPTURE.COMPLETED.")}</Text>
        {paypalFields.map(([key, label, maxLength]) => <Field key={key} label={label} value={draft[key]} maxLength={maxLength}
          autoCapitalize="none" autoCorrect={false} editable={!saving && (!settings.paypal || key === "clientSecret" || key === "webhookId")}
          secureTextEntry={key === "clientSecret"} autoComplete="off"
          onChangeText={(value) => { setDraft((current) => ({ ...current, [key]: value })); setStatus(null); }} />)}
      </> : <>
        <Field label="PayPal business email" value={paymentEmail} maxLength={254} keyboardType="email-address"
          autoCapitalize="none" autoCorrect={false} autoComplete="off" editable={!saving}
          onChangeText={(value) => { setPaymentEmail(value); setStatus(null); }} />
        <Text style={styles.hint}>{t("Use the primary email of the PayPal account that receives the hotel’s payments.")}</Text>
      </>}
      <Button signalAction="ui.HotelPaymentMethods.paypal.save" signalPlacement="HotelPaymentMethods.paypal"
        loading={saving} onPress={() => void save()}>{t(advanced ? "Verify and save PayPal" : "Save PayPal email")}</Button>
      <Button signalAction="ui.HotelPaymentMethods.paypal.cancel" signalPlacement="HotelPaymentMethods.paypal" variant="secondary"
        disabled={saving} onPress={() => {
          setDraft({ ...emptyPayPalDraft, ...settings.paypal });
          setPaymentEmail(settings.paypalPaymentEmail ?? "");
          setAdvanced(Boolean(settings.paypal));
          setEditing(false);
          setStatus(null);
        }}>{t("Cancel")}</Button>
    </> : null}
    {status ? <InlineState tone={status.error ? "danger" : "success"}>{status.message}</InlineState> : null}
  </View>;
}

export function HotelPaymentMethods({ demo }: { demo: boolean }) {
  const [settings, setSettings] = useState<PaymentMethodsSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (demo) {
      setSettings({ bankTransfer: demoBankTransfer, paypal: null, paypalWebhookUrl: "" });
      return;
    }
    let active = true;
    setFailed(false);
    void apiClient.getPaymentMethods().then((result) => {
      if (active) setSettings(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [demo, attempt]);

  if (failed) return <>
    <InlineState tone="danger">{t("Could not load payment methods.")}</InlineState>
    <Button signalAction="ui.HotelPaymentMethods.retry" signalPlacement="HotelPaymentMethods"
      onPress={() => setAttempt((value) => value + 1)}>{t("Try again")}</Button>
  </>;
  if (!settings) return <ActivityIndicator color={theme.colors.action} />;
  return <>
    <BankTransferCard initial={settings.bankTransfer} demo={demo} />
    <PayPalCard initial={settings} demo={demo} />
  </>;
}

const styles = StyleSheet.create({
  card: { padding: theme.spacing[4], gap: theme.spacing[3], borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3] },
  detailsToggle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3], minHeight: 44 },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text, flexShrink: 1 },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
});
