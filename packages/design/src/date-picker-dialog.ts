import { localToday, movePicker, pickerStart, pickerView, type DatePickerProps, type PickerLevel } from "./date-picker";
import { theme } from "./theme";
export { formatPickerDay } from "./date-picker";

const { colors, radii, controls } = theme;
const css = `
dialog.ospio-picker {
  box-sizing:border-box; position:fixed; inset:0; margin:auto; padding:0; border:0;
  width:min(384px,100% - 16px); max-width:none; max-height:calc(100% - 24px); overscroll-behavior:contain;
  border-radius:${radii.xl}px; background:${colors.surface}; color:${colors.text};
  font:16px/1.4 Inter_400Regular,Inter,system-ui,sans-serif; text-align:left; color-scheme:light;
  box-shadow:0 12px 48px rgba(20,30,50,.18),0 2px 6px rgba(20,30,50,.08);
}
dialog.ospio-picker::backdrop { background:rgba(20,30,50,.32) }
.ospio-picker .panel { padding:8px clamp(4px,calc(50vw - 164px),16px) 12px }
.ospio-picker header,.ospio-picker nav,.ospio-picker footer {
  display:flex; align-items:center; justify-content:space-between; gap:4px;
}
.ospio-picker header {
  padding:0 0 6px 10px; margin-bottom:8px; border-bottom:1px solid ${colors.border};
  font:14px/20px Inter_500Medium,Inter,system-ui,sans-serif; color:${colors.textSecondary};
}
.ospio-picker header span { display:flex; align-items:center; gap:8px }
.ospio-picker header span svg { color:${colors.action}; flex:none }
.ospio-picker button {
  appearance:none; cursor:pointer; display:flex; justify-content:center; align-items:center; gap:6px;
  min-height:${controls.minTarget}px; min-width:0; margin:0; padding:0; border:0; border-radius:${radii.md}px;
  color:inherit; background:transparent; font:16px/22px Inter_500Medium,Inter,system-ui,sans-serif;
  text-transform:none; letter-spacing:normal; box-shadow:none; touch-action:manipulation;
}
.ospio-picker button:disabled { opacity:.35; cursor:default }
.ospio-picker button:focus-visible { outline:2px solid ${colors.actionPressed}; outline-offset:-2px }
.ospio-picker button.icon { width:44px; flex:none }
.ospio-picker nav .title { font:18px/24px Inter_600SemiBold,Inter,system-ui,sans-serif; padding:0 8px; text-transform:capitalize }
.ospio-picker .weekdays,.ospio-picker .cells { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); text-align:center }
.ospio-picker .weekdays { color:${colors.textMuted}; font:12px/32px Inter_500Medium,Inter,system-ui,sans-serif; margin-top:4px }
.ospio-picker .cells { min-height:264px; grid-auto-rows:1fr }
.ospio-picker .choices { margin-top:12px; min-height:288px; grid-template-columns:repeat(3,minmax(0,1fr)); text-transform:capitalize }
.ospio-picker .choices button { text-transform:capitalize }
.ospio-picker .outside { color:${colors.textMuted} }
.ospio-picker [aria-current=date] { color:${colors.actionPressed}; position:relative }
.ospio-picker [aria-current=date]::after {
  content:""; position:absolute; bottom:4px; background:currentColor; width:4px; height:4px; border-radius:50%;
}
.ospio-picker footer { position:sticky; bottom:0; background:${colors.surface}; border-top:1px solid ${colors.border}; margin-top:10px; padding-top:10px; justify-content:flex-end }
.ospio-picker footer button { font:14px/20px Inter_600SemiBold,Inter,system-ui,sans-serif; padding:0 14px; color:${colors.textSecondary} }
.ospio-picker footer .today { color:${colors.onAction}; background:${colors.actionTint}; margin-left:auto; padding:0 18px }
@media (hover:hover) { .ospio-picker button:enabled:hover { background:${colors.actionTint}; color:${colors.actionPressed} } }
.ospio-picker .cells button[aria-pressed=true] { background:${colors.actionPressed}; color:${colors.onStrong} }
.ospio-picker .cells button[aria-pressed=true]:focus-visible { outline-color:white; outline-offset:-4px }
.ospio-picker button:enabled:active { opacity:.7 }
`;

const icons = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 14h.1m4 0h.1m4 0h.1M8 17h.1m4 0h.1"/>',
  previous: '<path d="m15 6-6 6 6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M6 6l12 12M6 18 18 6"/>',
};
function icon(name: keyof typeof icons, size = 20) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
}

export const calendarIcon = icon("calendar", 18);

