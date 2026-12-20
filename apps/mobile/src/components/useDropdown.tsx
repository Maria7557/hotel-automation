import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";
import { fieldDropdown, pickerDropdown, type DropdownPosition } from "../calendar/picker-dropdown";
import { Pressable } from "../monitoring/Pressable";
import { DropdownLayer } from "./DropdownLayer";

export function useDropdown({ menuWidth, offset = 0, fieldHeight }: { menuWidth?: number; offset?: number; fieldHeight?: number }) {
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<DropdownPosition | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    let active = true;
    trigger.current?.measureInWindow((x, y, w, h) => {
      if (!active) return;
      const anchor = { x, y: y + offset, width: w, height: h };
      const viewport = { width, height };
      setPosition(fieldHeight === undefined ? pickerDropdown(anchor, viewport, menuWidth) : fieldDropdown(anchor, viewport, fieldHeight));
    });
    return () => { active = false; };
  }, [open, width, height, menuWidth, offset, fieldHeight]);

  const dismiss = useCallback(() => {
    setOpen(false);
    setPosition(null);
  }, []);
  const close = useCallback(() => {
    dismiss();
    const anchor = trigger.current;
    if (typeof HTMLElement !== "undefined" && anchor instanceof HTMLElement) anchor.focus({ preventScroll: true });
    else anchor?.focus();
  }, [dismiss]);

  function popup(render: (position: DropdownPosition, close: () => void) => ReactNode) {
    if (!open || !position) return null;
    return <DropdownLayer trigger={trigger} close={close} dismiss={dismiss}>{render(position, close)}</DropdownLayer>;
  }

  return { trigger, open, toggle: () => open ? close() : setOpen(true), popup };
}
