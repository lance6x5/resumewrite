import * as store from "./store.js?v=1.7.0";
import { extractText } from "./extract.js?v=1.7.0";
import { renderAll, renderCover } from "./render.js?v=1.7.0";
import { scoreResume } from "./ats.js?v=1.7.0";
import * as ai from "./ai.js?v=1.7.0";
import { SAMPLE } from "./sample.js?v=1.7.0";
import * as fx from "./fx.js?v=1.7.0";
import { VERSION, RELEASED } from "./version.js?v=1.7.0";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
let db = store.load();
const state = { id: null, resume: null, files: null, urls: [] };

// ------------------------------------------------------------ utils
function toast(msg, err = false) {
  const t = $("#toast"), ms = err ? 6000 : 2600;
  t.textContent = msg; t.style.setProperty("--dur", ms + "ms");
  t.className = "toast"; void t.offsetWidth; // restart the countdown bar animation
  t.className = "toast show" + (err ? " err" : "");
  clearTimeout(t._h); t._h = setTimeout(() => t.className = "toast", ms);
}
function persist() { try { store.save(db); } catch (e) { toast(e.message, true); } }
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hasKey = () => !!ai.activeKey(db.settings);
const item = id => db.resumes.find(r => r.id === (id ?? state.id));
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
    else if ((m = raw.match(/^\s*[-*] \[( |x)\] (.*)/i))) { if (!inList) { html += "<ul>"; inList = true; } const ok = m[1].toLowerCase() === "x"; html += `<li class="chk ${ok ? "" : "fail"}">${ok ? "✅" : "❌"} ${inline(m[2])}</li>`; }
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
};
function task(sel, kind = "tailor") {
  const box = $(sel), t0 = Date.now(), stages = STAGES[kind];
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
  return {
    label: l => $("[data-l]", box).textContent = l,
    last: () => go(stages.length - 1),
    log: l => { pre.textContent += (pre.textContent ? "\n" : "") + l; },
    status: l => { $("[data-sub]", box).textContent = l; if (/^Writing/.test(l)) go(stages.length - 2); },
    done: l => { stop(); lis.forEach(li => li.className = "done"); bar.style.width = "100%"; box.classList.add("ok");
      $("[data-l]", box).textContent = l; $("[data-sub]", box).textContent = ""; },
    fail: e => { stop(); box.classList.add("bad"); $("[data-l]", box).textContent = "Something went wrong";
      $("[data-sub]", box).textContent = e?.message || String(e); pre.textContent += (pre.textContent ? "\n\n" : "") + (e?.message || e); },
    hide: () => { stop(); box.className = "task"; },
  };
}

