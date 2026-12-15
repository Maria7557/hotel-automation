import type { DatePickerProps } from "@hotel/design";

type Rect = { x: number; y: number; width: number; height: number };

// Keep the popup inside the viewport, including when the toolbar wraps.
export function pickerDropdown(anchor: Rect, viewport: Pick<Rect, "width" | "height">, preferredWidth = 336) {
  const inset = 8;
  const gap = 6;
  const width = Math.min(preferredWidth, viewport.width - 2 * inset);
  const center = anchor.x + anchor.width / 2;
  const left = Math.max(inset, Math.min(center - width / 2, viewport.width - width - inset));
  const top = Math.max(inset, anchor.y + anchor.height + gap);
  return { left, top, width, maxHeight: viewport.height - top - inset };
}

export type AppDatePickerProps = DatePickerProps & { dropdown?: ReturnType<typeof pickerDropdown> };
