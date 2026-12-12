// Small, purposeful motion. Everything here jumps straight to its final state when the user prefers reduced motion.
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Animate a number in an element from 0 to `to` (scores and counts). */
export function countUp(el, to, ms = 700) {
  if (!el) return;
  if (calm()) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = t => {
    const p = Math.min(1, (t - t0) / ms), eased = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(to * eased);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Count every [data-count-to] number inside root up from zero. */
export function countAll(root) {
  root.querySelectorAll("[data-count-to]").forEach(el => countUp(el, +el.dataset.countTo, 600));
}

/**
 * A quiet celebration for real milestones (a strong match, an offer, every question practiced): an embossed seal
 * presses into the page once, then lifts away. Decorative only; the toast beside it says what happened.
 */
export function celebrate() {
  if (calm()) return;
  document.querySelector(".seal-press")?.remove();
  const s = document.createElement("div");
  s.className = "seal-press"; s.setAttribute("aria-hidden", "true");
  s.innerHTML = `<svg viewBox="0 0 24 24"><use href="#i-seal"></use></svg>`;
  document.body.appendChild(s);
  s.addEventListener("animationend", () => s.remove(), { once: true });
  setTimeout(() => s.remove(), 2200);
}
