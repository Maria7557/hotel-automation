import { useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Trash2 } from "lucide-react-native";
import { requestDeletionFiltersSchema, type RequestDeletionFilters, type RequestDeletionPreview } from "@hotel/contracts";
import { formatPickerDay, theme } from "@hotel/design";
import { ApiError, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { SelectField } from "../components/SelectField";
import { Button, InlineState, uiStyles } from "../components/ui";
import { locale, t } from "../i18n";
import { monitoredAction } from "../monitoring/actions";
import { OfferDialog } from "./OfferActionDialog";

type StatusFilter = RequestDeletionFilters["status"];
type Props = {
  target: { ids: string[] } | { status: StatusFilter };
  statusLabels: Record<Exclude<StatusFilter, "all">, string>;
  demo: boolean;
  onClose: () => void;
  onDeleted: (count: number) => void;
};

export function RequestBulkDeleteModal({ target, statusLabels, demo, onClose, onDeleted }: Props) {
  const [status, setStatus] = useState<StatusFilter>("status" in target ? target.status : "all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [plan, setPlan] = useState<{ filters: RequestDeletionFilters; preview: RequestDeletionPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const count = "ids" in target ? target.ids.length : plan?.preview.count;
  const confirming = count !== undefined && count > 0;
  const confirmationTitle = count === 1 ? t("Delete 1 request?") : t("Delete {{v0}} requests?", { v0: count ?? 0 });

  const review = monitoredAction("action.RequestBulkDeleteModal.review", "RequestBulkDeleteModal.review", async (scope) => {
    if (pending.current) return;
    const result = requestDeletionFiltersSchema.safeParse({ status, receivedFrom: from || undefined, receivedTo: to || undefined });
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
      const deleted = await scopedApiClient(scope).deleteRequests(input, { demo });
      onDeleted(deleted);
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
          ? <Button signalPlacement="RequestBulkDeleteModal.confirm" variant="danger" icon={Trash2} loading={busy} onPress={() => void remove()}>{t(count === 1 ? "Delete request" : "Delete requests")}</Button>
          : <Button signalPlacement="RequestBulkDeleteModal.review" loading={busy} onPress={() => void review()}>{t("Review matches")}</Button>}
      </>}>
        {confirming ? <>
          <Text style={uiStyles.body}>{t("This permanently deletes the requests and their offers. Existing proposal links will stop working.")}</Text>
          {plan ? <View style={styles.filterSummary}>
            <Text style={uiStyles.body}>{t(plan.filters.status === "all" ? "All statuses" : statusLabels[plan.filters.status])}</Text>
            {plan.filters.receivedFrom ? <Text style={uiStyles.body}>{t("Received from")} {formatPickerDay(plan.filters.receivedFrom, locale())}</Text> : null}
            {plan.filters.receivedTo ? <Text style={uiStyles.body}>{t("Received through")} {formatPickerDay(plan.filters.receivedTo, locale())}</Text> : null}
            <Text style={uiStyles.body}>{t("This includes matches across all pages.")}</Text>
          </View> : null}
        </> : <>
          <Text style={uiStyles.body}>{t("Filter by the dates requests were received in the hotel’s time zone, by request status, or both.")}</Text>
          <View style={styles.dates}>
            <View style={styles.date}><FilterDateField label={t("Received from")} value={from} disabled={busy} onChange={(value) => { setFrom(value); resetPreview(); }} /></View>
            <View style={styles.date}><FilterDateField label={t("Received through")} value={to} initialDate={from} disabled={busy} onChange={(value) => { setTo(value); resetPreview(); }} /></View>
          </View>
          <SelectField label={t("Request status")} value={status} disabled={busy}
            options={[{ value: "all", label: t("All statuses") }, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label: t(label) }))]}
            onChange={(value) => { setStatus(value as StatusFilter); resetPreview(); }} />
          {plan ? <InlineState tone="warning">{t("No deletable requests match these filters.")}</InlineState> : null}
        </>}
        {skipped > 0 ? <Text style={uiStyles.body}>{t("Protected or sending requests kept: {{v0}}", { v0: skipped })}</Text> : null}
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
});
