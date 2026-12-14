import type { ComponentProps } from "react";
import { Platform } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { shouldOpenInApp } from "../navigation/detail-href";

type Props = Omit<ComponentProps<typeof Pressable>, "onPress"> & { href?: string | undefined; onPress: () => void };

// React Native Web renders role="button" as a button even when it receives
// an href. Keep a real anchor for browser menus and modified clicks.
export function NavigationLink({ href, onPress, ...props }: Props) {
  if (Platform.OS !== "web" || !href || props.disabled) return <Pressable {...props} onPress={onPress} />;
  return <Pressable {...props} {...{ href }} accessibilityRole={props.accessibilityRole === "tab" ? "tab" : "link"}
    onPress={(event) => {
      event.stopPropagation();
      if (!shouldOpenInApp(event.nativeEvent as unknown as Parameters<typeof shouldOpenInApp>[0])) return;
      event.preventDefault();
      onPress();
    }} />;
}