// Used in both the staff app and the standalone widget's shadow root. Keep the
// dialog in its opener's tree so an enclosing modal retains its focus scope.
export function openDatePicker(dialog: HTMLDialogElement, props: DatePickerProps, locale: string, t: (key: string) => string) {
  const { label, value, clearable, showNextMonth, today = localToday(), onSelect, onClose } = props;
  let cursor = pickerStart(props);
  let level: PickerLevel = "day";
  dialog.className = "ospio-picker";
  dialog.setAttribute("aria-label", label);
  dialog.innerHTML = `<style>${css}</style><div class="panel">
    <header><span>${calendarIcon}</span><button type="button" class="icon">${icon("close")}</button></header>
    <div class="months">
      <div>
        <nav><button type="button" class="icon">${icon("previous")}</button>
          <button type="button" class="title" aria-live="polite"></button>
          <button type="button" class="icon">${icon("next")}</button></nav>
        <div class="weekdays" aria-hidden="true"></div><div class="cells"></div>
      </div>
      ${showNextMonth ? `<div class="following" hidden>
        <div class="following-title" role="heading" aria-level="2"></div>
        <div class="weekdays" aria-hidden="true"></div><div class="cells"></div>
      </div>` : ""}
    </div>
    <footer><button type="button" class="today"></button></footer></div>`;
  dialog.querySelector("header span")!.append(label);
  const close = dialog.querySelector("header button") as HTMLButtonElement;
  const [previous, title, next] = dialog.querySelectorAll<HTMLButtonElement>("nav button");
  const months = dialog.querySelector<HTMLElement>(".months")!;
  const followingMonth = months.querySelector<HTMLElement>(".following");
  const todayButton = dialog.querySelector<HTMLButtonElement>(".today")!;
  todayButton.textContent = t("Today");
  todayButton.onclick = () => onSelect(today);
  if (clearable && value) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.textContent = t("Clear date");
    clear.onclick = () => onSelect("");
    todayButton.before(clear);
  }
  close.setAttribute("aria-label", t("Close"));
  close.onclick = onClose;
  dialog.onclick = (event) => { if (event.target === dialog) onClose(); };
  dialog.oncancel = (event) => { event.preventDefault(); onClose(); };
  // React Native Web handles Escape on document keyup. Consume the pair here
  // so dismissing a date field never dismisses its parent edit form as well.
  dialog.onkeydown = (event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
  };
  dialog.onkeyup = (event) => {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); }
  };

  function show(date: string, view: PickerLevel, focusGrid = true, focusedDate = date) {
    cursor = date;
    level = view;
    const { primary, following, next: nextDate } = pickerView(cursor, level, locale, showNextMonth);
    previous!.disabled = !primary.previous;
    previous!.setAttribute("aria-label", t(primary.previousLabel));
    previous!.onclick = () => primary.previous && show(primary.previous, view, false);
    next!.disabled = !nextDate;
    next!.setAttribute("aria-label", t(primary.nextLabel));
    next!.onclick = () => nextDate && show(nextDate, view, false);
    title!.textContent = primary.title;
    if (level !== "year") title!.insertAdjacentHTML("beforeend", icon("down", 16));
    title!.onclick = () => show(cursor, view === "year" ? "day" : primary.up);
    months.classList.toggle("paired", Boolean(following));
    if (followingMonth) followingMonth.hidden = !following;

    function focusDate(target: string) {
      // Keep both visible months in place while moving among their day cells.
      const visible = following && [primary, following].some(
        (page) => page.cells.some((cell) => cell?.value === target && !cell.outside),
      );
      show(visible ? cursor : target, view, true, target);
    }

    function renderMonth(container: Element, page: typeof primary) {
      const weekdays = container.querySelector(".weekdays")!;
      const grid = container.querySelector(".cells")!;
      weekdays.replaceChildren(...page.weekdays.map((day) => {
        const span = document.createElement("span");
        span.textContent = day;
        return span;
      }));
      grid.classList.toggle("choices", view !== "day");
      grid.replaceChildren(...page.cells.map((cell) => {
        if (!cell || (following && cell.outside)) return document.createElement("span");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = cell.text;
        button.tabIndex = page.matches(cell.value, focusedDate) ? 0 : -1;
        button.setAttribute("aria-label", cell.label);
        button.setAttribute("aria-pressed", String(page.matches(cell.value, value)));
        if (page.matches(cell.value, today)) button.setAttribute("aria-current", "date");
        if (cell.outside) button.className = "outside";
        button.onclick = () => view === "day" ? onSelect(cell.value) : show(cell.value, page.down);
        button.onkeydown = (event) => {
          const { key } = event;
          const deltas: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -page.columns, ArrowDown: page.columns };
          if (key in deltas) focusDate(movePicker(cell.value, view, deltas[key]!));
          else if (key === "PageUp" || key === "PageDown") focusDate((key === "PageUp" ? page.previous : page.next) ?? cell.value);
          else if (key === "Home" || key === "End") {
            const cells = page.cells.filter((item) => item && !item.outside);
            focusDate((key === "Home" ? cells[0] : cells.at(-1))!.value);
          } else return;
          event.preventDefault();
        };
        return button;
      }));
    }

    renderMonth(months.firstElementChild!, primary);
    if (followingMonth && following) {
      followingMonth.querySelector(".following-title")!.textContent = following.title;
      renderMonth(followingMonth, following);
    }
    if (focusGrid) months.querySelector<HTMLButtonElement>('.cells button[tabindex="0"]')!.focus();
  }

  show(cursor, level, false);
  months.querySelector('.cells button[tabindex="0"]')!.setAttribute("autofocus", "");
  if (dialog.hasAttribute("data-dropdown")) dialog.show();
  else dialog.showModal();
  return () => dialog.close();
}
