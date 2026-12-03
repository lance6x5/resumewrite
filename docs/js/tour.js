// Guided tour: a spotlight on one part of the page at a time, with a short note and Back / Next / Skip.
// Steps whose target isn't visible (e.g. the sidebar on a phone) are skipped automatically.

/** The tour of the main flow. `view` is the screen to open before pointing at `el`. */
export const STEPS = [
  { el: "nav.stepper", view: "profile", title: "Three steps to a tailored resume",
    text: "Add your history once, paste a job, then review and download. These tabs tick off as you go." },
  { el: "#drop", view: "profile", title: "1. Add your history",
    text: "Drop in old resumes or a LinkedIn PDF export, or paste rough notes below. The AI only ever uses what's here, so it never invents experience." },
  { el: "#mode-pill", title: "Choose how the AI runs",
    text: "Free: copy a prompt into any chatbot (ChatGPT, Gemini, Claude, Copilot, Meta AI) and paste the reply back. Or add a free API key for one-click results." },
  { el: "#j-jd", view: "job", title: "2. Paste the job",
    text: "Paste the whole posting. You'll get a fit check and a quick keyword score before you generate anything." },
  { el: ".sidebar .tracker-btn", group: ".sidebar .tracker-btn:not([hidden])", title: "Beyond the resume",
    text: "Track applications and follow-ups, polish your LinkedIn profile, see which skills your target jobs ask for, and log wins as they happen." },
  { el: "#safety", group: "#safety, .aside-foot .row", title: "Your data stays with you",
    text: "Everything is saved in this browser only. Download a backup now and then, or turn on auto-save to a file." },
  { el: "#btn-tour", title: "That's it!",
    text: "Replay this tour any time from here. Ready? Start by adding your resume." },
];

const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };

/**
 * Run a tour. `show(view)` switches screens; `onEnd(finished)` runs once when the tour closes.
 * Returns a function that closes the tour.
 */
export function startTour(steps, { show = () => {}, onEnd = () => {} } = {}) {
  document.querySelector(".tour")?.remove();
  const root = document.createElement("div");
  root.className = "tour";
  root.innerHTML = `<div class="tour-dim" aria-hidden="true"></div><div class="tour-hole" aria-hidden="true"></div>
    <div class="tour-tip" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
      <div class="tour-step" aria-live="polite"></div>
      <h3 id="tour-title"></h3><p id="tour-text"></p>
      <div class="tour-dots" aria-hidden="true"></div>
      <div class="tour-btns">
        <button class="btn ghost small" data-t="skip">Skip tour</button><span class="sp"></span>
        <button class="btn small" data-t="back">Back</button>
        <button class="btn primary small" data-t="next">Next</button>
      </div>
    </div>`;
  document.body.appendChild(root);
  const dim = root.querySelector(".tour-dim"), hole = root.querySelector(".tour-hole"), tip = root.querySelector(".tour-tip"), q = s => root.querySelector(s);
  const before = document.activeElement;
  let i = -1, target = null, closed = false;

  // the box around the target (or around a group of elements shown together)
  const box = () => {
    const step = steps[i], els = step.group ? [...document.querySelectorAll(step.group)].filter(visible) : [target];
    const rs = els.map(e => e.getBoundingClientRect()), pad = 8;
    // padded, and kept on screen (on phones the sidebar scrolls sideways, so a group can run off the edge)
    const r = { left: Math.max(4, Math.min(...rs.map(x => x.left)) - pad), top: Math.max(4, Math.min(...rs.map(x => x.top)) - pad),
      right: Math.min(innerWidth - 4, Math.max(...rs.map(x => x.right)) + pad), bottom: Math.min(innerHeight - 4, Math.max(...rs.map(x => x.bottom)) + pad) };
    return { ...r, width: r.right - r.left, height: r.bottom - r.top };
  };
  const place = () => {
    if (closed || !target) return;
    const r = box(), vw = innerWidth, vh = innerHeight, gap = 14, m = 12;
    Object.assign(hole.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    // dim everything except the target: the full screen with the target's box cut out
    const [L, T, R, B] = [r.left, r.top, r.right, r.bottom].map(v => Math.round(v) + "px");
    dim.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${L} ${T}, ${L} ${B}, ${R} ${B}, ${R} ${T}, ${L} ${T})`;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    // below the target if it fits, else above, else beside it on the right, else pinned to the bottom
    let top, left = Math.min(Math.max(m, r.left + r.width / 2 - tw / 2), vw - tw - m), side = "below";
    if (r.bottom + gap + th <= vh - m) top = r.bottom + gap;
    else if (r.top - gap - th >= m) { top = r.top - gap - th; side = "above"; }
    else if (r.right + gap + tw <= vw - m) { left = r.right + gap; top = Math.min(Math.max(m, r.top), vh - th - m); side = "right"; }
    else { top = vh - th - m; side = "over"; }
    Object.assign(tip.style, { left: left + "px", top: top + "px" });
    tip.dataset.side = side;
  };

  const go = dir => {
    let n = i + dir;
    // skip steps that have nothing to point at on this screen size
    for (; n >= 0 && n < steps.length; n += dir) {
      if (steps[n].view) show(steps[n].view);
      if (visible(document.querySelector(steps[n].el))) break;
    }
    if (n < 0) return;               // nothing earlier to go back to
    if (n >= steps.length) return end(true);
    i = n; target = document.querySelector(steps[i].el);
    const step = steps[i], last = !steps.slice(i + 1).some(s => s.view || visible(document.querySelector(s.el)));
    q(".tour-step").textContent = `Step ${i + 1} of ${steps.length}`;
    q("h3").textContent = step.title; q("p").textContent = step.text;
    q(".tour-dots").innerHTML = steps.map((_, k) => `<i class="${k === i ? "on" : k < i ? "done" : ""}"></i>`).join("");
    q('[data-t="back"]').disabled = i === 0;
    q('[data-t="next"]').textContent = last ? "Finish" : "Next";
    q('[data-t="skip"]').hidden = last;
    tip.classList.remove("in"); void tip.offsetWidth; tip.classList.add("in");
    target.scrollIntoView({ block: "center", behavior: "instant" });
    place(); requestAnimationFrame(place); // now, and again once the new text has laid out
    q('[data-t="next"]').focus({ preventScroll: true });
  };

  const onKey = e => {
    if (e.key === "Escape") { e.preventDefault(); end(false); }
    else if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft" && i > 0) go(-1);
    else if (e.key === "Tab") { // keep focus inside the tip
      const btns = [...tip.querySelectorAll("button")].filter(b => !b.disabled && !b.hidden);
      const k = btns.indexOf(document.activeElement);
      e.preventDefault(); btns[(k + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
    }
  };
  function end(finished) {
    if (closed) return; closed = true;
    removeEventListener("resize", place); removeEventListener("scroll", place, true); document.removeEventListener("keydown", onKey, true);
    root.classList.add("out"); setTimeout(() => root.remove(), 200);
    before?.focus?.({ preventScroll: true });
    onEnd(finished);
  }

  root.addEventListener("click", e => {
    const t = e.target.closest("[data-t]")?.dataset.t;
    if (t === "next") go(1); else if (t === "back") go(-1); else if (t === "skip") end(false);
  });
  addEventListener("resize", place); addEventListener("scroll", place, true); document.addEventListener("keydown", onKey, true);
  go(1);
  return () => end(false);
}
