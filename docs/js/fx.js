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
