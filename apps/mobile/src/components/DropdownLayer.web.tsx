import { useLayoutEffect, useRef } from "react";
import type { DropdownLayerProps } from "./DropdownLayer";

// A modal backdrop would consume the first click on the next toolbar control.
export function DropdownLayer({ trigger, close, dismiss, children }: DropdownLayerProps) {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = layer.current!;
    const anchor = trigger.current;
    // The top layer sits above sticky calendar headers and page-level errors.
    panel.showPopover?.();
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && (panel.contains(target) || (anchor instanceof Node && anchor.contains(target)))) return;
      dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === "keyup") close();
    };
    const selected = panel.querySelector<HTMLElement>('[aria-checked="true"], [aria-selected="true"], [autofocus]');
    selected?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("scroll", outside, true);
    document.addEventListener("keydown", escape, true);
    document.addEventListener("keyup", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("scroll", outside, true);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("keyup", escape, true);
      panel.hidePopover?.();
    };
  }, [trigger, close, dismiss]);

  return <div ref={layer} popover="manual" style={{
    position: "fixed", inset: 0, width: "100%", height: "100%", margin: 0, padding: 0,
    border: 0, background: "transparent", pointerEvents: "none", zIndex: 1000,
  }}>
    {children}
  </div>;
}