// ------------------------------------------------------------ navigation
function show(view) {
  $$("nav.tabs button").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  $$("section.view").forEach(s => s.classList.toggle("active", s.id === "view-" + view));
  window.scrollTo({ top: 0 });
}
// check marks on finished steps
function paintSteps() {
  $('nav.tabs [data-view="profile"]').classList.toggle("done", !profileEmpty());
  $('nav.tabs [data-view="job"]').classList.toggle("done", db.resumes.length > 0);
}
$$("nav.tabs button").forEach(b => b.onclick = () => !b.disabled && show(b.dataset.view));
$$("[data-goto]").forEach(b => b.onclick = () => show(b.dataset.goto));
$("#brand").onclick = e => { e.preventDefault(); show("welcome"); };
$("#btn-start").onclick = () => { db.settings.welcomed = true; persist(); show("profile"); };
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
      stroke-dasharray="${c}" stroke-dashoffset="${c}" data-to="${c * (1 - score / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"
      style="filter: drop-shadow(0 0 6px color-mix(in srgb, ${color} 45%, transparent))"/>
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
    <div class="items">${checks.map(([l, ok]) => `<span class="it ${ok ? "ok" : ""}">${ok ? "✓" : "○"} ${esc(l)}</span>`).join("")}</div>`;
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
    p.className = "pill ok"; p.innerHTML = `<span class="pm-long">⚡ ${esc(provLabel())}${short ? " · " + esc(short) : ""}</span><span class="pm-short">⚡</span>`;
  } else { p.className = "pill"; p.innerHTML = `<span class="pm-long">💬 ${esc(chatbot().label)} (copy/paste) · settings</span><span class="pm-short">⚙</span>`; }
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
  $("#s-key-link").href = P.keyUrl; $("#s-key-link").textContent = P.free ? "Get a free key ↗" : "Get a key ↗";
  $("#s-key").placeholder = P.placeholder; $("#s-key").value = keys[sProv] || "";
  const chosen = db.settings.models?.[sProv];
  paintModels(sProv === "anthropic" ? ai.MODELS.map(([id, label]) => ({ id, label })) : modelCache[sProv], chosen);
  const active = db.settings.provider === sProv && keys[sProv];
  $("#s-status").textContent = active ? "✓ Active: Generate runs automatically with this key." : keys[sProv] ? "Key saved. Click Save & test to make it active." : "";
}
function openSettings() {
  sProv = db.settings.provider || "anthropic";
  $("#s-refine").checked = db.settings.autoRefine;
  $("#s-chat").innerHTML = ai.CHATBOTS.map(c => `<button class="chip ${c.id === chatbot().id ? "sel" : ""}" data-chat="${c.id}">${esc(c.label)}</button>`).join("");
  $$("#s-chat [data-chat]").forEach(b => b.onclick = () => { db.settings.chat = b.dataset.chat; persist(); paintMode(); $$("#s-chat .chip").forEach(x => x.classList.toggle("sel", x === b)); });
  paintProvider();
  $("#settings-dlg").showModal();
}
$("#mode-pill").onclick = openSettings;
$("#s-refine").onchange = () => { db.settings.autoRefine = $("#s-refine").checked; persist(); };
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
  } catch (e) { $("#s-status").textContent = "❌ " + e.message; }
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
function exchange(title, build, parse, describe, liteable = true) {
  const dlg = $("#cp-dlg"), reply = $("#cp-reply"), check = $("#cp-check"), apply = $("#cp-apply"), lite = $("#cp-lite");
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
  $("#cp-to-key").onclick = e => { e.preventDefault(); dlg.close(); openSettings(); setTimeout(() => $("#s-key").focus(), 50); };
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
    try { parsed = parse(v); check.textContent = "✓ " + describe(parsed); check.className = "check ok"; apply.disabled = false; step(3, true); }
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
    $("#cp-copy").textContent = `Copy prompt & open ${chatbot().label} ↗`;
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
  return new Promise((resolve, reject) => {
    apply.onclick = () => { if (!parsed) return; cleanup(); dlg.onclose = null; dlg.close(); resolve(parsed); };
    dlg.onclose = () => { cleanup(); reject(new Error("cancelled")); };
  });
}

// ------------------------------------------------------------ profile
function paintProfile() {
  $("#profile").value = db.profile;
  $("#uploads").innerHTML = db.uploads.map((u, i) => `<li><span class="n">📄 ${esc(u.name)} <span class="hint">${u.text.length.toLocaleString()} chars${u.merged ? " · in profile" : " · not yet in profile"}</span></span>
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

$("#btn-build").onclick = async () => {
  db.profile = $("#profile").value;
  const pasted = $("#pasted").value.trim();
  if (!pasted && !db.uploads.length) return toast("Upload a resume or paste some info first", true);
  const btn = $("#btn-build"); btn.disabled = true;
  const t = hasKey() ? task("#task-profile", "profile") : null;
  try {
    let profile;
    if (hasKey()) { t.label("Building profile"); profile = await ai.apiProfile(db.settings, db, pasted, m => t.status(m)); }
    else profile = await exchange("Build your profile with a chatbot", () => ai.copyPasteText("profile", ai.profilePrompt(db, pasted)), ai.parseProfile, ai.describeProfile, false);
    if (pasted) db.uploads.push({ name: `Pasted text (${new Date().toLocaleDateString()})`, text: pasted });
    db.uploads.forEach(u => u.merged = true); // now part of the profile; left out of later prompts
    db.profile = profile; db.settings.welcomed = true; persist(); paintProfile(); $("#pasted").value = "";
    t?.done("Profile updated. Review it on the right.");
    toast("Profile updated. Review it on the right.");
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e) : toast(e.message, true); } }
  btn.disabled = false;
};

