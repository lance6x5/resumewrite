import * as store from "./store.js?v=1.38.0";
import { extractText } from "./extract.js?v=1.38.0";
import { renderAll, renderCover, buildPrepDocx, toText, TEMPLATES, FONTS, ACCENTS, PAPERS, paperOf, REGIONS, regionOf } from "./render.js?v=1.38.0";
import { scoreResume, matchTerms } from "./ats.js?v=1.38.0";
import * as ai from "./ai.js?v=1.38.0";
import { SAMPLE } from "./sample.js?v=1.38.0";
import * as fx from "./fx.js?v=1.38.0";
import { createMask } from "./privacy.js?v=1.38.0";
import * as autosave from "./autosave.js?v=1.38.0";
import { analyze, addSkillToProfile } from "./insights.js?v=1.38.0";
import { rolesFromProfile, syncWins, hasMetric } from "./wins.js?v=1.38.0";
import { VERSION, RELEASED } from "./version.js?v=1.38.0";
import { preload } from "./lazy.js?v=1.38.0";
import { check as honestyCheck, KIND_LABEL } from "./honesty.js?v=1.38.0";
import { advise } from "./advice.js?v=1.38.0";
import { fromExport, mergeExport } from "./linkedin.js?v=1.38.0";
import * as targets from "./targets.js?v=1.38.0";
import { startTour, STEPS } from "./tour.js?v=1.38.0";
import { ic, mountIcons } from "./icons.js?v=1.38.0";
import { readiness } from "./sendcheck.js?v=1.38.0";

mountIcons();
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
let db = store.load();
// privacy: every AI request gets a fresh mask of the personal details, unless the user turned it off
ai.setMaskProvider(() => db.settings.redact === false ? null : createMask(db));
const state = { id: null, resume: null, files: null, urls: [] };

// ------------------------------------------------------------ utils
function toast(msg, err = false) {
  const t = $("#toast"), ms = err ? 6000 : 2600;
  t.textContent = msg; t.style.setProperty("--dur", ms + "ms");
  t.className = "toast"; void t.offsetWidth; // restart the countdown bar animation
  t.className = "toast show" + (err ? " err" : "");
  clearTimeout(t._h); t._h = setTimeout(() => t.className = "toast", ms);
}
/** A toast with one action button (e.g. Undo), shown for 8 seconds. */
function toastAction(msg, label, fn) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span><button class="toast-btn">${esc(label)}</button>`;
  t.style.setProperty("--dur", "8000ms");
  t.className = "toast"; void t.offsetWidth; t.className = "toast show has-action";
  $(".toast-btn", t).onclick = () => { clearTimeout(t._h); t.className = "toast"; fn(); };
  clearTimeout(t._h); t._h = setTimeout(() => t.className = "toast", 8000);
}

// ------------------------------------------------------------ data safety: auto-save file, backup reminder, storage meter
let autosaveTimer, autosaveState = { state: "unsupported" };
function scheduleAutosave() {
  if (autosaveState.state !== "on") return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(async () => {
    try {
      if (await autosave.write(store.exportJson(db))) { markBackedUp(); paintSafety(); }
      else { autosaveState = await autosave.status(); paintSafety(); }
    } catch (e) { autosaveState = { state: "needs-permission", name: autosaveState.name }; paintSafety(); }
  }, 1500);
}
function markBackedUp() { persisting = true; db.settings.lastBackup = Date.now(); store.save(db); persisting = false; }
function paintSafety() {
  // storage meter (localStorage holds about 5 MB per site; it's counted in characters)
  const used = store.usedBytes(), pct = Math.min(100, Math.round(100 * used / store.QUOTA));
  $("#storage-bar").style.width = Math.max(pct, 2) + "%";
  $("#storage").classList.toggle("warn", pct >= 80);
  $("#storage-txt").textContent = `Storage: ${(used / 1e6).toFixed(used < 1e5 ? 2 : 1)} MB of about ${store.QUOTA / 1e6} MB${pct >= 80 ? " (almost full: back up and delete old resumes)" : ""}`;
  // auto-save button
  const a = $("#autosave"), s = autosaveState;
  a.hidden = s.state === "unsupported";
  a.className = "autosave " + s.state;
  const last = db.settings.lastBackup ? new Date(db.settings.lastBackup).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
  a.innerHTML = s.state === "on" ? `${ic("download")} Auto-saving to <b>${esc(s.name)}</b>${last ? ` · ${last}` : ""}`
    : s.state === "needs-permission" ? `${ic("download")} Click to resume auto-save to <b>${esc(s.name)}</b>`
    : `${ic("download")} Turn on auto-save to a file`;
  // reminder (only when not auto-saving)
  const days = db.settings.lastBackup ? Math.floor((Date.now() - db.settings.lastBackup) / 864e5) : null;
  const remind = s.state !== "on" && profileResumes().length && (days === null || days >= 14);
  $("#backup-warn").hidden = !remind;
  if (remind) $("#backup-warn").innerHTML = `${ic("alert")} ${days === null ? "Never backed up." : `Last backup ${days} days ago.`} Your data lives only in this browser.
    <button class="btn small primary" id="backup-now">Back up now</button>`;
  $("#backup-now")?.addEventListener("click", () => $("#btn-export").click());
}
$("#autosave").onclick = async () => {
  try {
    if (autosaveState.state === "on") {
      if (!confirm(`Stop auto-saving to ${autosaveState.name}? The file stays on your computer.`)) return;
      await autosave.unlink(); autosaveState = await autosave.status(); paintSafety(); return toast("Auto-save turned off");
    }
    if (autosaveState.state === "needs-permission") autosaveState = await autosave.status(true);
    else { const name = await autosave.link(); autosaveState = { state: "on", name }; }
    if (autosaveState.state === "on") {
      await autosave.write(store.exportJson(db)); markBackedUp();
      toast(`Auto-saving to ${autosaveState.name}. Every change is backed up.`);
    }
  } catch (e) { if (e.name !== "AbortError") toast("Couldn't set up auto-save: " + e.message, true); }
  paintSafety();
};
autosave.status().then(s => { autosaveState = s; paintSafety(); });
navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear this site's data under storage pressure

function persist() {
  try { store.save(db); } catch (e) { toast(e.message, true); }
  if (!persisting) { scheduleAutosave(); paintSafety(); }
}
let persisting = false; // true while saving bookkeeping fields, so the auto-save doesn't loop
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hasKey = () => !!ai.activeKey(db.settings);
// "Continue with copy/paste" after an API error reruns an action with this flag set (read synchronously at the start)
const useKey = () => hasKey() && !state.forceCopy;
const again = sel => force => { state.forceCopy = force; try { $(sel).click(); } finally { state.forceCopy = false; } };
const item = id => db.resumes.find(r => r.id === (id ?? state.id));
// the resumes in the active profile (lists, counts and insights only show these)
const profileResumes = () => db.resumes.filter(r => store.resumeProfile(db, r) === db.activeProfile);
const scoreClass = s => s >= 80 ? "good" : s >= 60 ? "mid" : "bad";
const profileEmpty = () => db.profile.trim() === store.PROFILE_TEMPLATE.trim() && !db.uploads.length;

function md(src) {
  if (!src) return '<p class="hint">Nothing here yet.</p>';
  const inline = s => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|\s)_([^_]+)_(?=\s|$)/g, "$1<i>$2</i>");
  let html = "", inList = false;
  const close = () => { if (inList) { html += "</ul>"; inList = false; } };
  for (const raw of src.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    let m;
    // an indented line inside a list continues the previous bullet
    if (inList && /^\s{2,}\S/.test(raw) && !/^\s*[-*] /.test(raw)) { html = html.replace(/<\/li>$/, " " + inline(raw.trim()) + "</li>"); continue; }
    if ((m = raw.match(/^(#{1,4})\s+(.*)/))) { close(); html += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; }
    else if ((m = raw.match(/^\s*[-*] \[( |x)\] (.*)/i))) { if (!inList) { html += "<ul>"; inList = true; } const ok = m[1].toLowerCase() === "x"; html += `<li class="chk ${ok ? "" : "fail"}">${ic(ok ? "check" : "x")} ${inline(m[2])}</li>`; }
    else if ((m = raw.match(/^(\s*)[-*] (.*)/))) { if (!inList) { html += "<ul>"; inList = true; } html += `<li style="margin-left:${m[1].length * 6}px">${inline(m[2])}</li>`; }
    else if (/^\s*>/.test(raw)) { close(); html += `<p class="hint">${inline(raw.replace(/^\s*>\s?/, ""))}</p>`; }
    else if (raw.trim()) { close(); html += `<p>${inline(raw)}</p>`; }
    else close();
  }
  return html + (inList ? "</ul>" : "");
}

// progress tracker for AI work: animated stages, with the raw log under "Details"
const STAGES = {
  tailor: ["Reading your profile", "Matching job keywords", "Writing your resume", "Scoring & formatting"],
  revise: ["Reading your feedback", "Rewriting", "Scoring & formatting"],
  profile: ["Reading your files", "Organizing your history", "Saving your profile"],
  cover: ["Reading the job", "Picking your best proof points", "Writing your letter"],
  prep: ["Reading the job", "Predicting questions", "Drafting STAR answers"],
  fit: ["Reading the job", "Comparing with your profile", "Weighing the gaps"],
  outreach: ["Reading the job", "Finding your hook", "Writing the message"],
  li: ["Reading your profile", "Matching recruiter keywords", "Writing your sections"],
  plan: ["Reading your gaps", "Finding the fastest path", "Writing your plan"],
  offer: ["Reading the offer", "Finding your leverage", "Writing your scripts"],
  win: ["Reading your note", "Writing the bullet"],
  practice: ["Reading your answer", "Checking it against the question", "Writing your feedback"],
  bullet: ["Reading the bullet", "Rewriting it"],
};
function task(sel, kind = "tailor") {
  const box = typeof sel === "string" ? $(sel) : sel, t0 = Date.now(), stages = STAGES[kind];
  let cur = -1;
  box.className = "task show tracker";
  box.innerHTML = `<div class="tr-head"><div class="orb"><i></i></div><div class="tr-txt"><b data-l>Working…</b><div class="hint" data-sub></div></div><span class="hint" data-t>0s</span></div>
    <ol class="tr-steps">${stages.map(s => `<li><span class="dot"></span><span>${esc(s)}</span></li>`).join("")}</ol>
    <div class="tr-bar"><i></i></div>
    <details class="adv"><summary>Details</summary><pre></pre></details>`;
  const lis = $$(".tr-steps li", box), bar = $(".tr-bar i", box), pre = $("pre", box);
  const go = i => {
    if (i <= cur) return;
    cur = Math.min(i, stages.length - 1);
    lis.forEach((li, k) => li.className = k < cur ? "done" : k === cur ? "now" : "");
    bar.style.width = `${Math.round(((cur + .5) / stages.length) * 100)}%`;
  };
  go(0);
  // early stages advance on a timer; streamed "Writing…" updates jump to writing; scoring is set explicitly
  const auto = setInterval(() => { if (cur < stages.length - 2) go(cur + 1); }, 4000);
  const timer = setInterval(() => $("[data-t]", box).textContent = Math.round((Date.now() - t0) / 1000) + "s", 1000);
  const stop = () => { clearInterval(auto); clearInterval(timer); };
  const log = l => { pre.textContent += (pre.textContent ? "\n" : "") + `${new Date().toLocaleTimeString()}  ${l}`; };
  let lastStatus = "";
  log(`Started: ${stages[0].toLowerCase()} (${hasKey() ? provLabel() : "copy/paste with your chatbot"})`);
  return {
    label: l => $("[data-l]", box).textContent = l,
    last: () => go(stages.length - 1),
    log,
    // progress updates are logged once per distinct message (numbers ignored), so the log shows each stage without repeating
    status: l => { $("[data-sub]", box).textContent = l; const key = l.replace(/[\d,.%]+/g, "#"); if (key !== lastStatus) { lastStatus = key; log(l); } if (/^Writing/.test(l)) go(stages.length - 2); },
    done: l => { stop(); log(`Done: ${l}`); lis.forEach(li => li.className = "done"); bar.style.width = "100%"; box.classList.add("ok");
      $("[data-l]", box).textContent = l; $("[data-sub]", box).textContent = ""; },
    // rerun(forceCopy): runs the same action again, through copy/paste when forceCopy is true
    fail: (e, rerun) => {
      stop(); box.classList.add("bad");
      const isAI = e instanceof ai.AIError;
      $("[data-l]", box).textContent = isAI ? e.title : "Something went wrong";
      $("[data-sub]", box).textContent = isAI ? e.help : (e?.message || String(e));
      pre.textContent += (pre.textContent ? "\n\n" : "") + (isAI ? `${e.kind}${e.status ? ` (HTTP ${e.status})` : ""}: ${e.detail || e.title}` : (e?.message || e));
      if (!isAI || !rerun) return;
      const acts = [];
      if (e.kind === "credits" && e.billingUrl) acts.push(`<a class="btn small primary" href="${e.billingUrl}" target="_blank" rel="noopener">${ic("external")} Add credit</a>`);
      acts.push(`<button class="btn small ${e.kind === "credits" ? "" : "primary"}" data-act="copy">${ic("chat")} Continue with copy/paste</button>`);
      if (e.retryable) acts.push(`<button class="btn small" data-act="retry">${ic("refresh")} Try again</button>`);
      if (["credits", "quota", "auth", "permission", "model", "too_long", "network", "cutoff"].includes(e.kind)) acts.push(`<button class="btn small ghost" data-act="settings">${ic("gear")} Switch provider or model</button>`);
      $(".tr-steps", box).insertAdjacentHTML("afterend", `<div class="err-acts">${acts.join("")}</div>`);
      $$("[data-act]", box).forEach(b => b.onclick = () => b.dataset.act === "settings" ? openSettings() : rerun(b.dataset.act === "copy"));
    },
    hide: () => { stop(); box.className = "task"; },
  };
}

// ------------------------------------------------------------ navigation
function show(view) {
  $$("nav.tabs button").forEach(b => { b.classList.toggle("active", b.dataset.view === view); if (b.dataset.view === view) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
  $$("section.view").forEach(s => s.classList.toggle("active", s.id === "view-" + view));
  $("#btn-tracker").classList.toggle("active", view === "tracker");
  $("#btn-linkedin").classList.toggle("active", view === "linkedin");
  $("#btn-insights").classList.toggle("active", view === "insights");
  if (view === "insights") paintInsights();
  if (view === "linkedin") paintLinkedin();
  if (view === "tracker") paintTracker();
  if (view === "job") paintQuickFit();
  window.scrollTo({ top: 0 });
}
// check marks on finished steps
function paintSteps() {
  $('nav.tabs [data-view="profile"]').classList.toggle("done", !profileEmpty());
  $('nav.tabs [data-view="job"]').classList.toggle("done", profileResumes().length > 0);
}
$$("nav.tabs button").forEach(b => b.onclick = () => !b.disabled && show(b.dataset.view));
$$("[data-goto]").forEach(b => b.onclick = () => show(b.dataset.goto));
$("#brand").onclick = e => { e.preventDefault(); show("welcome"); };
$("#btn-start").onclick = () => { db.settings.welcomed = true; persist(); show("profile"); if (!db.settings.toured) setTimeout(tour, 450); };
// guided tour: offered once after "Get started", replayable from the sidebar
function tour() { startTour(STEPS, { show, onEnd: () => { db.settings.toured = true; persist(); show("profile"); } }); }
$("#btn-tour").onclick = tour;
// "Report a problem" opens a prefilled GitHub issue: app version and browser only, never any resume or profile data
$("#btn-report").href = "https://github.com/lance6x5/resumewrite/issues/new?" + new URLSearchParams({ template: "bug_report.yml", version: "v" + VERSION,
  environment: `${navigator.userAgent} · ${innerWidth}x${innerHeight}` }).toString();
$("#btn-example").onclick = () => { db.settings.welcomed = true; persist(); loadSample(); };
$$("#fb-chips [data-fb]").forEach(c => c.onclick = () => {
  const f = $("#feedback"); f.value = (f.value.trim() ? f.value.trim() + " " : "") + c.dataset.fb; f.focus();
});

// SVG score ring; starts empty and fills in (with a counting number) once placed in the page
function ring(score, size = 72) {
  const r = size / 2 - 7, c = 2 * Math.PI * r, color = score >= 80 ? "var(--good)" : score >= 60 ? "var(--warn)" : "var(--bad)";
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="ATS score ${score} of 100">
    <circle class="bg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="7"/>
    <circle class="fg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c}" data-to="${c * (1 - score / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="48%" text-anchor="middle" dominant-baseline="middle" data-n="${score}">0</text>
    <text class="l" x="50%" y="70%" text-anchor="middle">ATS</text></svg>`;
}
function animateRing(el) {
  const fg = $(".fg", el), n = $("[data-n]", el);
  if (!fg) return;
  requestAnimationFrame(() => requestAnimationFrame(() => fg.setAttribute("stroke-dashoffset", fg.dataset.to)));
  fx.countUp(n, +n.dataset.n);
}
// small conic-gradient score badge for the sidebar
const mini = s => `<span class="mini ${scoreClass(s)}" style="--p:${s}" title="ATS score ${s}"><b>${s}</b></span>`;

