import { theme } from "@hotel/design";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Button } from "./ui";

const currentRelease = process.env.EXPO_PUBLIC_OSPIO_RELEASE;
const commitHash = /^[a-f0-9]{40}$/;
const checkInterval = 60_000;

export function WebReleaseNotice() {
  const { t } = useTranslation();
  const [availableRelease, setAvailableRelease] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web" || !currentRelease || !commitHash.test(currentRelease)) return;
    let request: AbortController | undefined;
    let active = true;

    async function checkRelease() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetch("/release.json", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const release: { commit?: unknown } = await response.json();
        if (active && typeof release?.commit === "string" && commitHash.test(release.commit)) {
          setAvailableRelease(release.commit === currentRelease ? null : release.commit);
        }
      } catch {
        // A deployment or offline connection may briefly make the manifest unavailable.
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }

    void checkRelease();
    const interval = window.setInterval(checkRelease, checkInterval);
    document.addEventListener("visibilitychange", checkRelease);
    window.addEventListener("focus", checkRelease);
    window.addEventListener("pageshow", checkRelease);
    return () => {
      active = false;
      request?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", checkRelease);
      window.removeEventListener("focus", checkRelease);
      window.removeEventListener("pageshow", checkRelease);
    };
  }, []);

  if (!availableRelease) return null;
  function loadUpdate() {
    if (!availableRelease) return;
    const url = new URL(window.location.href);
    url.searchParams.set("v", availableRelease.slice(0, 12));
    window.location.replace(url.href);
  }

  return <View style={styles.notice}>
    <Text accessibilityLiveRegion="polite" style={styles.message}>{t("An Ospio update is available.")}</Text>
    <Button size="compact" onPress={loadUpdate} signalAction="ui.WebReleaseNotice.loadUpdate.press" signalPlacement="WebReleaseNotice.loadUpdate">
      Load update
    </Button>
  </View>;
}

const styles = StyleSheet.create({
  notice: {
    backgroundColor: theme.colors.background,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  message: { color: theme.colors.text },
});
