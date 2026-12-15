import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronUp, SlidersHorizontal } from "lucide-react-native";
import type { AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { roomAmenityLabel } from "@hotel/i18n";
import { AmenityChoices } from "../components/AmenityChoices";
import { NumberSelectField } from "../components/NumberSelectField";
import { Button, uiStyles } from "../components/ui";
import { getLanguage, t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { availabilityFeatures, defaultAvailabilityFilters, type AvailabilityFilters } from "./availability";

export function AvailabilitySettings({ rooms, value, onChange }: {
  rooms: AvailabilityRoom[];
  value: AvailabilityFilters;
  onChange: (filters: AvailabilityFilters) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const { category, adults, children, features } = value;
  const language = getLanguage();
  const summary = [
    rooms.find((room) => room.roomId === category)?.name,
    (adults > 1 || children > 0) && t("{{count}} adult", { count: adults }),
    children > 0 && t("{{count}} child", { count: children }),
    ...features.map((feature) => roomAmenityLabel(feature, language)),
  ].filter(Boolean).join(" · ");
  const options = expanded ? availabilityFeatures(rooms, features) : [];

  return <View style={styles.panel}>
    <View style={styles.header}>
      <Pressable signalPlacement="RoomAvailability.filters" accessibilityRole="button"
        accessibilityState={{ expanded }} accessibilityLabel={t("Search filters")} accessibilityValue={{ text: summary }}
        style={styles.toggle} onPress={() => setExpanded(!expanded)}>
        <SlidersHorizontal size={18} color={theme.colors.actionPressed} />
        <View style={styles.grow}>
          <Text style={styles.title}>{t("Search filters")}</Text>
          {!!summary && !expanded && <Text style={styles.summary} numberOfLines={1}>{summary}</Text>}
        </View>
        <Chevron size={18} color={theme.colors.textSecondary} />
      </Pressable>
      {!!summary && <Button signalPlacement="RoomAvailability.resetFilters" variant="tertiary" size="compact"
        onPress={() => onChange(defaultAvailabilityFilters)}>{t("Reset filters")}</Button>}
    </View>
    {expanded && <View style={styles.fields}>
      <View style={styles.counts}>
        <View style={styles.grow}><NumberSelectField label={t("Adults")} value={String(adults)} max={20}
          onChange={(count) => onChange({ ...value, adults: Number(count) })} /></View>
        <View style={styles.grow}><NumberSelectField label={t("Children")} value={String(children)} min={0} max={20}
          onChange={(count) => onChange({ ...value, children: Number(count) })} /></View>
      </View>
      <View style={styles.features}>
        <Text style={styles.title}>{t("Required features")}</Text>
        {options.length ? <ScrollView nestedScrollEnabled style={styles.options}>
          <AmenityChoices placement="RoomAvailability.features" options={options} selected={features}
            onChange={(features) => onChange({ ...value, features })} />
        </ScrollView> : rooms.length ? <Text style={uiStyles.caption}>{t("Add room features in Rooms & rates.")}</Text> : null}
      </View>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { ...uiStyles.card, padding: 0, marginBottom: theme.spacing[3] },
  header: { flexDirection: "row", alignItems: "center", paddingRight: theme.spacing[1] },
  toggle: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", minHeight: theme.controls.minTarget,
    gap: theme.spacing[2], paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[2] },
  grow: { flex: 1, minWidth: 0 },
  title: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  summary: { ...theme.typography.captionMedium, color: theme.colors.actionPressed },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[4], padding: theme.spacing[3], paddingTop: theme.spacing[2] },
  counts: { flexDirection: "row", gap: theme.spacing[3], flexBasis: 250, flexGrow: 1, maxWidth: 360 },
  features: { flexBasis: 320, flexGrow: 3, minWidth: 0, maxWidth: "100%", gap: theme.spacing[2] },
  options: { maxHeight: 150, flexGrow: 0 },
});
