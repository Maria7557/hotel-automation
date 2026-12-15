import type { ComponentRef, ReactNode, RefObject } from "react";
import { Modal, StyleSheet } from "react-native";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";

export type CalendarPopupProps = {
  trigger: RefObject<ComponentRef<typeof Pressable> | null>;
  close: () => void;
  dismiss: () => void;
  children: ReactNode;
};

export function CalendarPopupLayer({ close, children }: CalendarPopupProps) {
  return <Modal visible transparent onRequestClose={close}>
    <Pressable signalPlacement="Calendar.dismiss" accessibilityRole="button" accessibilityLabel={t("Close")}
      style={StyleSheet.absoluteFill} onPress={close} />
    {children}
  </Modal>;
}
