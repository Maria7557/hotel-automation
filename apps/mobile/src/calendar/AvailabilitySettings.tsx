import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { AmenityChoices } from "../components/AmenityChoices";
import { NumberSelectField } from "../components/NumberSelectField";
import { Button, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { availabilityFeatures, defaultAvailabilityFilters, type AvailabilityFilters } from "./availability";

export function AvailabilitySettings({ rooms, value, onChange, canReset }: {
  rooms: AvailabilityRoom[];
  value: AvailabilityFilters;
  onChange: (filters: AvailabilityFilters) => void;
  canReset: boolean;
}) {
  const { adults, children, features } = value;
  const options = availabilityFeatures(rooms, features);

  return <View style={styles.panel}>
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
    {canReset && <Button signalPlacement="RoomAvailability.resetFilters" variant="tertiary" size="compact"
      onPress={() => onChange(defaultAvailabilityFilters)}>{t("Reset filters")}</Button>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { ...uiStyles.card, flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start",
    gap: theme.spacing[4], padding: theme.spacing[3], marginBottom: theme.spacing[3] },
  grow: { flex: 1, minWidth: 0 },
  title: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  counts: { flexDirection: "row", gap: theme.spacing[3], flexBasis: 250, flexGrow: 1, maxWidth: 360 },
  features: { flexBasis: 320, flexGrow: 3, minWidth: 0, maxWidth: "100%", gap: theme.spacing[2] },
  options: { maxHeight: 150, flexGrow: 0 },
});
