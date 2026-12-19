import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ban, Trash2 } from "lucide-react-native";
import { theme } from "@hotel/design";
import { Button, InlineState } from "../components/ui";
import { t, translateLabel } from "../i18n";

type OfferActionDialogProps = {
  step: "actions" | "delete";
  onChooseDelete: () => void;
  onDelete: () => void;
  onDeactivate?: (() => void) | undefined;
  onClose: () => void;
  inline?: boolean;
  busy?: boolean;
  error?: string | null;
};

export function OfferActionDialog({ step, onChooseDelete, onDelete, onDeactivate, onClose, inline, busy = false, error }: OfferActionDialogProps) {
  const confirmingDelete = step === "delete";
  return <OfferDialog title={t(confirmingDelete ? "Delete offer?" : "Offer actions")} inline={inline}
    actions={<>
      <Button variant="secondary" disabled={busy} signalAction="ui.OfferActionDialog.cancel.press" signalPlacement="OfferActionDialog.cancel" onPress={onClose}>{t("Cancel")}</Button>
      {confirmingDelete
        ? <Button key="confirm-delete" variant="danger" loading={busy} icon={Trash2} signalAction="ui.OfferActionDialog.confirmDelete.press" signalPlacement="OfferActionDialog.confirmDelete" onPress={onDelete}>{t("Delete")}</Button>
        : <Button key="choose-delete" variant="secondary" icon={Trash2} signalAction="ui.OfferActionDialog.chooseDelete.press" signalPlacement="OfferActionDialog.chooseDelete" onPress={onChooseDelete}>{t("Delete")}</Button>}
      {!confirmingDelete && onDeactivate ? <Button icon={Ban} signalAction="ui.OfferActionDialog.chooseDeactivate.press" signalPlacement="OfferActionDialog.chooseDeactivate" onPress={onDeactivate}>{t("Deactivate")}</Button> : null}
    </>}>
    {confirmingDelete ? <Text style={styles.body}>{t("This button will permanently remove the offer")}</Text> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
  </OfferDialog>;
}

export function DraftOfferActionDialog({ onDelete, onClose }: { onDelete: () => void; onClose: () => void }) {
  return <OfferDialog inline title={t("Remove option?")} actions={<>
    <Button variant="secondary" signalAction="ui.DraftOfferActionDialog.cancel.press" signalPlacement="DraftOfferActionDialog.cancel" onPress={onClose}>{t("Cancel")}</Button>
    <Button variant="danger" icon={Trash2} signalAction="ui.DraftOfferActionDialog.remove.press" signalPlacement="DraftOfferActionDialog.remove" onPress={onDelete}>{t("Remove option")}</Button>
  </>} />;
}

export function OfferDialog({ title, children, actions, inline }: {
  title: string; children?: ReactNode; actions: ReactNode; inline?: boolean | undefined;
}) {
  return <View style={[styles.backdrop, inline && styles.overlay]}>
    <View role="dialog" accessibilityLabel={title} accessibilityViewIsModal style={styles.sheet}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {children}
      <View style={styles.actions}>{actions}</View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(20, 30, 50, 0.35)", alignItems: "center", justifyContent: "center", padding: theme.controls.contentInset },
  overlay: { ...StyleSheet.absoluteFill, zIndex: 1 },
  sheet: { width: "100%", maxWidth: 440, backgroundColor: theme.colors.surface, borderRadius: theme.radii.lg, padding: theme.controls.contentInset, gap: theme.spacing[3] },
  title: { ...theme.typography.h3, color: theme.colors.text },
  body: { ...theme.typography.bodySmall, color: theme.colors.text },
  actions: { flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: theme.spacing[2], marginTop: theme.spacing[2] },
});
