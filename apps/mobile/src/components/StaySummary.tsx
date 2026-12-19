import type { ReactNode } from "react";
import { StyleSheet, Text, View, type ViewProps } from "react-native";
import { Users } from "lucide-react-native";
import { theme } from "@hotel/design";
import { t } from "../i18n";
import type { formatStaySummary } from "../requests/presentation";
import { actionStyles } from "./actionStyles";

type Props = ReturnType<typeof formatStaySummary> & {
  people?: number | undefined;
  selectable?: boolean;
  pointerEvents?: ViewProps["pointerEvents"];
  children?: ReactNode;
  singleLine?: boolean;
};

export function StaySummary({ dates, nights, nightUnit, people, selectable, pointerEvents, children, singleLine }: Props) {
  return <View pointerEvents={pointerEvents} style={[styles.summary, singleLine && styles.singleLine]}>
    <Text selectable={selectable} numberOfLines={singleLine ? 1 : undefined} style={styles.text}>
      {dates}{nights === null ? null : <> · {nights}{" "}<Text style={styles.nightUnit}>{nightUnit}</Text></>}{people === undefined ? null : " ·"}
    </Text>
    {people === undefined ? null : <View accessible accessibilityLabel={t("{{count}} person", { count: people })} style={styles.people}>
      <Text selectable={selectable} style={styles.text}>{people}</Text>
      <Users aria-hidden size={theme.controls.helperIconSize} color={theme.colors.text} />
    </View>}
    {children}
  </View>;
}

const styles = StyleSheet.create({
  summary: { minHeight: theme.controls.actionSize, flexDirection: "row", flexWrap: "wrap", alignItems: "center",
    alignContent: "center", columnGap: theme.controls.helperGap, flexShrink: 1 },
  singleLine: { flexWrap: "nowrap", minWidth: 0 },
  text: { ...theme.typography.button, color: theme.colors.text, flexShrink: 1, minWidth: 0 },
  nightUnit: { fontFamily: theme.typography.bodySmall.fontFamily },
  people: { ...actionStyles.associated, flexShrink: 0 },
});
