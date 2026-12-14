import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronUp, Languages, Trash2 } from "lucide-react-native";
import { DEFAULT_GUEST_LANGUAGE, type RoomNameTranslations, type TemplateLanguage } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { t } from "../i18n";
import { templateLanguageOptions } from "../i18n/template-languages";
import { Pressable } from "../monitoring/Pressable";
import { SelectField } from "./SelectField";
import { Field, uiStyles } from "./ui";

type Props = {
  roomName: string;
  value: RoomNameTranslations;
  onChange: (names: RoomNameTranslations) => void;
  disabled: boolean;
};

export function RoomNameTranslationFields({ roomName, value, onChange, disabled }: Props) {
  const [expanded, setExpanded] = useState(false);
  const options = templateLanguageOptions();
  const available = options.filter((option) => value[option.value] === undefined);
  const languages = Object.keys(value) as TemplateLanguage[];
  const labels = new Map(options.map((option) => [option.value, option.label]));
  const summary = languages.filter((language) => value[language]?.trim()).map((language) => labels.get(language)).join(", ");
  const fallback = value[DEFAULT_GUEST_LANGUAGE]?.trim() || roomName.trim();
  const Chevron = expanded ? ChevronUp : ChevronDown;

  function remove(language: TemplateLanguage) {
    const next = { ...value };
    delete next[language];
    onChange(next);
  }

  return <View style={styles.group}>
    <Pressable signalAction="ui.RoomNameTranslationFields.toggle.press" signalPlacement="RoomNameTranslationFields.toggle"
      accessibilityRole="button" accessibilityState={{ expanded, disabled }} disabled={disabled}
      onPress={() => setExpanded(!expanded)} style={styles.toggle}>
      <Languages size={18} color={theme.colors.action} />
      <View style={styles.field}>
        <Text style={styles.title}>{t("Room name translations")}</Text>
        {!expanded && summary ? <Text style={uiStyles.caption} numberOfLines={1}>{summary}</Text> : null}
      </View>
      <Chevron size={20} color={theme.colors.action} />
    </Pressable>
    {expanded ? <>
      <Text style={uiStyles.caption}>{t("For missing translations, guests see the Italian name or, if that’s blank, the room name above.")}</Text>
      {languages.map((language) => {
        const label = labels.get(language) ?? language;
        return <View key={language} style={styles.row}>
          <View style={styles.field}>
            <Field label={label} value={value[language]} placeholder={fallback} maxLength={160}
              editable={!disabled} autoFocus={value[language] === ""} autoCorrect={false}
              onChangeText={(text) => onChange({ ...value, [language]: text })} />
          </View>
          <Pressable signalAction="ui.RoomNameTranslationFields.remove.press" signalPlacement="RoomNameTranslationFields.remove"
            accessibilityRole="button" accessibilityLabel={t("Remove translation · {{language}}", { language: label })}
            disabled={disabled} onPress={() => remove(language)} style={styles.remove}>
            <Trash2 size={18} color={theme.colors.textSecondary} />
          </Pressable>
        </View>;
      })}
      {available.length ? <SelectField label={t("Add translation")} value="" disabled={disabled}
        options={[{ value: "", label: t("Choose a language") }, ...available]}
        onChange={(language) => { if (language) onChange({ ...value, [language]: "" }); }} /> : null}
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: theme.spacing[3] },
  toggle: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2], minHeight: theme.controls.minTarget },
  title: { ...theme.typography.bodySmallMedium, color: theme.colors.action },
  row: { flexDirection: "row", alignItems: "flex-end", gap: theme.spacing[1] },
  field: { flex: 1, minWidth: 0 },
  remove: { width: theme.controls.minTarget, height: theme.controls.inputHeight, alignItems: "center", justifyContent: "center" },
});
