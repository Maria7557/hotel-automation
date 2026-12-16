import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowLeft, ArrowRight, UserRound } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { HotelProfile } from "../api/types";
import { hotelToday } from "../calendar/date-label";
import { actionStyles } from "../components/actionStyles";
import { DetailLink } from "../components/DetailLink";
import { RequestCard } from "../components/RequestCard";
import { useRequestClient } from "../components/RequestClientStatus";
import { Button, EmptyState, InlineState, uiStyles } from "../components/ui";
import { t, translateLabel } from "../i18n";
import { RefreshControl } from "../monitoring/controls";
import { Pressable } from "../monitoring/Pressable";
import { CancelBooking } from "../requests/CancelBooking";
import { useReservation } from "../requests/use-reservation";

type Props = {
  id: string;
  hotel: HotelProfile;
  demo: boolean;
  onBack: () => void;
  onChanged: () => void;
  onOpenClient: (id: string) => void;
  onOpenRequest: (id: string) => void;
};

export function ScheduleItemScreen({ id, hotel, demo, onBack, onChanged, onOpenClient, onOpenRequest }: Props) {
  const { request, loading, error, reload } = useReservation(id, demo);
  const stay = request?.status === "booked" ? request : null;
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content}
    refreshControl={<RefreshControl signalPlacement="ScheduleItem" refreshing={loading && !!stay} onRefresh={reload} tintColor={theme.colors.action} />}>
    <View style={styles.heading}>
      <Pressable signalPlacement="ScheduleItem.back" accessibilityRole="button" accessibilityLabel={t("Back")}
        onPress={onBack} style={actionStyles.iconButton}>
        <ArrowLeft size={theme.controls.actionIconSize} color={theme.colors.text} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>{t("Stay details")}</Text>
      {stay ? <StayActions id={stay.id} onOpenClient={onOpenClient} onOpenRequest={onOpenRequest} /> : null}
    </View>
    {loading && !stay ? <ActivityIndicator color={theme.colors.action} /> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {!loading && request?.status === "cancelled" ? <>
      <InlineState tone="warning">{t("This booking has been cancelled.")}</InlineState>
      <Button signalPlacement="ScheduleItem.reservation" variant="secondary" onPress={() => onOpenRequest(id)}>{t("View reservation")}</Button>
    </> : !loading && !stay ? <>
      <EmptyState title={t("Reservation unavailable")} description={t("Try again or go back to the schedule.")} />
      <Button signalPlacement="ScheduleItem.retry" onPress={reload}>{t("Try again")}</Button>
    </> : null}
    {stay ? <RequestCard variant="stay" today={hotelToday(hotel.timezone)} request={stay} hotel={hotel} demo={demo} onOpenClient={onOpenClient}>
      <CancelBooking request={stay} demo={demo} disabled={loading} onCancelled={() => { onChanged(); onBack(); }} />
    </RequestCard> : null}
  </ScrollView>;
}

function StayActions({ id, onOpenClient, onOpenRequest }: Pick<Props, "id" | "onOpenClient" | "onOpenRequest">) {
  const { clientId } = useRequestClient(id);
  return <View style={styles.actions}>
    {clientId ? <DetailLink kind="client" id={clientId} label={t("View client")}
      onOpen={() => onOpenClient(clientId)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <UserRound size={theme.controls.helperIconSize} color={theme.colors.action} />
      <Text style={styles.linkText}>{t("View client")}</Text>
    </DetailLink> : null}
    <DetailLink kind="reservation" id={id} label={t("View reservation")}
      onOpen={() => onOpenRequest(id)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <Text style={styles.linkText}>{t("View reservation")}</Text>
      <ArrowRight size={theme.controls.helperIconSize} color={theme.colors.action} />
    </DetailLink>
  </View>;
}

const styles = StyleSheet.create({
  content: { alignSelf: "center", width: "100%", maxWidth: 800, padding: theme.controls.contentInset, paddingBottom: theme.spacing[8], gap: theme.spacing[6] },
  heading: actionStyles.row,
  title: { ...uiStyles.h3, flexGrow: 1 },
  actions: { ...actionStyles.row, maxWidth: "100%", marginLeft: "auto", gap: theme.spacing[2], justifyContent: "flex-end" },
  link: { ...actionStyles.control, paddingHorizontal: theme.spacing[2], backgroundColor: theme.colors.actionTint },
  linkText: { ...actionStyles.label, color: theme.colors.action },
  pressed: { opacity: 0.7 },
});
