import { Fragment, useEffect, useRef, useState, type ComponentRef } from "react";
import { StyleSheet, Text, View, type TextInput } from "react-native";
import { Bold, Italic, List, ListOrdered } from "lucide-react-native";
import { theme } from "@hotel/design";
import { editGuestTerms, parseGuestTerms, type GuestTermsFormat, type GuestTermsRun, type GuestTermsSelection } from "@hotel/templates";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { Field, uiStyles } from "./ui";

const MAX_LENGTH = 5_000;
const tools = [
  { format: "bold", label: "Bold", Icon: Bold },
  { format: "italic", label: "Italic", Icon: Italic },
  { format: "bullet", label: "Bulleted list", Icon: List },
  { format: "number", label: "Numbered list", Icon: ListOrdered },
] as const;

export function GuestTermsField({ value, onChangeText, disabled }: { value: string; onChangeText: (value: string) => void; disabled: boolean }) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const selection = useRef<GuestTermsSelection | null>(null);
  const [nextSelection, setNextSelection] = useState<GuestTermsSelection>();
  const [tooLong, setTooLong] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const hasTerms = Boolean(value.trim());

  useEffect(() => {
    if (nextSelection) setNextSelection(undefined);
  }, [nextSelection]);

  function applyFormat(format: GuestTermsFormat) {
    const result = editGuestTerms(value, selection.current ?? { start: value.length, end: value.length }, format);
    setTooLong(result.value.length > MAX_LENGTH);
    if (result.value.length > MAX_LENGTH) return;
    input.current?.focus();
    selection.current = result.selection;
    setNextSelection(result.selection);
    onChangeText(result.value);
  }

  const toolbar = <View style={styles.toolbar}>
    {tools.map(({ format, label, Icon }) => <Pressable
      key={format}
      signalAction="ui.GuestTermsField.format.press"
      signalPlacement="GuestTermsField.format"
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => applyFormat(format)}
      style={({ pressed }) => [styles.tool, pressed && styles.pressed, disabled && styles.disabled]}
    ><Icon size={theme.controls.actionIconSize} color={theme.colors.textSecondary} /></Pressable>)}
    <Pressable
      signalAction="ui.GuestTermsField.preview.press"
      signalPlacement="GuestTermsField.preview"
      accessibilityRole="button"
      accessibilityState={{ expanded: previewOpen && hasTerms, disabled: !hasTerms }}
      disabled={!hasTerms}
      onPress={() => setPreviewOpen((open) => !open)}
      style={({ pressed }) => [styles.tool, styles.previewButton, previewOpen && hasTerms && styles.pressed, pressed && styles.pressed, !hasTerms && styles.disabled]}
    ><Text style={styles.previewLabel}>{t("Preview")}</Text></Pressable>
  </View>;

  return <View style={styles.field}>
    <Field
      ref={input}
      label="Guest terms"
      value={value}
      onChangeText={(text) => { setTooLong(false); onChangeText(text); }}
      onSelectionChange={({ nativeEvent }) => { selection.current = nativeEvent.selection; }}
      {...(nextSelection ? { selection: nextSelection } : {})}
      toolbar={toolbar}
      multiline
      numberOfLines={6}
      maxLength={MAX_LENGTH}
      editable={!disabled}
      style={styles.input}
      placeholder={t("Availability is confirmed by the hotel…")}
      error={tooLong ? t("Guest terms must be 5,000 characters or fewer.") : undefined}
      helper={t("Select text to format, then use Preview to check how it will look.")}
    />
    {previewOpen && hasTerms ? <GuestTermsPreview value={value.trim()} /> : null}
  </View>;
}

function renderRuns(runs: GuestTermsRun[]) {
  return runs.map(({ text, bold, italic }, index) => <Text key={index} style={[bold && styles.bold, italic && styles.italic]}>{text}</Text>);
}

function GuestTermsPreview({ value }: { value: string }) {
  return <View style={[uiStyles.card, styles.preview]}>
    {parseGuestTerms(value).map(({ kind, lines }, blockIndex) => kind === "text"
      ? <Text key={blockIndex} style={styles.previewText}>
        {lines.map(({ runs }, index) => <Fragment key={index}>{index > 0 ? "\n" : ""}{renderRuns(runs)}</Fragment>)}
      </Text>
      : <View key={blockIndex} accessibilityRole="list" style={styles.list}>
        {lines.map(({ runs, number }, index) => <View key={index} accessibilityRole="listitem" style={styles.listItem}>
          <Text style={styles.previewText}>{number === undefined ? "•" : `${number}.`}</Text>
          <Text style={[styles.previewText, styles.listText]}>{renderRuns(runs)}</Text>
        </View>)}
      </View>)}
  </View>;
}

const styles = StyleSheet.create({
  field: { gap: theme.spacing[2] },
  toolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing[1] },
  tool: { minWidth: theme.controls.minTarget, minHeight: theme.controls.minTarget, borderRadius: theme.radii.sm, alignItems: "center", justifyContent: "center" },
  previewButton: { marginStart: "auto", paddingHorizontal: theme.spacing[2] },
  previewLabel: { ...theme.typography.button, color: theme.colors.action },
  pressed: { backgroundColor: theme.colors.actionTint },
  disabled: { opacity: 0.48 },
  input: { minHeight: 116 },
  preview: { gap: theme.spacing[1] },
  previewText: { ...theme.typography.bodySmall, color: theme.colors.text },
  bold: { fontFamily: theme.typography.h1.fontFamily },
  italic: { fontStyle: "italic" },
  list: { gap: theme.spacing[1] },
  listItem: { flexDirection: "row", paddingStart: theme.spacing[2], gap: theme.spacing[2] },
  listText: { flex: 1 },
});
