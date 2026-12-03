import { useEffect } from "react";

// Scroll appear. Blocks below the fold start hidden and rise into place, one after another, as they enter the view.
// Hiding happens only here, in JS, so the page is fully visible without it, and reduced motion skips it.
// Uses the `translate` property so hover transforms on cards keep working.
const GROUPS = ".facts, .cards, .built-grid, .limit-list, .foot-grid";

export function useReveal() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;

    const blocks = [...document.querySelectorAll<HTMLElement>("main .sec > .wrap > *, .foot-cta")].flatMap((el) =>
      el.matches(GROUPS) ? ([...el.children] as HTMLElement[]) : [el],
    );
    const below = blocks.filter((el) => el.getBoundingClientRect().top > innerHeight * 0.9);

    const io = new IntersectionObserver(
      (entries) => {
        entries
          .filter((e) => e.isIntersecting)
          .forEach((e, i) => {
            const el = e.target as HTMLElement;
            io.unobserve(el);
            el.style.opacity = "";
            el.animate(
              [
                { opacity: 0, translate: "0 28px" },
                { opacity: 1, translate: "0 0" },
              ],
              { duration: 620, delay: Math.min(i, 5) * 80, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)", fill: "backwards" },
            );
          });
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    for (const el of below) {
      el.style.opacity = "0";
      io.observe(el);
    }
    return () => {
      io.disconnect();
      for (const el of below) el.style.opacity = "";
    };
  }, []);
}
