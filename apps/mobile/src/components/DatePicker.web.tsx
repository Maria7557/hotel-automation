import { useLayoutEffect, useRef } from "react";
import { theme } from "@hotel/design";
import { openDatePicker } from "@hotel/design/date-picker-dialog";
import type { AppDatePickerProps } from "../calendar/picker-dropdown";
import { locale, t } from "../i18n";
import { actions } from "../monitoring/actions";

const dropdownStyles = `
  dialog.ospio-picker[data-dropdown] {
    inset:auto; margin:0; border:1px solid ${theme.colors.border}; border-radius:${theme.radii.lg}px;
    box-shadow:0 6px 24px rgba(20,30,50,.14),0 1px 4px rgba(20,30,50,.06);
  }
  dialog.ospio-picker[data-dropdown]::backdrop { background:transparent }
  dialog.ospio-picker[data-dropdown] header { display:none }
  dialog.ospio-picker[data-dropdown] .panel { padding:8px }
`;

export function DatePicker({ label, value, today, initialDate, clearable = false, dropdown, onSelect, onClose }: AppDatePickerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const callbacks = useRef({ onSelect, onClose });
  callbacks.current = { onSelect, onClose };
  const language = locale();
  useLayoutEffect(() => openDatePicker(dialog.current!, {
    label, value, today, initialDate, clearable,
    onSelect: (date) => actions.run("ui.date.change", "DatePicker.select", () => callbacks.current.onSelect(date), "manual"),
    onClose: () => actions.run("ui.control.dismiss", "DatePicker.close", () => callbacks.current.onClose(), "manual"),
  }, language, t), [label, value, today, initialDate, clearable, language]);
  return <>
    {dropdown && <style>{dropdownStyles}</style>}
    <dialog ref={dialog} data-dropdown={dropdown ? "" : undefined} style={dropdown} />
  </>;
}
