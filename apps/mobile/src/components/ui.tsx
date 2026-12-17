import { TextInput } from "../monitoring/controls";
import { t, translateLabel } from "../i18n";
import type { ComponentRef, ReactNode, Ref } from "react";
import { ActivityIndicator, StyleSheet, Text, type TextInputProps, View, type ViewStyle } from "react-native";
import { NavigationLink } from "./NavigationLink";
import { Pressable } from "@/monitoring/Pressable";
import { AlertCircle, CheckCircle2, Clock3, Info, type LucideIcon } from "lucide-react-native";
import { theme } from "@hotel/design";
import { actionStyles } from "./actionStyles";
import { Tooltip } from "./Tooltip";

type ButtonProps = {
  href?: string;
  children: ReactNode;
  onPress: () => void;
  variant?: "primary" | "secondary" | "tertiary" | "create" | "danger";
  size?: "default" | "compact";
  disabled?: boolean;
  loading?: boolean;
  icon?: LucideIcon;
  accessibilityHint?: string;
  signalPlacement?: string;
  signalAction?: string;
};

export function Button({
  href,
  children,
  onPress,
  variant = "primary",
  size = "default",
  disabled = false,
  loading = false,
  icon: Icon,
  accessibilityHint,
  signalPlacement = "ui.Button",
  signalAction = "ui.button.press",
}: ButtonProps) {
  const blocked = disabled || loading;
  const color = variant === "danger" ? theme.colors.onStrong
    : variant === "primary" || variant === "create" ? theme.colors.onAction : theme.colors.action;
  return (
    <NavigationLink href={href} signalPlacement={signalPlacement} signalAction={signalAction}
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked, busy: loading }}
      accessibilityHint={accessibilityHint}
      disabled={blocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && styles.buttonPrimary,
        variant === "secondary" && styles.buttonSecondary,
        variant === "tertiary" && styles.buttonTertiary,
        variant === "create" && styles.buttonCreate,
        variant === "danger" && styles.buttonDanger,
        size === "compact" && styles.buttonCompact,
        pressed && !blocked && (variant === "create" ? styles.createPressed : styles.buttonPressed),
        blocked && styles.buttonDisabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <View style={styles.buttonContent}>
          {Icon ? (
            <Icon
              size={size === "compact" ? theme.controls.helperIconSize : theme.controls.actionIconSize}
              strokeWidth={2}
              color={color}
            />
          ) : null}
          <Text
            style={[
              styles.buttonLabel,
              variant === "create" && styles.buttonCreateLabel,
              { color },
            ]}
          >
            {translateLabel(children)}
          </Text>
        </View>
      )}
    </NavigationLink>
  );
}

