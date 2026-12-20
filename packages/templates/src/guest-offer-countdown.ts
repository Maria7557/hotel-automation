/// <reference lib="dom" />

export const guestOfferCountdownPath = "/proposal/guest-offer-countdown.js";
export const guestOfferCountdownScriptTag = `<script defer src="${guestOfferCountdownPath}"></script>`;

// Also served as a standalone browser script, so this function cannot reference module scope.
export function installGuestOfferCountdown(document: Document) {
  const container = document.querySelector<HTMLElement>(".proposal-expiry[data-expired-label]");
  const time = container?.querySelector("time");
  const view = document.defaultView;
  if (!container || !time || !view) return;

  const deadline = Date.parse(time.dateTime);
  if (!Number.isFinite(deadline)) return;

  const locale = document.documentElement.lang || "en";
  const units = ["day", "hour", "minute", "second"].map((unit) =>
    new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }));
  const list = new Intl.ListFormat(locale, { style: "short", type: "unit" });
  time.title = time.textContent ?? "";
  time.setAttribute("role", "timer");

  const countdown = {
    update() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        container.textContent = container.dataset.expiredLabel ?? "";
        return;
      }

      const seconds = Math.ceil(remaining / 1000);
      const values = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
      const firstUnit = values.findIndex((value) => value > 0);
      time.textContent = list.format(values.slice(firstUnit).map((value, index) => units[firstUnit + index]!.format(value)));
      view.setTimeout(countdown.update, remaining % 1000 || 1000);
    },
  };
  countdown.update();
}
