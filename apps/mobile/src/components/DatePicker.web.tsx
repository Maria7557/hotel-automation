import { useLayoutEffect, useRef } from "react";
import { theme } from "@hotel/design";
import { openDatePicker } from "@hotel/design/date-picker-dialog";
import type { AppDatePickerProps } from "../calendar/picker-dropdown";
import { locale, t } from "../i18n";
import { actions } from "../monitoring/actions";

const dropdownStyles = `
  dialog.ospio-picker[data-dropdown] {
    inset:auto; margin:0; pointer-events:auto; overflow:auto;
    border:1px solid ${theme.colors.border}; border-radius:${theme.radii.lg}px;
    box-shadow:0 6px 24px rgba(20,30,50,.14),0 1px 4px rgba(20,30,50,.06);
  }
  dialog.ospio-picker[data-dropdown] header { display:none }
  dialog.ospio-picker[data-dropdown] .panel { padding:8px }
  .ospio-picker .following-title {
    display:flex; align-items:center; justify-content:center; min-height:44px;
    font:18px/24px Inter_600SemiBold,Inter,system-ui,sans-serif; text-transform:capitalize;
  }
  .ospio-picker .months.paired { display:grid; gap:12px }
  @media (min-width: 680px) {
    .ospio-picker .months.paired { position:relative; grid-template-columns:repeat(2,minmax(0,1fr)) }
    .ospio-picker .months.paired nav::after { content:""; flex:0 0 44px }
    .ospio-picker .months.paired nav button:last-child { position:absolute; top:0; right:0 }
    .ospio-picker .months.paired .following-title { padding-inline:44px }
  }
`;

const desktopCellStyles = `
  @media (min-width: 700px) {
    .ospio-picker[data-staff-picker] .weekdays,
    .ospio-picker[data-staff-picker] .cells {
      grid-template-columns: repeat(7, 44px);
      justify-content: start;
      min-height: 0;
    }
    .ospio-picker[data-staff-picker] .cells.choices { grid-template-columns: repeat(3, 64px) }
    .ospio-picker[data-staff-picker] .cells button { height: 44px }
    .ospio-picker[data-staff-picker] .cells.choices button { height: 64px }
  }
`;

export function DatePicker({ label, value, today, initialDate, clearable = false, showNextMonth, dropdown, onSelect, onClose }: AppDatePickerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const callbacks = useRef({ onSelect, onClose });
  callbacks.current = { onSelect, onClose };
  const language = locale();
  useLayoutEffect(() => openDatePicker(dialog.current!, {
    label, value, today, initialDate, clearable, ...(showNextMonth && { showNextMonth }),
    onSelect: (date) => actions.run("ui.date.change", "DatePicker.select", () => callbacks.current.onSelect(date), "manual"),
    onClose: () => actions.run("ui.control.dismiss", "DatePicker.close", () => callbacks.current.onClose(), "manual"),
  }, language, t), [label, value, today, initialDate, clearable, showNextMonth, language]);
  return <>
    <style>{desktopCellStyles}</style>
    {dropdown && <style>{dropdownStyles}</style>}
    <dialog ref={dialog} data-staff-picker="" data-dropdown={dropdown ? "" : undefined} style={dropdown} />
  </>;
}
