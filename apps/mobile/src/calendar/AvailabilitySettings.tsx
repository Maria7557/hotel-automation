import { staffRoomName } from "../i18n/room-name";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { AmenityChoices } from "../components/AmenityChoices";
import { NumberSelectField } from "../components/NumberSelectField";
import { SelectField } from "../components/SelectField";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { availabilityFeatures, defaultAvailabilityFilters, type AvailabilityFilters } from "./availability";

export function AvailabilitySettings({ rooms, value, onChange, canReset, showGuests }: {
  rooms: AvailabilityRoom[];
  value: AvailabilityFilters;
  onChange: (filters: AvailabilityFilters) => void;
  canReset: boolean;
  showGuests: boolean;
}) {
  const options = availabilityFeatures(rooms);
  const features = value.features.filter((feature) => options.includes(feature));
  const category = rooms.some((room) => room.roomId === value.category) ? value.category : "";

  return <>
    <View style={styles.category}>
      <SelectField roomTitles label={t("Room category")} value={category}
        options={[{ value: "", label: t("All rooms") }, ...rooms.map((room) => ({ value: room.roomId, label: staffRoomName(room) }))]}
        onChange={(category) => onChange({ ...value, category })} />
    </View>
    {showGuests && <AvailabilityGuests value={value} onChange={onChange} />}
    {options.length > 0 && <View style={styles.features}>
      <Text style={styles.title}>{t("Required features")}</Text>
      <ScrollView nestedScrollEnabled style={styles.options}>
        <AmenityChoices placement="RoomAvailability.features" options={options} selected={features}
          onChange={(features) => onChange({ ...value, features })} />
      </ScrollView>
    </View>}
    {canReset && <Button signalPlacement="RoomAvailability.resetFilters" variant="tertiary" size="compact"
      onPress={() => onChange(defaultAvailabilityFilters)}>{t("Reset filters")}</Button>}
  </>;
}

export function AvailabilityGuests({ value, onChange, showAges = false }: {
  value: AvailabilityFilters;
  onChange: (filters: AvailabilityFilters) => void;
  showAges?: boolean;
}) {
  const { adults, childAges } = value;
  return <>
    <View style={styles.counts}>
      <View style={styles.grow}><NumberSelectField label={t("Adults")} value={String(adults)} max={20}
        onChange={(count) => onChange({ ...value, adults: Number(count) })} /></View>
      <View style={styles.grow}><NumberSelectField label={t("Children")} value={String(childAges.length)} min={0} max={20}
        onChange={(count) => onChange({
          ...value, childAges: Array.from({ length: Number(count) }, (_, index) => childAges[index] ?? 0),
        })} /></View>
    </View>
    {showAges && childAges.map((age, index) => <View key={index} style={styles.age}>
      <NumberSelectField label={t("Child {{v0}} age", { v0: index + 1 })} value={String(age)} min={0} max={17}
        onChange={(nextAge) => onChange({ ...value, childAges: childAges.map((current, i) => i === index ? Number(nextAge) : current) })} />
    </View>)}
  </>;
}

const styles = StyleSheet.create({
  category: { flexBasis: 200, flexGrow: 1, minWidth: 0, maxWidth: 360 },
  grow: { flex: 1, minWidth: 0 },
  title: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  counts: { flexDirection: "row", gap: theme.spacing[3], flexBasis: 250, flexGrow: 1, maxWidth: 360 },
  age: { flexBasis: 120, flexGrow: 1, maxWidth: 180 },
  features: { flexBasis: 320, flexGrow: 3, minWidth: 0, maxWidth: "100%", gap: theme.spacing[2] },
  options: { maxHeight: 150, flexGrow: 0 },
});