// how complete the master profile is, with concrete things to add
function profileStrength(p) {
  const section = name => (p.split(new RegExp(`^## ${name}`, "mi"))[1] || "").split(/^## /m)[0];
  const real = s => s.split("\n").filter(l => /\w/.test(l.replace(/^[-#\s]*[\w /&()]+:\s*$/, "")) && !l.includes("<") && !/^\s*-\s*$/.test(l));
  const roles = (p.match(/^### (?!.*<).+/gm) || []).length;
  // count results in Experience/Projects bullets only (not phone numbers or years)
  const bullets = (section("Experience") + section("Projects")).split("\n").filter(l => /^\s*-/.test(l)).join("\n");
  const metrics = (bullets.match(/\d[\d,.]*\s?%|\$\s?\d[\d,.]*\s?[KkMmBb]?|\b(?!(?:19|20)\d{2}\b)\d[\d,.]*\s?[KkMmBb+x]?(?=\s|$|[,.;)])/g) || []).length;
  const checks = [
    ["Contact info", /@\w/.test(p) && /\d{3}\D{0,3}\d{3}\D?\d{4}/.test(p)],
    [roles >= 2 ? `${roles} roles` : "2+ roles", roles >= 2],
    [`Numbers & results${metrics ? ` (${metrics})` : ""}`, metrics >= 5],
    ["Skills", real(section("Skills")).length >= 1],
    ["Education", real(section("Education")).length >= 1],
  ];
  return { pct: Math.round(100 * checks.filter(c => c[1]).length / checks.length), checks };
}
function paintStrength() {
  const { pct, checks } = profileStrength($("#profile").value);
  const word = pct >= 100 ? "Excellent" : pct >= 60 ? "Good" : pct > 0 ? "Getting there" : "Just starting";
  $("#strength").innerHTML = `<div class="sh"><span>Profile strength: ${word}</span><span class="hint">${pct}%</span></div>
    <div class="meter"><i style="width:${Math.max(pct, 4)}%"></i></div>
    <div class="items">${checks.map(([l, ok]) => `<span class="it ${ok ? "ok" : ""}">${ic(ok ? "check" : "circle")} ${esc(l)}</span>`).join("")}</div>`;
  const pending = db.uploads.filter(u => !u.merged).length;
  $("#profile-next-hint").textContent = pending ? `${pending} upload${pending > 1 ? "s" : ""} not in your profile yet. Click "Build my profile with AI".` : "";
}
$$("#rtabs button").forEach(b => b.onclick = () => {
  $$("#rtabs button").forEach(x => x.classList.toggle("active", x === b));
  $$("[data-pane]").forEach(p => p.hidden = p.dataset.pane !== b.dataset.p);
});
$("#btn-new").onclick = () => { ["#j-company", "#j-role", "#j-jd", "#j-url", "#j-notes"].forEach(s => $(s).value = ""); show("job"); };
$$("dialog [data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());

// ------------------------------------------------------------ settings / mode
const provLabel = () => ai.PROVIDERS[db.settings.provider || "anthropic"].label;
const chatbot = () => ai.CHATBOTS.find(c => c.id === db.settings.chat) || ai.CHATBOTS[0];
function paintMode() {
  const p = $("#mode-pill");
  if (hasKey()) {
    const model = db.settings.models?.[db.settings.provider] || "";
    const short = (ai.MODELS.find(m => m[0] === model)?.[1].split(" · ")[0] || model).replace(/^models\//, "").replace(/:free$/, "");
    p.className = "pill ok"; p.innerHTML = `<span class="pm-long">${ic("bolt")} ${esc(provLabel())}${short ? " · " + esc(short) : ""}</span><span class="pm-short">${ic("bolt")}</span>`;
  } else { p.className = "pill"; p.innerHTML = `<span class="pm-long">${ic("chat")} ${esc(chatbot().label)} (copy/paste) · settings</span><span class="pm-short">${ic("gear")}</span>`; }
  $("#gen-hint").textContent = hasKey()
    ? `Usually takes 1–3 minutes. ${provLabel()} writes it from your profile, then the app renders and scores it.`
    : `You'll get a prompt to paste into ${chatbot().label}, then paste the reply back. (Add a free API key in settings to automate this.)`;
}

// settings dialog: a draft provider selection; nothing changes until "Save & test"
const modelCache = {};
let sProv = "anthropic";
function paintModels(list, chosen) {
  const sel = $("#s-model");
  if (!list?.length) { sel.innerHTML = `<option value="${esc(chosen || "")}">${chosen ? esc(chosen) : "Save & test your key to load models"}</option>`; return; }
  sel.innerHTML = list.map(m => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join("");
  sel.value = list.some(m => m.id === chosen) ? chosen : list[0].id;
}
function paintProvider() {
  const P = ai.PROVIDERS[sProv], keys = db.settings.keys || {};
  $("#s-prov").innerHTML = Object.entries(ai.PROVIDERS).map(([id, x]) => `<button class="prov ${id === sProv ? "sel" : ""}" data-prov="${id}">
      <b>${esc(x.label)}</b><small>${esc(x.by)}</small>${x.free ? '<span class="tag">Free</span>' : ""}${keys[id] ? '<span class="dot" title="Key saved"></span>' : ""}</button>`).join("");
  $$("#s-prov [data-prov]").forEach(b => b.onclick = () => { sProv = b.dataset.prov; paintProvider(); });
  $("#s-note").textContent = P.note;
  $("#s-key-label").textContent = `${P.label} API key`;
  $("#s-key-link").href = P.keyUrl; $("#s-key-link").textContent = P.free ? "Get a free key" : "Get a key";
  $("#s-key").placeholder = P.placeholder; $("#s-key").value = keys[sProv] || "";
  const chosen = db.settings.models?.[sProv];
  paintModels(sProv === "anthropic" ? ai.MODELS.map(([id, label]) => ({ id, label })) : modelCache[sProv], chosen);
  const active = db.settings.provider === sProv && keys[sProv];
  $("#s-status").textContent = active ? "Active: Generate runs automatically with this key." : keys[sProv] ? "Key saved. Click Save & test to make it active." : "";
}
function openSettings() {
  sProv = db.settings.provider || "anthropic";
  $("#s-refine").checked = db.settings.autoRefine;
  $("#s-redact").checked = db.settings.redact !== false;
  $("#s-chat").innerHTML = ai.CHATBOTS.map(c => `<button class="chip ${c.id === chatbot().id ? "sel" : ""}" data-chat="${c.id}">${esc(c.label)}</button>`).join("");
  $$("#s-chat [data-chat]").forEach(b => b.onclick = () => { db.settings.chat = b.dataset.chat; persist(); paintMode(); $$("#s-chat .chip").forEach(x => x.classList.toggle("sel", x === b)); });
  paintProvider();
  $("#settings-dlg").showModal();
}
$("#mode-pill").onclick = openSettings;
$("#s-refine").onchange = () => { db.settings.autoRefine = $("#s-refine").checked; persist(); };
$("#s-redact").onchange = () => { db.settings.redact = $("#s-redact").checked; persist(); toast(db.settings.redact ? "Personal details will be hidden from the AI" : "Personal details will be sent to the AI as-is", !db.settings.redact); };
$("#s-save").onclick = async () => {
  const key = $("#s-key").value.trim();
  if (!key) return ($("#s-status").textContent = "Paste a key first, or use copy/paste mode.");
  const btn = $("#s-save"); btn.disabled = true;
  $("#s-status").textContent = "Testing…";
  try {
    const list = await ai.apiTest(sProv, key, $("#s-model").value);
    if (sProv !== "anthropic" && !list.length) throw new Error("This key works, but no suitable models are available to it.");
    modelCache[sProv] = list;
    const keep = $("#s-model").value;
    paintModels(list, keep);
    db.settings = { ...db.settings, provider: sProv, keys: { ...db.settings.keys, [sProv]: key }, models: { ...db.settings.models, [sProv]: $("#s-model").value } };
    persist(); paintMode(); paintProvider();
    toast(`${ai.PROVIDERS[sProv].label} key works. Generate is now automatic.`);
  } catch (e) { $("#s-status").textContent = "Couldn't use this key: " + e.message; }
  btn.disabled = false;
};
$("#s-model").onchange = () => {
  if (db.settings.keys?.[sProv]) { db.settings.models = { ...db.settings.models, [sProv]: $("#s-model").value }; persist(); paintMode(); }
};
$("#s-clear").onclick = () => {
  const keys = { ...db.settings.keys }; delete keys[sProv];
  db.settings.keys = keys; persist(); paintMode(); paintProvider();
  $("#s-status").textContent = "Key removed." + (hasKey() ? "" : " Using copy/paste mode.");
};

// copy/paste exchange with a chatbot; resolves with the parsed reply
// build(lite) returns the prompt; pass liteable=false when there is no lighter variant
function exchange(title, rawBuild, rawParse, describe, liteable = true) {
  const dlg = $("#cp-dlg"), reply = $("#cp-reply"), check = $("#cp-check"), apply = $("#cp-apply"), lite = $("#cp-lite");
  // privacy: the prompt you copy has placeholders; the reply you paste gets the real details back
  const mask = ai.newMask();
  const build = l => mask ? mask.mask(rawBuild(l)) : rawBuild(l);
  const parse = t => { const r = rawParse(t); return mask ? mask.unmask(r) : r; };
  build(false); // registers the placeholders so the note below can list them
  const hidden = mask?.hidden || [];
  $("#cp-privacy").hidden = !hidden.length;
  $("#cp-privacy").innerHTML = hidden.length ? `${ic("shield")} <b>Your personal details are hidden from the chatbot.</b> ${esc(hidden.map(h => h.token).join(", "))} replace your ${esc([...new Set(hidden.map(h => h.token.replace(/\[\[|\]\]|_\d+/g, "").replace("CANDIDATE_NAME", "name").replace("FIRST_NAME", "name").replace("LAST_NAME", "name").toLowerCase()))].join(", "))} and are put back automatically when you apply the reply.` : "";
  const step = (n, done) => $("#cp-s" + n).classList.toggle("done", done);
  const k = n => `${Math.max(1, Math.round(n / 1000))}k`;
  let prompt = "";
  const setPrompt = () => {
    prompt = build(liteable && lite.checked);
    $("#cp-prompt").value = prompt;
    $("#cp-size").textContent = `${k(prompt.length)} characters`;
    if (liteable) {
      const full = build(false).length, small = build(true).length;
      $("#cp-lite-size").textContent = lite.checked ? `(${k(small)} instead of ${k(full)} characters)` : `(would be ${k(small)} instead of ${k(full)} characters)`;
    }
    [1, 2].forEach(n => step(n, false)); copied = false; // a changed prompt must be copied again
  };
  $("#cp-lite-row").hidden = !liteable;
  lite.checked = !!db.settings.lite;
  lite.onchange = () => { db.settings.lite = lite.checked; persist(); setPrompt(); };
  $("#cp-title").textContent = title; reply.value = "";
  let parsed = null, copied = false;
  [1, 2, 3].forEach(n => step(n, false));
  setPrompt();

  // validate as soon as a reply is present, so problems show before clicking Apply
  const validate = () => {
    parsed = null; apply.disabled = true;
    const v = reply.value.trim();
    if (!v) { check.textContent = ""; check.className = "check"; return; }
    if (v === prompt.trim()) { check.textContent = "That's the prompt, not the chatbot's reply. Copy the answer from the chat."; check.className = "check err"; return; }
    try { parsed = parse(v); check.textContent = "Looks good: " + describe(parsed); check.className = "check ok"; apply.disabled = false; step(3, true); }
    catch (e) { check.textContent = e.message; check.className = "check err"; }
  };
  reply.oninput = validate;

  const copy = async () => {
    try { await navigator.clipboard.writeText(prompt); }
    catch { $("#cp-prompt").closest("details").open = true; $("#cp-prompt").select(); document.execCommand("copy"); }
    copied = true; step(1, true); step(2, true);
  };
  // chatbot chooser (remembered)
  const paintChat = () => {
    $("#cp-chat").innerHTML = ai.CHATBOTS.map(c => `<button class="chip ${c.id === chatbot().id ? "sel" : ""}" data-chat="${c.id}">${esc(c.label)}</button>`).join("");
    $$("#cp-chat [data-chat]").forEach(b => b.onclick = () => { db.settings.chat = b.dataset.chat; persist(); paintMode(); paintChat(); });
    $("#cp-copy").textContent = `Copy prompt & open ${chatbot().label}`;
  };
  paintChat();
  $("#cp-copy").onclick = async () => { await copy(); window.open(chatbot().url, "_blank", "noopener"); toast(`Prompt copied. Paste it into the new ${chatbot().label} chat.`); };
  $("#cp-copy-only").onclick = async () => { await copy(); toast("Prompt copied"); };

  const readClipboard = async (manual) => {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (!t || t === prompt.trim()) { if (manual) toast("Your clipboard still has the prompt. Copy the chatbot's reply first.", true); return; }
      reply.value = t; validate();
      if (!manual && parsed) toast("Found the reply in your clipboard");
    } catch { if (manual) toast("Your browser blocked clipboard access. Paste into the box with Ctrl+V instead.", true); }
  };
  $("#cp-read").onclick = () => readClipboard(true);
  // when the user returns from the chatbot, pick the reply up automatically (silently skipped if not permitted)
  const onBack = () => { if (dlg.open && copied && !parsed && document.visibilityState === "visible") readClipboard(false); };
  document.addEventListener("visibilitychange", onBack);
  window.addEventListener("focus", onBack);
  const cleanup = () => { document.removeEventListener("visibilitychange", onBack); window.removeEventListener("focus", onBack); };

  validate();
  dlg.showModal();
  // settle exactly once. Cancelling is handled explicitly (the close button, Esc, "add an API key") rather than only through the
  // dialog's close event, which some browsers don't deliver reliably; otherwise the calling button stays disabled.
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return; settled = true;
      cleanup(); dlg.onclose = dlg.oncancel = null;
      if (dlg.open) dlg.close();
      ok ? resolve(parsed) : reject(new Error("cancelled"));
    };
    apply.onclick = () => { if (parsed) finish(true); };
    $("[data-close]", dlg).onclick = () => finish(false);
    dlg.oncancel = () => finish(false);   // Esc key
    dlg.onclose = () => finish(false);    // any other close
    $("#cp-to-key").onclick = e => { e.preventDefault(); finish(false); openSettings(); setTimeout(() => $("#s-key").focus(), 50); };
  });
}

// ------------------------------------------------------------ profile
function paintProfile() {
  $("#profile").value = db.profile;
  $("#uploads").innerHTML = db.uploads.map((u, i) => `<li><span class="n">${ic("file")} ${esc(u.name)} <span class="hint">${u.text.length.toLocaleString()} chars${u.merged ? " · in profile" : " · not yet in profile"}</span></span>
    <button class="btn small danger" data-del="${i}">Remove</button></li>`).join("");
  $$("#uploads [data-del]").forEach(b => b.onclick = () => { db.uploads.splice(+b.dataset.del, 1); persist(); paintProfile(); });
  $("#qs-file").innerHTML = db.uploads.map((u, i) => `<option value="${i}">${esc(u.name)}</option>`).join("") || "<option value=''>Upload a resume on the Profile tab first</option>";
  paintStrength(); paintSteps();
}
let profileTimer;
$("#profile").oninput = () => {
  clearTimeout(profileTimer); paintStrength();
  profileTimer = setTimeout(() => { db.profile = $("#profile").value; persist(); $("#profile-saved").textContent = "Saved"; setTimeout(() => $("#profile-saved").textContent = "", 1500); }, 500);
};
async function addFiles(files) {
  for (const f of files) {
    try {
      const text = (await extractText(f)).trim();
      db.uploads = db.uploads.filter(u => u.name !== f.name).concat({ name: f.name, text });
      persist();
      toast(text.length < 200 ? `${f.name}: very little text found (scanned image?). Paste the text instead.` : `Added ${f.name} (${text.length.toLocaleString()} chars)`, text.length < 200);
    } catch (e) { toast(`${f.name}: ${e.message}`, true); }
  }
  paintProfile();
}
const drop = $("#drop");
drop.onclick = () => $("#file").click();
drop.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#file").click(); } };
$("#file").onchange = e => { addFiles([...e.target.files]); e.target.value = ""; }; // copy first: clearing value empties the FileList
drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); addFiles([...e.dataTransfer.files]); };

// ------------------------------------------------------------ import from LinkedIn (see linkedin.js)
$$("[data-lip]").forEach(b => b.onclick = () => {
  $$("[data-lip]").forEach(x => { x.classList.toggle("active", x === b); x.setAttribute("aria-selected", String(x === b)); });
  $$("[data-lipane]").forEach(p => p.hidden = p.dataset.lipane !== b.dataset.lip);
});
$("#btn-li-csv").onclick = () => $("#li-csv").click();
$("#li-csv").onchange = async e => {
  const picked = Array.from(e.target.files); e.target.value = "";
  if (!picked.length) return;
  const files = {};
  for (const f of picked) files[f.name] = await f.text(); // read on this device only
  const sections = fromExport(files);
  if (!sections) return toast("Those aren't LinkedIn export files. Choose the CSV files from the archive, such as Positions.csv or Skills.csv.", true);
  const { profile, added } = mergeExport(db.profile, sections);
  db.profile = profile; persist(); paintProfile();
  const parts = [["job", added.jobs], ["skill", added.skills], ["education entry", added.education], ["certification", added.certifications]]
    .filter(([, n]) => n).map(([label, n]) => `${n} ${label}${n > 1 && !label.endsWith("y") ? "s" : ""}`);
  const msg = parts.length ? `Added ${parts.join(", ")} to your profile.` : "Nothing new: everything in these files is already in your profile.";
  $("#li-csv-status").textContent = msg; toast(msg);
};
$("#btn-li-paste").onclick = () => {
  const text = $("#li-paste").value.trim();
  if (!text) return toast("Paste your LinkedIn text first", true);
  $("#pasted").value = text; $("#li-paste").value = "";
  $("#btn-build").click(); // the same AI step as "Build my profile"
};

// ------------------------------------------------------------ target role and keywords (see targets.js)
const tgs = () => (db.targets ||= targets.emptyTargets());
function paintTargets() {
  const t = tgs();
  if (document.activeElement !== $("#tg-role")) $("#tg-role").value = t.role || "";
  const fam = targets.familyFor(t.role);
  const cur = $("#tg-family").value || fam;
  $("#tg-family").innerHTML = `<option value="">Choose a family…</option>` + Object.keys(targets.ROLE_SKILLS).map(f => `<option ${f === cur ? "selected" : ""}>${esc(f)}</option>`).join("");
  const sug = $("#tg-family").value ? targets.suggestionsFor($("#tg-family").value, t) : [];
  $("#tg-suggest").innerHTML = sug.length ? `<span class="hint">Suggested for ${esc($("#tg-family").value)}:</span> ` + sug.map(s => `<button class="chip" data-sug="${esc(s)}">+ ${esc(s)}</button>`).join("") : "";
  $("#tg-list").innerHTML = t.keywords.length ? t.keywords.map(k => `
    <div class="tg-item st-${k.status}">
      <b>${esc(k.term)}</b>
      <span class="tg-st">${k.status === "have" ? "I have this" : k.status === "notyet" ? "Learning" : "open"}</span>
      <span class="tg-acts">
        <button class="btn small" data-tg="have" data-term="${esc(k.term)}" title="Confirm this is true; adds it to your skills">I have this</button>
        <button class="btn small ghost" data-tg="notyet" data-term="${esc(k.term)}" title="Keep it as something to learn">Not yet</button>
        <button class="btn small ghost danger" data-tg="remove" data-term="${esc(k.term)}" aria-label="Remove ${esc(k.term)}">${ic("x")}</button>
      </span>
    </div>`).join("") : `<p class="hint">No keywords yet. Add some above, or pick a family to see suggestions.</p>`;
}
function tgChanged(msg) { persist(); paintTargets(); if (msg) toast(msg); }
$("#tg-role").onchange = () => { tgs().role = $("#tg-role").value.trim().slice(0, 80); tgChanged(); };
$("#tg-family").onchange = () => paintTargets();
$("#btn-tg-add").onclick = () => { const v = $("#tg-add").value.trim(); if (!v) return; targets.addKeyword(tgs(), v); $("#tg-add").value = ""; tgChanged(); };
$("#tg-add").onkeydown = e => { if (e.key === "Enter") $("#btn-tg-add").click(); };
$("#tg-suggest").onclick = e => { const b = e.target.closest("[data-sug]"); if (b) { targets.addKeyword(tgs(), b.dataset.sug); tgChanged(); } };
$("#tg-list").onclick = e => {
  const b = e.target.closest("[data-tg]"); if (!b) return;
  const term = b.dataset.term, t = tgs();
  if (b.dataset.tg === "remove") { targets.removeKeyword(t, term); return tgChanged(); }
  if (b.dataset.tg === "notyet") { targets.setStatus(t, term, "notyet"); return tgChanged(); }
  // "I have this": the skill goes into the profile, but only after the user has confirmed it
  targets.setStatus(t, term, "have");
  db.profile = addSkillToProfile(db.profile, term); paintProfile();
  tgChanged(`Added ${term} to your skills.`);
};

$("#btn-build").onclick = async () => {
  db.profile = $("#profile").value;
  const pasted = $("#pasted").value.trim();
  if (!pasted && !db.uploads.length) return toast("Upload a resume or paste some info first", true);
  const btn = $("#btn-build"); btn.disabled = true;
  const auto = useKey(), t = auto ? task("#task-profile", "profile") : null;
  try {
    let profile;
    if (auto) { t.label("Building profile"); profile = await ai.apiProfile(db.settings, db, pasted, m => t.status(m)); }
    else profile = await exchange("Build your profile with a chatbot", () => ai.copyPasteText("profile", ai.profilePrompt(db, pasted)), ai.parseProfile, ai.describeProfile, false);
    if (pasted) db.uploads.push({ name: `Pasted text (${new Date().toLocaleDateString()})`, text: pasted });
    db.uploads.forEach(u => u.merged = true); // now part of the profile; left out of later prompts
    db.profile = profile; db.settings.welcomed = true; persist(); paintProfile(); $("#pasted").value = "";
    t?.done("Profile updated. Review it on the right.");
    toast("Profile updated. Review it on the right.");
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-build")) : toast(e.message, true); } }
  btn.disabled = false;
};

// ------------------------------------------------------------ generate
async function finalize(it, result, t) {
  const look = designOf(it.resume) || db.settings.design || {};
  it.keywords = result.keywords; it.resume = { ...result.resume, ...look }; it.notes = result.notes;
  if (result.profile_additions?.trim()) {
    db.profile = db.profile.trimEnd() + "\n\n## Added during tailoring (" + new Date().toLocaleDateString() + ")\n" + result.profile_additions.trim() + "\n";
    paintProfile(); toast("New facts you mentioned were added to your profile.");
  }
  const s = scoreResume(it.jd, it.resume, it.keywords);
  it.report = s.report; it.score = s.score; it.modified = Date.now();
  t?.last();
  t?.log(`ATS score: ${s.score}/100` + (s.mustPct != null ? ` · must-haves ${Math.round(s.mustPct)}%` : ""));
  return s;
}

// read a job link through the free link reader; the first use explains that the link goes to that service
async function readLink(url) {
  if (!db.settings.readerOk) {
    if (!confirm(`To read this link, ResumeWrite sends the web address (and only that, never your resume) to a free reader service, ${ai.READER_HOST}.\n\nContinue?`)) return null;
    db.settings.readerOk = true; persist();
  }
  const btn = $("#btn-readlink"); btn.disabled = true; btn.textContent = "Reading…";
  try {
    const text = await ai.fetchJdViaReader(url);
    $("#j-jd").value = text; paintQuickFit();
    toast("Job description filled in. Check it looks right, then continue.");
    return text;
  } catch (e) { toast(e.message, true); return null; }
  finally { btn.disabled = false; btn.innerHTML = `${ic("inbox")} Read link`; }
}
$("#btn-readlink").onclick = async () => {
  const url = $("#j-url").value.trim();
  if (!url) return toast("Paste the job link first", true);
  await readLink(url);
};

$("#btn-gen").onclick = async () => {
  const job = { company: $("#j-company").value.trim(), role: $("#j-role").value.trim(), jd: $("#j-jd").value.trim(),
                url: $("#j-url").value.trim(), max_pages: +$("#j-pages").value, notes: $("#j-notes").value.trim(), region: regionOf(db.settings.design) };
  if (!job.jd && !job.url && !job.role) return toast("Add a job description, URL, or role title", true);
  if (!job.jd && job.url && !(useKey() && db.settings.provider === "anthropic")) {
    const text = await readLink(job.url); // no Claude key: fall back to the free link reader (asks first)
    if (!text) return;
    job.jd = text;
  }
  if (profileEmpty() && !confirm("Your profile is still empty, so the AI will have nothing to work from. Continue anyway?")) return show("profile");
  const btn = $("#btn-gen"); btn.disabled = true;
  const auto = useKey(), t = auto ? task("#task-gen") : null;
  try {
    if (!job.jd && job.url) { t.label("Reading job posting"); job.jd = await ai.apiFetchJd(db.settings, job.url, m => t.status(m)); t.log("Job description fetched."); }
    const fit = state.fit?.key === jdKey(job.jd) ? state.fit.data : null;
    if (fit?.tailoring_tips?.length) job.notes = [job.notes, `From the fit check, emphasize: ${fit.tailoring_tips.join("; ")}`].filter(Boolean).join("\n");
    const title = [job.role || "Target role", job.company].filter(Boolean).join(" at ");
    const it = { id: store.newId(), title, company: job.company, role: job.role, created: Date.now(),
                 app: { status: "saved", link: job.url || "", history: [{ status: "saved", at: Date.now() }] }, fit,
                 jd: job.jd ? `# ${title}\n\n${job.jd}` : `# ${title}\n\n> No job description provided; tailored from typical requirements for this role.` };
    let result;
    if (auto) { t.label("Tailoring your resume"); result = await ai.apiTailor(db.settings, db, job, m => t.status(m)); }
    else result = await exchange("Tailor with a chatbot", lite => ai.copyPasteText("tailor", ai.tailorPrompt(db, job, lite), lite), ai.parseResult, ai.describeResult);
    const s = await finalize(it, result, t);
    if (auto && db.settings.autoRefine && (s.score < 80 || (s.mustPct ?? 100) < 90)) {
      t.label("Improving ATS coverage"); t.log("Score under target, so running one improvement pass…");
      const before = { ...it };
      try {
        const s2 = await finalize(it, await ai.apiRefine(db.settings, db, it, s.report, m => t.status(m)), t);
        if (s2.score < s.score) { Object.assign(it, before); t.log("Kept the first version (it scored higher)."); }
      } catch (e) { Object.assign(it, before); t.log(`Improvement pass skipped (${e.title || e.message}). Kept the first version.`); }
    }
    snapshot(it, "Generated");
    it.profile = db.activeProfile; db.resumes.unshift(it); persist(); paintHistory();
    t?.done("Your tailored resume is ready");
    state.celebrate = true;
    openItem(it.id);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-gen")) : toast(e.message, true); } }
  btn.disabled = false;
};

// free, instant score of any resume text against the posting: a score ring, the keywords found and missing, and the full report
function quickScore(name, text) {
  const jd = $("#j-jd").value.trim();
  if (!jd) return toast("Paste a job description above first", true);
  if (text.trim().length < 80) return toast("That file has hardly any readable text. Is it a scanned image?", true);
  const s = scoreResume(jd, text), m = matchTerms(jd, text);
  $("#qs-report").innerHTML = `<div class="qs-top"><div class="ring-wrap" id="qs-ring">${ring(s.score)}</div>
      <div><b>${esc(name)}</b><div class="${scoreClass(s.score)} qs-verdict">${s.score >= 80 ? "Strong match" : s.score >= 60 ? "Decent match" : "Weak match"} · ATS score ${s.score}/100</div>
      <div class="hint">${m.found.length} of ${m.found.length + m.missing.length} of the posting's key terms appear in this resume.</div></div></div>
    <div class="kw-chips">${m.found.slice(0, 16).map((k, i) => `<span class="kw ok" style="--i:${i}">${ic("check")} ${esc(k)}</span>`).join("")}${m.missing.slice(0, 12).map((k, i) => `<span class="kw miss" style="--i:${i + 16}">${esc(k)}</span>`).join("")}</div>
    <details class="qs-full"><summary>Full ATS report</summary>${md(s.report)}</details>
    <div class="row" style="margin-top:10px"><button class="btn primary" id="qs-tailor">${ic("nib")} Tailor it for this job</button></div>`;
  animateRing($("#qs-ring"));
  $("#qs-tailor").onclick = () => $("#btn-gen").click();
}
$("#btn-qs").onclick = () => {
  const u = db.uploads[+$("#qs-file").value];
  if (!u) return toast("Upload a resume first, or use 'Check another file'", true);
  quickScore(u.name, u.text);
};
$("#btn-qs-file").onclick = () => $("#qs-upload").click();
$("#qs-upload").onchange = async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try { quickScore(f.name, await extractText(f)); } catch (err) { toast(`Couldn't read ${f.name}: ${err.message}`, true); }
};

// ------------------------------------------------------------ profiles (one per kind of job)
const activeName = () => db.profiles.find(p => p.id === db.activeProfile)?.name || "Main";
function paintProfiles() {
  $("#profile-switch").innerHTML = db.profiles.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  $("#profile-switch").value = db.activeProfile;
}
// after switching, adding, or deleting a profile: refresh everything that shows profile data
function afterProfileChange(msg) {
  state.id = null; persist();
  paintProfile(); paintProfiles(); paintTargets(); paintHistory(); paintWins(); show("profile");
  toast(msg);
}
$("#profile-switch").onchange = e => { db = store.switchProfile(db, e.target.value); afterProfileChange(`Now using the ${activeName()} profile`); };
$("#btn-profile-new").onclick = () => {
  const name = (prompt("Name for the new profile, for example Nursing or Data analyst:") || "").trim();
  if (!name) return;
  db = store.addProfile(db, name.slice(0, 60));
  afterProfileChange(`New profile "${activeName()}" is ready. Add that work's experience to it.`);
};
$("#btn-profile-rename").onclick = () => {
  const cur = activeName();
  const name = (prompt(`New name for the "${cur}" profile:`, cur) || "").trim();
  if (!name || name === cur) return;
  store.renameProfile(db, db.activeProfile, name.slice(0, 60)); persist(); paintProfiles(); toast(`Renamed to "${name.slice(0, 60)}"`);
};
$("#btn-profile-delete").onclick = () => {
  const cur = activeName();
  if (db.profiles.length < 2) return toast("You need at least one profile, so this one can't be deleted.", true);
  if (!confirm(`Delete the "${cur}" profile? Its uploaded files are deleted too. Its resumes move to another profile, so none are lost.`)) return;
  db = store.deleteProfile(db, db.activeProfile);
  afterProfileChange(`Deleted "${cur}". Now using ${activeName()}.`);
};

// ------------------------------------------------------------ history
function paintHistory() {
  $("#hist").innerHTML = db.resumes.filter(r => store.resumeProfile(db, r) === db.activeProfile).map(r => `<li data-id="${r.id}" class="${r.id === state.id ? "active" : ""}">
      <div style="min-width:0"><div class="t">${esc(r.title)}</div><div class="d">${r.app && r.app.status !== "saved" ? `<span class="st st-${r.app.status}">${STATUS_LABEL[r.app.status]}</span> · ` : ""}${followDue(r) ? '<b class="due-txt">follow up</b> · ' : ""}${new Date(r.modified || r.created).toLocaleDateString()}</div></div>
      ${r.score != null ? mini(r.score) : ""}</li>`).join("")
    || `<li class="empty-h">No resumes yet.<br><a href="#" id="load-sample">See an example</a></li>`;
  $$("#hist li[data-id]").forEach(li => li.onclick = () => openItem(li.dataset.id));
  const ls = $("#load-sample");
  if (ls) ls.onclick = e => { e.preventDefault(); loadSample(); };
  paintSteps(); paintTrackerBadge();
}
function loadSample() {
  const it = structuredClone(SAMPLE); it.id = store.newId(); it.created = it.modified = Date.now();
  const s = scoreResume(it.jd, it.resume, it.keywords); it.report = s.report; it.score = s.score;
  it.profile = db.activeProfile; db.resumes.unshift(it); persist(); paintHistory(); openItem(it.id);
}

// ------------------------------------------------------------ review
async function renderFiles(it) {
  state.urls.forEach(u => URL.revokeObjectURL(u));
  const out = await renderAll(it.resume);
  const url = b => { const u = URL.createObjectURL(b); state.urls.push(u); return u; };
  state.files = { base: out.base, pdf: url(out.pdf), docx: url(out.docx), txt: url(out.txt) };
  $("#pdf").src = state.files.pdf + "#navpanes=0&view=FitH";
  $("#r-pages").textContent = `${out.pages} page${out.pages > 1 ? "s" : ""} · ${out.size}pt`;
  state.pages = out.pages; paintReady(it);
  const pn = $("#r-print"); pn.hidden = !out.print.length;
  pn.innerHTML = out.print.map(n => `<li>${ic("printer")} ${esc(n)}</li>`).join("");
  if (out.overflow) toast(`Resume is ${out.pages} pages, over the ${it.resume.max_pages || 1}-page target. Cut content rather than shrinking further.`, true);
  return out;
}
function paintReview(it) {
  $("#r-title").textContent = it.title;
  $("#btn-fix100").hidden = !(it.score != null && it.score < 100);
  const s = $("#r-score");
  if (it.score != null) {
    s.textContent = it.score >= 80 ? "Strong match" : it.score >= 60 ? "Decent match: see the ATS report" : "Weak match: see the ATS report";
    s.className = "score " + scoreClass(it.score);
    $("#r-ring").innerHTML = ring(it.score); animateRing($("#r-ring"));
  } else { s.textContent = ""; s.className = ""; $("#r-ring").innerHTML = ""; }
  paintKeywords(it); paintHonesty(it);
  $("#p-report").innerHTML = md(it.report);
  $("#p-notes").innerHTML = md(ai.notesMarkdown(it.notes));
  $("#p-jd").innerHTML = md(it.jd);
}
// honesty check: anything in the resume that can't be found in the user's own profile
function paintHonesty(it) {
  const box = $("#r-honest"), r = honestyCheck(db.profile, it.resume);
  box.hidden = r.noProfile || !r.checked;
  if (box.hidden) return;
  if (!r.items.length) {
    box.className = "honest ok";
    box.innerHTML = `<b>${ic("shield")} Honesty check passed</b><span class="hint">All ${r.checked} employers, dates, numbers, skills and credentials trace back to your profile.</span>`;
    return;
  }
  box.className = "honest warn";
  const skills = r.items.filter(x => x.kind === "skill"), others = r.items.filter(x => x.kind !== "skill");
  const row = x => `<li><span class="hk">${KIND_LABEL[x.kind]}</span><b>${esc(x.text)}</b><span class="hint">${esc(x.where)}</span></li>`;
  box.innerHTML = `<details open><summary><b>${ic("alert")} ${r.items.length} thing${r.items.length > 1 ? "s" : ""} to double-check</b>
      <span class="hint">Not found in your profile. If it's true, add it to your profile; if not, edit it out before you send this.</span></summary>
    <ul>${others.slice(0, 8).map(row).join("")}</ul>
    ${others.length > 8 ? `<details class="hon-more"><summary>Show ${others.length - 8} more</summary><ul>${others.slice(8).map(row).join("")}</ul></details>` : ""}
    ${skills.length ? `<div class="hon-skills"><span class="hk">Skills</span> <span>${skills.map(x => `<b>${esc(x.text)}</b>`).join(", ")}</span>
      <button class="btn small" id="hon-add">I have ${skills.length > 1 ? "these" : "this"}</button></div>` : ""}</details>`;
  const addAll = $("#hon-add");
  if (addAll) addAll.onclick = () => {
    for (const x of skills) db.profile = addSkillToProfile(db.profile, x.text);
    persist(); paintProfile(); paintHonesty(it); toast(`Added ${skills.length} skill${skills.length > 1 ? "s" : ""} to your profile`);
  };
}
// "Before you send": one checklist from the checks above, with a direct way to fix each open item
function paintReady(it) {
  const box = $("#r-ready");
  if (!it || it.id !== state.id) return;
  const t = it.keywords && Object.keys(it.keywords).length ? scoreResume(it.jd, it.resume, it.keywords).terms?.must_have : null;
  const h = profileEmpty() ? null : honestyCheck(db.profile, it.resume);
  const r = readiness({ score: it.score ?? null, honesty: h && !h.noProfile && h.checked ? h.items.length : null, pages: state.pages ?? null,
    maxPages: it.resume?.max_pages || 1, contact: it.resume?.contact, mustMissing: t ? t.missing.length : null,
    cover: !!it.cover?.letter, status: it.app?.status || "saved" });
  const wasOpen = box.open && !box.hidden;
  box.hidden = false; box.classList.toggle("is-ready", r.ready);
  const act = { cover: '<button class="btn small" data-ready="cover">Write one</button>', applied: '<button class="btn small" data-ready="applied">Mark as Applied</button>',
    score: it.score < 100 ? '<button class="btn small" data-ready="fix">Fix to 100</button>' : "" };
  box.innerHTML = `<summary>${ic(r.ready ? "seal" : "list")}<b>${r.ready ? "Ready to send" : "Before you send"}</b>
      <span class="hint">${r.done} of ${r.total} checks done${r.ready ? ". Download the Word file for portals, the PDF for people." : ""}</span></summary>
    <ul>${r.items.map(i => `<li class="${i.ok ? "ok" : ""}${i.optional ? " opt" : ""}">${ic(i.ok ? "check" : "circle")}<span><b>${esc(i.label)}</b>${i.optional ? ' <span class="tag alt">optional</span>' : ""}${i.fix ? `<span class="hint">${esc(i.fix)}</span>` : ""}</span>${!i.ok ? act[i.id] || "" : ""}</li>`).join("")}</ul>`;
  box.open = wasOpen || db.settings.readyOpen === true; // folded to one line until the user opens it; the choice is remembered
  box.ontoggle = () => { if (box.open === !!db.settings.readyOpen) return; db.settings.readyOpen = box.open; persist(); };
  $$("[data-ready]", box).forEach(b => b.onclick = () => {
    const k = b.dataset.ready;
    if (k === "cover") { selectLeft("cover"); $("#cover-card").scrollIntoView({ behavior: "smooth", block: "start" }); }
    else if (k === "fix") $("#btn-fix100").click();
    else { setStatus(it, "applied"); paintApp(it); paintHistory(); toast("Marked as Applied. A follow-up reminder is set for a week from today."); }
  });
}
// plain-language help for each missing keyword: where your own profile already backs it up, or a warning to only add it if true
function paintAdvice(box, missing) {
  if (!missing.length || profileEmpty()) return;
  const tips = advise(db.profile, missing).slice(0, 8);
  const row = x => x.found
    ? `<li class="adv-yes"><b>${esc(x.term)}</b><span>Your profile already backs this up${x.where ? ` (${esc(x.where)})` : ""}: <i>“${esc(x.snippet)}”</i> Ask for it to be worked into that role's bullets.</span>
        <button class="btn small" data-adv="${esc(x.term)}" data-ctx="${esc(x.where)}">Work it in</button></li>`
    : `<li class="adv-no"><b>${esc(x.term)}</b><span>Not in your profile. Add it only if you really have this experience; otherwise leave it out.</span></li>`;
  box.insertAdjacentHTML("beforeend", `<details class="adv-plan"><summary>Where each missing keyword could honestly go</summary><ul>${tips.map(row).join("")}</ul></details>`);
  $$("[data-adv]", box).forEach(b => b.onclick = () => {
    const f = $("#feedback");
    f.value = (f.value.trim() ? f.value.trim() + "\n" : "") + `Work ${b.dataset.adv} into my ${b.dataset.ctx || "relevant"} bullets, using only what my profile says about it.`;
    f.scrollIntoView({ behavior: "smooth", block: "center" }); f.focus();
  });
}
// matched / missing must-have keywords as chips; a missing one drafts a revision note
function paintKeywords(it) {
  const box = $("#r-kw");
  const t = it.keywords && Object.keys(it.keywords).length ? scoreResume(it.jd, it.resume, it.keywords).terms : null;
  const must = t?.must_have, nice = t?.nice_to_have;
  if (!must) { box.innerHTML = ""; return; }
  const total = must.found.length + must.missing.length;
  box.innerHTML = `<div class="kw-h"><b>Must-have keywords</b><span class="hint">${must.found.length} of ${total} in your resume${nice ? ` · nice-to-haves ${nice.found.length}/${nice.found.length + nice.missing.length}` : ""}</span>
      ${must.missing.length ? '<span class="hint kw-tip">Click a missing one if you really have that experience</span>' : ""}</div>
    <div class="kw-chips">${must.found.map((k, i) => `<span class="kw ok" style="--i:${i}">${ic("check")} ${esc(k)}</span>`).join("")}${must.missing.map((k, i) =>
      `<button class="kw miss" style="--i:${must.found.length + i}" data-kw="${esc(k)}" title="Not in your resume. Click to tell the AI about your experience with it.">+ ${esc(k)}</button>`).join("")}</div>`;
  paintAdvice(box, must.missing);
  $$("#r-kw [data-kw]").forEach(b => b.onclick = () => {
    const f = $("#feedback");
    f.value = (f.value.trim() ? f.value.trim() + "\n" : "") + `I do have experience with ${b.dataset.kw}: `;
    f.scrollIntoView({ behavior: "smooth", block: "center" }); f.focus(); f.setSelectionRange(f.value.length, f.value.length);
  });
}
async function openItem(id, tab = "resume") {
  const it = item(id); if (!it) return;
  // a resume is always worked on in its own profile, so the AI only ever gets that profile's details with it
  const owner = store.resumeProfile(db, it);
  if (owner !== db.activeProfile) { db = store.switchProfile(db, owner); persist(); paintProfile(); paintProfiles(); paintTargets(); paintWins(); toast(`Opened in the ${activeName()} profile`); }
  state.id = id; state.resume = structuredClone(it.resume); state.pages = null;
  $("#tab-review").disabled = false; show("review");
  $$("#hist li").forEach(li => li.classList.toggle("active", li.dataset.id === id));
  paintReview(it); buildEditor(); paintDesign(it); paintCover(it); paintPrep(it); paintOutreach(it); paintApp(it);
  selectLeft(tab);
  // celebrate a freshly generated strong match
  if (state.celebrate) { state.celebrate = false; if (it.score >= 80) setTimeout(() => fx.celebrate(), 450); }
  try { await renderFiles(it); } catch (e) { toast("Render failed: " + e.message, true); }
}
$$("[data-dl]").forEach(b => b.onclick = () => {
  if (!state.files) return;
  const ext = b.dataset.dl, a = document.createElement("a");
  a.href = state.files[ext]; a.download = `${state.files.base}.${ext}`; a.click();
});
// delete right away, with an Undo window instead of an "are you sure?" prompt
$("#btn-del").onclick = () => {
  const it = item(); if (!it) return;
  const index = db.resumes.findIndex(r => r.id === it.id);
  db.resumes.splice(index, 1); persist();
  state.id = null; $("#tab-review").disabled = true; show("job"); paintHistory();
  toastAction(`Deleted "${it.title}"`, "Undo", () => {
    db.resumes.splice(Math.min(index, db.resumes.length), 0, it); persist(); paintHistory(); openItem(it.id); toast("Restored");
  });
};
$("#btn-save").onclick = async () => {
  const it = item(); if (!it) return;
  const btn = $("#btn-save"); btn.disabled = true; btn.textContent = "Rendering…";
  try {
    ensureBase(it);
    it.resume = structuredClone(state.resume);
    const s = scoreResume(it.jd, it.resume, it.keywords);
    it.report = s.report; it.score = s.score; it.modified = Date.now();
    snapshot(it, "Edited by you");
    persist(); paintReview(it); paintHistory();
    $("#raw").value = JSON.stringify(state.resume, null, 2);
    const out = await renderFiles(it);
    toast(`Saved · ${out.pages} page(s) · ATS ${s.score}/100`);
  } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.textContent = "Save & re-render";
};
$("#btn-rev").onclick = async () => {
  const it = item(), fb = $("#feedback").value.trim();
  if (!it) return;
  if (!fb) return toast("Write some feedback or answers first", true);
  it.resume = structuredClone(state.resume); // include unsaved edits
  const btn = $("#btn-rev"); btn.disabled = true;
  const auto = useKey(), t = auto ? task("#task-rev", "revise") : null;
  try {
    let result;
    if (auto) { t.label("Revising"); result = await ai.apiRevise(db.settings, db, it, fb, m => t.status(m)); }
    else result = await exchange("Revise with a chatbot", lite => ai.copyPasteText("revise", ai.revisePrompt(db, it, fb, lite), lite), ai.parseResult, ai.describeResult);
    ensureBase(it);
    await finalize(it, result, t);
    snapshot(it, fb === RETARGET ? "Re-targeted by AI" : `AI revision: ${fb.length > 48 ? fb.slice(0, 48) + "…" : fb}`);
    persist(); paintHistory(); $("#feedback").value = "";
    t?.done("Revised");
    state.celebrate = true;
    openItem(it.id);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-rev")) : toast(e.message, true); } }
  btn.disabled = false;
};

// "Fix to 100": one AI pass aimed at every ATS gap the profile can truthfully support. The new version is kept only if it
// scores higher; anything the profile doesn't back up stays in the report as a gap to add to the profile if it's true.
async function fixAts(it) {
  if (!it) return;
  const btn = $("#btn-fix100"); btn.disabled = true;
  it.resume = structuredClone(state.resume); // include unsaved edits
  const before = { resume: structuredClone(it.resume), keywords: it.keywords, report: it.report, score: it.score, notes: it.notes };
  const auto = useKey(), t = auto ? task("#task-rev", "revise") : null;
  try {
    let result;
    if (auto) { t.label("Fixing ATS gaps"); result = await ai.apiRefine(db.settings, db, it, before.report, m => t.status(m)); }
    else result = await exchange("Fix ATS gaps with a chatbot", lite => ai.copyPasteText("revise", ai.refinePrompt(db, it, before.report), lite), ai.parseResult, ai.describeResult);
    ensureBase(it);
    await finalize(it, result, t);
    if (it.score < before.score) {
      Object.assign(it, before); t?.log("The new version scored lower, so the previous one was kept.");
      toast(`Kept the previous version: the new one scored ${it.score}, lower than ${before.score}.`, true);
    } else {
      snapshot(it, `ATS fix: ${before.score} → ${it.score}`);
      toast(it.score >= 100 ? "ATS score is 100." : `ATS score ${before.score} → ${it.score}. The remaining gaps aren't in your profile: add them there if they're true, then fix again.`);
    }
    persist(); paintHistory(); openItem(it.id);
    t?.done(`ATS score ${it.score}`);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, force => { state.forceCopy = force; fixAts(it).finally(() => { state.forceCopy = false; }); }) : toast(e.message, true); } }
  btn.disabled = false;
}
$("#btn-fix100").onclick = () => fixAts(item());

// ------------------------------------------------------------ cover letter
const COVER_DEFAULTS = { tone: "professional", length: "standard", manager: "", why: "", extra: "" };
const coverOpts = () => ({ tone: $("#cl-tone .sel")?.dataset.v || "professional", length: $("#cl-length .sel")?.dataset.v || "standard",
  manager: $("#cl-manager").value.trim(), why: $("#cl-why").value.trim(), extra: $("#cl-extra").value.trim() });
const coverUrls = [];
function chipGroup(sel, options, chosen) {
  $(sel).innerHTML = options.map(([v, label]) => `<button class="chip ${v === chosen ? "sel" : ""}" data-v="${v}">${esc(label)}</button>`).join("");
  $$(`${sel} .chip`).forEach(b => b.onclick = () => $$(`${sel} .chip`).forEach(x => x.classList.toggle("sel", x === b)));
}
function selectPane(p) { $$("#rtabs button").forEach(x => { x.classList.toggle("active", x.dataset.p === p); x.setAttribute("aria-selected", String(x.dataset.p === p)); }); $$("[data-pane]").forEach(x => x.hidden = x.dataset.pane !== p); }
async function paintCover(it) {
  const o = { ...COVER_DEFAULTS, ...(it.cover?.opts || {}) };
  chipGroup("#cl-tone", Object.keys(ai.TONES).map(k => [k, k[0].toUpperCase() + k.slice(1)]), o.tone);
  chipGroup("#cl-length", Object.entries(ai.LENGTHS).map(([k, [lo, hi]]) => [k, `${k[0].toUpperCase() + k.slice(1)} · ${lo}-${hi}`]), o.length);
  $("#cl-manager").value = o.manager; $("#cl-why").value = o.why; $("#cl-extra").value = o.extra;
  $("#cl-hint").textContent = hasKey() ? `Written by ${provLabel()}. Takes about a minute.` : `You'll paste a prompt into ${chatbot().label}.`;
  $("#task-cover").className = "task";
  const c = it.cover?.letter;
  $("#cl-result").hidden = !c; $("#cover-pdf").hidden = !c; $("#cover-empty").hidden = !!c;
  $("#btn-cover").innerHTML = c ? `${ic("refresh")} Rewrite cover letter` : `${ic("nib")} Write cover letter`;
  paintReady(it);
  coverUrls.splice(0).forEach(u => URL.revokeObjectURL(u));
  state.coverFiles = null;
  if (!c) return;
  $("#cl-text").value = ai.coverToText(c);
  $("#cl-checks").innerHTML = ai.coverChecks(c, it, o).map(([ok, m]) => `<span class="it ${ok ? "ok" : ""}">${ic(ok ? "check" : "circle")} ${esc(m)}</span>`).join("");
  $("#cl-questions").innerHTML = c.questions?.length ? md("**To make it stronger, tell the AI:**\n" + c.questions.map(q => `- ${q}`).join("\n")) : "";
  try {
    const out = await renderCover(it.resume, c, { company: it.company, manager: o.manager });
    const url = b => { const u = URL.createObjectURL(b); coverUrls.push(u); return u; };
    state.coverFiles = { base: out.base, pdf: url(out.pdf), docx: url(out.docx), txt: url(out.txt) };
    $("#cover-pdf").src = state.coverFiles.pdf + "#navpanes=0&view=FitH";
  } catch (e) { toast("Cover letter render failed: " + e.message, true); }
}
$("#btn-cover").onclick = async () => {
  const it = item(); if (!it) return;
  it.resume = structuredClone(state.resume); // write from the resume as currently edited
  if (it.cover?.letter && !confirm("Rewrite the cover letter? The current letter (including your edits) will be replaced.")) return;
  const opts = coverOpts(), btn = $("#btn-cover"); btn.disabled = true;
  const auto = useKey(), t = auto ? task("#task-cover", "cover") : null;
  try {
    let letter;
    if (auto) { t.label("Writing your cover letter"); letter = await ai.apiCover(db.settings, db, it, opts, m => t.status(m)); }
    else letter = await exchange("Write a cover letter with a chatbot", () => ai.copyPasteCover(ai.coverPrompt(db, it, opts)), ai.parseCover, ai.describeCover, false);
    if (!letter.signature) letter.signature = it.resume.name || "";
    it.cover = { letter, opts, updated: Date.now() }; it.modified = Date.now();
    persist(); t?.done("Your cover letter is ready");
    await paintCover(it); selectPane("cover");
    $("#cover-card").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-cover")) : toast(e.message, true); } }
  btn.disabled = false;
};
$("#btn-cover-save").onclick = async () => {
  const it = item(); if (!it?.cover) return;
  it.cover.letter = ai.textToCover($("#cl-text").value, it.cover.letter);
  it.cover.opts = coverOpts(); it.modified = Date.now(); persist();
  await paintCover(it); selectPane("cover"); toast("Cover letter saved");
};
$$("[data-cldl]").forEach(b => b.onclick = () => {
  if (!state.coverFiles) return;
  const ext = b.dataset.cldl, a = document.createElement("a");
  a.href = state.coverFiles[ext]; a.download = `${state.coverFiles.base}.${ext}`; a.click();
});
$("#btn-cover-copy").onclick = async () => {
  const it = item(); if (!it?.cover) return;
  const c = ai.textToCover($("#cl-text").value, it.cover.letter);
  const text = (c.subject ? `Subject: ${c.subject}\n\n` : "") + ai.coverToText(c);
  try { await navigator.clipboard.writeText(text); toast("Cover letter copied. Paste it into your email."); }
  catch { $("#cl-text").select(); document.execCommand("copy"); toast("Cover letter copied"); }
};

// ------------------------------------------------------------ review page: left-column tabs
function selectLeft(l) {
  $$("#ltabs button").forEach(b => { b.classList.toggle("active", b.dataset.l === l); b.setAttribute("aria-selected", String(b.dataset.l === l)); });
  $$("[data-lpane]").forEach(c => c.hidden = c.dataset.lpane !== l);
  selectPane({ cover: "cover", prep: "jd", outreach: "jd", app: "jd" }[l] || "preview"); // matching reference on the right
}
$$("#ltabs button, #rtabs button").forEach(b => { b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(b.classList.contains("active"))); });
$$("#ltabs button").forEach(b => b.onclick = () => selectLeft(b.dataset.l));

// ------------------------------------------------------------ application tracking
const STATUSES = [["saved", "Saved", "bookmark"], ["applied", "Applied", "send"], ["interview", "Interviewing", "mic"], ["offer", "Offer", "award"], ["rejected", "Rejected", "x"], ["withdrawn", "Withdrawn", "arrow-down"]];
const STATUS_LABEL = Object.fromEntries(STATUSES.map(([k, l]) => [k, l]));
const COLUMNS = [["saved", "Saved"], ["applied", "Applied"], ["interview", "Interviewing"], ["offer", "Offer"], ["closed", "Closed"]];
const colOf = s => ["rejected", "withdrawn"].includes(s) ? "closed" : s || "saved";
const localDate = (d = Date.now()) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const addDays = (day, n) => { const d = new Date(day + "T00:00"); d.setDate(d.getDate() + n); return localDate(d); };
const daysSince = day => Math.round((new Date(localDate() + "T00:00") - new Date(day + "T00:00")) / 864e5);
const niceDate = day => new Date(day + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
const niceDateTime = dt => new Date(dt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const appOf = it => (it.app ||= { status: "saved", history: [{ status: "saved", at: it.created || Date.now() }] });
const followDue = it => !!(it.app?.followUp && ["applied", "interview"].includes(it.app.status) && it.app.followUp <= localDate());
const dueCount = () => profileResumes().filter(followDue).length;

function setStatus(it, status) {
  const a = appOf(it);
  if (a.status === status) return;
  a.status = status; (a.history ||= []).push({ status, at: Date.now() });
  if (status === "applied") { a.appliedAt ||= localDate(); a.followUp ||= addDays(a.appliedAt, 7); } // default: nudge after a week
  if (["offer", "rejected", "withdrawn"].includes(status)) a.followUp = "";
  it.modified = Date.now(); persist();
  if (status === "offer") fx.celebrate();
}
function saveBlob(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

// calendar file (.ics) so the user's own calendar does the reminding
function ics(title, when, allDay, details) {
  const f = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const esc = t => String(t || "").replace(/[\\,;]/g, m => "\\" + m).replace(/\n/g, "\\n");
  const span = allDay ? [`DTSTART;VALUE=DATE:${when.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(when, 1).replace(/-/g, "")}`]
    : [`DTSTART:${f(new Date(when))}`, `DTEND:${f(new Date(new Date(when).getTime() + 3600e3))}`];
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ResumeWrite//EN", "BEGIN:VEVENT", `UID:${store.newId()}@resumewrite`, `DTSTAMP:${f(new Date())}`,
    ...span, `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(details)}`,
    "BEGIN:VALARM", allDay ? "TRIGGER:PT9H" : "TRIGGER:-PT30M", "ACTION:DISPLAY", `DESCRIPTION:${esc(title)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}

function paintApp(it) {
  const a = appOf(it);
  paintReady(it);
  $("#ap-status").innerHTML = STATUSES.map(([k, l, i]) => `<button class="seg st-${k} ${a.status === k ? "sel" : ""}" data-s="${k}">${ic(i)} ${l}</button>`).join("");
  $$("#ap-status [data-s]").forEach(b => b.onclick = () => { setStatus(it, b.dataset.s); paintApp(it); paintHistory(); toast(`Marked as ${STATUS_LABEL[b.dataset.s]}`); });
  $("#ap-applied").value = a.appliedAt || ""; $("#ap-follow").value = a.followUp || ""; $("#ap-interview").value = a.interviewAt || "";
  $("#ap-link").value = a.link || ""; $("#ap-contact").value = a.contact || ""; $("#ap-notes").value = a.notes || "";
  $("#ap-ics-follow").disabled = !a.followUp; $("#ap-ics-interview").disabled = !a.interviewAt;
  $("#ap-followed").hidden = !followDue(it);
  $("#ltab-app-dot").hidden = !followDue(it);
  const events = [...(a.history || []).map(h => ({ at: h.at, text: h.note || `Status: ${STATUS_LABEL[h.status] || h.status}`, s: h.status }))].sort((x, y) => y.at - x.at);
  paintOffer(it);
  $("#ap-timeline").innerHTML = events.map(e => `<li class="st-${e.s || "note"}"><b>${esc(e.text)}</b><span class="hint">${new Date(e.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></li>`).join("");
}
let appTimer;
["#ap-applied", "#ap-follow", "#ap-interview", "#ap-link", "#ap-contact", "#ap-notes"].forEach(sel => $(sel).addEventListener("input", () => {
  clearTimeout(appTimer);
  appTimer = setTimeout(() => {
    const it = item(); if (!it) return;
    const a = appOf(it);
    Object.assign(a, { appliedAt: $("#ap-applied").value, followUp: $("#ap-follow").value, interviewAt: $("#ap-interview").value,
      link: $("#ap-link").value.trim(), contact: $("#ap-contact").value.trim(), notes: $("#ap-notes").value });
    if (a.interviewAt && ["saved", "applied"].includes(a.status)) setStatus(it, "interview"); // an interview date means it's moving
    it.modified = Date.now(); persist(); paintApp(it); paintHistory();
    $("#ap-saved").textContent = "Saved"; setTimeout(() => $("#ap-saved").textContent = "", 1400);
  }, 450);
}));
$("#ap-ics-follow").onclick = () => {
  const it = item(), a = appOf(it);
  saveBlob(new Blob([ics(`Follow up: ${it.title}`, a.followUp, true, `Check in on your application.${a.contact ? `\nContact: ${a.contact}` : ""}${a.link ? `\n${a.link}` : ""}`)], { type: "text/calendar" }), "follow-up.ics");
};
$("#ap-ics-interview").onclick = () => {
  const it = item(), a = appOf(it);
  saveBlob(new Blob([ics(`Interview: ${it.title}`, a.interviewAt, false, `Prep sheet: open ResumeWrite > Interview prep.${a.contact ? `\nContact: ${a.contact}` : ""}`)], { type: "text/calendar" }), "interview.ics");
};
$("#ap-followed").onclick = () => {
  const it = item(), a = appOf(it);
  a.history.push({ status: a.status, at: Date.now(), note: "Followed up" });
  a.followUp = addDays(localDate(), 7); it.modified = Date.now(); persist();
  paintApp(it); paintHistory(); toast(`Nice. Next follow-up set for ${niceDate(a.followUp)}.`);
};

// ------------------------------------------------------------ offer & negotiation (Application tab)
const OFFER_FIELDS = ["base", "bonus", "equity", "signon", "pto", "remote", "currency", "start", "deadline", "notes"];
const fmtMoney = (n, cur) => n ? `${cur ? cur + " " : ""}${Math.round(n).toLocaleString()}` : "–";
function paintOffer(it) {
  const a = appOf(it), o = it.offer || {}, show = a.status === "offer" || Object.values(o).some(Boolean);
  $("#offer").hidden = !show; $("#offer-hint").hidden = show || ["rejected", "withdrawn"].includes(a.status);
  if (!show) return;
  for (const f of OFFER_FIELDS) { const el = $("#of-" + f); if (document.activeElement !== el) el.value = o[f] || ""; }
  const total = ai.firstYearTotal(o);
  $("#of-total").innerHTML = total ? `First-year total: <b>${fmtMoney(total, o.currency)}</b> <span class="hint">(base + bonus + equity per year + sign-on)</span>` : "";
  $("#of-ics").disabled = !o.deadline;
  // comparison across every job with an offer
  const offers = profileResumes().filter(r => num(r.offer?.base));
  if (offers.length >= 2) {
    const rowsDef = [["Base", r => num(r.offer.base), true], ["Bonus", r => ai.firstYearTotal({ base: r.offer.base, bonus: r.offer.bonus }) - num(r.offer.base), true],
      ["Equity / yr", r => num(r.offer.equity), true], ["Sign-on", r => num(r.offer.signon), true], ["First-year total", r => ai.firstYearTotal(r.offer), true],
      ["Time off", r => r.offer.pto || "–", false], ["Work setup", r => r.offer.remote || "–", false], ["Decide by", r => r.offer.deadline ? niceDate(r.offer.deadline) : "–", false]];
    $("#of-compare").innerHTML = `<h3 class="offer-h" style="margin-top:18px">${ic("scale")} Compare offers</h3><div class="cmp-wrap"><table class="in-tbl cmp"><thead><tr><th></th>${offers.map(r => `<th class="${r.id === it.id ? "cur" : ""}">${esc(r.company || r.title)}</th>`).join("")}</tr></thead><tbody>
      ${rowsDef.map(([label, get, numeric]) => { const vals = offers.map(get), best = numeric ? Math.max(...vals) : null;
        return `<tr class="${label === "First-year total" ? "tot" : ""}"><td>${label}</td>${vals.map((v, i) => `<td class="${numeric && v && v === best ? "best" : ""} ${offers[i].id === it.id ? "cur" : ""}">${numeric ? fmtMoney(v, offers[i].offer.currency) : esc(v)}${numeric && v && v === best ? " " + ic("star", "best-mark") : ""}</td>`).join("")}</tr>`; }).join("")}
      </tbody></table></div><p class="hint">The star marks the highest value in each row. Mark other jobs as Offer and enter their numbers to add them here.</p>`;
  } else $("#of-compare").innerHTML = "";
  // negotiation kit options
  const kit = it.offerKit, ko = kit?.opts || {};
  if (document.activeElement !== $("#of-target")) $("#of-target").value = ko.target || "";
  if (document.activeElement !== $("#of-market")) $("#of-market").value = ko.market || "";
  $("#of-mention").checked = !!ko.mention; $("#of-mention").closest("div").hidden = offers.filter(r => r.id !== it.id).length === 0;
  const pr = ko.priorities || ["Base salary"];
  $("#of-priorities").innerHTML = ai.PRIORITIES.map(p => `<button class="chip ${pr.includes(p) ? "sel" : ""}" data-pr="${esc(p)}">${esc(p)}</button>`).join("");
  $$("#of-priorities [data-pr]").forEach(b => b.onclick = () => b.classList.toggle("sel"));
  $("#of-hint").textContent = useKey() ? `Written by ${provLabel()}.` : `You'll paste a prompt into ${chatbot().label}.`;
  $("#btn-offer").innerHTML = kit ? `${ic("refresh")} Rewrite my negotiation kit` : `${ic("nib")} Write my negotiation kit`;
  $("#task-offer").className = "task";
  const k = kit?.data;
  const mail = (e, label) => `<div class="kit-mail"><div class="row" style="justify-content:space-between"><b>${label}</b><div class="row tight">
      <button class="btn small" data-kcopy="${esc(e.subject + "\n\n" + e.body)}">${ic("copy")} Copy</button>
      <a class="btn small" href="mailto:?subject=${encodeURIComponent(e.subject)}&body=${encodeURIComponent(e.body)}">${ic("mail")} Email</a></div></div>
      <div class="hint">Subject: ${esc(e.subject)}</div><pre class="kit-body">${esc(e.body)}</pre></div>`;
  $("#of-kit").innerHTML = k ? `${mail(k.counter_email, "Counter-offer email")}
    ${k.call_script.length ? `<div class="px"><h3>${ic("phone")} If they call</h3><ul>${k.call_script.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
    ${k.tips.length ? `<div class="px"><h3>${ic("bulb")} Tips for this offer</h3><ul>${k.tips.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
    <details class="adv"><summary>Acceptance and decline emails</summary>${mail(k.acceptance_email, "Accept the offer")}${mail(k.decline_email, "Decline politely")}</details>` : "";
  $$("#of-kit [data-kcopy]").forEach(b => b.onclick = () => copyText(b.dataset.kcopy, "Email"));
}
const num = v => ai.num(v);
let offerTimer;
OFFER_FIELDS.forEach(f => $("#of-" + f).addEventListener("input", () => {
  clearTimeout(offerTimer);
  offerTimer = setTimeout(() => {
    const it = item(); if (!it) return;
    it.offer = Object.fromEntries(OFFER_FIELDS.map(k => [k, $("#of-" + k).value.trim()]));
    it.modified = Date.now(); persist(); paintOffer(it);
  }, 400);
}));
$("#of-ics").onclick = () => {
  const it = item(), o = it?.offer; if (!o?.deadline) return;
  saveBlob(new Blob([ics(`Decide on offer: ${it.title}`, o.deadline, true, `First-year total: ${fmtMoney(ai.firstYearTotal(o), o.currency)}`)], { type: "text/calendar" }), "offer-deadline.ics");
};
$("#btn-offer").onclick = async () => {
  const it = item(); if (!it) return;
  if (!num(it.offer?.base)) return toast("Enter at least the base salary first.", true);
  const opts = { target: $("#of-target").value.trim(), market: $("#of-market").value.trim(), mention: $("#of-mention").checked,
    priorities: $$("#of-priorities .chip.sel").map(b => b.dataset.pr) };
  const others = opts.mention ? profileResumes().filter(r => r.id !== it.id && num(r.offer?.base))
    .map(r => ({ company: r.company || r.title, base: r.offer.base, currency: r.offer.currency, total: fmtMoney(ai.firstYearTotal(r.offer), r.offer.currency) })) : [];
  const auto = useKey(), btn = $("#btn-offer"); btn.disabled = true;
  const t = auto ? task("#task-offer", "offer") : null;
  try {
    let data;
    if (auto) { t.label("Writing your negotiation kit"); data = await ai.apiOffer(db.settings, db, it, it.offer, opts, others, m => t.status(m)); }
    else data = await exchange("Write a negotiation kit with a chatbot", () => ai.copyPasteOffer(ai.offerPrompt(db, it, it.offer, opts, others)), ai.parseOffer, ai.describeOffer, false);
    it.offerKit = { data, opts, updated: Date.now() }; it.modified = Date.now(); persist();
    t?.done("Your negotiation kit is ready"); paintOffer(it);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-offer")) : toast(e.message, true); } }
  btn.disabled = false;
};

// tracker board
function paintTracker() {
  const all = profileResumes(), n = s => all.filter(r => appOf(r).status === s).length;
  const applied = all.filter(r => appOf(r).status !== "saved").length;
  const heard = all.filter(r => ["interview", "offer", "rejected"].includes(appOf(r).status)).length;
  const stat = (v, l, cls = "") => `<div class="stat ${cls}"><b${typeof v === "number" ? ` data-count-to="${v}"` : ""}>${v}</b><span>${l}</span></div>`;
  $("#tr-stats").innerHTML = stat(all.length, "Total") + stat(applied, "Applied") + stat(applied ? Math.round(100 * heard / applied) + "%" : "–", "Response rate")
    + stat(n("interview"), "Interviewing", "c-interview") + stat(n("offer"), "Offers", "c-offer");
  const due = all.filter(followDue);
  $("#tr-due").hidden = !due.length;
  $("#tr-due").innerHTML = `<b>${ic("clock")} ${due.length} follow-up${due.length > 1 ? "s" : ""} due</b>` + due.map(r =>
    `<button class="chip" data-open="${r.id}">${esc(r.title)} · ${r.app.followUp < localDate() ? "overdue since " : "due "}${niceDate(r.app.followUp)}</button>`).join("");
  const card = r => {
    const a = appOf(r), meta = [];
    if (followDue(r)) meta.push(`<span class="tag-due">${ic("clock")} Follow up</span>`);
    if (r.fit) meta.push(`<span class="hint">${ic("target")} ${r.fit.score} fit</span>`);
    if (a.interviewAt && new Date(a.interviewAt) > new Date()) meta.push(`<span class="tag-int">${ic("mic")} ${niceDateTime(a.interviewAt)}</span>`);
    if (a.appliedAt && a.status === "applied") meta.push(`<span class="hint">Applied ${daysSince(a.appliedAt) === 0 ? "today" : daysSince(a.appliedAt) + "d ago"}</span>`);
    if (["rejected", "withdrawn"].includes(a.status)) meta.push(`<span class="hint">${STATUS_LABEL[a.status]}</span>`);
    if (r.prep?.data) meta.push(`<span class="hint">${ic("mic")} ${Object.values(r.prep.practiced || {}).filter(Boolean).length}/${r.prep.data.questions.length} practiced</span>`);
    return `<div class="tcard ${followDue(r) ? "is-due" : ""}" draggable="true" data-id="${r.id}">
      <div class="tc-top"><div style="min-width:0"><b>${esc(r.role || r.title)}</b><div class="hint">${esc(r.company || "")}</div></div>${r.score != null ? mini(r.score) : ""}</div>
      ${meta.length ? `<div class="tc-meta">${meta.join("")}</div>` : ""}
      <select class="tc-status" aria-label="Status">${STATUSES.map(([k, l]) => `<option value="${k}" ${a.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>`;
  };
  $("#board").innerHTML = all.length ? COLUMNS.map(([k, label]) => {
    const rs = all.filter(r => colOf(appOf(r).status) === k).sort((x, y) => (y.modified || y.created) - (x.modified || x.created));
    return `<div class="col c-${k}" data-col="${k}"><div class="col-h"><span>${label}</span><span class="count">${rs.length}</span></div>
      <div class="col-body">${rs.map(card).join("") || '<div class="col-empty">Drop here</div>'}</div></div>`;
  }).join("") : `<div class="board-empty"><div class="ec-i">${ic("clipboard")}</div><b>No applications yet</b><p class="hint">Every tailored resume you create lands here as "Saved". Move it along as you apply.</p>
      <button class="btn primary" data-goto2="job">${ic("plus")} Tailor a resume</button></div>`;
  fx.countAll($("#tr-stats"));
  $$("#tr-due [data-open]").forEach(b => b.onclick = () => openItem(b.dataset.open, "app"));
  $$("[data-goto2]").forEach(b => b.onclick = () => show(b.dataset.goto2));
  $$("#board .tcard").forEach(c => {
    const it = item(c.dataset.id);
    c.onclick = e => { if (!e.target.closest("select")) openItem(c.dataset.id, "app"); };
    $(".tc-status", c).onchange = e => { setStatus(it, e.target.value); paintTracker(); paintHistory(); };
    c.ondragstart = e => { e.dataTransfer.setData("text/plain", c.dataset.id); c.classList.add("dragging"); };
    c.ondragend = () => c.classList.remove("dragging");
  });
  $$("#board .col").forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add("over"); };
    col.ondragleave = () => col.classList.remove("over");
    col.ondrop = e => {
      e.preventDefault(); col.classList.remove("over");
      const it = item(e.dataTransfer.getData("text/plain")); if (!it) return;
      const k = col.dataset.col;
      if (colOf(appOf(it).status) !== k) { setStatus(it, k === "closed" ? "rejected" : k); paintTracker(); paintHistory(); toast(`${it.role || it.title}: ${STATUS_LABEL[appOf(it).status]}`); }
    };
  });
}
function paintTrackerBadge() {
  const n = dueCount(), b = $("#tracker-badge");
  b.hidden = !n; b.textContent = n;
}
$("#btn-tracker").onclick = () => show("tracker");
$("#btn-linkedin").onclick = () => show("linkedin");

// ------------------------------------------------------------ interview prep
const TYPE_LABELS = { recruiter: "Recruiter screen", manager: "Hiring manager", technical: "Technical", behavioral: "Behavioral / panel" };
let prepFilter = "All";
function paintPrep(it) {
  chipGroup("#ip-type", Object.keys(ai.INTERVIEW_TYPES).map(k => [k, TYPE_LABELS[k]]), it.prep?.opts?.type || "manager");
  $("#ip-notes").value = it.prep?.opts?.notes || "";
  $("#ip-hint").textContent = hasKey() ? `Written by ${provLabel()}. Takes 1-2 minutes.` : `You'll paste a prompt into ${chatbot().label}.`;
  $("#task-prep").className = "task";
  const p = it.prep?.data;
  $("#prep-result").hidden = !p; $("#btn-prep").innerHTML = p ? `${ic("refresh")} Regenerate questions` : `${ic("nib")} Prepare me`;
  if (!p) return;
  it.prep.practiced ||= {}; it.prep.notes ||= {};
  const done = p.questions.filter((q, i) => it.prep.practiced[i]).length, pct = Math.round(100 * done / p.questions.length);
  $("#ip-count").textContent = `${done} of ${p.questions.length} practiced`; $("#ip-pct").textContent = pct + "%";
  $("#ip-meter").style.width = Math.max(pct, 3) + "%";
  const cats = ["All", ...ai.PREP_CATEGORIES.filter(c => p.questions.some(q => q.category === c))];
  if (!cats.includes(prepFilter)) prepFilter = "All";
  $("#ip-filter").innerHTML = cats.map(c => `<button class="chip ${c === prepFilter ? "sel" : ""}" data-f="${c}">${c}${c === "All" ? "" : ` · ${p.questions.filter(q => q.category === c).length}`}</button>`).join("");
  $$("#ip-filter [data-f]").forEach(b => b.onclick = () => { prepFilter = b.dataset.f; paintPrep(it); });
  $("#ip-list").classList.toggle("practice", $("#ip-practice").checked);
  $("#ip-list").innerHTML = p.questions.map((q, i) => (prepFilter !== "All" && q.category !== prepFilter) ? "" : `
    <details class="q ${it.prep.practiced[i] ? "done" : ""}" data-i="${i}">
      <summary><span class="qcat c-${q.category.toLowerCase().replace(/[^a-z]/g, "")}">${esc(q.category)}</span><span class="qt">${esc(q.question)}</span>
        <label class="qdone" title="Mark as practiced"><input type="checkbox" ${it.prep.practiced[i] ? "checked" : ""}> Practiced</label></summary>
      <div class="qbody">
        ${q.why ? `<p class="why"><b>Why they ask:</b> ${esc(q.why)}</p>` : ""}
        <button class="btn small reveal">${ic("eye")} Show answer</button>
        <div class="star">
          ${[["S", "Situation", q.answer.situation], ["T", "Task", q.answer.task], ["A", "Action", q.answer.action], ["R", "Result", q.answer.result]].filter(x => x[2])
            .map(([k, l, v]) => `<div class="sr"><span class="sk" title="${l}">${k}</span><div><b>${l}</b><p>${esc(v)}</p></div></div>`).join("")}
          ${q.talking_points.length ? `<ul class="tp">${q.talking_points.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
          ${q.has_evidence ? (q.evidence ? `<p class="ev">${ic("pin")} From: ${esc(q.evidence)}</p>` : "") : `<p class="ev warn">${ic("alert")} Your profile has no direct evidence for this. Prepare an honest answer (adjacent experience, how you'd learn it), and don't invent a story.</p>`}
        </div>
        <label>My notes / my own answer</label><textarea rows="3" class="qnote" placeholder="Rehearse it in your own words…">${esc(it.prep.notes[i] || "")}</textarea>
        <div class="pf-row"><button class="btn small primary practice-go">${ic("mic")} Get feedback on my answer</button><span class="hint">Write your answer above first. Nothing is saved until you ask.</span></div>
        ${feedbackHtml(it.prep.feedback?.[i])}
      </div>
    </details>`).join("");
  $$("#ip-list .q").forEach(d => {
    const i = +d.dataset.i;
    $(".qdone", d).onclick = e => e.stopPropagation();
    $(".qdone input", d).onchange = e => { it.prep.practiced[i] = e.target.checked; persist(); paintPrep(it); if (Object.values(it.prep.practiced).filter(Boolean).length === p.questions.length) { toast("Every question practiced. You're ready."); fx.celebrate(); } };
    $(".reveal", d).onclick = () => d.classList.add("revealed");
    $(".practice-go", d).onclick = () => practiceQ(it, p, i);
    let tm; $(".qnote", d).oninput = e => { clearTimeout(tm); tm = setTimeout(() => { it.prep.notes[i] = e.target.value; persist(); }, 400); };
  });
  if (openQ != null) $(`#ip-list .q[data-i="${openQ}"]`)?.setAttribute("open", "");
  const sec = (h, xs, icon) => xs.length ? `<div class="px"><h3>${ic(icon)} ${h}</h3><ul>${xs.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
  $("#ip-extra").innerHTML = sec("Questions to ask them", p.ask_them, "question") + sec("Brush up on", p.focus_areas, "book") + sec("Gaps to address honestly", p.gaps, "compass");
}
// interview practice: feedback on the candidate's own answer to one question
let openQ = null; // keep the card the user is working on open when the list repaints
function feedbackHtml(f) {
  if (!f) return "";
  const tone = f.score >= 8 ? "good" : f.score >= 6 ? "mid" : "bad";
  const list = (h, xs, icon) => xs?.length ? `<p class="pf-l">${ic(icon)} <b>${h}</b></p><ul>${xs.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  return `<div class="pf ${tone}">
      <div class="pf-h"><span class="pf-score">${f.score}<small>/10</small></span><b>${esc(f.verdict || "Feedback on your answer")}</b></div>
      ${list("Working well", f.strengths, "check")}${list("Improve", f.improvements, "pencil")}
      <p class="pf-l">${ic("chat")} <b>A tighter version</b></p><p class="pf-rw">${esc(f.rewrite)}</p>
      ${f.follow_up ? `<p class="hint">${ic("question")} They might ask next: <i>${esc(f.follow_up)}</i></p>` : ""}
    </div>`;
}
async function practiceQ(it, p, i, force = false) {
  const answer = ($(`#ip-list .q[data-i="${i}"] .qnote`)?.value || "").trim();
  if (answer.split(/\s+/).filter(Boolean).length < 15) return toast("Write your answer first (a few sentences), then ask for feedback.", true);
  it.prep.notes[i] = answer; persist();
  state.forceCopy = force; const auto = useKey(); state.forceCopy = false;
  const t = auto ? task("#task-prep", "practice") : null;
  openQ = i;
  try {
    let f;
    if (auto) { t.label("Reviewing your answer"); f = await ai.apiPractice(db.settings, db, it, p.questions[i], answer, m => t.status(m)); }
    else f = await exchange("Get feedback on your answer", () => ai.copyPastePractice(ai.practicePrompt(db, it, p.questions[i], answer)), ai.parsePractice, ai.describePractice, false);
    t?.done("Feedback ready");
    it.prep.feedback ||= {}; it.prep.feedback[i] = { ...f, answer, at: Date.now() };
    it.prep.practiced ||= {}; it.prep.practiced[i] = true; // asking for feedback counts as practising
    persist(); paintPrep(it);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, force2 => practiceQ(it, p, i, force2)) : toast(e.message, true); } }
}
$("#ip-practice").onchange = () => { $("#ip-list").classList.toggle("practice", $("#ip-practice").checked); $$("#ip-list .q").forEach(d => d.classList.remove("revealed")); };
$("#btn-prep").onclick = async () => {
  const it = item(); if (!it) return;
  it.resume = structuredClone(state.resume);
  const opts = { type: $("#ip-type .sel")?.dataset.v || "manager", notes: $("#ip-notes").value.trim() };
  const worked = it.prep && (Object.values(it.prep.practiced || {}).some(Boolean) || Object.values(it.prep.notes || {}).some(Boolean));
  if (worked && !confirm("Regenerate the questions? Your practiced marks and notes for the current questions will be cleared.")) return;
  const btn = $("#btn-prep"); btn.disabled = true;
  const auto = useKey(), t = auto ? task("#task-prep", "prep") : null;
  try {
    let data;
    if (auto) { t.label("Preparing your interview kit"); data = await ai.apiInterview(db.settings, db, it, opts, m => t.status(m)); }
    else data = await exchange("Prepare for the interview with a chatbot", () => ai.copyPasteInterview(ai.interviewPrompt(db, it, opts)), ai.parseInterview, ai.describeInterview, false);
    it.prep = { data, opts, practiced: {}, notes: {}, updated: Date.now() }; it.modified = Date.now();
    persist(); t?.done("Your interview kit is ready"); prepFilter = "All"; paintPrep(it);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-prep")) : toast(e.message, true); } }
  btn.disabled = false;
};
$("#btn-prep-docx").onclick = async () => { const it = item(); if (!it?.prep) return; saveBlob(await buildPrepDocx(it.title, it.prep.data, it.prep), "Interview_Prep.docx"); };
$("#btn-prep-txt").onclick = () => { const it = item(); if (!it?.prep) return; saveBlob(new Blob([ai.interviewToText(it.prep.data, it, it.prep)], { type: "text/plain;charset=utf-8" }), "Interview_Prep.txt"); };
$("#btn-prep-copy").onclick = async () => {
  const it = item(); if (!it?.prep) return;
  try { await navigator.clipboard.writeText(ai.interviewToText(it.prep.data, it, it.prep)); toast("Interview kit copied"); } catch { toast("Your browser blocked the clipboard. Use Download instead.", true); }
};

// ------------------------------------------------------------ fit check (job page)
const jdKey = jd => `${(jd || "").trim().length}:${(jd || "").trim().slice(0, 160)}`;
const profileText = () => [db.profile, ...db.uploads.filter(u => !u.merged).map(u => u.text)].join("\n");
const currentJob = () => ({ company: $("#j-company").value.trim(), role: $("#j-role").value.trim(), jd: $("#j-jd").value.trim() });
function paintQuickFit() {
  const jd = $("#j-jd").value.trim(), box = $("#quick-fit");
  if (jd.length < 120 || profileEmpty()) { box.hidden = true; return; }
  const m = matchTerms(jd, profileText());
  box.hidden = false;
  box.innerHTML = `<div class="qf-h"><span class="mini ${scoreClass(m.pct)}" style="--p:${m.pct}"><b>${m.pct}</b></span>
      <div><b>Quick estimate (no AI): your profile already mentions ${m.pct}% of this posting's key terms</b>
      <div class="hint">A rough keyword check. Use <b>Check my fit first</b> for an honest assessment of experience, seniority, and gaps.</div></div></div>
    <div class="kw-chips">${m.found.slice(0, 14).map((k, i) => `<span class="kw ok" style="--i:${i}">${ic("check")} ${esc(k)}</span>`).join("")}${m.missing.slice(0, 10).map((k, i) => `<span class="kw miss" style="--i:${i + 14}">${esc(k)}</span>`).join("")}</div>`;
  if (state.fit && state.fit.key !== jdKey(jd)) $("#fit-result").hidden = true; // result belongs to a different posting
}
let qfTimer;
$("#j-jd").addEventListener("input", () => { clearTimeout(qfTimer); qfTimer = setTimeout(paintQuickFit, 350); });
function paintFit(f) {
  const box = $("#fit-result"), cls = { "Strong fit": "good", "Good fit": "good", "Stretch": "mid", "Long shot": "bad" }[f.verdict] || "mid";
  const list = (xs, icon) => xs.map(x => `<li>${icon ? icon + " " : ""}${esc(x)}</li>`).join("");
  box.hidden = false;
  box.innerHTML = `<div class="fit-top"><div class="ring-wrap" id="fit-ring">${ring(f.score)}</div>
      <div><span class="verdict ${cls}">${esc(f.verdict)}</span><p class="fit-sum">${esc(f.summary)}</p>${f.recommendation ? `<p class="fit-rec">${ic("arrow-right")} ${esc(f.recommendation)}</p>` : ""}</div></div>
    ${f.dealbreakers.length ? `<div class="fit-deal"><b>${ic("alert")} Possible deal-breakers</b><ul>${list(f.dealbreakers)}</ul></div>` : ""}
    <div class="fit-grid">
      <div class="px"><h3>${ic("star")} Strengths</h3><ul>${list(f.strengths) || "<li>None found</li>"}</ul></div>
      <div class="px"><h3>${ic("map")} Gaps</h3><ul>${f.gaps.map(g => `<li><span class="sev ${g.severity === "must-have" ? "must" : ""}">${g.severity}</span> <b>${esc(g.requirement)}</b>${g.how_to_address ? `<br><span class="hint">${esc(g.how_to_address)}</span>` : ""}</li>`).join("") || "<li>No notable gaps</li>"}</ul></div>
    </div>
    ${f.tailoring_tips.length ? `<div class="px"><h3>${ic("pen")} What to emphasize</h3><ul>${list(f.tailoring_tips)}</ul><p class="hint">These tips are passed to the tailoring step automatically.</p></div>` : ""}
    <div class="row" style="margin-top:12px"><button class="btn primary" id="fit-go">${ic("nib")} Tailor my resume for this job</button><button class="btn ghost" id="fit-close">Hide</button></div>`;
  animateRing($("#fit-ring"));
  $("#fit-go").onclick = () => $("#btn-gen").click();
  $("#fit-close").onclick = () => { box.hidden = true; };
}
$("#btn-fit").onclick = async () => {
  const job = currentJob();
  if (job.jd.length < 80) return toast("Paste the job description first. The fit check needs the posting text.", true);
  if (profileEmpty()) return toast("Add your profile first, so there's something to compare against.", true);
  const auto = useKey(), btn = $("#btn-fit"); btn.disabled = true;
  const t = auto ? task("#task-fit", "fit") : null;
  try {
    let f;
    if (auto) { t.label("Checking your fit"); f = await ai.apiFit(db.settings, db, job, m => t.status(m)); }
    else f = await exchange("Check your fit with a chatbot", () => ai.copyPasteFit(ai.fitPrompt(db, job)), ai.parseFit, ai.describeFit, false);
    state.fit = { key: jdKey(job.jd), data: f };
    t?.hide(); paintFit(f);
    $("#fit-result").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-fit")) : toast(e.message, true); } }
  btn.disabled = false;
};

// ------------------------------------------------------------ outreach messages
let orType = "recruiter";
const OR_NOTES_HINT = { thankyou: "(what you discussed, who you met: makes it specific)", followup: "(anything new since you applied)", referral: "(why them, what you'd like to ask)", connect: "(why you want to connect)", recruiter: "(optional)" };
function orCounts() {
  const T = ai.OUTREACH_TYPES[orType], body = $("#or-body").value, short = $("#or-short").value;
  const words = body.split(/\s+/).filter(Boolean).length;
  const over = T.chars && body.length > T.chars;
  $("#or-count").textContent = T.chars ? `${body.length}/${T.chars} characters${over ? " · too long for LinkedIn" : ""}` : `${words} words · ${body.length} characters`;
  $("#or-count").classList.toggle("over", !!over);
  $("#or-short-count").textContent = `${short.length}/300`;
  $("#or-short-count").classList.toggle("over", short.length > 300);
  const subject = $("#or-subject").value;
  $("#btn-or-mail").href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
function paintOutreach(it) {
  const saved = it.outreach || {};
  $("#or-type").innerHTML = Object.entries(ai.OUTREACH_TYPES).map(([k, T]) => `<button class="otype ${k === orType ? "sel" : ""}" data-t="${k}">
      <span class="oi">${ic(T.icon)}</span><span>${esc(T.label)}</span>${saved[k] ? '<i class="odot" title="Written"></i>' : ""}</button>`).join("");
  $$("#or-type [data-t]").forEach(b => b.onclick = () => { orType = b.dataset.t; paintOutreach(it); });
  const T = ai.OUTREACH_TYPES[orType], m = saved[orType], o = m?.opts || {};
  $("#or-recipient").value = o.recipient ?? (orType === "thankyou" || orType === "followup" ? (it.app?.contact || "") : "");
  $("#or-relation").value = o.relation || ""; $("#or-notes").value = o.notes || "";
  $("#or-notes-hint").textContent = OR_NOTES_HINT[orType];
  $("#or-relation").closest("div").hidden = !["referral", "connect"].includes(orType);
  $("#or-hint").textContent = useKey() ? `Written by ${provLabel()}.` : `You'll paste a prompt into ${chatbot().label}.`;
  $("#btn-outreach").innerHTML = m ? `${ic("refresh")} Rewrite message` : `${ic("nib")} Write message`;
  $("#task-outreach").className = "task";
  $("#or-result").hidden = !m;
  if (!m) return;
  $("#or-subject-row").hidden = !T.email; $("#or-short-row").hidden = !!T.chars;
  $("#btn-or-short").hidden = !!T.chars || !m.short_version; $("#btn-or-mail").hidden = !T.email;
  $("#or-subject").value = m.subject || ""; $("#or-body").value = m.body; $("#or-short").value = m.short_version || "";
  $("#or-sent").textContent = m.sentAt ? `Logged as sent on ${new Date(m.sentAt).toLocaleDateString()}.` : "";
  orCounts();
}
let orTimer;
["#or-subject", "#or-body", "#or-short"].forEach(sel => $(sel).addEventListener("input", () => {
  orCounts(); clearTimeout(orTimer);
  orTimer = setTimeout(() => { const it = item(), m = it?.outreach?.[orType]; if (!m) return;
    Object.assign(m, { subject: $("#or-subject").value, body: $("#or-body").value, short_version: $("#or-short").value }); persist(); }, 400);
}));
$("#btn-outreach").onclick = async () => {
  const it = item(); if (!it) return;
  it.resume = structuredClone(state.resume);
  const opts = { type: orType, recipient: $("#or-recipient").value.trim(), relation: $("#or-relation").value.trim(), notes: $("#or-notes").value.trim() };
  if (it.outreach?.[orType] && !confirm("Rewrite this message? Your current version (including edits) will be replaced.")) return;
  const auto = useKey(), btn = $("#btn-outreach"); btn.disabled = true;
  const t = auto ? task("#task-outreach", "outreach") : null;
  try {
    let m;
    if (auto) { t.label("Writing your message"); m = await ai.apiOutreach(db.settings, db, it, opts, x => t.status(x)); }
    else m = await exchange("Write a message with a chatbot", () => ai.copyPasteOutreach(ai.outreachPrompt(db, it, opts)), ai.parseOutreach, ai.describeOutreach, false);
    (it.outreach ||= {})[orType] = { ...m, opts, updated: Date.now() }; it.modified = Date.now();
    persist(); t?.done("Your message is ready"); paintOutreach(it);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-outreach")) : toast(e.message, true); } }
  btn.disabled = false;
};
const copyText = async (text, what) => {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied`); }
  catch { toast("Your browser blocked the clipboard. Select the text and copy it.", true); }
};
$("#btn-or-copy").onclick = () => copyText(($("#or-subject-row").hidden || !$("#or-subject").value ? "" : `Subject: ${$("#or-subject").value}\n\n`) + $("#or-body").value, "Message");
$("#btn-or-short").onclick = () => copyText($("#or-short").value, "Short version");
$("#btn-or-log").onclick = () => {
  const it = item(), m = it?.outreach?.[orType]; if (!m) return;
  const a = appOf(it), T = ai.OUTREACH_TYPES[orType];
  m.sentAt = Date.now();
  a.history.push({ status: a.status, at: Date.now(), note: `Sent: ${T.label}${m.opts?.recipient ? ` to ${m.opts.recipient}` : ""}` });
  if (orType === "followup") a.followUp = addDays(localDate(), 7); // next nudge in a week
  it.modified = Date.now(); persist(); paintOutreach(it); paintApp(it); paintHistory();
  toast(orType === "followup" ? `Logged. Next follow-up set for ${niceDate(a.followUp)}.` : "Logged on the application timeline.");
};

// ------------------------------------------------------------ resume templates
const designOf = r => r && (r.template || r.font || r.accent || r.paper || r.region) ? { template: r.template, font: r.font, accent: r.accent, paper: r.paper, region: r.region } : null;
function paintDesign(it) {
  const r = state.resume, cur = TEMPLATES[r.template] ? r.template : (db.settings.design?.template || "classic");
  const T = TEMPLATES[cur], accent = r.accent || T.accent, font = r.font || T.font;
  $("#tpl-grid").innerHTML = Object.entries(TEMPLATES).map(([k, t]) => `<button class="tpl ${k === cur ? "sel" : ""}" data-tpl="${k}" style="--ac:#${ACCENTS[k === cur ? accent : t.accent]}">
      <span class="tpl-thumb t-${k}"><i class="n"></i><i class="c"></i><i class="h"></i><i class="l"></i><i class="l s"></i><i class="h"></i><i class="l"></i><i class="l s"></i><i class="l"></i></span>
      <b>${esc(t.label)}</b><small>${esc(t.blurb)}</small></button>`).join("");
  $("#tpl-region").innerHTML = Object.entries(REGIONS).map(([k, g]) => `<option value="${k}">${esc(g.label)}</option>`).join("");
  $("#tpl-paper").innerHTML = Object.entries(PAPERS).map(([k, p]) => `<option value="${k}" ${k === Object.keys(PAPERS).find(x => PAPERS[x] === paperOf(r)) ? "selected" : ""}>${esc(p.label)}</option>`).join("");
  $("#tpl-font").innerHTML = Object.entries(FONTS).map(([k, f]) => `<option value="${k}" ${k === font ? "selected" : ""}>${esc(f.label)}</option>`).join("");
  $("#tpl-accent").innerHTML = Object.entries(ACCENTS).map(([k, hex]) => `<button class="sw ${k === accent ? "sel" : ""}" data-ac="${k}" title="${k}" style="--c:#${hex}"></button>`).join("");
  $("#tpl-default").checked = !!db.settings.design && db.settings.design.template === cur && (db.settings.design.accent || T.accent) === accent;
  $$("#tpl-grid [data-tpl]").forEach(b => b.onclick = () => applyDesign(it, { template: b.dataset.tpl, accent: undefined, font: undefined }));
  // every handler passes the other per-resume settings through, so changing one doesn't reset the rest
  const kept = { paper: r.paper, region: r.region };
  $("#tpl-region").value = regionOf(r);
  $$("#tpl-accent [data-ac]").forEach(b => b.onclick = () => applyDesign(it, { ...kept, template: cur, font: r.font, accent: b.dataset.ac }));
  $("#tpl-font").onchange = e => applyDesign(it, { ...kept, template: cur, accent: r.accent, font: e.target.value });
  $("#tpl-paper").onchange = e => applyDesign(it, { ...kept, template: cur, accent: r.accent, font: r.font, paper: e.target.value });
  // a region sets the default paper too, unless this resume has its own paper choice
  $("#tpl-region").onchange = e => applyDesign(it, { ...kept, template: cur, accent: r.accent, font: r.font, region: e.target.value });
  $("#tpl-default").onchange = e => {
    db.settings.design = e.target.checked ? { template: cur, font: r.font, accent: r.accent } : null; persist();
    toast(e.target.checked ? "New resumes will use this look" : "New resumes will use Classic");
  };
}
async function applyDesign(it, look) {
  Object.assign(state.resume, look); Object.assign(it.resume, look);
  // template, font and accent can be cleared; paper and region are only ever set by their own controls
  for (const k of ["template", "font", "accent"]) { if (look[k] === undefined) { delete state.resume[k]; delete it.resume[k]; } }
  if ($("#tpl-default").checked) db.settings.design = designOf(it.resume);
  it.modified = Date.now(); persist(); paintDesign(it);
  try { await renderFiles(it); if (it.cover?.letter) paintCover(it); selectPane("preview"); }
  catch (e) { toast("Render failed: " + e.message, true); }
}

// ------------------------------------------------------------ LinkedIn optimizer
function liKeywords() {
  const count = new Map();
  for (const r of profileResumes()) for (const k of r.keywords?.must_have || []) {
    const t = (typeof k === "string" ? k : k.term || "").trim(); if (!t) continue;
    const key = t.toLowerCase(); count.set(key, { t, n: (count.get(key)?.n || 0) + 1 });
  }
  return [...count.values()].sort((a, b) => b.n - a.n).slice(0, 24).map(x => x.t);
}
const defaultRoles = () => [...new Set(profileResumes().map(r => r.role || r.keywords?.job_title).filter(Boolean))].slice(0, 3).join(", ");
function counter(n, max) { return `<span class="hint counter ${n > max ? "over" : ""}">${n.toLocaleString()}/${max.toLocaleString()}</span>`; }
function paintLinkedin() {
  const L = db.linkedin, o = L?.opts || {};
  $("#li-roles").value = o.roles ?? defaultRoles();
  chipGroup("#li-tone", Object.keys(ai.LI_TONES).map(k => [k, k[0].toUpperCase() + k.slice(1)]), o.tone || "professional");
  $("#li-current-headline").value = o.headline || ""; $("#li-current-about").value = o.about || "";
  $("#li-hint").textContent = useKey() ? `Written by ${provLabel()}.` : `You'll paste a prompt into ${chatbot().label}.`;
  $("#btn-li").innerHTML = L?.data ? `${ic("refresh")} Re-optimize` : `${ic("nib")} Optimize my LinkedIn`;
  $("#task-li").className = "task";
  const d = L?.data, kws = liKeywords();
  const have = d ? [d.headlines[0] || "", d.about, d.skills.join(" "), ...d.experiences.map(e => e.description)].join(" ").toLowerCase() : "";
  $("#li-keywords").innerHTML = kws.length ? kws.map((k, i) => `<span class="kw ${d && have.includes(k.toLowerCase()) ? "ok" : "miss"}" style="--i:${i}">${d && have.includes(k.toLowerCase()) ? ic("check") + " " : ""}${esc(k)}</span>`).join("")
    : '<span class="hint">Tailor a resume first to collect keywords.</span>';
  const res = $("#li-result"); res.hidden = !d;
  if (!d) return;
  const lim = ai.LI_LIMITS;
  res.innerHTML = `
    <div class="card"><div class="card-h"><span class="ci">${ic("tag")}</span><div style="flex:1"><h2>Headline options</h2><p class="sub">Pick one. The headline is what recruiter search weighs most.</p></div></div>
      ${d.headlines.map((h, i) => `<div class="li-opt"><textarea rows="2" data-li="headline" data-i="${i}">${esc(h)}</textarea>
        <div class="row"><span data-count="headline-${i}">${counter(h.length, lim.headline)}</span><button class="btn small" data-copy="headline-${i}">${ic("copy")} Copy</button></div></div>`).join("")}</div>
    <div class="card"><div class="card-h"><span class="ci">${ic("pen")}</span><div style="flex:1"><h2>About</h2><p class="sub">The first two lines show before "see more", so they carry the hook.</p></div></div>
      <textarea rows="12" data-li="about">${esc(d.about)}</textarea>
      <div class="row"><span data-count="about">${counter(d.about.length, lim.about)}</span><button class="btn small" data-copy="about">${ic("copy")} Copy</button></div></div>
    ${d.experiences.length ? `<div class="card"><div class="card-h"><span class="ci">${ic("building")}</span><div><h2>Experience descriptions</h2><p class="sub">Paste each into the matching role on LinkedIn.</p></div></div>
      ${d.experiences.map((e, i) => `<div class="li-opt"><b>${esc(e.title)}${e.company ? ` · ${esc(e.company)}` : ""}</b><textarea rows="7" data-li="exp" data-i="${i}">${esc(e.description)}</textarea>
        <div class="row"><span data-count="exp-${i}">${counter(e.description.length, lim.experience)}</span><button class="btn small" data-copy="exp-${i}">${ic("copy")} Copy</button></div></div>`).join("")}</div>` : ""}
    <div class="card"><div class="card-h"><span class="ci">${ic("star")}</span><div style="flex:1"><h2>Skills, in priority order</h2><p class="sub">Add these on LinkedIn and pin the top 3.</p></div><button class="btn small" data-copy="skills">${ic("copy")} Copy all</button></div>
      <div class="li-skills">${d.skills.map((k, i) => `<span class="li-skill" style="--i:${i}"><i>${i + 1}</i>${esc(k)}</span>`).join("")}</div>
      ${d.open_to_work.length ? `<h3 class="li-h3">Titles for "Open to work"</h3><div class="kw-chips">${d.open_to_work.map(t => `<span class="kw ok">${esc(t)}</span>`).join("")}</div>` : ""}</div>
    <div class="prep-extra">
      ${d.featured_ideas.length ? `<div class="px"><h3>${ic("pin")} Featured section ideas</h3><ul>${d.featured_ideas.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${d.tips.length ? `<div class="px"><h3>${ic("gear")} Profile improvements</h3><ul>${d.tips.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
    </div>`;
  const textOf = key => key === "about" ? d.about : key === "skills" ? d.skills.join(", ")
    : key.startsWith("headline-") ? d.headlines[+key.split("-")[1]] : d.experiences[+key.split("-")[1]].description;
  $$("#li-result [data-copy]").forEach(b => b.onclick = () => copyText(textOf(b.dataset.copy), "Copied"));
  let tm;
  $$("#li-result [data-li]").forEach(ta => ta.oninput = () => {
    const f = ta.dataset.li, i = +ta.dataset.i;
    if (f === "headline") { d.headlines[i] = ta.value; $(`[data-count="headline-${i}"]`).innerHTML = counter(ta.value.length, lim.headline); }
    else if (f === "about") { d.about = ta.value; $('[data-count="about"]').innerHTML = counter(ta.value.length, lim.about); }
    else { d.experiences[i].description = ta.value; $(`[data-count="exp-${i}"]`).innerHTML = counter(ta.value.length, lim.experience); }
    clearTimeout(tm); tm = setTimeout(persist, 400);
  });
}
$("#btn-li").onclick = async () => {
  if (profileEmpty()) return toast("Add your profile first, so there's something to optimize from.", true);
  const opts = { roles: $("#li-roles").value.trim(), tone: $("#li-tone .sel")?.dataset.v || "professional", keywords: liKeywords(),
    headline: $("#li-current-headline").value.trim(), about: $("#li-current-about").value.trim() };
  if (db.linkedin?.data && !confirm("Re-optimize? The current LinkedIn sections (including edits) will be replaced.")) return;
  const auto = useKey(), btn = $("#btn-li"); btn.disabled = true;
  const t = auto ? task("#task-li", "li") : null;
  try {
    let data;
    if (auto) { t.label("Optimizing your LinkedIn"); data = await ai.apiLinkedin(db.settings, db, opts, m => t.status(m)); }
    else data = await exchange("Optimize LinkedIn with a chatbot", () => ai.copyPasteLinkedin(ai.linkedinPrompt(db, opts)), ai.parseLinkedin, ai.describeLinkedin, false);
    db.linkedin = { data, opts, updated: Date.now() }; persist();
    t?.done("Your LinkedIn sections are ready"); paintLinkedin();
    $("#li-result").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-li")) : toast(e.message, true); } }
  btn.disabled = false;
};

// ------------------------------------------------------------ achievement log
function paintWins() {
  const list = [...(db.wins || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  $("#wins-count").textContent = list.length ? `· ${list.length} win${list.length > 1 ? "s" : ""}` : "";
  $("#wins-list").innerHTML = list.length ? list.slice(0, 12).map(w => `<div class="win-row">
      <span class="win-date">${w.date ? niceDate(w.date) : ""}</span>
      <div class="win-txt">${esc(w.text)}${w.role ? `<div class="hint">${esc(w.role)}</div>` : ""}</div>
      <button class="btn ghost small" data-wdel="${w.id}" title="Remove this win" aria-label="Remove this win">${ic("x")}</button></div>`).join("") +
      (list.length > 12 ? `<p class="hint">…and ${list.length - 12} more in your profile's Achievement log section.</p>` : "")
    : '<p class="hint">No wins logged yet. Shipped something, fixed something, got praise? Log it while the details (and numbers) are fresh.</p>';
  $$("#wins-list [data-wdel]").forEach(b => b.onclick = () => {
    const i = db.wins.findIndex(w => w.id === b.dataset.wdel), [gone] = db.wins.splice(i, 1);
    db.profile = syncWins(db.profile, db.wins); persist(); paintProfile(); paintWins();
    toastAction("Win removed", "Undo", () => { db.wins.splice(i, 0, gone); db.profile = syncWins(db.profile, db.wins); persist(); paintProfile(); paintWins(); });
  });
}
function openWin() {
  const roles = rolesFromProfile(db.profile);
  $("#win-text").value = ""; $("#win-date").value = localDate(); $("#win-check").textContent = "";
  $("#win-role").innerHTML = roles.map(r => `<option>${esc(r)}</option>`).join("") + '<option value="">Not tied to a role</option>';
  $("#win-polish").hidden = true; $("#task-win").className = "task";
  $("#btn-win-polish").hidden = false;
  $("#win-dlg").showModal(); setTimeout(() => $("#win-text").focus(), 50);
}
$("#win-text").addEventListener("input", () => {
  const t = $("#win-text").value.trim();
  $("#win-check").innerHTML = !t ? "" : hasMetric(t) ? '<span class="ok">Has a number. Great, that\'s what makes it land.</span>'
    : '<span class="nudge">Add a number if you can: how many, how much, how fast, how often?</span>';
});
$("#btn-win").onclick = openWin; $("#btn-win2").onclick = openWin;
$("#btn-win-save").onclick = () => {
  const text = $("#win-text").value.trim();
  if (!text) return toast("Write what you accomplished first.", true);
  (db.wins ||= []).push({ id: store.newId(), text, role: $("#win-role").value, date: $("#win-date").value || localDate(), at: Date.now() });
  db.profile = syncWins(db.profile, db.wins); persist();
  $("#win-dlg").close(); paintProfile(); paintWins();
  toast("Win logged and added to your profile"); fx.celebrate();
};
$("#btn-win-polish").onclick = async () => {
  const text = $("#win-text").value.trim();
  if (!text) return toast("Write your rough note first.", true);
  const role = $("#win-role").value, auto = useKey(), btn = $("#btn-win-polish"); btn.disabled = true;
  const t = auto ? task("#task-win", "win") : null;
  try {
    let w;
    if (auto) { t.label("Polishing your win"); w = await ai.apiWin(db.settings, text, role, m => t.status(m)); }
    else w = await exchange("Polish a win with a chatbot", () => ai.copyPasteWin(ai.winPrompt(text, role)), ai.parseWin, ai.describeWin, false);
    t?.hide();
    $("#win-polish").hidden = false;
    $("#win-polish").innerHTML = `<b>Suggested bullet</b><p>${esc(w.bullet)}</p>${w.question ? `<p class="hint">${ic("question")} ${esc(w.question)}</p>` : ""}
      <div class="row tight"><button class="btn small primary" id="win-use">Use this</button><span class="hint">You can still edit it above.</span></div>`;
    $("#win-use").onclick = () => { $("#win-text").value = w.bullet; $("#win-text").dispatchEvent(new Event("input")); $("#win-polish").hidden = true; };
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-win-polish")) : toast(e.message, true); } }
  btn.disabled = false;
};
$("#btn-win-ics").onclick = () => {
  // a weekly Friday reminder (the date math uses the coming Friday)
  const d = new Date(); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
  const day = localDate(d).replace(/-/g, "");
  const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ResumeWrite//EN", "BEGIN:VEVENT", `UID:${store.newId()}@resumewrite`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "")}`, `DTSTART;VALUE=DATE:${day}`, "RRULE:FREQ=WEEKLY;BYDAY=FR",
    "SUMMARY:Log your wins in ResumeWrite", "DESCRIPTION:What went well this week? Log it with a number while it's fresh.",
    "BEGIN:VALARM", "TRIGGER:PT16H", "ACTION:DISPLAY", "DESCRIPTION:Log your wins", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  saveBlob(new Blob([text], { type: "text/calendar" }), "log-your-wins.ics");
  toast("Open the downloaded file to add a weekly Friday reminder to your calendar.");
};

// ------------------------------------------------------------ insights
function paintInsights() {
  const a = analyze(profileResumes(), profileText()), n = a.jobCount;
  const stat = (v, l, cls = "", num = true) => `<div class="stat ${cls}"><b${num ? ` data-count-to="${v}"` : ""}>${v}${num && l.includes("%") ? "" : ""}</b><span>${l}</span></div>`;
  $("#in-stats").innerHTML = stat(n, "Jobs analyzed") + stat(a.rows.length, "Skills requested") +
    `<div class="stat ${a.coverage >= 70 ? "c-offer" : ""}"><b><span data-count-to="${a.coverage}">${a.coverage}</span>%</b><span>Must-have coverage</span></div>` +
    stat(a.gaps.length, "Gaps") + stat(esc(a.gaps[0]?.term || "None"), "Top gap", "c-interview", false);
  fx.countAll($("#in-stats"));
  const empty = msg => `<div class="board-empty"><div class="ec-i">${ic("chart")}</div><b>${msg}</b><p class="hint">Insights come from the keywords of the jobs you tailor resumes for. They get useful after 3 or more.</p><button class="btn primary" data-goto3="job">${ic("plus")} Tailor a resume</button></div>`;
  if (!n) {
    $("#in-chart").innerHTML = empty("No jobs analyzed yet"); $("#in-table").innerHTML = ""; $("#in-gaps").innerHTML = '<p class="hint">Nothing yet.</p>'; $("#in-strengths").innerHTML = "";
    $$("[data-goto3]").forEach(b => b.onclick = () => show("job")); return;
  }
  // ranked bar chart: one measure (how many jobs ask), state = in profile or not (icon + label + texture, not color alone)
  const top = a.rows.slice(0, 15);
  $("#in-chart").setAttribute("aria-label", `Bar chart of the ${top.length} most requested skills across ${n} jobs`);
  $("#in-chart").innerHTML = top.map((r, i) => `<div class="bar-row ${r.have ? "have" : "miss"}" data-i="${i}" tabindex="0">
      <span class="bar-label">${ic(r.have ? "check" : "circle")} ${esc(r.term)}</span>
      <span class="bar-track"><i style="--w:${Math.max(4, Math.round(100 * r.jobs / n))}%; --d:${i * 40}ms"></i></span>
      <span class="bar-val">${r.jobs}<small>/${n}</small></span></div>`).join("");
  const tip = $("#in-tooltip");
  $$("#in-chart .bar-row").forEach(row => {
    const r = top[+row.dataset.i];
    const showTip = () => {
      tip.innerHTML = `<b>${esc(r.term)}</b><div>${r.jobs} of ${n} jobs (${Math.round(100 * r.jobs / n)}%)${r.must ? ` · must-have in ${r.must}` : ""}</div><div>${r.have ? "In your profile" : "Not in your profile"}</div>`;
      const b = row.getBoundingClientRect(); tip.hidden = false;
      tip.style.left = `${Math.min(innerWidth - tip.offsetWidth - 12, b.left + b.width * 0.45)}px`; tip.style.top = `${b.top - tip.offsetHeight - 8}px`;
    };
    row.onmouseenter = showTip; row.onfocus = showTip;
    row.onmouseleave = row.onblur = () => { tip.hidden = true; };
  });
  $("#in-table").innerHTML = `<table class="in-tbl"><thead><tr><th>Skill</th><th>Jobs asking</th><th>Must-have in</th><th>In your profile</th></tr></thead><tbody>
    ${a.rows.map(r => `<tr><td>${esc(r.term)}</td><td>${r.jobs} of ${n}</td><td>${r.must}</td><td>${r.have ? "Yes" : "No"}</td></tr>`).join("")}</tbody></table>`;
  // gaps with one-click "I have this"
  $("#in-gaps").innerHTML = a.gaps.length ? a.gaps.slice(0, 8).map(g => `<div class="gap-row">
      <div><b>${esc(g.term)}</b><div class="hint">${g.jobs} of ${n} job${n > 1 ? "s" : ""}${g.must ? ` · must-have in ${g.must}` : ""}</div></div>
      <button class="btn small" data-have="${esc(g.term)}" title="Adds it to the Skills section of your profile">${ic("check")} I have this</button></div>`).join("")
    : '<p class="hint">No gaps. Your profile covers every skill your saved jobs ask for.</p>';
  $$("#in-gaps [data-have]").forEach(b => b.onclick = () => {
    db.profile = addSkillToProfile(db.profile, b.dataset.have); persist(); paintProfile(); paintInsights();
    toast(`Added ${b.dataset.have} to your profile. Revise a resume to use it, and add details (where, how much) in your profile.`);
  });
  $("#in-strengths").innerHTML = a.strengths.slice(0, 16).map((r, i) => `<span class="kw ok" style="--i:${i}">${ic("check")} ${esc(r.term)} <small>${r.jobs}/${n}</small></span>`).join("") || '<span class="hint">None yet.</span>';
  // learning plan
  const P = db.insightsPlan?.data;
  $("#btn-plan").innerHTML = P ? `${ic("refresh")} Update my plan` : `${ic("nib")} Make my plan`;
  $("#btn-plan").disabled = !a.gaps.length;
  $("#in-plan").innerHTML = P ? `${P.summary ? `<p class="plan-sum">${esc(P.summary)}</p>` : ""}<div class="plan-grid">${P.plan.map((p, i) => `<div class="px plan" style="--i:${i}">
      <h3>${esc(p.skill)}</h3>${p.time ? `<span class="tag alt">${ic("clock")} ${esc(p.time)}</span>` : ""}
      ${p.why ? `<p class="why">${esc(p.why)}</p>` : ""}${p.adjacent ? `<p class="hint">${ic("link")} Head start: ${esc(p.adjacent)}</p>` : ""}
      ${p.steps.length ? `<ol>${p.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
      ${p.project ? `<p class="proj"><b>Prove it:</b> ${esc(p.project)}</p>` : ""}</div>`).join("")}</div>
      <p class="hint">Made ${new Date(db.insightsPlan.updated).toLocaleDateString()} for: ${esc(db.insightsPlan.gaps.join(", "))}</p>` : "";
}
$("#btn-plan").onclick = async () => {
  const a = analyze(profileResumes(), profileText()), gaps = a.gaps.slice(0, 5);
  if (!gaps.length) return toast("No gaps to plan for.", true);
  const roles = defaultRoles(), auto = useKey(), btn = $("#btn-plan"); btn.disabled = true;
  const t = auto ? task("#task-plan", "plan") : null;
  try {
    let data;
    if (auto) { t.label("Making your learning plan"); data = await ai.apiPlan(db.settings, db, gaps, roles, m => t.status(m)); }
    else data = await exchange("Make a learning plan with a chatbot", () => ai.copyPastePlan(ai.planPrompt(db, gaps, roles)), ai.parsePlan, ai.describePlan, false);
    db.insightsPlan = { data, gaps: gaps.map(g => g.term), updated: Date.now() }; persist();
    t?.done("Your learning plan is ready"); paintInsights();
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, again("#btn-plan")) : toast(e.message, true); } }
  btn.disabled = false;
};
$("#btn-insights").onclick = () => show("insights");

// ------------------------------------------------------------ version history
const MAX_VERSIONS = 15;
/** Record the resume's current content as a version (skips if unchanged). */
function snapshot(it, label) {
  const v = it.versions ||= [];
  if (v.length && JSON.stringify(v.at(-1).resume) === JSON.stringify(it.resume)) return;
  v.push({ at: Date.now(), label, resume: structuredClone(it.resume), score: it.score });
  if (v.length > MAX_VERSIONS) v.splice(0, v.length - MAX_VERSIONS);
}
// resumes made before version history existed get their current state saved before the first change
const ensureBase = it => { if (!it.versions?.length) snapshot(it, "Earlier version"); };

// side-by-side diff: line-level LCS, then word-level highlights inside changed lines
function lcs(a, b) {
  const n = a.length, m = b.length, dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push(["eq", a[i++], b[j++]]); }
    else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(["del", a[i++]]);
    else ops.push(["add", null, b[j++]]);
  }
  while (i < n) ops.push(["del", a[i++]]);
  while (j < m) ops.push(["add", null, b[j++]]);
  return ops;
}
function wordDiff(x, y) {
  const ops = lcs(x.split(/(\s+)/), y.split(/(\s+)/));
  return [ops.map(([t, a]) => t === "eq" ? esc(a) : t === "del" ? `<del>${esc(a)}</del>` : "").join(""),
          ops.map(([t, a, b]) => t === "eq" ? esc(b) : t === "add" ? `<ins>${esc(b)}</ins>` : "").join("")];
}
function diffRows(oldText, newText) {
  const ops = lcs(oldText.split("\n"), newText.split("\n")), rows = [];
  for (let k = 0; k < ops.length;) {
    if (ops[k][0] === "eq") { rows.push(["eq", esc(ops[k][1]), esc(ops[k][2])]); k++; continue; }
    const dels = [], adds = [];
    while (k < ops.length && ops[k][0] !== "eq") { ops[k][0] === "del" ? dels.push(ops[k][1]) : adds.push(ops[k][2]); k++; }
    for (let q = 0; q < Math.max(dels.length, adds.length); q++) {
      const d = dels[q], a = adds[q];
      if (d != null && a != null) rows.push(["chg", ...wordDiff(d, a)]);
      else if (d != null) rows.push(["del", `<del>${esc(d)}</del>`, ""]);
      else rows.push(["add", "", `<ins>${esc(a)}</ins>`]);
    }
  }
  return rows;
}
function renderDiff(oldResume, newResume) {
  const rows = diffRows(toText(oldResume), toText(newResume));
  const changed = rows.map(r => r[0] !== "eq");
  const near = i => changed.slice(Math.max(0, i - 2), i + 3).some(Boolean); // keep 2 lines of context
  let html = "", hidden = 0;
  const flush = () => { if (hidden) { html += `<div class="drow fold" data-fold>⋯ ${hidden} unchanged line${hidden > 1 ? "s" : ""}</div>`; hidden = 0; } };
  rows.forEach((r, i) => {
    if (r[0] === "eq" && !near(i)) { hidden++; html += `<div class="drow eq hide">${`<div>${r[1] || "&nbsp;"}</div><div>${r[2] || "&nbsp;"}</div>`}</div>`; return; }
    flush(); html += `<div class="drow ${r[0]}"><div>${r[1] || "&nbsp;"}</div><div>${r[2] || "&nbsp;"}</div></div>`;
  });
  flush();
  const adds = rows.filter(r => r[0] === "add" || r[0] === "chg").length, dels = rows.filter(r => r[0] === "del" || r[0] === "chg").length;
  return { html: rows.some(r => r[0] !== "eq") ? html : '<p class="hint">No differences in content.</p>', adds, dels };
}
function openHistory() {
  const it = item(); if (!it) return;
  const v = it.versions || [];
  const fmt = t => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  $("#ver-list").innerHTML = `<div class="ver cur"><b>Current</b><span class="hint">${it.score != null ? `ATS ${it.score}` : ""}</span></div>` +
    (v.length ? v.map((x, i) => ({ x, i })).reverse().map(({ x, i }) => `<div class="ver" data-v="${i}">
      <div><b>${esc(x.label)}</b><div class="hint">${fmt(x.at)}${x.score != null ? ` · ATS ${x.score}` : ""}</div></div>
      <div class="row tight"><button class="btn small" data-cmp="${i}">Compare</button><button class="btn small ghost" data-restore="${i}">Restore</button></div></div>`).join("")
    : '<p class="hint">No earlier versions yet. Each generate, AI revision, and saved edit is recorded from now on.</p>');
  $("#ver-diff-h").innerHTML = ""; $("#ver-diff").innerHTML = '<p class="hint">Pick a version to compare it with the current resume.</p>';
  $$("#ver-list [data-cmp]").forEach(b => b.onclick = () => {
    const x = v[+b.dataset.cmp], d = renderDiff(x.resume, it.resume);
    $$("#ver-list .ver").forEach(el => el.classList.toggle("sel", el.dataset.v === b.dataset.cmp));
    $("#ver-diff-h").innerHTML = `<div><b>${esc(x.label)}</b> <span class="hint">${fmt(x.at)}</span></div><div class="dstat"><span class="minus">−${d.dels}</span> <span class="plus">+${d.adds}</span> lines</div><div><b>Current</b></div>`;
    $("#ver-diff").innerHTML = d.html;
    $$("#ver-diff [data-fold]").forEach(f => f.onclick = () => { $$("#ver-diff .hide").forEach(h => h.classList.remove("hide")); $$("#ver-diff [data-fold]").forEach(z => z.remove()); });
  });
  $$("#ver-list [data-restore]").forEach(b => b.onclick = async () => {
    const x = v[+b.dataset.restore];
    if (!confirm(`Restore "${x.label}" from ${fmt(x.at)}? Your current version stays in the history, so you can switch back.`)) return;
    ensureBase(it); snapshot(it, "Before restore");
    it.resume = structuredClone(x.resume);
    const s = scoreResume(it.jd, it.resume, it.keywords); it.report = s.report; it.score = s.score; it.modified = Date.now();
    snapshot(it, `Restored: ${x.label}`); persist();
    $("#ver-dlg").close(); paintHistory(); await openItem(it.id); toast("Version restored");
  });
  $("#ver-dlg").showModal();
}
$("#btn-history").onclick = openHistory;

// ------------------------------------------------------------ duplicate & re-target
const RETARGET = "Re-target this resume to the new job description above. Re-derive the keywords for THIS job, update the headline and summary for this role, and reorder and reword skills and experience around its requirements. Keep every fact truthful and from the profile.";
$("#btn-dup").onclick = () => {
  const it = item(); if (!it) return;
  $("#dup-company").value = it.company || ""; $("#dup-role").value = it.role || ""; $("#dup-jd").value = "";
  $("#dup-dlg").showModal();
};
function duplicate(retarget) {
  const it = item(); if (!it) return;
  const company = $("#dup-company").value.trim(), role = $("#dup-role").value.trim(), jd = $("#dup-jd").value.trim();
  if (retarget && jd.length < 80) return toast("Paste the new job description to re-target, or use Just duplicate.", true);
  const copy = structuredClone(it);
  for (const k of ["cover", "prep", "outreach", "fit"]) delete copy[k];
  Object.assign(copy, { id: store.newId(), created: Date.now(), modified: Date.now(), company: company || it.company, role: role || it.role });
  copy.title = [copy.role || "Target role", copy.company].filter(Boolean).join(" at ") + (retarget || company !== it.company || role !== it.role ? "" : " (copy)");
  if (retarget) { copy.jd = `# ${copy.title}\n\n${jd}`; copy.keywords = {}; const s = scoreResume(copy.jd, copy.resume); copy.report = s.report; copy.score = s.score; }
  copy.app = { status: "saved", history: [{ status: "saved", at: Date.now(), note: `Duplicated from ${it.title}` }] };
  copy.versions = []; snapshot(copy, `Duplicated from ${it.title}`);
  copy.profile = db.activeProfile; db.resumes.unshift(copy); persist(); paintHistory();
  $("#dup-dlg").close();
  openItem(copy.id).then(() => {
    if (!retarget) return toast("Duplicated. Edit away; the original is unchanged.");
    $("#feedback").value = RETARGET; $("#btn-rev").click();
  });
}
$("#dup-plain").onclick = () => duplicate(false);
$("#dup-go").onclick = () => duplicate(true);

// ------------------------------------------------------------ one-click import (bookmarklet)
const APP_URL = location.origin + location.pathname;
// runs on the job site: prefers schema.org JobPosting data, then the user's selection, then the page's main content
const BOOKMARKLET = `(()=>{try{let r='',c='',j='';for(const s of document.querySelectorAll('script[type="application/ld+json"]')){try{let d=JSON.parse(s.textContent);d=[].concat(d['@graph']||d);for(const x of d){if(x&&/JobPosting/.test(String(x['@type']))){r=x.title||r;const o=x.hiringOrganization;c=(o&&(o.name||o))||c;const h=String(x.description||'').replace(/<li[^>]*>/gi,'\\n- ').replace(/<(br|\\/p|\\/div|\\/h[1-6]|\\/ul|\\/ol)[^>]*>/gi,'\\n');j=new DOMParser().parseFromString(h,'text/html').body.textContent||j}}}catch(e){}}const sel=String(getSelection()).trim();if(sel.length>150)j=sel;if(!j){const m=document.querySelector('[class*=description],[id*=description],[class*=job-details],main,article')||document.body;j=m.innerText}const p={t:document.title,r:r,c:typeof c==='string'?c:'',u:location.href,j:j.slice(0,40000)};window.open(${JSON.stringify(APP_URL)}+'#import='+encodeURIComponent(JSON.stringify(p)),'_blank')}catch(e){alert('ResumeWrite import failed: '+e.message)}})()`;
$("#bookmarklet").href = "javascript:" + encodeURIComponent(BOOKMARKLET);
$("#bookmarklet").onclick = e => { e.preventDefault(); toast("Drag this button to your bookmarks bar, then click it on a job posting.", true); };

const SITE_WORDS = /^(linkedin|indeed|glassdoor|ziprecruiter|monster|workday|greenhouse|lever|careers?|jobs?|job board|apply|wellfound|dice|smartrecruiters|icims)$/i;
function guessFromTitle(t = "") {
  t = t.replace(/^(job application for|application for|apply for|apply to)\s+/i, "");
  const parts = t.split(/\s+[|\-–—·]\s+/).map(s => s.trim())
    .filter(s => s && !SITE_WORDS.test(s.replace(/\.(com|io|co|ai|net|org)$/i, "")) && !/^(job application for|apply for)$/i.test(s));
  if (parts.length >= 2) return [parts[0].replace(/^(job application for|apply for)\s+/i, ""), parts[1]];
  const at = (parts[0] || "").match(/^(.*?)\s+(?:at|@)\s+(.*)$/i);
  return at ? [at[1], at[2]] : [parts[0] || "", ""];
}
function importFromHash() {
  const m = location.hash.match(/^#import=(.+)$/);
  if (!m) return false;
  history.replaceState(null, "", location.pathname + location.search);
  let p;
  try { p = JSON.parse(decodeURIComponent(m[1])); } catch { toast("Couldn't read the imported job.", true); return false; }
  const [role, company] = guessFromTitle(p.t);
  $("#j-role").value = (p.r || role || "").trim(); $("#j-company").value = (p.c || company || "").trim();
  $("#j-jd").value = String(p.j || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  $("#j-url").value = p.u || "";
  db.settings.welcomed = true; persist();
  show("job"); paintQuickFit();
  let host = ""; try { host = new URL(p.u).hostname.replace(/^www\./, ""); } catch { /* no url */ }
  toast(`Job imported${host ? ` from ${host}` : ""}. Check the details, then generate.`);
  return true;
}

// ------------------------------------------------------------ editor
const LISTS = {
  experience: { label: "Experience", add: "role", summary: x => [x.title, x.company].filter(Boolean).join(" — "),
    fields: [["title", "Title", "w3"], ["company", "Company", "w3"], ["location", "Location"], ["start", "Start"], ["end", "End"]], bullets: true },
  projects: { label: "Projects", add: "project", summary: x => x.name,
    fields: [["name", "Name", "w3"], ["tech", "Tech / tools", "w3"], ["link", "Link"], ["start", "Start"], ["end", "End"]], bullets: true },
  education: { label: "Education", add: "degree", summary: x => [x.degree, x.school].filter(Boolean).join(" — "),
    fields: [["degree", "Degree", "w3"], ["school", "School", "w3"], ["location", "Location"], ["end", "Year"], ["details", "Details (honors, GPA, coursework)"]], bullets: false },
};
let fieldSeq = 0;
function field(label, value, onInput, { cls = "", area = false, rows = 3, hint = "" } = {}) {
  const wrap = document.createElement("div"); if (cls) wrap.className = cls;
  const id = `ed-f${++fieldSeq}`; // ties the visible label to its input, so screen readers announce it
  wrap.innerHTML = `<label for="${id}">${esc(label)}${hint ? ` <span class="hint" style="font-weight:400">${esc(hint)}</span>` : ""}</label>`;
  const el = document.createElement(area ? "textarea" : "input");
  el.id = id;
  if (!area) el.type = "text"; else el.rows = rows;
  el.value = value ?? ""; el.oninput = () => onInput(el.value);
  wrap.appendChild(el); return wrap;
}
const lines = v => v.split("\n").map(s => s.trim().replace(/^[-•*]\s*/, "")).filter(Boolean);
function buildEditor() {
  const r = state.resume, ed = $("#editor"); ed.innerHTML = "";
  r.contact = r.contact || {};
  $("#raw").value = JSON.stringify(r, null, 2);
  const basics = document.createElement("div"); basics.className = "f5";
  const pages = document.createElement("div"); pages.className = "w1";
  pages.innerHTML = `<label for="ed-pages">Max pages</label><select id="ed-pages"><option>1</option><option>2</option></select>`;
  const sel = $("select", pages); sel.value = String(r.max_pages || 1); sel.onchange = () => r.max_pages = +sel.value;
  basics.append(field("Full name", r.name, v => r.name = v, { cls: "w3" }), pages,
    field("Headline", r.headline, v => r.headline = v, { cls: "w6", hint: "target title + top skills" }));
  for (const k of ["location", "phone", "email", "linkedin", "github", "website"])
    basics.append(field(k[0].toUpperCase() + k.slice(1), r.contact[k], v => r.contact[k] = v));
  ed.append(basics, field("Professional summary", r.summary, v => r.summary = v, { area: true, rows: 4 }));

  const skillText = (r.skills || []).map(g => typeof g === "string" ? g : `${g.category ? g.category + ": " : ""}${(g.items || []).join(", ")}`).join("\n");
  ed.append(field("Skills", skillText, v => {
    r.skills = lines(v).map(l => { const i = l.indexOf(":"); return i > 0 ? { category: l.slice(0, i).trim(), items: l.slice(i + 1).split(",").map(s => s.trim()).filter(Boolean) } : { category: "", items: l.split(",").map(s => s.trim()).filter(Boolean) }; });
  }, { area: true, rows: 4, hint: "one group per line, e.g. Languages: Python, SQL" }));
  for (const [key, cfg] of Object.entries(LISTS)) ed.append(listEditor(key, cfg));
  const certText = (r.certifications || []).map(c => typeof c === "string" ? c : [c.name, c.issuer, c.date].filter(Boolean).join(" | ")).join("\n");
  ed.append(field("Certifications", certText, v => {
    r.certifications = lines(v).map(l => { const [name = "", issuer = "", date = ""] = l.split("|").map(s => s.trim()); return { name, issuer, date }; });
  }, { area: true, rows: 3, hint: "one per line: Name | Issuer | Year" }));
  const addText = (r.additional_sections || []).map(s => `${s.title}: ${(s.items || []).join(" ; ")}`).join("\n");
  ed.append(field("Additional sections", addText, v => {
    r.additional_sections = lines(v).map(l => { const i = l.indexOf(":"); return { title: l.slice(0, i).trim(), items: l.slice(i + 1).split(";").map(s => s.trim()).filter(Boolean) }; }).filter(s => s.title);
  }, { area: true, rows: 2, hint: "one per line: Awards: item ; item" }));
}
// "Improve one bullet": pick a bullet and have it made shorter, stronger, given a number, or matched to the job
function bulletTool(it, bw) {
  const box = document.createElement("div"); box.className = "w6 bt";
  const ta = $("textarea", bw);
  box.innerHTML = `<div class="bt-h"><b>${ic("nib")} Improve one bullet</b><span class="hint">Pick a bullet, then how to change it. Nothing is added that isn't in your profile.</span></div>
    <div class="bt-row"><select data-b aria-label="Bullet to improve"></select>
      <input type="text" data-fig placeholder="Your own figure (optional), e.g. 40 analysts" aria-label="Your own figure"></div>
    <div class="bt-row">${Object.entries(ai.BULLET_MODES).map(([k, [label]]) => `<button class="btn small" data-m="${k}">${label}</button>`).join("")}</div>
    <div class="task" data-task></div><div class="bt-out" data-out hidden></div>`;
  const sel = $("[data-b]", box), out = $("[data-out]", box), taskBox = $("[data-task]", box);
  const fill = () => { sel.innerHTML = (it.bullets || []).map((b, i) => `<option value="${i}">${i + 1}. ${esc(b.length > 70 ? b.slice(0, 70) + "…" : b)}</option>`).join("") || "<option value=''>Add a bullet first</option>"; };
  fill(); ta.addEventListener("change", fill);
  const modeBtns = $$("[data-m]", box);
  const run = async (mode, forceCopy) => {
    const i = +sel.value, bullet = (it.bullets || [])[i];
    if (bullet == null) return toast("Add a bullet first", true);
    const params = { bullet, mode, role: [it.title, it.company].filter(Boolean).join(", "), jd: item()?.jd, figure: $("[data-fig]", box).value.trim() };
    state.forceCopy = forceCopy;
    const auto = useKey();
    state.forceCopy = false;
    modeBtns.forEach(b => b.disabled = true); out.hidden = true;
    const t = auto ? task(taskBox, "bullet") : null;
    try {
      let r;
      if (auto) { t.label("Improving your bullet"); r = await ai.apiBullet(db.settings, db, params, m => t.status(m)); }
      else r = await exchange("Improve a bullet with a chatbot", () => ai.copyPasteBullet(ai.bulletPrompt(db, params)), ai.parseBullet, ai.describeBullet, false);
      t?.hide();
      out.hidden = false;
      out.innerHTML = `<div class="bt-old"><span class="hint">Before</span><p>${esc(bullet)}</p></div><div class="bt-new"><span class="hint">After</span><p>${esc(r.bullet)}</p></div>
        ${r.question ? `<p class="hint">${ic("question")} ${esc(r.question)}</p>` : ""}<div class="row tight"><button class="btn small primary" data-use>Use this</button><button class="btn small ghost" data-no>Keep mine</button></div>`;
      $("[data-no]", out).onclick = () => { out.hidden = true; };
      $("[data-use]", out).onclick = () => {
        it.bullets[i] = r.bullet; ta.value = it.bullets.join("\n"); fill(); sel.value = String(i); out.hidden = true;
        toast("Bullet updated. Press “Save & update” to apply it.");
      };
    } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e, force => run(mode, force)) : toast(e.message, true); } }
    modeBtns.forEach(b => b.disabled = false);
  };
  modeBtns.forEach(b => b.onclick = () => run(b.dataset.m, false));
  return box;
}
function listEditor(key, cfg) {
  const arr = state.resume[key] = state.resume[key] || [], box = document.createElement("div");
  box.innerHTML = `<label style="font-size:13px;color:var(--ink);margin-top:16px">${cfg.label}</label>`;
  arr.forEach((it, idx) => {
    const det = document.createElement("details"); det.className = "item"; det.open = key === "experience" && idx === 0;
    det.innerHTML = `<summary><span class="grow">${esc(cfg.summary(it) || "(new)")}</span>
      <button class="btn small" data-a="up" title="Move up" aria-label="Move up">${ic("arrow-up")}</button><button class="btn small" data-a="down" title="Move down" aria-label="Move down">${ic("arrow-down")}</button>
      <button class="btn small danger" data-a="del" title="Remove" aria-label="Remove">${ic("x")}</button></summary><div class="body f5"></div>`;
    const body = $(".body", det), sum = $(".grow", det);
    for (const [f, label, cls] of cfg.fields)
      body.append(field(label, it[f], v => { it[f] = v; sum.textContent = cfg.summary(it) || "(new)"; }, { cls: cls || "" }));
    if (cfg.bullets) {
      const bw = field("Bullets", (it.bullets || []).join("\n"), v => it.bullets = lines(v),
        { cls: "w6", area: true, rows: Math.max(4, (it.bullets || []).length + 1), hint: "one per line · verb + action + result" });
      body.append(bw, bulletTool(it, bw));
    }
    $$("summary button", det).forEach(b => b.onclick = e => {
      e.preventDefault();
      const a = b.dataset.a;
      if (a === "del" && !confirm("Remove this entry?")) return;
      if (a === "del") arr.splice(idx, 1);
      if (a === "up" && idx > 0) [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
      if (a === "down" && idx < arr.length - 1) [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
      buildEditor();
    });
    box.append(det);
  });
  const add = document.createElement("button"); add.className = "btn small"; add.textContent = `+ Add ${cfg.add}`;
  add.onclick = () => { arr.push(cfg.bullets ? { bullets: [] } : {}); buildEditor(); };
  box.append(add);
  return box;
}
$("#btn-raw").onclick = () => {
  try { state.resume = JSON.parse($("#raw").value); buildEditor(); toast("JSON loaded. Click Save & re-render."); }
  catch (e) { toast("Invalid JSON: " + e.message, true); }
};

// ------------------------------------------------------------ backup
$("#btn-export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([store.exportJson(db)], { type: "application/json" }));
  a.download = `resumewrite-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  markBackedUp(); paintSafety(); toast("Backup downloaded. Keep it somewhere safe (it holds your whole history).");
};
$("#btn-import").onclick = () => $("#import-file").click();
$("#import-file").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const { db: next, notes } = store.readBackup(await f.text(), db);
    if (!confirm(`Replace the data in this browser with the backup (${next.resumes.length} resume${next.resumes.length === 1 ? "" : "s"})?${notes.length ? `\n\nNote: ${notes.join("; ")}.` : ""}`)) return;
    db = next; persist(); paintProfile(); paintHistory();
    toast(notes.length ? `Backup imported. ${notes.join("; ")}.` : "Backup imported");
  } catch (err) { toast(err.message, true); }
};

// phone layout: the sidebar becomes a sideways-scrolling strip; fade the edge that still has buttons hidden behind it
const sideStrip = $(".sidebar");
const stripFade = () => {
  const more = sideStrip.scrollWidth - sideStrip.clientWidth, row = getComputedStyle(sideStrip).flexDirection === "row";
  sideStrip.dataset.fade = !row || more < 4 ? "none" : sideStrip.scrollLeft < 4 ? "right" : sideStrip.scrollLeft > more - 4 ? "left" : "both";
};
sideStrip.addEventListener("scroll", stripFade, { passive: true }); addEventListener("resize", stripFade); new ResizeObserver(stripFade).observe(sideStrip);

// ------------------------------------------------------------ keyboard shortcuts
const typing = el => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
$("#btn-keys").onclick = () => $("#keys-dlg").showModal();
addEventListener("keydown", e => {
  if (e.defaultPrevented || document.querySelector(".tour")) return;
  const mod = e.ctrlKey || e.metaKey, view = $("section.view.active")?.id.replace("view-", "");
  if (mod && !e.altKey && e.key.toLowerCase() === "s") {
    if (view === "review" && !$("#btn-save").disabled && !document.querySelector("dialog[open]")) { e.preventDefault(); $("#btn-save").click(); }
    else if (view === "profile") { e.preventDefault(); clearTimeout(profileTimer); db.profile = $("#profile").value; persist(); toast("Profile saved"); }
    return;
  }
  if (mod && e.key === "Enter" && e.target?.id === "j-jd") { e.preventDefault(); if (!$("#btn-gen").disabled) $("#btn-gen").click(); return; }
  if (e.altKey && !mod && !document.querySelector("dialog[open]")) {
    const to = { Digit1: "profile", Digit2: "job", Digit3: "review" }[e.code];
    if (to && !(to === "review" && $("#tab-review").disabled)) { e.preventDefault(); show(to); return; }
    if (e.code === "KeyN") { e.preventDefault(); $("#btn-new").click(); return; }
  }
  if (e.key === "?" && !mod && !typing(e.target) && !document.querySelector("dialog[open]")) { e.preventDefault(); $("#keys-dlg").showModal(); }
});

// ------------------------------------------------------------ init
// theme: device setting (auto), or light / dark when chosen with the theme button
const THEME_NAMES = { auto: "Follows your device", light: "Light", dark: "Dark" }, THEME_ICONS = { auto: "contrast", light: "sun", dark: "moon" };
function applyTheme() {
  const t = db.settings.theme in THEME_NAMES ? db.settings.theme : "auto";
  if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const b = $("#btn-theme"); b.innerHTML = ic(THEME_ICONS[t]); b.title = `Theme: ${THEME_NAMES[t]} (click to change)`;
}
$("#btn-theme").onclick = () => {
  const order = Object.keys(THEME_NAMES), cur = db.settings.theme in THEME_NAMES ? db.settings.theme : "auto";
  db.settings.theme = order[(order.indexOf(cur) + 1) % order.length]; persist(); applyTheme();
  toast(`Theme: ${THEME_NAMES[db.settings.theme]}`);
};
applyTheme();
paintProfile(); paintProfiles(); paintTargets(); paintHistory(); paintMode(); paintWins();
// version label + "What's new" (dot until the user has seen this version's notes)
$("#ver-label").textContent = "v" + VERSION;
$(".new-dot").hidden = !db.settings.seenVersion || db.settings.seenVersion === VERSION;
if (!db.settings.seenVersion) { db.settings.seenVersion = VERSION; persist(); } // first-time visitors don't need a "new" badge
$("#btn-ver").onclick = async () => {
  $("#wn-ver").textContent = `v${VERSION} · ${RELEASED}`;
  $("#whatsnew-dlg").showModal();
  try {
    const text = await (await fetch(`changelog.md?v=${VERSION}`)).text();
    // show released versions only, without the format preamble or link list
    const body = text.slice(text.indexOf("## [", text.indexOf("## [Unreleased]") + 5)).replace(/^\[[^\]]+\]: .*$/gm, "").replace(/## \[([^\]]+)\]/g, "## v$1");
    $("#wn-body").innerHTML = md(body);
  } catch { $("#wn-body").innerHTML = `<p class="hint">Couldn't load the changelog.</p>`; }
  db.settings.seenVersion = VERSION; persist(); $(".new-dot").hidden = true;
};

// once a day, mention follow-ups that are due
if (dueCount() && db.settings.dueNotice !== localDate()) {
  db.settings.dueNotice = localDate(); persist();
  setTimeout(() => toast(`${dueCount()} follow-up${dueCount() > 1 ? "s" : ""} due. Open the Application tracker.`), 900);
}
// first visit: show the welcome screen
if (!db.settings.welcomed && !db.resumes.length && profileEmpty()) show("welcome");
// ------------------------------------------------------------ installable app: service worker, install button, updates
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").then(reg => {
    const offer = w => { $("#update-bar").hidden = false; $("#btn-update").onclick = () => w.postMessage("skip-waiting"); };
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) offer(w); });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000); // check for releases hourly while open
  }).catch(() => { /* offline support is a bonus; the app works without it */ });
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading && !$("#update-bar").hidden) { reloading = true; location.reload(); } });
}
$("#btn-update-later").onclick = () => { $("#update-bar").hidden = true; };
let installPrompt = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; $("#btn-install").hidden = false; });
addEventListener("appinstalled", () => { $("#btn-install").hidden = true; installPrompt = null; toast("ResumeWrite is installed. Open it from your apps anytime, even offline."); });
$("#btn-install").onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null; $("#btn-install").hidden = true;
};
// app shortcuts (manifest) and deep links
function openShortcut() {
  if (location.hash === "#new") { history.replaceState(null, "", location.pathname); $("#btn-new").click(); }
  else if (location.hash === "#tracker") { history.replaceState(null, "", location.pathname); show("tracker"); }
}
openShortcut(); addEventListener("hashchange", openShortcut);

// a job sent from the "Send to ResumeWrite" bookmark (also when the app is already open in this tab)
importFromHash();
preload(); // fetch the PDF/Word builders in the background once the page is idle
addEventListener("hashchange", importFromHash);
window.__rw = { get db() { return db; }, scoreResume, renderAll, ai }; // for debugging / self-tests
