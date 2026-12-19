import { useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, Trash2 } from "lucide-react-native";
import { requestDeletionFiltersSchema, type BulkRequestDeletionResult, type DashboardQuery, type RequestDeletionFilters, type RequestDeletionPreview, type RequestStatus } from "@hotel/contracts";
import { formatPickerDay, theme } from "@hotel/design";
import { ApiError, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { selectStyles } from "../components/selectStyles";
import { Button, InlineState, uiStyles } from "../components/ui";
import { locale, t } from "../i18n";
import { monitoredAction } from "../monitoring/actions";
import { Pressable } from "../monitoring/Pressable";
import { OfferDialog } from "./OfferActionDialog";

type StatusFilter = DashboardQuery["status"];
type Props = {
  target: { ids: string[]; archiveIds?: string[] } | { status: StatusFilter };
  statusLabels: Record<RequestStatus, string>;
  demo: boolean;
  onClose: () => void;
  onDeleted: (result: BulkRequestDeletionResult) => void;
};

export function RequestBulkDeleteModal({ target, statusLabels, demo, onClose, onDeleted }: Props) {
  const [statuses, setStatuses] = useState<RequestStatus[]>(
    "status" in target && target.status !== "all" ? [target.status] : [],
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [plan, setPlan] = useState<{ filters: RequestDeletionFilters; preview: RequestDeletionPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const count = "ids" in target ? target.ids.length : plan?.preview.count;
  const confirming = count !== undefined && count > 0;
  const archivedCount = ("ids" in target ? target.archiveIds?.length : plan?.preview.archived) ?? 0;
  const deletedCount = (count ?? 0) - archivedCount;
  const confirmationTitle = archivedCount
    ? count === 1 ? t("Remove 1 request?") : t("Remove {{v0}} requests?", { v0: count ?? 0 })
    : count === 1 ? t("Delete 1 request?") : t("Delete {{v0}} requests?", { v0: count ?? 0 });

  const review = monitoredAction("action.RequestBulkDeleteModal.review", "RequestBulkDeleteModal.review", async (scope) => {
    if (pending.current) return;
    const result = requestDeletionFiltersSchema.safeParse({ statuses, receivedFrom: from || undefined, receivedTo: to || undefined });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Choose a received date or status.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    setPlan(null);
    try {
      const preview = await scopedApiClient(scope).previewRequestDeletion(result.data, { demo });
      setPlan({ filters: result.data, preview });
    } catch (error) {
      scope.fail(error);
      setError(error instanceof Error ? error.message : "Could not review matching requests. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  });

  const remove = monitoredAction("action.RequestBulkDeleteModal.remove", "RequestBulkDeleteModal.remove", async (scope) => {
    if (pending.current || !confirming) return;
    const input = "ids" in target ? target : plan && { filters: plan.filters, revision: plan.preview.revision };
    if (!input) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await scopedApiClient(scope).deleteRequests(input, { demo });
      onDeleted(result);
    } catch (error) {
      scope.fail(error);
      if (plan && error instanceof ApiError && error.code === "REQUEST_DELETION_CHANGED") setPlan(null);
      setError(error instanceof Error ? error.message : "Could not delete requests. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  });

  const close = () => { if (!pending.current) onClose(); };
  const resetPreview = () => { setError(null); setPlan(null); };
  const skipped = plan?.preview.skipped ?? 0;
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
      <OfferDialog title={confirming ? confirmationTitle : t("Delete by filters")} actions={<>
        <Button signalPlacement="RequestBulkDeleteModal.cancel" variant="secondary" disabled={busy} onPress={close}>{t("Cancel")}</Button>
        {confirming && plan ? <Button signalPlacement="RequestBulkDeleteModal.editFilters" variant="secondary" disabled={busy} onPress={resetPreview}>{t("Edit filters")}</Button> : null}
        {confirming
          ? <Button signalPlacement="RequestBulkDeleteModal.confirm" variant="danger" icon={Trash2} loading={busy} onPress={() => void remove()}>{t(archivedCount ? "Remove requests" : count === 1 ? "Delete request" : "Delete requests")}</Button>
          : <Button signalPlacement="RequestBulkDeleteModal.review" loading={busy} onPress={() => void review()}>{t("Review matches")}</Button>}
      </>}>
        {confirming ? <>
          {deletedCount ? <Text style={uiStyles.body}>{archivedCount
            ? t("Requests to permanently delete: {{v0}}. Their proposal links will stop working.", { v0: deletedCount })
            : t("This permanently deletes the requests and their offers. Existing proposal links will stop working.")}</Text> : null}
          {archivedCount ? <Text style={uiStyles.body}>{t("Archived from Requests: {{v0}}. Booking, proposal, and payment records stay available.", { v0: archivedCount })}</Text> : null}
          {plan ? <View style={styles.filterSummary}>
            <Text style={uiStyles.body}>{plan.filters.statuses.length
              ? plan.filters.statuses.map((status) => t(statusLabels[status])).join(", ")
              : t("All statuses")}</Text>
            {plan.filters.receivedFrom ? <Text style={uiStyles.body}>{t("Received from")} {formatPickerDay(plan.filters.receivedFrom, locale())}</Text> : null}
            {plan.filters.receivedTo ? <Text style={uiStyles.body}>{t("Received through")} {formatPickerDay(plan.filters.receivedTo, locale())}</Text> : null}
            <Text style={uiStyles.body}>{t("This includes matches across all pages.")}</Text>
          </View> : null}
        </> : <>
          <Text style={uiStyles.body}>{t("Filter by received date in the hotel’s time zone, one or more request statuses, or both.")}</Text>
          <View style={styles.dates}>
            <View style={styles.date}><FilterDateField label={t("Received from")} value={from} disabled={busy} onChange={(value) => { setFrom(value); resetPreview(); }} /></View>
            <View style={styles.date}><FilterDateField label={t("Received through")} value={to} initialDate={from} disabled={busy} onChange={(value) => { setTo(value); resetPreview(); }} /></View>
          </View>
          <View style={selectStyles.wrap}>
            <Text style={selectStyles.label}>{t("Request status")}</Text>
            <View style={styles.statusChoices}>
              {(["all", ...Object.keys(statusLabels)] as StatusFilter[]).map((status) => {
                const checked = status === "all" ? !statuses.length : statuses.includes(status);
                const label = t(status === "all" ? "All statuses" : statusLabels[status]);
                return <Pressable key={status} signalPlacement="RequestBulkDeleteModal.toggleStatus"
                  accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled: busy }}
                  disabled={busy} onPress={() => {
                    setStatuses((current) => status === "all" ? [] : current.includes(status)
                      ? current.filter((value) => value !== status) : [...current, status]);
                    resetPreview();
                  }}
                  style={({ pressed }) => [styles.statusChoice, checked && styles.statusChecked, pressed && styles.statusPressed]}>
                  {checked ? <Check size={16} color={theme.colors.onAction} /> : null}
                  <Text style={[styles.statusLabel, checked && styles.statusLabelChecked]}>{label}</Text>
                </Pressable>;
              })}
            </View>
          </View>
          {plan ? <InlineState tone="warning">{t("No removable requests match these filters.")}</InlineState> : null}
        </>}
        {skipped > 0 ? <Text style={uiStyles.body}>{skipped === 1
          ? t("We’ll keep 1 matching request. It has an accepted offer, a booking or payment record, or a message being sent.")
          : t("We’ll keep {{v0}} matching requests. Each has an accepted offer, a booking or payment record, or a message being sent.", { v0: skipped })}</Text> : null}
        {error ? <InlineState tone="danger">{t(error)}</InlineState> : null}
      </OfferDialog>
    </ScrollView>
  </Modal>;
}

const styles = StyleSheet.create({
  modalContent: { flexGrow: 1 },
  filterSummary: { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.md, padding: theme.spacing[3], gap: theme.spacing[1] },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  date: { flex: 1, minWidth: 120 },
  statusChoices: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  statusChoice: { minHeight: theme.controls.minTarget, maxWidth: "100%", flexDirection: "row", alignItems: "center",
    gap: theme.spacing[1], paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[1],
    borderRadius: theme.radii.pill, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  statusChecked: { backgroundColor: theme.colors.actionFill, borderColor: theme.colors.actionAccent },
  statusLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary, flexShrink: 1 },
  statusLabelChecked: { color: theme.colors.onAction },
  statusPressed: { opacity: 0.65 },
});