// ------------------------------------------------------------ generate
async function finalize(it, result, t) {
  it.keywords = result.keywords; it.resume = result.resume; it.notes = result.notes;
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

$("#btn-gen").onclick = async () => {
  const job = { company: $("#j-company").value.trim(), role: $("#j-role").value.trim(), jd: $("#j-jd").value.trim(),
                url: $("#j-url").value.trim(), max_pages: +$("#j-pages").value, notes: $("#j-notes").value.trim() };
  if (!job.jd && !job.url && !job.role) return toast("Add a job description, URL, or role title", true);
  if (!job.jd && job.url && !(hasKey() && db.settings.provider === "anthropic")) return toast("Paste the job description text. (Reading a posting from a URL needs a Claude API key.)", true);
  if (profileEmpty() && !confirm("Your profile is still empty, so the AI will have nothing to work from. Continue anyway?")) return show("profile");
  const btn = $("#btn-gen"); btn.disabled = true;
  const t = hasKey() ? task("#task-gen") : null;
  try {
    if (!job.jd && job.url) { t.label("Reading job posting"); job.jd = await ai.apiFetchJd(db.settings, job.url, m => t.status(m)); t.log("Job description fetched."); }
    const title = [job.role || "Target role", job.company].filter(Boolean).join(" at ");
    const it = { id: store.newId(), title, company: job.company, role: job.role, created: Date.now(),
                 jd: job.jd ? `# ${title}\n\n${job.jd}` : `# ${title}\n\n> No job description provided; tailored from typical requirements for this role.` };
    let result;
    if (hasKey()) { t.label("Tailoring your resume"); result = await ai.apiTailor(db.settings, db, job, m => t.status(m)); }
    else result = await exchange("Tailor with a chatbot", lite => ai.copyPasteText("tailor", ai.tailorPrompt(db, job, lite), lite), ai.parseResult, ai.describeResult);
    const s = await finalize(it, result, t);
    if (hasKey() && db.settings.autoRefine && (s.score < 80 || (s.mustPct ?? 100) < 90)) {
      t.label("Improving ATS coverage"); t.log("Score under target, so running one improvement pass…");
      const before = { ...it };
      const s2 = await finalize(it, await ai.apiRefine(db.settings, db, it, s.report, m => t.status(m)), t);
      if (s2.score < s.score) { Object.assign(it, before); t.log("Kept the first version (it scored higher)."); }
    }
    db.resumes.unshift(it); persist(); paintHistory();
    t?.done("Your tailored resume is ready");
    state.celebrate = true;
    openItem(it.id);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e) : toast(e.message, true); } }
  btn.disabled = false;
};

$("#btn-qs").onclick = () => {
  const u = db.uploads[+$("#qs-file").value], jd = $("#j-jd").value.trim();
  if (!u) return toast("Upload a resume first", true);
  if (!jd) return toast("Paste a job description above first", true);
  $("#qs-report").innerHTML = md(scoreResume(jd, u.text).report);
};

// ------------------------------------------------------------ history
function paintHistory() {
  $("#hist").innerHTML = db.resumes.map(r => `<li data-id="${r.id}" class="${r.id === state.id ? "active" : ""}">
      <div style="min-width:0"><div class="t">${esc(r.title)}</div><div class="d">${new Date(r.modified || r.created).toLocaleDateString()}</div></div>
      ${r.score != null ? mini(r.score) : ""}</li>`).join("")
    || `<li class="empty-h">No resumes yet.<br><a href="#" id="load-sample">See an example</a></li>`;
  $$("#hist li[data-id]").forEach(li => li.onclick = () => openItem(li.dataset.id));
  const ls = $("#load-sample");
  if (ls) ls.onclick = e => { e.preventDefault(); loadSample(); };
  paintSteps();
}
function loadSample() {
  const it = structuredClone(SAMPLE); it.id = store.newId(); it.created = it.modified = Date.now();
  const s = scoreResume(it.jd, it.resume, it.keywords); it.report = s.report; it.score = s.score;
  db.resumes.unshift(it); persist(); paintHistory(); openItem(it.id);
}

