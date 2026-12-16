import { staffRoomName } from "../i18n/room-name";
import { useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Plus, X } from "lucide-react-native";
import { MAX_ROOM_NUMBERS, roomNumberSchema, roomNumbersSchema } from "@hotel/contracts";
import { theme } from "@hotel/design";
import type { Room } from "../api/types";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { TextInput } from "../monitoring/controls";
import { Button } from "./ui";

export function useRoomNumbers(rooms: Room[], current?: Room | null) {
  const [fields, setFields] = useState(() => (current?.roomNumbers ?? []).map((value, id) => ({ id, value })));
  const nextId = useRef(fields.length);
  const [rejected, setRejected] = useState<number | null>(null);
  const taken = new Map<string, string>();
  for (const room of rooms) {
    if (room.id === current?.id) continue;
    for (const number of room.roomNumbers ?? []) taken.set(number.toLowerCase(), staffRoomName(room));
  }
  const values = fields.map(({ value }) => value);
  const parsed = roomNumbersSchema.safeParse(values);
  const conflicts = values.map((value) => taken.get(value.toLowerCase()));
  const valid = parsed.success && !conflicts.some(Boolean) && rejected === null;
  return {
    fields, parsed, conflicts, valid, rejected,
    blur() { setRejected(null); },
    add() {
      if (!valid || fields.length >= MAX_ROOM_NUMBERS) return;
      setRejected(null);
      setFields([...fields, { id: nextId.current++, value: "" }]);
    },
    change(id: number, value: string) {
      // Reject the whole edit. Stripping punctuation could turn "12,14" into room 1214.
      if (value && !roomNumberSchema.safeParse(value).success) {
        setRejected(id);
        return;
      }
      setRejected(null);
      setFields(fields.map((field) => field.id === id ? { id, value } : field));
    },
    remove(id: number) {
      setRejected(null);
      setFields(fields.filter((field) => field.id !== id));
    },
  };
}

export function RoomNumberFields({ numbers, disabled }: { numbers: ReturnType<typeof useRoomNumbers>; disabled: boolean }) {
  const [focused, setFocused] = useState<number | null>(null);
  const { fields, conflicts, parsed, rejected } = numbers;
  const seen = new Set<string>();
  const duplicate = new Set<string>();
  for (const { value } of fields) {
    const key = value.toLowerCase();
    if (value && seen.has(key)) duplicate.add(key);
    seen.add(key);
  }
  const conflict = conflicts.findIndex(Boolean);
  const error = rejected !== null || fields.some(({ value }) => value && !roomNumberSchema.safeParse(value).success)
    ? t("Use 1–24 letters or digits per room number.")
    : duplicate.size ? t("Each room number must be unique.")
    : conflict >= 0 ? t("Room {{number}} is already in {{category}}.", { number: fields[conflict]!.value, category: conflicts[conflict]! })
    : !parsed.success && fields.some(({ value, id }) => !value && id !== focused)
      ? t("Enter a room number or remove the empty field.") : null;

  return <View style={styles.group}>
    <Text style={styles.title}>{t("Room numbers")}</Text>
    <Text style={styles.hint}>{t("One number per room. Use letters and digits only, for example 101 or 2A.")}</Text>
    <View style={styles.wrap}>
      {fields.map(({ id, value }, index) => {
        const invalid = rejected === id || duplicate.has(value.toLowerCase()) || conflicts[index]
          || (value ? !roomNumberSchema.safeParse(value).success : id !== focused);
        return <View key={id} style={[styles.field, !!invalid && styles.invalid]}>
          <TextInput signalPlacement="RoomNumbers.number" accessibilityLabel={t("Room number {{index}}", { index: index + 1 })}
            autoFocus={!value} autoCorrect={false} autoCapitalize="characters" editable={!disabled}
            onFocus={() => setFocused(id)} onBlur={() => { setFocused(null); numbers.blur(); }}
            style={styles.input} value={value} onChangeText={(text) => numbers.change(id, text)} />
          <Pressable signalAction="ui.RoomNumbers.remove.press" signalPlacement="RoomNumbers.remove"
            accessibilityRole="button" accessibilityLabel={value ? t("Remove room number {{number}}", { number: value }) : t("Remove empty field")}
            disabled={disabled} onPress={() => numbers.remove(id)} style={styles.remove}>
            <X size={17} color={theme.colors.textSecondary} />
          </Pressable>
        </View>;
      })}
      <Button signalAction="ui.RoomNumbers.add.press" signalPlacement="RoomNumbers.add" variant="secondary" size="compact"
        icon={Plus} onPress={numbers.add} disabled={disabled || !numbers.valid || fields.length >= MAX_ROOM_NUMBERS}>
        {t("Add room number")}
      </Button>
    </View>
    {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
  </View>;
}

export function RoomNumberList({ numbers }: { numbers?: string[] | undefined }) {
  if (!numbers?.length) return null;
  return <View style={[styles.wrap, styles.list]}>
    <Text style={styles.hint}>{t("Room numbers")}</Text>
    {numbers.map((number) => <Text style={styles.badge} key={number}>{number}</Text>)}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: theme.spacing[2] },
  title: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  hint: { ...theme.typography.caption, color: theme.colors.textMuted },
  wrap: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: theme.spacing[2] },
  field: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: theme.radii.md,
    backgroundColor: theme.colors.surface, borderColor: theme.colors.borderStrong, maxWidth: "100%" },
  input: { minHeight: theme.controls.minTarget, width: 84, paddingLeft: theme.spacing[3], flexShrink: 1 },
  remove: { width: theme.controls.minTarget, height: theme.controls.minTarget, justifyContent: "center", alignItems: "center" },
  invalid: { borderColor: theme.colors.danger },
  error: { ...theme.typography.captionMedium, color: theme.colors.danger },
  list: { marginTop: theme.spacing[1], gap: theme.spacing[1] },
  badge: { ...theme.typography.captionMedium, paddingHorizontal: theme.spacing[2], paddingVertical: 2,
    color: theme.colors.action, backgroundColor: theme.colors.actionTint, borderRadius: theme.radii.sm },
});
