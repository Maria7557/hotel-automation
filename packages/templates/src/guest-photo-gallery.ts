/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

export const guestPhotoGalleryPath = "/proposal/guest-photo-gallery.js";
export const guestPhotoGalleryScriptTag = `<script defer src="${guestPhotoGalleryPath}"></script>`;

// Also served as a standalone browser script, so this function cannot reference module scope.
export function installGuestPhotoGalleries(document: Document) {
  for (const gallery of document.querySelectorAll(".room-gallery")) {
    const hero = gallery.querySelector<HTMLAnchorElement>(".room-hero");
    const image = hero?.querySelector("img");
    const counter = gallery.querySelector(".gallery-count");
    const strip = gallery.querySelector<HTMLElement>(".room-thumbnails");
    const previous = gallery.querySelector<HTMLButtonElement>(".room-gallery-arrow.photo-prev");
    const next = gallery.querySelector<HTMLButtonElement>(".room-gallery-arrow.photo-next");
    if (!hero || !image || !counter || !strip || !previous || !next || !previous.hidden) continue;

    const thumbnails = [...strip.querySelectorAll<HTMLAnchorElement>(".room-thumb")];
    let index = 0;
    let touch: { id: number; x: number; y: number } | undefined;
    let suppressClick = false;

    const carousel = {
      move(step: number) {
        thumbnails[index]!.classList.remove("is-active");
        thumbnails[index]!.removeAttribute("aria-current");
        index = (index + step + thumbnails.length) % thumbnails.length;
        const thumbnail = thumbnails[index]!;
        const photo = thumbnail.querySelector("img")!;
        hero.href = thumbnail.href;
        hero.setAttribute("aria-label", thumbnail.getAttribute("aria-label")!);
        image.src = photo.src;
        image.alt = photo.alt;
        counter.textContent = `${index + 1}/${thumbnails.length}`;
        thumbnail.classList.add("is-active");
        thumbnail.setAttribute("aria-current", "true");

        const left = thumbnail.offsetLeft;
        if (left < strip.scrollLeft || left + thumbnail.offsetWidth > strip.scrollLeft + strip.clientWidth) {
          strip.scrollLeft = left;
        }
      },
    };

    previous.addEventListener("click", () => carousel.move(-1));
    next.addEventListener("click", () => carousel.move(1));
    gallery.closest(".option-card")?.querySelector(".photo-finish")?.addEventListener("click", () => {
      carousel.move(-index);
      strip.scrollLeft = 0;
    });
    hero.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary) return;
      suppressClick = false;
      if (event.pointerType === "touch") {
        touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    });
    hero.addEventListener("pointerup", (event) => {
      if (touch?.id !== event.pointerId) return;
      const dx = event.clientX - touch.x;
      const dy = event.clientY - touch.y;
      touch = undefined;
      if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
      suppressClick = true;
      carousel.move(dx < 0 ? 1 : -1);
    });
    hero.addEventListener("pointercancel", (event) => {
      if (touch?.id === event.pointerId) touch = undefined;
    });
    hero.addEventListener("click", (event) => {
      if (suppressClick && event.detail > 0) event.preventDefault();
      suppressClick = false;
    });
    previous.hidden = next.hidden = false;
  }
}