// ------------------------------------------------------------ review
async function renderFiles(it) {
  state.urls.forEach(u => URL.revokeObjectURL(u));
  const out = await renderAll(it.resume);
  const url = b => { const u = URL.createObjectURL(b); state.urls.push(u); return u; };
  state.files = { base: out.base, pdf: url(out.pdf), docx: url(out.docx), txt: url(out.txt) };
  $("#pdf").src = state.files.pdf + "#navpanes=0&view=FitH";
  $("#r-pages").textContent = `${out.pages} page${out.pages > 1 ? "s" : ""} · ${out.size}pt`;
  if (out.overflow) toast(`Resume is ${out.pages} pages, over the ${it.resume.max_pages || 1}-page target. Cut content rather than shrinking further.`, true);
  return out;
}
function paintReview(it) {
  $("#r-title").textContent = it.title;
  const s = $("#r-score");
  if (it.score != null) {
    s.textContent = it.score >= 80 ? "Strong match" : it.score >= 60 ? "Decent match: see the ATS report" : "Weak match: see the ATS report";
    s.className = "score " + scoreClass(it.score);
    $("#r-ring").innerHTML = ring(it.score); animateRing($("#r-ring"));
  } else { s.textContent = ""; s.className = ""; $("#r-ring").innerHTML = ""; }
  paintKeywords(it);
  $("#p-report").innerHTML = md(it.report);
  $("#p-notes").innerHTML = md(ai.notesMarkdown(it.notes));
  $("#p-jd").innerHTML = md(it.jd);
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
    <div class="kw-chips">${must.found.map((k, i) => `<span class="kw ok" style="--i:${i}">✓ ${esc(k)}</span>`).join("")}${must.missing.map((k, i) =>
      `<button class="kw miss" style="--i:${must.found.length + i}" data-kw="${esc(k)}" title="Not in your resume. Click to tell the AI about your experience with it.">+ ${esc(k)}</button>`).join("")}</div>`;
  $$("#r-kw [data-kw]").forEach(b => b.onclick = () => {
    const f = $("#feedback");
    f.value = (f.value.trim() ? f.value.trim() + "\n" : "") + `I do have experience with ${b.dataset.kw}: `;
    f.scrollIntoView({ behavior: "smooth", block: "center" }); f.focus(); f.setSelectionRange(f.value.length, f.value.length);
  });
}
async function openItem(id) {
  const it = item(id); if (!it) return;
  state.id = id; state.resume = structuredClone(it.resume);
  $("#tab-review").disabled = false; show("review");
  $$("#hist li").forEach(li => li.classList.toggle("active", li.dataset.id === id));
  paintReview(it); buildEditor(); paintCover(it);
  // celebrate a freshly generated strong match
  if (state.celebrate) { state.celebrate = false; if (it.score >= 80) setTimeout(() => fx.confetti(), 450); }
  try { await renderFiles(it); } catch (e) { toast("Render failed: " + e.message, true); }
}
$$("[data-dl]").forEach(b => b.onclick = () => {
  if (!state.files) return;
  const ext = b.dataset.dl, a = document.createElement("a");
  a.href = state.files[ext]; a.download = `${state.files.base}.${ext}`; a.click();
});
$("#btn-del").onclick = () => {
  const it = item(); if (!it) return;
  if (!confirm(`Delete "${it.title}"?\n\nThis removes the tailored resume${it.cover ? " and its cover letter" : ""} from this browser. It can't be undone (unless you have a backup).`)) return;
  db.resumes = db.resumes.filter(r => r.id !== state.id); persist();
  state.id = null; $("#tab-review").disabled = true; show("job"); paintHistory();
};
$("#btn-save").onclick = async () => {
  const it = item(); if (!it) return;
  const btn = $("#btn-save"); btn.disabled = true; btn.textContent = "Rendering…";
  try {
    it.resume = structuredClone(state.resume);
    const s = scoreResume(it.jd, it.resume, it.keywords);
    it.report = s.report; it.score = s.score; it.modified = Date.now();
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
  const t = hasKey() ? task("#task-rev", "revise") : null;
  try {
    let result;
    if (hasKey()) { t.label("Revising"); result = await ai.apiRevise(db.settings, db, it, fb, m => t.status(m)); }
    else result = await exchange("Revise with a chatbot", lite => ai.copyPasteText("revise", ai.revisePrompt(db, it, fb, lite), lite), ai.parseResult, ai.describeResult);
    await finalize(it, result, t);
    persist(); paintHistory(); $("#feedback").value = "";
    t?.done("Revised");
    state.celebrate = true;
    openItem(it.id);
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e) : toast(e.message, true); } }
  btn.disabled = false;
};

