// Small visual effects. All of them do nothing when the user prefers reduced motion.
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Animate a number in an element from 0 to `to`. */
export function countUp(el, to, ms = 900) {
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

/** A short confetti burst from the top of the screen (canvas, removed when done). */
export function confetti({ count = 140, ms = 2600 } = {}) {
  if (calm()) return;
  const c = document.createElement("canvas");
  c.className = "confetti"; c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
  document.body.appendChild(c);
  const g = c.getContext("2d"); g.scale(devicePixelRatio, devicePixelRatio);
  const colors = ["#4f46e5", "#7c3aed", "#a855f7", "#22c55e", "#f59e0b", "#ec4899", "#06b6d4"];
  const parts = Array.from({ length: count }, () => ({
    x: innerWidth / 2 + (Math.random() - .5) * innerWidth * .5, y: -20 - Math.random() * 80,
    vx: (Math.random() - .5) * 9, vy: Math.random() * 3 + 2, r: Math.random() * 6 + 4,
    rot: Math.random() * 6, vr: (Math.random() - .5) * .3, color: colors[(Math.random() * colors.length) | 0], shape: Math.random() < .5,
  }));
  const t0 = performance.now();
  const frame = t => {
    const age = t - t0;
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.globalAlpha = Math.max(0, 1 - Math.max(0, age - ms * .65) / (ms * .35));
    for (const p of parts) {
      p.vy += .12; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.color;
      if (p.shape) g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); else { g.beginPath(); g.arc(0, 0, p.r / 2.4, 0, 7); g.fill(); }
      g.restore();
    }
    if (age < ms) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}

/** Tilt `target` toward the mouse while it's over `area`. */
export function tilt(area, target, max = 8) {
  if (!area || !target || calm()) return;
  area.addEventListener("mousemove", e => {
    const r = area.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    target.style.transform = `perspective(900px) rotateY(${x * max}deg) rotateX(${-y * max}deg) rotate(-2deg)`;
  });
  area.addEventListener("mouseleave", () => { target.style.transform = ""; });
}

/** Cycle the text of `el` through `words` with a slide/fade. */
export function rotate(el, words, every = 2200) {
  if (!el) return;
  let i = 0;
  el.textContent = words[0];
  if (calm()) return;
  setInterval(() => {
    el.classList.add("out");
    setTimeout(() => { i = (i + 1) % words.length; el.textContent = words[i]; el.classList.remove("out"); }, 280);
  }, every);
}

// ---------------------------------------------------------------- page-wide motion

const CARDS = ".card, .feature, .stat, .tcard, .px, .tpl, .otype, .fit-card";

/** Cards below the fold rise in when they scroll into view. Call after a view's content renders. */
let io;
export function reveal(root = document) {
  if (calm() || !("IntersectionObserver" in window)) return;
  io ||= new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add("rv-in"); io.unobserve(e.target); }
  }), { rootMargin: "0px 0px -40px 0px", threshold: 0.06 });
  root.querySelectorAll(CARDS).forEach(el => {
    if (el.dataset.rv) return;
    el.dataset.rv = "1";
    const r = el.getBoundingClientRect();
    if (r.top > innerHeight) { el.classList.add("rv"); io.observe(el); } // only animate what starts off-screen
  });
}

/** A soft light follows the cursor across cards (CSS reads --mx/--my). */
export function spotlight() {
  if (calm()) return;
  let last = null;
  addEventListener("pointermove", e => {
    const el = e.target.closest?.(CARDS);
    if (last && last !== el) last.classList.remove("lit");
    if (!el) { last = null; return; }
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`); el.style.setProperty("--my", `${e.clientY - r.top}px`);
    el.classList.add("lit"); last = el;
  }, { passive: true });
}

/** Big call-to-action buttons lean toward the cursor. */
export function magnetic(sel = ".btn.lg, .btn.primary.block") {
  if (calm()) return;
  addEventListener("pointermove", e => {
    const b = e.target.closest?.(sel);
    document.querySelectorAll(".magnet").forEach(x => { if (x !== b) { x.classList.remove("magnet"); x.style.transform = ""; } });
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / r.width, y = (e.clientY - r.top - r.height / 2) / r.height;
    b.classList.add("magnet"); b.style.transform = `translate(${x * 8}px, ${y * 6}px)`;
  }, { passive: true });
}

/** Material-style ripple on button press. */
export function ripple() {
  if (calm()) return;
  addEventListener("pointerdown", e => {
    const b = e.target.closest?.(".btn, .chip, .otype, .tpl, .seg");
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2.2, dot = document.createElement("span");
    dot.className = "ripple"; dot.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    b.appendChild(dot); setTimeout(() => dot.remove(), 650);
  }, { passive: true });
}

/** The background glows drift a little with the mouse. */
export function parallax() {
  if (calm()) return;
  const blobs = [...document.querySelectorAll(".aurora i")];
  let raf = 0;
  addEventListener("pointermove", e => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5;
      blobs.forEach((b, i) => b.style.translate = `${x * (i + 1) * -18}px ${y * (i + 1) * -14}px`);
    });
  }, { passive: true });
}

/** Split a heading's text into words that rise in one after another (keeps inner elements intact). */
export function words(el) {
  if (!el || calm() || el.dataset.split) return;
  el.dataset.split = "1";
  let i = 0;
  const wrap = node => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(w => {
          if (!w.trim()) { frag.append(w); return; }
          const s = document.createElement("span"); s.className = "w"; s.style.setProperty("--wi", i++); s.textContent = w; frag.append(s);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && !n.classList.contains("rot")) { n.classList.add("w"); n.style.setProperty("--wi", i++); }
    }
  };
  wrap(el);
}

/** Count every [data-count-to] number inside root up from zero. */
export function countAll(root) {
  root.querySelectorAll("[data-count-to]").forEach(el => countUp(el, +el.dataset.countTo, 800));
}
