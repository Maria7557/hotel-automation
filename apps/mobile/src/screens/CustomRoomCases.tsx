import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, ListChecks, Pencil, Plus, Trash2, type LucideIcon } from "lucide-react-native";
import { customRoomCaseGuestLimits, customRoomCaseSchema, MAX_CUSTOM_ROOM_CASES, mealPlanSchema, type CustomRoomCase } from "@hotel/contracts";
import { formatPickerDay, theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "@/api/client";
import type { Room } from "@/api/types";
import { FilterDateField } from "@/clients/FilterDateField";
import { actionStyles } from "@/components/actionStyles";
import { RoomTitle } from "@/components/RoomTitle";
import { SelectField } from "@/components/SelectField";
import { Button, Field, InlineState, uiStyles } from "@/components/ui";
import { locale, t } from "@/i18n";
import { staffRoomName } from "@/i18n/room-name";
import { monitoredAction } from "@/monitoring/actions";
import { Pressable } from "@/monitoring/Pressable";
import { Switch } from "@/monitoring/controls";
import { automationSettingsStyles as shared } from "./automationSettingsStyles";

const placement = "CustomRoomCases";
type CaseRoom = CustomRoomCase["rooms"][number];
type Range = { from: string; to: string } | null;
type GuestLimitField = keyof typeof customRoomCaseGuestLimits;
type CaseDraft = Omit<CustomRoomCase, "nights" | "dates" | GuestLimitField | "childAges"> & {
  nights: Range; dates: Range; totalGuests: string; adults: string; children: string; childAges: Range;
};
const emptyCase: CaseDraft = { name: "", nights: null, dates: null, totalGuests: "", adults: "", children: "", childAges: null, mealPlans: [], rooms: [] };
const emptyRange = { from: "", to: "" };
const guestLimitFields = [
  { field: "totalGuests", label: "Total guests up to" },
  { field: "adults", label: "Adults up to" },
  { field: "children", label: "Children up to" },
] as const;
const guestLimitSelects = guestLimitFields.map(({ field, label }) => {
  const { min, max } = customRoomCaseGuestLimits[field];
  const options = Array.from({ length: max - min + 1 }, (_, index) => {
    const number = String(min + index);
    return { value: number, label: number };
  });
  return { field, label, options };
});
const errors: Record<string, string> = {
  nights: "Enter an ordered range from 1 to 730 nights.",
  dates: "Select a start and end date in order.",
  totalGuests: "Select a limit for total guests.",
  adults: "Select a limit for adults.",
  children: "Select a limit for children.",
  childAges: "Enter an ordered age range from 0 to 17.",
  mealPlans: "Select at least one meal plan.",
};

function move<T>(items: readonly T[], index: number, step: number) {
  const reordered = [...items];
  [reordered[index], reordered[index + step]] = [reordered[index + step]!, reordered[index]!];
  return reordered;
}

function numberValue(value: string) {
  return /^\d+$/.test(value) ? Number(value) : NaN;
}

function numericRange(range: Range) {
  return range && { from: numberValue(range.from), to: numberValue(range.to) };
}

function rangeDraft(range: { from: number; to: number } | null): Range {
  return range && { from: String(range.from), to: String(range.to) };
}

function roomDraft(rooms: readonly Room[], saved: readonly CaseRoom[]) {
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const configured = new Set(saved.map(({ roomId }) => roomId));
  return [...saved, ...rooms.filter(({ id }) => !configured.has(id)).map(({ id }) => ({
    roomId: id, excluded: false, units: [],
  }))].map((preference) => {
    const room = byId.get(preference.roomId);
    if (!room) return preference;
    const numbers = new Map((room.roomNumbers ?? []).map((number) => [number.toLowerCase(), number]));
    const units = preference.units.flatMap((unit) => {
      const current = numbers.get(unit.number.toLowerCase());
      numbers.delete(unit.number.toLowerCase());
      return current ? [{ ...unit, number: current }] : [];
    });
    return { ...preference, units: [...units, ...[...numbers.values()].map((number) => ({ number, excluded: false }))] };
  });
}

function IconButton({ icon: Icon, label, onPress, disabled }: { icon: LucideIcon; label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    signalPlacement={placement} onPress={onPress}
    style={({ pressed }) => [actionStyles.helperIconButton, disabled && styles.disabled, pressed && styles.pressed]}>
    <Icon aria-hidden size={theme.controls.helperIconSize} color={theme.colors.action} />
  </Pressable>;
}

function CaseOrder({ index, length, label, disabled, onMove }: {
  index: number; length: number; label: string; disabled: boolean; onMove: (step: number) => void;
}) {
  return <View style={styles.iconGroup}>
    <IconButton icon={ArrowUp} label={t("Move {{name}} up", { name: label })} disabled={disabled || index === 0} onPress={() => onMove(-1)} />
    <IconButton icon={ArrowDown} label={t("Move {{name}} down", { name: label })} disabled={disabled || index === length - 1} onPress={() => onMove(1)} />
  </View>;
}

function RangeFields({ label, any, value, disabled, dates = false, onChange }: {
  label: string; any: string; value: Range; disabled: boolean; dates?: boolean; onChange: (range: Range) => void;
}) {
  return <View style={styles.stack}>
    <View style={styles.heading}>
      <Text style={[shared.ruleTitle, shared.grow]}>{t(label)}</Text>
      <Text style={shared.body}>{t(any)}</Text>
      <Switch signalPlacement={placement} accessibilityLabel={t(any)} disabled={disabled}
        value={!value} onValueChange={(selected) => onChange(selected ? null : emptyRange)} />
    </View>
    {value && <View style={styles.fields}>
      {(["from", "to"] as const).map((edge) => {
        const fieldLabel = t(dates ? (edge === "from" ? "From date" : "To date")
          : label === "Stay length" ? (edge === "from" ? "Minimum nights" : "Maximum nights")
          : (edge === "from" ? "Minimum age" : "Maximum age"));
        const change = (text: string) => onChange({ ...value, [edge]: text });
        return <View key={edge} style={styles.field}>{dates
          ? <FilterDateField label={fieldLabel} value={value[edge]} onChange={change} disabled={disabled} />
          : <Field label={fieldLabel} value={value[edge]} onChangeText={change} keyboardType="number-pad" editable={!disabled} />}</View>;
      })}
    </View>}
  </View>;
}

function Exclude({ name, value, disabled, onChange }: { name: string; value: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return <View style={styles.iconGroup}>
    <Text style={shared.body}>{t("Exclude")}</Text>
    <Switch signalPlacement={placement} accessibilityLabel={t("Exclude {{name}}", { name })} value={value} disabled={disabled} onValueChange={onChange} />
  </View>;
}

function PreferenceList({ values, rooms, disabled, onChange }: {
  values: CaseRoom[]; rooms: readonly Room[]; disabled: boolean; onChange: (values: CaseRoom[]) => void;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const visible = values.filter(({ roomId }) => byId.has(roomId));
  const update = (id: string, patch: Partial<CaseRoom>) =>
    onChange(values.map((room) => room.roomId === id ? { ...room, ...patch } : room));
  return <View style={styles.stack}>
    <Text accessibilityRole="header" style={shared.ruleTitle}>{t("Room order and exclusions")}</Text>
    <Text style={shared.body}>{t("Rooms and room numbers at the top are offered first.")}</Text>
    {!visible.length && <Text style={shared.body}>{t("No rooms are configured.")}</Text>}
    {visible.map(({ roomId, units, excluded }, index) => {
      const room = byId.get(roomId)!;
      const name = staffRoomName(room);
      const open = expanded.has(roomId);
      const Chevron = open ? ChevronDown : ChevronRight;
      return <View style={styles.preference} key={roomId}>
        <View style={styles.wrappingRow}>
          <View style={[styles.heading, styles.roomName]}>
            <RoomTitle roomId={roomId} name={name} maxGuests={room.maxGuests} iconsOnly />
            {units.length ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
              accessibilityLabel={t("Room numbers for {{v0}}", { v0: name })} signalPlacement={placement}
              style={[styles.heading, shared.grow]} onPress={() => setExpanded((current) => {
                const next = new Set(current);
                if (next.has(roomId)) next.delete(roomId);
                else next.add(roomId);
                return next;
              })}>
              <Chevron aria-hidden size={16} color={theme.colors.action} />
              <View style={shared.grow}>
                <Text style={shared.ruleTitle}>{name}</Text>
                <Text style={shared.body}>{t("Room numbers")} · {units.length}</Text>
              </View>
            </Pressable> : <Text style={[shared.ruleTitle, shared.grow]}>{name}</Text>}
          </View>
          <View style={styles.iconGroup}>
            <Exclude name={name} value={excluded} disabled={disabled} onChange={(value) => update(roomId, { excluded: value })} />
            <CaseOrder index={index} length={visible.length} label={name} disabled={disabled}
              onMove={(step) => onChange([...move(visible, index, step), ...values.filter((value) => !byId.has(value.roomId))])} />
          </View>
        </View>
        {open && units.map((unit, unitIndex) => <View key={unit.number} style={[styles.wrappingRow, styles.unit]}>
          <Text style={[shared.body, styles.roomName]}>{unit.number}</Text>
          <View style={styles.iconGroup}>
            <Exclude name={unit.number} value={unit.excluded} disabled={disabled || excluded}
              onChange={(value) => update(roomId, { units: units.map((item) => item.number === unit.number ? { ...item, excluded: value } : item) })} />
            <CaseOrder index={unitIndex} length={units.length} label={unit.number} disabled={disabled || excluded}
              onMove={(step) => update(roomId, { units: move(units, unitIndex, step) })} />
          </View>
        </View>)}
      </View>;
    })}
  </View>;
}

function CaseForm({ value, rooms, busy, exactGuestCounts, onCancel, onSave }: {
  value: CaseDraft; rooms: readonly Room[]; busy: boolean; exactGuestCounts: boolean;
  onCancel: () => void; onSave: (value: CustomRoomCase) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string>();
  const change = (patch: Partial<CaseDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(undefined);
  };
  function save() {
    const parsed = customRoomCaseSchema.safeParse({
      ...draft, nights: numericRange(draft.nights), totalGuests: numberValue(draft.totalGuests),
      adults: numberValue(draft.adults), children: numberValue(draft.children),
      childAges: Number(draft.children) > 0 ? numericRange(draft.childAges) : null,
    });
    if (parsed.success) onSave(parsed.data);
    else setError(errors[String(parsed.error.issues[0]?.path[0])] ?? "Check the custom case settings.");
  }
  return <View style={styles.editor}>
    <Text accessibilityRole="header" style={shared.ruleTitle}>{t("Match the request")}</Text>
    <Field label={t("Case name (optional)")} value={draft.name} editable={!busy} maxLength={100} onChangeText={(name) => change({ name })} />
    <RangeFields label="Stay length" any="Any length" value={draft.nights} disabled={busy} onChange={(nights) => change({ nights })} />
    <RangeFields label="Stay dates" any="Any dates" value={draft.dates} disabled={busy} dates onChange={(dates) => change({ dates })} />
    {draft.dates && <Text style={shared.body}>{t("Check-in and check-out must both fall within these dates.")}</Text>}
    <View style={styles.fields}>
      {guestLimitSelects.map(({ field, label, options }) => <View key={field} style={styles.field}>
        <SelectField label={t(label)} placeholder={t("Select a number")} value={draft[field]} options={options} disabled={busy}
          onChange={(selected) => change({ [field]: selected })} />
      </View>)}
    </View>
    {exactGuestCounts && <Text style={shared.body}>{t("This case currently matches exact counts. Saving applies the limits shown above.")}</Text>}
    {Number(draft.children) > 0 && <RangeFields label="Children’s ages" any="Any age" value={draft.childAges} disabled={busy}
      onChange={(childAges) => change({ childAges })} />}
    <View style={styles.stack}>
      <Text style={shared.ruleTitle}>{t("Meal plans")}</Text>
      <View style={styles.fields}>
        {mealPlanSchema.options.map((mealPlan) => {
          const checked = draft.mealPlans.includes(mealPlan);
          return <Pressable key={mealPlan} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: busy }}
            accessibilityLabel={mealPlan} signalPlacement={placement} disabled={busy}
            onPress={() => change({ mealPlans: checked ? draft.mealPlans.filter((plan) => plan !== mealPlan) : [...draft.mealPlans, mealPlan] })}
            style={[styles.choice, checked && styles.checked]}>
            {checked && <Check aria-hidden size={15} color={theme.colors.action} />}
            <Text style={shared.ruleTitle}>{mealPlan}</Text>
          </Pressable>;
        })}
      </View>
    </View>
    <PreferenceList values={draft.rooms} rooms={rooms} disabled={busy} onChange={(rooms) => change({ rooms })} />
    {error && <InlineState tone="danger">{t(error)}</InlineState>}
    <View style={styles.actions}>
      <Button variant="tertiary" size="compact" disabled={busy} onPress={onCancel} signalPlacement={placement}>{t("Cancel")}</Button>
      <Button size="compact" loading={busy} onPress={save} signalPlacement={placement}>{t("Save case")}</Button>
    </View>
  </View>;
}

function caseSummary(rule: CustomRoomCase) {
  const guestCounts = rule.totalGuests === undefined
    ? [t("{{count}} adult", { count: rule.adults }), t("{{count}} child", { count: rule.children })]
    : guestLimitFields.map(({ field, label }) => `${t(label)} ${rule[field]}`);
  return [
    ...guestCounts,
    rule.childAges && t("Ages {{from}}–{{to}}", rule.childAges),
    rule.nights ? t("{{from}}–{{to}} nights", rule.nights) : t("Any length"),
    rule.dates ? `${formatPickerDay(rule.dates.from, locale())} – ${formatPickerDay(rule.dates.to, locale())}` : t("Any dates"),
    rule.mealPlans.join(", "),
  ].filter(Boolean).join(" · ");
}

export function CustomRoomCases({ demo, onRooms, stopLink }: { demo: boolean; onRooms: (rooms: Room[]) => void; stopLink: ReactNode }) {
  const [cases, setCases] = useState<CustomRoomCase[]>();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [editing, setEditing] = useState<{ index: number; draft: CaseDraft }>();
  const [deleting, setDeleting] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const [reload, setReload] = useState(0);
  const saving = useRef(false);

  useEffect(() => {
    let active = true;
    setCases(undefined);
    setEditing(undefined);
    setDeleting(undefined);
    setError(undefined);
    setSaved(false);
    void Promise.all([apiClient.getOfferSettings({ demo }), apiClient.listRooms({ demo })]).then(([settings, inventory]) => {
      if (!active) return;
      setRooms(inventory);
      onRooms(inventory);
      setCases(settings.customRoomCases ?? []);
    }).catch(() => { if (active) setError(t("Could not load custom cases.")); });
    return () => { active = false; };
  }, [demo, onRooms, reload]);

  const save = monitoredAction("action.CustomRoomCases.save", "CustomRoomCases.save", async (scope, next: CustomRoomCase[]) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setSaved(false);
    setError(undefined);
    try {
      const settings = await scopedApiClient(scope).saveOfferSettings({ customRoomCases: next }, { demo });
      if (!settings.customRoomCases) throw new Error(t("Could not save custom cases."));
      setCases(settings.customRoomCases);
      setEditing(undefined);
      setDeleting(undefined);
      setSaved(true);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save custom cases."));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  });

  function edit(index: number, rule?: CustomRoomCase) {
    const draft = rule ? { ...rule, totalGuests: String(rule.totalGuests ?? rule.adults + rule.children),
      adults: String(rule.adults), children: String(rule.children),
      nights: rangeDraft(rule.nights), childAges: rangeDraft(rule.childAges) } : emptyCase;
    setEditing({ index, draft: { ...draft, rooms: roomDraft(rooms, draft.rooms) } });
    setSaved(false);
    setError(undefined);
  }

  const editor = cases && editing && <CaseForm key={editing.index} value={editing.draft} rooms={rooms} busy={busy}
    exactGuestCounts={editing.index < cases.length && cases[editing.index]?.totalGuests === undefined}
    onCancel={() => { setEditing(undefined); setError(undefined); }}
    onSave={(rule) => {
      const next = [...cases];
      next[editing.index] = rule;
      void save(next);
    }} />;

  return <View style={[uiStyles.card, shared.section]}>
    <View style={styles.heading}>
      <View aria-hidden style={shared.icon}><ListChecks size={16} color={theme.colors.action} /></View>
      <Text accessibilityRole="header" style={[shared.ruleTitle, shared.grow]}>{t("Custom Cases")}</Text>
      {cases && <IconButton icon={Plus} label={t("Add custom case")} disabled={busy || !!editing || deleting !== undefined || cases.length >= MAX_CUSTOM_ROOM_CASES}
        onPress={() => edit(cases.length)} />}
    </View>
    <Text style={shared.body}>{t("Cases are checked from top to bottom. The first match replaces the standard room priorities.")}</Text>
    {stopLink}
    {!cases && !error && <ActivityIndicator color={theme.colors.action} />}
    {cases?.length === 0 && !editing && <Text style={shared.body}>{t("No custom cases yet.")}</Text>}
    {editing && editing.index === cases?.length && editor}
    {cases?.map((rule, index) => {
      const name = rule.name || t("Custom case {{number}}", { number: index + 1 });
      return <View key={index} style={styles.case}>
        <View style={styles.wrappingRow}>
          <View style={styles.caseCopy}>
            <Text style={shared.ruleTitle}>{name}</Text>
            <Text style={shared.body}>{caseSummary(rule)}</Text>
          </View>
          <View style={styles.iconGroup}>
            <CaseOrder index={index} length={cases.length} label={name} disabled={busy || !!editing || deleting !== undefined}
              onMove={(step) => void save(move(cases, index, step))} />
            <IconButton icon={Pencil} label={t("Edit {{name}}", { name })} disabled={busy || !!editing || deleting !== undefined} onPress={() => edit(index, rule)} />
            <IconButton icon={Trash2} label={t("Delete {{name}}", { name })} disabled={busy || !!editing || deleting !== undefined}
              onPress={() => { setDeleting(index); setSaved(false); setError(undefined); }} />
          </View>
        </View>
        {editing?.index === index && editor}
        {deleting === index && <>
          <Text style={shared.body}>{t("Delete this custom case?")}</Text>
          <View style={styles.actions}>
            <Button size="compact" variant="tertiary" disabled={busy} signalPlacement={placement} onPress={() => { setDeleting(undefined); setError(undefined); }}>{t("Cancel")}</Button>
            <Button size="compact" variant="danger" loading={busy} signalPlacement={placement}
              onPress={() => void save(cases.filter((_, position) => position !== index))}>{t("Delete")}</Button>
          </View>
        </>}
      </View>;
    })}
    {error && <InlineState tone="danger">{error}</InlineState>}
    {!cases && error && <Button variant="secondary" size="compact" onPress={() => setReload((count) => count + 1)} signalPlacement={placement}>{t("Retry")}</Button>}
    {saved && <Text accessibilityLiveRegion="polite" style={shared.body}>{t("Offer rules saved.")}</Text>}
  </View>;
}

const divider = { borderTopWidth: 1, borderTopColor: theme.colors.border };
const styles = StyleSheet.create({
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  wrappingRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing[2] },
  iconGroup: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1] },
  stack: { gap: theme.spacing[2] },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  field: { flexGrow: 1, flexBasis: 150, minWidth: 0 },
  case: { ...divider, paddingTop: theme.spacing[2], gap: theme.spacing[2] },
  caseCopy: { flexGrow: 1, flexBasis: 240, gap: theme.spacing[1] },
  editor: { ...divider, paddingTop: theme.spacing[3], gap: theme.spacing[3] },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: theme.spacing[2] },
  preference: { ...divider, paddingTop: theme.spacing[2], gap: theme.spacing[2] },
  roomName: { flexGrow: 1, flexBasis: 122, minWidth: 0, minHeight: theme.controls.helperSize },
  unit: { marginStart: theme.spacing[3], paddingStart: theme.spacing[2], borderStartWidth: 1, borderColor: theme.colors.border },
  choice: { flexDirection: "row", alignItems: "center", minHeight: theme.controls.helperSize, gap: theme.spacing[1],
    borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, paddingHorizontal: theme.spacing[3] },
  checked: { borderColor: theme.colors.action, backgroundColor: theme.colors.actionTint },
  disabled: { opacity: 0.35 },
  pressed: { backgroundColor: theme.colors.actionTint },
});