// ------------------------------------------------------------ cover letter
const COVER_DEFAULTS = { tone: "professional", length: "standard", manager: "", why: "", extra: "" };
const coverOpts = () => ({ tone: $("#cl-tone .sel")?.dataset.v || "professional", length: $("#cl-length .sel")?.dataset.v || "standard",
  manager: $("#cl-manager").value.trim(), why: $("#cl-why").value.trim(), extra: $("#cl-extra").value.trim() });
const coverUrls = [];
function chipGroup(sel, options, chosen) {
  $(sel).innerHTML = options.map(([v, label]) => `<button class="chip ${v === chosen ? "sel" : ""}" data-v="${v}">${esc(label)}</button>`).join("");
  $$(`${sel} .chip`).forEach(b => b.onclick = () => $$(`${sel} .chip`).forEach(x => x.classList.toggle("sel", x === b)));
}
function selectPane(p) { $$("#rtabs button").forEach(x => x.classList.toggle("active", x.dataset.p === p)); $$("[data-pane]").forEach(x => x.hidden = x.dataset.pane !== p); }
async function paintCover(it) {
  const o = { ...COVER_DEFAULTS, ...(it.cover?.opts || {}) };
  chipGroup("#cl-tone", Object.keys(ai.TONES).map(k => [k, k[0].toUpperCase() + k.slice(1)]), o.tone);
  chipGroup("#cl-length", Object.entries(ai.LENGTHS).map(([k, [lo, hi]]) => [k, `${k[0].toUpperCase() + k.slice(1)} · ${lo}-${hi}`]), o.length);
  $("#cl-manager").value = o.manager; $("#cl-why").value = o.why; $("#cl-extra").value = o.extra;
  $("#cl-hint").textContent = hasKey() ? `Written by ${provLabel()}. Takes about a minute.` : `You'll paste a prompt into ${chatbot().label}.`;
  $("#task-cover").className = "task";
  const c = it.cover?.letter;
  $("#cl-result").hidden = !c; $("#cover-pdf").hidden = !c; $("#cover-empty").hidden = !!c;
  $("#btn-cover").innerHTML = c ? "↻ Rewrite cover letter" : "✨ Write cover letter";
  coverUrls.splice(0).forEach(u => URL.revokeObjectURL(u));
  state.coverFiles = null;
  if (!c) return;
  $("#cl-text").value = ai.coverToText(c);
  $("#cl-checks").innerHTML = ai.coverChecks(c, it, o).map(([ok, m]) => `<span class="it ${ok ? "ok" : ""}">${ok ? "✓" : "○"} ${esc(m)}</span>`).join("");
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
  const opts = coverOpts(), btn = $("#btn-cover"); btn.disabled = true;
  const t = hasKey() ? task("#task-cover", "cover") : null;
  try {
    let letter;
    if (hasKey()) { t.label("Writing your cover letter"); letter = await ai.apiCover(db.settings, db, it, opts, m => t.status(m)); }
    else letter = await exchange("Write a cover letter with a chatbot", () => ai.copyPasteCover(ai.coverPrompt(db, it, opts)), ai.parseCover, ai.describeCover, false);
    if (!letter.signature) letter.signature = it.resume.name || "";
    it.cover = { letter, opts, updated: Date.now() }; it.modified = Date.now();
    persist(); t?.done("Your cover letter is ready");
    await paintCover(it); selectPane("cover");
    $("#cover-card").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { if (e.message !== "cancelled") { t ? t.fail(e) : toast(e.message, true); } }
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

// ------------------------------------------------------------ editor
const LISTS = {
  experience: { label: "Experience", add: "role", summary: x => [x.title, x.company].filter(Boolean).join(" — "),
    fields: [["title", "Title", "w3"], ["company", "Company", "w3"], ["location", "Location"], ["start", "Start"], ["end", "End"]], bullets: true },
  projects: { label: "Projects", add: "project", summary: x => x.name,
    fields: [["name", "Name", "w3"], ["tech", "Tech / tools", "w3"], ["link", "Link"], ["start", "Start"], ["end", "End"]], bullets: true },
  education: { label: "Education", add: "degree", summary: x => [x.degree, x.school].filter(Boolean).join(" — "),
    fields: [["degree", "Degree", "w3"], ["school", "School", "w3"], ["location", "Location"], ["end", "Year"], ["details", "Details (honors, GPA, coursework)"]], bullets: false },
};
function field(label, value, onInput, { cls = "", area = false, rows = 3, hint = "" } = {}) {
  const wrap = document.createElement("div"); if (cls) wrap.className = cls;
  wrap.innerHTML = `<label>${esc(label)}${hint ? ` <span class="hint" style="font-weight:400">${esc(hint)}</span>` : ""}</label>`;
  const el = document.createElement(area ? "textarea" : "input");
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
  pages.innerHTML = `<label>Max pages</label><select><option>1</option><option>2</option></select>`;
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
function listEditor(key, cfg) {
  const arr = state.resume[key] = state.resume[key] || [], box = document.createElement("div");
  box.innerHTML = `<label style="font-size:13px;color:var(--ink);margin-top:16px">${cfg.label}</label>`;
  arr.forEach((it, idx) => {
    const det = document.createElement("details"); det.className = "item"; det.open = key === "experience" && idx === 0;
    det.innerHTML = `<summary><span class="grow">${esc(cfg.summary(it) || "(new)")}</span>
      <button class="btn small" data-a="up" title="Move up">↑</button><button class="btn small" data-a="down" title="Move down">↓</button>
      <button class="btn small danger" data-a="del" title="Remove">✕</button></summary><div class="body f5"></div>`;
    const body = $(".body", det), sum = $(".grow", det);
    for (const [f, label, cls] of cfg.fields)
      body.append(field(label, it[f], v => { it[f] = v; sum.textContent = cfg.summary(it) || "(new)"; }, { cls: cls || "" }));
    if (cfg.bullets) body.append(field("Bullets", (it.bullets || []).join("\n"), v => it.bullets = lines(v),
      { cls: "w6", area: true, rows: Math.max(4, (it.bullets || []).length + 1), hint: "one per line · verb + action + result" }));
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
};
$("#btn-import").onclick = () => $("#import-file").click();
$("#import-file").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const next = store.importJson(await f.text(), db);
    if (!confirm(`Replace the data in this browser with the backup (${next.resumes.length} resumes)?`)) return;
    db = next; persist(); paintProfile(); paintHistory(); toast("Backup imported");
  } catch (err) { toast(err.message, true); }
};

// ------------------------------------------------------------ init
paintProfile(); paintHistory(); paintMode();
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

// welcome-screen effects
fx.rotate($("#rot-role"), ["Data Engineer", "Product Manager", "Nurse", "Software Engineer", "Marketing Manager", "Financial Analyst", "UX Designer", "Teacher"]);
fx.tilt($(".hero-art"), $(".paper"));
// first visit: show the welcome screen
if (!db.settings.welcomed && !db.resumes.length && profileEmpty()) show("welcome");
window.__rw = { get db() { return db; }, scoreResume, renderAll, ai }; // for debugging / self-tests
