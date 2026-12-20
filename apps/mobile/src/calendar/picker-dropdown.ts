import type { DatePickerProps } from "@hotel/design";

type Rect = { x: number; y: number; width: number; height: number };
const inset = 8;
const gap = 6;

// Keep the popup inside the viewport, including when the toolbar wraps.
export function pickerDropdown(anchor: Rect, viewport: Pick<Rect, "width" | "height">, preferredWidth = 336) {
  const width = Math.min(preferredWidth, viewport.width - 2 * inset);
  const center = anchor.x + anchor.width / 2;
  const left = Math.max(inset, Math.min(center - width / 2, viewport.width - width - inset));
  const top = Math.max(inset, anchor.y + anchor.height + gap);
  return { left, top, width, maxHeight: viewport.height - top - inset };
}

export function fieldDropdown(anchor: Rect, viewport: Pick<Rect, "width" | "height">, maxHeight: number) {
  const below = pickerDropdown(anchor, viewport, anchor.width);
  const bottom = viewport.height - anchor.y + gap;
  const above = viewport.height - bottom - inset;
  if (below.maxHeight < maxHeight && above > below.maxHeight) {
    return { left: below.left, width: below.width, bottom, maxHeight: Math.min(maxHeight, above) };
  }
  return { ...below, maxHeight: Math.min(maxHeight, below.maxHeight) };
}

export type DropdownPosition = ReturnType<typeof pickerDropdown> | ReturnType<typeof fieldDropdown>;
export type AppDatePickerProps = DatePickerProps & { dropdown?: DropdownPosition };
