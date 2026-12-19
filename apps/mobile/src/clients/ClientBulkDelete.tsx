import { useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Trash2 } from "lucide-react-native";
import type { ClientDeletionPreview, ClientDeletionQuery } from "@hotel/contracts";
import { ApiError, scopedApiClient } from "../api/client";
import { Button, InlineState, uiStyles } from "../components/ui";
import { t, translateLabel } from "../i18n";
import { monitoredAction } from "../monitoring/actions";
import { OfferDialog } from "../requests/OfferActionDialog";
import { demoDeleteClients, demoPreviewClientDeletion } from "./demo";

type Props = {
  query: ClientDeletionQuery;
  demo: boolean;
  disabled: boolean;
  onDeleted: (count: number) => void;
};

export function ClientBulkDelete({ query, demo, disabled, onDeleted }: Props) {
  const [target, setTarget] = useState<ClientDeletionQuery | null>(null);
  const [preview, setPreview] = useState<ClientDeletionPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);

  const review = monitoredAction("action.ClientBulkDelete.review", "ClientBulkDelete.review", async (scope, targetQuery: ClientDeletionQuery) => {
    if (pending.current) return;
    pending.current = true;
    setTarget(targetQuery);
    setPreview(null);
    setError(null);
    setBusy(true);
    try {
      const result = demo ? demoPreviewClientDeletion(targetQuery) : await scopedApiClient(scope).previewClientDeletion(targetQuery);
      setPreview(result);
    } catch (error) {
      scope.fail(error);
      setError("Could not review matching contacts. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  });

  const remove = monitoredAction("action.ClientBulkDelete.remove", "ClientBulkDelete.remove", async (scope) => {
    if (!target || !preview?.count || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = demo ? demoDeleteClients(target, preview.revision) : await scopedApiClient(scope).deleteClients(target, preview.revision);
      if (!result) throw new ApiError("CLIENT_DELETION_CHANGED", "Matching contacts changed. Review the matches again.", 409);
      setTarget(null);
      onDeleted(result.deleted);
    } catch (error) {
      scope.fail(error);
      if (error instanceof ApiError && error.code === "CLIENT_DELETION_CHANGED") {
        setPreview(null);
        setError("Matching contacts changed. Review the matches again.");
      } else {
        setError("Could not delete contacts. Try again.");
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  });

  const close = () => { if (!pending.current) setTarget(null); };
  const count = preview?.count ?? 0;
  const title = count === 1 ? t("Delete 1 contact?") : count > 1 ? t("Delete {{v0}} contacts?", { v0: count }) : t("Delete by filters");

  return <View>
    <Button signalPlacement="ClientBulkDelete.open" variant="tertiary" size="compact" icon={Trash2} disabled={disabled}
      onPress={() => void review(query)}>{t("Delete by filters")}</Button>
    {target ? <Modal visible transparent animationType="fade" onRequestClose={close}>
      <ScrollView contentContainerStyle={styles.modalContent}>
        <OfferDialog title={title} actions={<>
          <Button signalPlacement="ClientBulkDelete.cancel" variant="secondary" disabled={busy} onPress={close}>{t("Cancel")}</Button>
          {count > 0 ? <Button signalPlacement="ClientBulkDelete.confirm" variant="danger" icon={Trash2} loading={busy}
            onPress={() => void remove()}>{t(count === 1 ? "Delete contact" : "Delete contacts")}</Button>
            : !preview ? <Button signalPlacement="ClientBulkDelete.review" loading={busy} onPress={() => void review(target)}>{t("Review matches")}</Button> : null}
        </>}>
          {count > 0 ? <>
            <Text style={uiStyles.body}>{t("This permanently deletes matching contact records. Their requests and bookings stay available.")}</Text>
            <Text style={uiStyles.body}>{t("This includes matches across all pages.")}</Text>
          </> : preview ? <InlineState tone="warning">{t("No contacts match the current search and filters.")}</InlineState> : null}
          {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
        </OfferDialog>
      </ScrollView>
    </Modal> : null}
  </View>;
}

const styles = StyleSheet.create({ modalContent: { flexGrow: 1 } });
