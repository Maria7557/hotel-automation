import { StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import type { CalendarBoardPrice } from "@hotel/domain";
import { locale, t } from "../i18n";

const numberFormats = new Map<string, Intl.NumberFormat>();

function priceFormat(currency?: string) {
  const language = locale();
  const key = `${language}:${currency ?? ""}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(language, currency
      ? { style: "currency", currency }
      : { maximumFractionDigits: 2 });
    numberFormats.set(key, format);
  }
  return format;
}

export function calendarBoardRateLabels(prices: readonly CalendarBoardPrice[]) {
  return prices.map(({ board, cents, currency, weekly }) => {
    if (cents === undefined) return `${board}: ${t("No rate")}`;
    const amount = priceFormat(currency).format(cents / 100);
    return `${board}: ${weekly ? t("{{v0}} per week", { v0: amount }) : amount}`;
  });
}

export function CalendarBoardRates({ prices }: { prices: readonly CalendarBoardPrice[] }) {
  const format = priceFormat();
  return <View style={styles.prices}>{prices.map(({ board, cents, weekly }) => (
    <View key={board} style={[styles.row, cents === undefined && styles.missing]}>
      <Text style={styles.board}>{weekly && cents !== undefined ? `${board}/${t("wk")}` : board}</Text>
      <Text adjustsFontSizeToFit minimumFontScale={0.65} numberOfLines={1}
        style={[styles.price, cents === undefined && styles.missingText]}>
        {cents === undefined ? "—" : format.format(cents / 100)}
      </Text>
    </View>
  ))}</View>;
}

const styles = StyleSheet.create({
  prices: { width: "100%", gap: 1 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: 3, borderRadius: 3 },
  board: { ...theme.typography.captionMedium, fontSize: 9, lineHeight: 12, color: theme.colors.textSecondary },
  price: { ...theme.typography.captionMedium, fontSize: 10, lineHeight: 12, color: theme.colors.text, textAlign: "center", maxWidth: "100%", fontVariant: ["tabular-nums"] },
  missing: { backgroundColor: theme.colors.warningTint },
  missingText: { color: theme.colors.warning },
});
