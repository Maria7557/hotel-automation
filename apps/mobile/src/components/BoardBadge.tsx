import { t } from "../i18n";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { mealPlanSchema } from "@hotel/contracts";
import { boardAppearance, theme } from "@hotel/design";
import type { MealPlan } from "@/api/types";
import { Check } from "lucide-react-native";
import { compactFilterSize } from "./selectStyles";

const names = { BB: "Bed and breakfast", HB: "Half board", FB: "Full board" };

export function BoardBadge({ mealPlan, requestedMealPlan, selected = false, selectable = false, singleLine = false }: { mealPlan: MealPlan | null; requestedMealPlan?: string | undefined; selected?: boolean; selectable?: boolean; singleLine?: boolean }) {
  if (!mealPlan) return <View style={[styles.missing, singleLine && styles.missingSingleLine]}><Text selectable={selectable} numberOfLines={singleLine ? 1 : undefined} style={styles.missingText}>{requestedMealPlan ?? t("Board needed")}</Text></View>;
  const appearance = boardAppearance[mealPlan];
  return <View accessible accessibilityLabel={`${mealPlan} · ${t(names[mealPlan])}`} style={[styles.badge, { backgroundColor: appearance.background, borderColor: selected ? theme.colors.textSecondary : appearance.border }]}>
    <Text selectable={selectable} style={[styles.code, { color: appearance.text }]}>{mealPlan}</Text>
    <View aria-hidden style={[styles.line, { backgroundColor: appearance.track }]}>
      <View style={{ height: "100%", width: appearance.line.width, backgroundColor: appearance.fill }} />
    </View>
  </View>;
}

export function BoardSelector({ value, onChange, disabled = false }: { value: MealPlan | null; onChange: (value: MealPlan) => void; disabled?: boolean }) {
  return <BoardChoices single selected={value ? [value] : []} onPress={onChange} disabled={disabled} />;
}

export function BoardFilter({ selected, onToggle, compact = false }: { selected: readonly MealPlan[]; onToggle: (board: MealPlan) => void; compact?: boolean }) {
  return <BoardChoices selected={selected} onPress={onToggle} compact={compact} />;
}

function BoardChoices({ selected, onPress, single = false, disabled = false, compact = false }: {
  selected: readonly MealPlan[];
  onPress: (board: MealPlan) => void;
  single?: boolean;
  disabled?: boolean;
  compact?: boolean;
}) {
  return <View style={styles.filterRow} {...(single && { accessibilityRole: "radiogroup", accessibilityLabel: t("Board basis") })}>
    {mealPlanSchema.options.map((board) => {
      const checked = selected.includes(board);
      return (
        <Pressable
          key={board}
          signalAction={single ? "ui.BoardSelector.onChange.press" : "ui.BoardFilter.onToggle.press"}
          signalPlacement={single ? "BoardSelector.onChange" : "BoardFilter.onToggle"}
          accessibilityRole={single ? "radio" : Platform.OS === "web" ? "button" : "checkbox"}
          accessibilityLabel={`${board} · ${t(names[board])}`}
          accessibilityState={{ checked, disabled }}
          {...(single ? { "aria-checked": checked } : Platform.OS === "web" && { "aria-pressed": checked })}
          disabled={disabled}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => onPress(board)}
          style={({ pressed }) => [styles.filter, compact && styles.compactFilter, checked && styles.filterChecked,
            pressed && styles.choicePressed, disabled && styles.choiceDisabled]}
        >
          <View aria-hidden style={[styles.filterCheckbox, checked && styles.filterCheckboxChecked]}>
            {checked ? <Check size={11} color={theme.colors.onAction} strokeWidth={3} /> : null}
          </View>
          <Text style={[styles.filterLabel, checked && styles.filterLabelChecked]}>{board}</Text>
        </Pressable>
      );
    })}
  </View>;
}

const styles = StyleSheet.create({
  badge: { alignSelf: "center", width: 29, height: 26, alignItems: "center", justifyContent: "center", borderWidth: 0, borderRadius: 0, overflow: "hidden", paddingBottom: 2 },
  code: { ...theme.typography.bodySmallMedium, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  line: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3 },
  missing: { alignSelf: "flex-start", borderRadius: theme.radii.md, padding: 8, backgroundColor: theme.colors.dangerTint },
  missingSingleLine: { maxWidth: "100%", paddingHorizontal: theme.spacing[1] },
  missingText: { ...theme.typography.captionMedium, color: theme.colors.danger },
  choicePressed: { opacity: 0.8 },
  choiceDisabled: { opacity: 0.5 },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  filter: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: theme.spacing[1], paddingHorizontal: theme.spacing[2], borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: theme.radii.sm, backgroundColor: theme.colors.surface },
  compactFilter: { ...compactFilterSize, justifyContent: "center" },
  filterChecked: { borderColor: theme.colors.action, backgroundColor: theme.colors.actionTint },
  filterCheckbox: { width: 14, height: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: 3 },
  filterCheckboxChecked: { borderColor: theme.colors.actionAccent, backgroundColor: theme.colors.actionFill },
  filterLabel: { ...theme.typography.captionMedium, color: theme.colors.text },
  filterLabelChecked: { color: theme.colors.action },
});
