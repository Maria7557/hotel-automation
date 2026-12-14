import { colors } from "./tokens";

export type StatusColors = { color: string; backgroundColor: string; textColor?: string };

type StatusAppearance = StatusColors & { group: "action" | "done" | "payment" | "reply" };

export const requestStatusAppearance = {
  confirmation: { group: "action", color: "#7040B4", backgroundColor: "#F1EAF9" },
  deliveryFailed: { group: "action", color: "#B42332", backgroundColor: "#FDEBED" },
  reviewNeeded: { group: "action", color: "#A82363", backgroundColor: "#FCE8F1" },
  newRequest: { group: "action", color: "#D97706", backgroundColor: "#FFFFFF", textColor: "#4A4A4A" },
  waitingForPayment: { group: "payment", color: colors.status.warning, backgroundColor: colors.status.warningTint },
  bookingFinalised: { group: "done", color: colors.status.success, backgroundColor: colors.status.successTint },
  bookingCancelled: { group: "done", color: "#535C6B", backgroundColor: "#EDF0F4" },
  waitingForReply: { group: "reply", color: "#FFB000", backgroundColor: "#FFF3CC", textColor: "#202020" },
} as const satisfies Record<string, StatusAppearance>;
