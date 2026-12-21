import { staffRoomName } from "../i18n/room-name";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { maxCalendarNights, type AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { roomTitleFeaturesByRoom } from "@hotel/templates";
import { AmenityChoices } from "../components/AmenityChoices";
import { NumberSelectField } from "../components/NumberSelectField";
import { SelectField, type SelectFieldProps } from "../components/SelectField";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { Switch } from "../monitoring/controls";
import { availabilityFeatures, defaultAvailabilityFilters, type AvailabilityFilters } from "./availability";

const maxGuestCount = 10;
const offerRulesLabel = "Results are shown based on offer rules";
const offerRulesHint = "Apply the hotel’s room-capacity rules for the selected arrival date.";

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
  const featuresByRoom = roomTitleFeaturesByRoom(rooms.map(({ roomId, amenities }) => ({ id: roomId, amenities })));
  const roomOptions = rooms.map((room) => ({
    value: room.roomId,
    label: staffRoomName(room),
    features: featuresByRoom.get(room.roomId) ?? [],
    maxGuests: room.maxGuests,
  }));
  const nightPicker = <View style={styles.count}>
    <NumberSelectField filter label={t("Nights")} max={maxCalendarNights} value={String(value.nights)}
      onChange={(nights) => onChange({ ...value, nights: Number(nights) })} />
  </View>;

  return <View style={styles.settings}>
    <View style={styles.actions}>
      <View style={styles.offerRules}>
        <View style={styles.offerRulesCopy}>
          <Text style={styles.title}>{t(offerRulesLabel)}</Text>
          <Text style={styles.hint}>{t(offerRulesHint)}</Text>
        </View>
        <Switch signalPlacement="RoomAvailability.applyOfferRules" accessibilityLabel={t(offerRulesLabel)}
          accessibilityHint={t(offerRulesHint)} value={value.applyOfferRules}
          onValueChange={(applyOfferRules) => onChange({ ...value, applyOfferRules })} />
      </View>
      {canReset && <View style={styles.reset}>
        <Button signalPlacement="RoomAvailability.resetFilters" variant="tertiary" size="compact"
          onPress={() => onChange(defaultAvailabilityFilters)}>{t("Reset filters")}</Button>
      </View>}
    </View>
    <View style={styles.filters}>
      <View style={styles.roomAndGuests}>
        <View style={styles.category}>
          <SelectField roomTitles filter label={t("Room category")} value={category}
            options={[{ value: "", label: t("All rooms") }, ...roomOptions]}
            onChange={(category) => onChange({ ...value, category })} />
        </View>
        {showGuests ? <AvailabilityGuests value={value} onChange={onChange} filter>{nightPicker}</AvailabilityGuests> : nightPicker}
      </View>
      {options.length > 0 && <View style={styles.features}>
        <Text style={styles.title}>{t("Required features")}</Text>
        <AmenityChoices filter placement="RoomAvailability.features" options={options} selected={features}
          onChange={(features) => onChange({ ...value, features })} />
      </View>}
    </View>
  </View>;
}

export function AvailabilityGuests({ value, onChange, showAges = false, filter = false, children: extraField }: {
  value: AvailabilityFilters;
  onChange: (filters: AvailabilityFilters) => void;
  showAges?: boolean;
  filter?: boolean;
  children?: ReactNode;
}) {
  const { adults, childAges } = value;
  const children = childAges.length;
  const countField = (props: Pick<SelectFieldProps, "label" | "value" | "placeholder" | "onChange"> & { min?: number }) =>
    <View style={filter && styles.count}>
      <NumberSelectField {...props} compact={!filter} filter={filter} max={maxGuestCount} />
    </View>;
  return <>
    <View style={styles.counts}>
      {countField({
        label: t("Adults"),
        value: adults <= maxGuestCount ? String(adults) : "",
        placeholder: adults > maxGuestCount ? String(adults) : "",
        onChange: (count) => onChange({ ...value, adults: Number(count) }),
      })}
      {countField({
        label: t("Children"),
        min: 0,
        value: children <= maxGuestCount ? String(children) : "",
        placeholder: children > maxGuestCount ? String(children) : "",
        onChange: (count) => onChange({
          ...value, childAges: Array.from({ length: Number(count) }, (_, index) => childAges[index] ?? 0),
        }),
      })}
      {extraField}
    </View>
    {showAges && childAges.map((age, index) => <View key={index} style={styles.age}>
      <NumberSelectField label={t("Child {{v0}} age", { v0: index + 1 })} value={String(age)} min={0} max={17}
        onChange={(nextAge) => onChange({ ...value, childAges: childAges.map((current, i) => i === index ? Number(nextAge) : current) })} />
    </View>)}
  </>;
}

const styles = StyleSheet.create({
  settings: { width: "100%", gap: theme.spacing[3] },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing[2],
    borderBottomWidth: 1, borderBottomColor: theme.colors.border, paddingBottom: theme.spacing[3] },
  offerRules: { flexDirection: "row", alignItems: "center", maxWidth: "100%", gap: theme.spacing[3] },
  offerRulesCopy: { flexShrink: 1, minWidth: 0 },
  hint: { ...theme.typography.caption, color: theme.colors.textSecondary },
  reset: { marginStart: "auto" },
  filters: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: theme.spacing[4] },
  roomAndGuests: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: theme.spacing[2],
    flexBasis: 440, flexGrow: 1, maxWidth: "100%" },
  category: { flexBasis: 172, flexGrow: 1, minWidth: 0, maxWidth: "100%" },
  title: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  counts: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", maxWidth: "100%", gap: theme.spacing[2] },
  count: { minWidth: 80 },
  age: { flexBasis: 120, flexGrow: 1, maxWidth: 180 },
  features: { flexBasis: 440, flexGrow: 3, minWidth: 0, maxWidth: "100%", gap: theme.spacing[1] },
});
