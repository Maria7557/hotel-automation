import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text } from "react-native";
import { Ban } from "lucide-react-native";
import { MAX_CANCELLATION_NOTE_LENGTH } from "@hotel/contracts";
import { scopedApiClient } from "../api/client";
import type { HotelRequest } from "../api/types";
import { Button, Field, InlineState, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { monitoredAction } from "../monitoring/actions";
import { OfferDialog } from "./OfferActionDialog";
import { formatStay } from "./presentation";

type Props = {
  request: HotelRequest;
  demo: boolean;
  disabled: boolean;
  onCancelled: (updated: HotelRequest) => void;
};

export function CancelBooking({ request, demo, disabled, onCancelled }: Props) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (request.status !== "booked") return null;

  function close() {
    if (saving) return;
    setOpen(false);
    setNote("");
    setFailed(false);
  }
  const confirm = monitoredAction("action.CancelBooking.confirm", "CancelBooking.confirm", async (scope) => {
    if (!note.trim() || disabled || saving) return;
    setFailed(false);
    setSaving(true);
    try {
      const updated = await scopedApiClient(scope).cancelBooking(request.id, note, { demo });
      setOpen(false);
      onCancelled(updated);
    } catch (error) {
      scope.fail(error);
      setFailed(true);
    } finally { setSaving(false); }
  });

  return <>
    <Button signalPlacement="CancelBooking.open" icon={Ban} variant="secondary" disabled={disabled}
      onPress={() => setOpen(true)}>{t("Cancel booking")}</Button>
    {open ? <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <OfferDialog title={t("Cancel booking #{{v0}}?", { v0: request.reservationNumber })} actions={<>
            <Button signalPlacement="CancelBooking.keep" variant="secondary" disabled={saving} onPress={close}>{t("Keep booking")}</Button>
            <Button signalPlacement="CancelBooking.confirm" variant="danger" loading={saving}
              disabled={disabled || !note.trim()} onPress={() => void confirm()}>{t("Confirm cancellation")}</Button>
          </>}>
            <Text style={uiStyles.body}>{request.guestName} · {formatStay(request.checkIn, request.checkOut)}</Text>
            <Text style={uiStyles.body}>{t("This removes the stay from the schedule and releases the room. No refund or guest message will be sent.")}</Text>
            <Field label={t("Cancellation note (required)")} helper={t("Only hotel staff can see this note.")}
              value={note} onChangeText={setNote} multiline maxLength={MAX_CANCELLATION_NOTE_LENGTH} editable={!saving} />
            {failed ? <InlineState tone="danger">{t("Could not cancel the booking. Try again.")}</InlineState> : null}
          </OfferDialog>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal> : null}
  </>;
}
