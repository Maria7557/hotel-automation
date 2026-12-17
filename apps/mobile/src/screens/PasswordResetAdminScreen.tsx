import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { loginInputSchema, resetPasswordAsAdminInputSchema } from "@hotel/contracts";
import { theme } from "@hotel/design";

import { ApiError, apiClient, authErrorMessage, scopedApiClient } from "@/api/client";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";
import { t } from "@/i18n";
import { LanguageSelector } from "@/i18n/LanguageSelector";
import { monitoredAction } from "@/monitoring/actions";

export function PasswordResetAdminScreen() {
  const [session, setSession] = useState<"checking" | "signedOut" | "ready">("checking");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedEmail, setUpdatedEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void apiClient.getPasswordResetAdminAccess().then(
      (enabled) => { if (active) setSession(enabled ? "ready" : "signedOut"); },
      (failure: unknown) => {
        if (!active) return;
        setError(authErrorMessage(failure));
        setSession("signedOut");
      },
    );
    return () => { active = false; };
  }, []);

  const signIn = monitoredAction("action.PasswordResetAdminScreen.signIn", "PasswordResetAdminScreen.signIn", async (scope) => {
    const client = scopedApiClient(scope);
    setError(null);
    setBusy(true);
    try {
      await client.login({ email: adminEmail.trim(), password: adminPassword });
      if (await client.getPasswordResetAdminAccess()) setSession("ready");
      else {
        await client.logout();
        setError(t("Sign in with the password administrator account."));
      }
    } catch (failure) {
      scope.fail(failure);
      setError(authErrorMessage(failure));
    } finally {
      setAdminPassword("");
      setBusy(false);
    }
  });

  const save = monitoredAction("action.PasswordResetAdminScreen.save", "PasswordResetAdminScreen.save", async (scope) => {
    const client = scopedApiClient(scope);
    setError(null);
    setUpdatedEmail(null);
    setBusy(true);
    try {
      const target = email.trim();
      await client.resetPasswordAsAdmin({ email: target, password, adminPassword });
      setUpdatedEmail(target);
      setEmail("");
      setPassword("");
      setConfirmation("");
    } catch (failure) {
      scope.fail(failure);
      if (failure instanceof ApiError && failure.status === 401) {
        setSession("signedOut");
        setEmail("");
        setPassword("");
        setConfirmation("");
      }
      setError(authErrorMessage(failure));
    } finally {
      setAdminPassword("");
      setBusy(false);
    }
  });

  const signOut = monitoredAction("action.PasswordResetAdminScreen.signOut", "PasswordResetAdminScreen.signOut", async (scope) => {
    setBusy(true);
    try {
      await scopedApiClient(scope).logout();
      setSession("signedOut");
      setError(null);
      setUpdatedEmail(null);
      setEmail("");
      setPassword("");
      setConfirmation("");
    } catch (failure) {
      scope.fail(failure);
      setError(authErrorMessage(failure));
    } finally {
      setAdminPassword("");
      setBusy(false);
    }
  });

  const loginValid = loginInputSchema.safeParse({ email: adminEmail.trim(), password: adminPassword }).success;
  const resetValid = resetPasswordAsAdminInputSchema.safeParse({ email: email.trim(), password, adminPassword }).success
    && password === confirmation;

  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.language}><LanguageSelector /></View>
    <Text accessibilityRole="header" style={uiStyles.h1}>{t("Password administration")}</Text>
    {error ? <InlineState tone="danger">{error}</InlineState> : null}
    {session === "checking" ? <Text style={uiStyles.body}>{t("Loading…")}</Text> : null}
    {session === "signedOut" ? <>
      <Text style={uiStyles.body}>{t("Sign in with the password administrator account.")}</Text>
      <Field label={t("Administrator email")} value={adminEmail} onChangeText={setAdminEmail}
        keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="username" editable={!busy} maxLength={320} />
      <Field label={t("Administrator password")} value={adminPassword} onChangeText={setAdminPassword}
        secureTextEntry autoComplete="current-password" editable={!busy} maxLength={128} />
      <Button signalAction="ui.PasswordResetAdminScreen.signIn.press" signalPlacement="PasswordResetAdminScreen.signIn"
        disabled={!loginValid || busy} loading={busy} onPress={() => void signIn()}>{t("Sign in")}</Button>
    </> : null}
    {session === "ready" ? <>
      {updatedEmail ? <InlineState tone="success">{t("Password updated for {{v0}}.", { v0: updatedEmail })}</InlineState> : null}
      <Text style={uiStyles.body}>{t("The account will be signed out on all devices.")}</Text>
      <Field label={t("Account email")} value={email} onChangeText={setEmail}
        keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!busy} maxLength={320} />
      <Field label={t("New password")} value={password} onChangeText={setPassword}
        secureTextEntry autoComplete="new-password" helper={t("Use 10–128 characters")} editable={!busy} maxLength={128} />
      <Field label={t("Confirm new password")} value={confirmation} onChangeText={setConfirmation}
        secureTextEntry autoComplete="new-password" editable={!busy} maxLength={128}
        error={confirmation && password !== confirmation ? t("Passwords do not match") : undefined} />
      <Field label={t("Administrator password")} value={adminPassword} onChangeText={setAdminPassword}
        secureTextEntry autoComplete="current-password" editable={!busy} maxLength={128} />
      <Button signalAction="ui.PasswordResetAdminScreen.save.press" signalPlacement="PasswordResetAdminScreen.save"
        disabled={!resetValid || busy} loading={busy} onPress={() => void save()}>{t("Save new password")}</Button>
      <Button signalAction="ui.PasswordResetAdminScreen.signOut.press" signalPlacement="PasswordResetAdminScreen.signOut"
        disabled={busy} variant="tertiary" onPress={() => void signOut()}>{t("Sign out")}</Button>
    </> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: {
    width: "100%", maxWidth: 520, alignSelf: "center",
    paddingHorizontal: theme.controls.contentInset, paddingVertical: theme.spacing[5], gap: theme.spacing[5],
  },
  language: { alignSelf: "flex-end" },
});
