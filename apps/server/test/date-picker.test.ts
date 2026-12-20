import { describe, expect, it } from "vitest";
import { firstPickerDay, formatPickerDay, isPickerDay, lastPickerDay, movePicker, pickerPage, pickerStart, pickerView } from "@hotel/design";
import { calendarQuerySchema } from "@hotel/contracts";
import { periodFor } from "../../mobile/src/calendar/period.js";
import { fieldDropdown, pickerDropdown } from "../../mobile/src/calendar/picker-dropdown.js";

describe("shared date picker", () => {
  it("centers the dropdown just below the date title", () => {
    const anchor = { x: 60, y: 16, width: 300, height: 44 };
    const box = pickerDropdown(anchor, { width: 1180, height: 820 });
    expect(box.left + box.width / 2).toBe(anchor.x + anchor.width / 2);
    expect(box.top).toBe(anchor.y + anchor.height + 6);
  });

  it("keeps the view and room menus inside the right edge on small screens", () => {
    const anchor = { x: 268, y: 58, width: 44, height: 44 };
    const menu = pickerDropdown(anchor, { width: 320, height: 640 }, 240);
    expect(menu).toEqual({ left: 72, top: 108, width: 240, maxHeight: 524 });
  });

  it("keeps the calendar inside narrow screens and limits scrolling to the available height", () => {
    const anchor = { x: 8, y: 60, width: 188, height: 46 };
    const box = pickerDropdown(anchor, { width: 320, height: 360 });
    expect(box.left).toBe(8);
    expect(box.left + box.width).toBe(312);
    expect(box.top + box.maxHeight).toBe(352);
    const right = pickerDropdown({ ...anchor, x: 600 }, { width: 800, height: 700 });
    expect(right.left + right.width).toBe(792);
  });

  it("matches a select field's width and opens above it when the space below is too short", () => {
    const viewport = { width: 320, height: 480 };
    const field = { x: 16, y: 64, width: 200, height: 54 };
    expect(fieldDropdown(field, viewport, 240)).toEqual({ left: 16, top: 124, width: 200, maxHeight: 240 });
    expect(fieldDropdown({ ...field, y: 390 }, viewport, 240)).toEqual({ left: 16, bottom: 96, width: 200, maxHeight: 240 });
  });

  it("opens on the selection, then the paired date, then the hotel's today", () => {
    const props = { label: "Check-out", today: "2026-12-15", initialDate: "2027-01-30", value: "2027-02-01", onClose() {}, onSelect() {} };
    expect(pickerStart(props)).toBe("2027-02-01");
    expect(pickerStart({ ...props, value: "" })).toBe("2027-01-30");
    expect(pickerStart({ ...props, value: "2027-02-29", initialDate: "" })).toBe(props.today);
    expect(isPickerDay("2027-02-29")).toBe(false);
    expect(formatPickerDay("2028-02-29", "it-IT")).toBe("29/02/2028");
  });

  it("shows Sunday through Saturday and selects spillover days with the correct year", () => {
    const page = pickerPage("2026-12-15", "day", "en-GB");
    expect(page.weekdays).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
    expect(page.cells).toHaveLength(42);
    expect(page.cells[0]).toMatchObject({ value: "2026-11-29", outside: true });
    expect(page.cells[33]).toMatchObject({ value: "2027-01-01", outside: true });
    expect(page.next).toBe("2027-01-15");
    const november = pickerPage("2026-11-01", "day", "it-IT");
    expect(november.weekdays).toEqual(["dom", "lun", "mar", "mer", "gio", "ven", "sab"]);
    expect(november.cells[0]?.value).toBe("2026-11-01");
    expect(pickerPage("2026-12-15", "day", "it-IT").title).toBe("dicembre 2026");
  });

  it("jumps between months and years without overflowing a shorter month", () => {
    const month = pickerPage("2028-01-31", "month", "en-GB");
    expect(month.cells[1]?.value).toBe("2028-02-29");
    expect(movePicker("2028-02-29", "year", 1)).toBe("2029-02-28");
    expect(movePicker("2028-02-29", "day", 1)).toBe("2028-03-01");
    const years = pickerPage("2028-02-29", "year", "en-GB");
    expect(years.cells.find((cell) => cell?.text === "2029")?.value).toBe("2029-02-28");
    expect(years.next).toBe("2040-02-29");
  });

  it("pairs consecutive day grids across New Year and at the upper date limit", () => {
    const december = pickerView("2026-12-20", "day", "en-GB", true);
    expect(december.primary.title).toBe("December 2026");
    expect(december.following?.title).toBe("January 2027");
    expect(december.next).toBe("2027-01-20");
    const last = pickerView(lastPickerDay, "day", "en-GB", true);
    expect(last.primary.title).toBe("November 9999");
    expect(last.following?.title).toBe("December 9999");
    expect(last.next).toBeNull();
    expect(pickerView("2026-12-20", "month", "en-GB", true).following).toBeNull();
    expect(pickerView("2026-12-20", "day", "en-GB").following).toBeNull();
  });

  it("keeps all boundary dates selectable by the calendar API", () => {
    expect(isPickerDay("9999-12-31")).toBe(false);
    for (const level of ["day", "month", "year"] as const) {
      expect(pickerPage(firstPickerDay, level, "en-GB").previous).toBeNull();
      expect(pickerPage(lastPickerDay, level, "en-GB").next).toBeNull();
      for (const cursor of [firstPickerDay, lastPickerDay]) {
        for (const cell of pickerPage(cursor, level, "en-GB").cells) {
          if (!cell) continue;
          for (const view of ["day", "week", "month"] as const) {
            const { start, endExclusive } = periodFor(view, cell.value);
            expect(calendarQuerySchema.safeParse({ start, endExclusive }).success).toBe(true);
          }
        }
      }
    }
  });
});
