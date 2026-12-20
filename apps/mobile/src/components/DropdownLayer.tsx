import type { ComponentRef, ReactNode, RefObject } from "react";
import { Modal, StyleSheet } from "react-native";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";

export type DropdownLayerProps = {
  trigger: RefObject<ComponentRef<typeof Pressable> | null>;
  close: () => void;
  dismiss: () => void;
  children: ReactNode;
};

export function DropdownLayer({ close, children }: DropdownLayerProps) {
  return <Modal visible transparent onRequestClose={close}>
    <Pressable signalPlacement="Dropdown.dismiss" accessibilityRole="button" accessibilityLabel={t("Close")}
      style={StyleSheet.absoluteFill} onPress={close} />
    {children}
  </Modal>;
}