type FieldProps = TextInputProps & {
  label: string;
  error?: string | undefined;
  helper?: string | undefined;
  tooltip?: string | undefined;
  toolbar?: ReactNode;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

export function Field({ label, error, helper, tooltip, toolbar, style, ...inputProps }: FieldProps) {
  const contactType = inputProps.keyboardType === "email-address" ? "email" : inputProps.keyboardType === "phone-pad" ? "tel" : undefined;
  const fieldLabel = <Text style={styles.fieldLabel}>{translateLabel(label)}</Text>;
  return (
    <View style={styles.fieldWrap}>
      {tooltip ? <View style={actionStyles.associated}>
        {fieldLabel}
        <Tooltip content={tooltip}>{({ triggerProps, visible, toggle }) => <Pressable
          signalAction="ui.Field.tooltip.press"
          signalPlacement="Field.tooltip"
          {...triggerProps}
          accessibilityRole="button"
          accessibilityLabel={t("About {{v0}}", { v0: translateLabel(label) })}
          accessibilityState={{ expanded: visible }}
          hitSlop={theme.controls.helperHitSlop}
          onPress={(event) => { event.stopPropagation(); toggle(); }}
          style={({ pressed }) => [actionStyles.helperIconButton, visible && styles.fieldTooltipActive, pressed && styles.fieldTooltipPressed]}
        >
          <Info size={theme.controls.helperIconSize} color={theme.colors.helperIcon} />
        </Pressable>}</Tooltip>
      </View> : fieldLabel}
      {toolbar}
      <TextInput signalPlacement="ui"
        {...(contactType ? { autoComplete: contactType, textContentType: contactType === "email" ? "emailAddress" : "telephoneNumber", autoCorrect: false, autoCapitalize: "none", inputMode: contactType } as const : {})}
        {...inputProps}
        accessibilityLabel={translateLabel(label)}
        accessibilityHint={error ? t(error) : helper ? t(helper) : tooltip ? t(tooltip) : undefined}
        style={[styles.field, inputProps.multiline && styles.fieldMultiline, error && styles.fieldError, style]}
        selectionColor={theme.colors.action}
      />
      {error ? <Text style={styles.errorText}>{translateLabel(error)}</Text> : null}
      {!error && helper ? <Text style={styles.helperText}>{translateLabel(helper)}</Text> : null}
    </View>
  );
}

export function SectionTitle({ children, action, icon: Icon }: { children: ReactNode; action?: ReactNode; icon?: LucideIcon }) {
  const title = <Text style={[styles.sectionTitle, Icon && styles.sectionTitleWithIcon]}>{translateLabel(children)}</Text>;
  return (
    <View style={styles.sectionTitleRow}>
      {Icon ? (
        <View style={styles.sectionTitleLeading}>
          <Icon size={20} color={theme.colors.action} aria-hidden />
          {title}
        </View>
      ) : title}
      {action}
    </View>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <View style={styles.emptyState} accessibilityRole="summary">
      <View style={styles.emptyIcon}>
        <Clock3 size={24} color={theme.colors.action} />
      </View>
      <Text style={styles.emptyTitle}>{translateLabel(title)}</Text>
      <Text style={styles.emptyDescription}>{translateLabel(description)}</Text>
    </View>
  );
}

export function InlineState({
  tone,
  children,
}: {
  tone: "success" | "warning" | "danger";
  children: ReactNode;
}) {
  const Icon = tone === "success" ? CheckCircle2 : tone === "danger" ? AlertCircle : Clock3;
  const color =
    tone === "success"
      ? theme.colors.success
      : tone === "danger"
        ? theme.colors.danger
        : theme.colors.warning;
  const backgroundColor =
    tone === "success"
      ? theme.colors.successTint
      : tone === "danger"
        ? theme.colors.dangerTint
        : theme.colors.warningTint;

  return (
    <View style={[styles.inlineState, { backgroundColor }]}>
      <Icon size={18} color={color} />
      <Text style={[styles.inlineStateText, { color }]}>{translateLabel(children)}</Text>
    </View>
  );
}

export const uiStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  content: { paddingHorizontal: theme.controls.contentInset, paddingBottom: theme.spacing[10] },
  h1: { ...theme.typography.h1, color: theme.colors.text },
  h2: { ...theme.typography.h2, color: theme.colors.text },
  h3: { ...theme.typography.h3, color: theme.colors.text },
  body: { ...theme.typography.body, color: theme.colors.textSecondary },
  caption: { ...theme.typography.caption, color: theme.colors.textMuted },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing[4],
  } satisfies ViewStyle,
});

const styles = StyleSheet.create({
  button: {
    minHeight: theme.controls.buttonHeight,
    borderRadius: theme.radii.md,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing[5],
  },
  buttonPrimary: { backgroundColor: theme.colors.actionFill },
  buttonDanger: { backgroundColor: theme.colors.danger },
  buttonCreate: { ...actionStyles.control, backgroundColor: theme.colors.actionFill },
  buttonCreateLabel: { ...actionStyles.label },
  createPressed: { opacity: 0.7 },
  buttonSecondary: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.action,
  },
  buttonTertiary: { backgroundColor: "transparent", minHeight: theme.controls.minTarget },
  buttonCompact: { minHeight: theme.controls.minTarget, paddingHorizontal: theme.spacing[3] },
  buttonPressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  buttonDisabled: { opacity: 0.48 },
  buttonContent: { flexDirection: "row", alignItems: "center", gap: theme.controls.helperGap },
  buttonLabel: theme.typography.button,
  fieldWrap: { gap: theme.spacing[2] },
  fieldLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1 },
  fieldTooltipActive: { backgroundColor: theme.colors.actionTint },
  fieldTooltipPressed: { opacity: 0.7 },
  field: {
    minHeight: theme.controls.inputHeight,
    borderRadius: theme.radii.md,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing[4],
  },
  fieldMultiline: { minHeight: 76 },
  fieldError: { borderWidth: 2, borderColor: theme.colors.danger },
  errorText: { ...theme.typography.captionMedium, color: theme.colors.danger },
  helperText: { ...theme.typography.caption, color: theme.colors.textMuted },
  sectionTitleRow: {
    minHeight: theme.controls.minTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: { ...theme.typography.h4, color: theme.colors.text },
  sectionTitleLeading: { flexDirection: "row", alignItems: "center", flex: 1, gap: theme.spacing[2] },
  sectionTitleWithIcon: { flexShrink: 1 },
  emptyState: {
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing[6],
    paddingVertical: theme.spacing[8],
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: theme.radii.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.actionTint,
    marginBottom: theme.spacing[3],
  },
  emptyTitle: { ...theme.typography.h4, color: theme.colors.text, textAlign: "center" },
  emptyDescription: {
    ...theme.typography.bodySmall,
    color: theme.colors.textSecondary,
    textAlign: "center",
    marginTop: theme.spacing[2],
  },
  inlineState: {
    minHeight: theme.controls.minTarget,
    borderRadius: theme.radii.md,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  inlineStateText: { ...theme.typography.bodySmallMedium, flex: 1 },
});
