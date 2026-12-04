// Score a resume against a job description the way an ATS / recruiter search would.
import { LEXICON } from "./lexicon.js?v=1.33.3-dev";
import { toText } from "./render.js?v=1.33.3-dev";

const TOKEN_RE = /[a-z0-9.#+][a-z0-9+#./&-]*[a-z0-9+#]|[a-z0-9]/gi;

const STOPWORDS = new Set(`a about above across after again against all also am an and any are as at be because been before being below
between both but by can could did do does doing down during each either etc few for from further had has have
having he her here hers him his how i if in into is it its itself just may me might more most must my no nor not
of off on once only or other our ours out over own same shall she should so some such than that the their them
then there these they this those through to too under until up upon us very via was we were what when where which
while who whom why will with within without would you your yours e.g i.e per like well new key`.split(/\s+/));

// Words that are common in job postings but are not skills.
const JD_NOISE = `ability able accommodation accommodations applicant applicants application apply applying benefits bonus candidate
candidates company compensation competitive culture day days degree demonstrated description employee employees
employer employment environment equal excellent experience experienced familiarity familiar field gender goals
great growth help hire hiring ideal include includes including individual job join knowledge level location looking
minimum national offer opportunity opportunities orientation origin outstanding paid plus position preferred
proficiency proficient proven qualification qualifications race related religion required requirement requirements
responsibilities responsibility role salary sexual skill skills status strong success successful team teams time
understanding using veteran work working world year years yr yrs best based make makes making within across ensure
provide support drive driving deliver delivering build building develop developing manage managing lead leading
etc need needs want us our we you your who one two three four five six seven eight nine ten first part full remote
hybrid onsite office travel us-based global people help helping new other others range annual base pay health
insurance dental vision 401k pto holidays`.split(/\s+/);

// Ambiguous in lowercase; only count them in this exact case.
const CASE_SENSITIVE = { r: "R", go: "Go", rest: "REST", lean: "Lean", swift: "Swift", spring: "Spring",
  epic: "Epic", excel: "Excel", ui: "UI", ux: "UX", rag: "RAG", sre: "SRE" };

const SYNONYMS = {
  javascript: ["js"], typescript: ["ts"], kubernetes: ["k8s"], postgresql: ["postgres"],
  "amazon web services": ["aws"], aws: ["amazon web services"], gcp: ["google cloud"],
  "google cloud": ["gcp"], "machine learning": ["ml"], ml: ["machine learning"],
  "artificial intelligence": ["ai"], ai: ["artificial intelligence"],
  "natural language processing": ["nlp"], nlp: ["natural language processing"],
  "ci/cd": ["continuous integration", "continuous delivery", "continuous deployment"],
  "large language models": ["llm", "llms"], llm: ["large language models", "llms"],
  "generative ai": ["genai", "gen ai"], genai: ["generative ai"],
  "power bi": ["powerbi"], "node.js": ["node", "nodejs"], golang: ["go"],
  "c#": [".net"], "user experience": ["ux"], ux: ["user experience"],
  "key performance indicators": ["kpis", "kpi"], kpis: ["kpi", "key performance indicators"],
  "project management": ["project manager", "managed projects"],
};

const STANDARD_HEADINGS = {
  experience: ["experience", "professional experience", "work experience", "employment history"],
  education: ["education"],
  skills: ["skills", "technical skills", "core competencies"],
};

const WEAK_PHRASES = ["responsible for", "duties included", "worked on", "helped with", "helped to", "assisted with",
  "assisted in", "involved in", "participated in", "tasked with", "in charge of", "various", "etc"];
const CLICHES = ["results-driven", "results-oriented", "team player", "hard-working", "hardworking", "go-getter",
  "self-starter", "synergy", "think outside the box", "detail-oriented", "dynamic", "passionate",
  "rockstar", "ninja", "guru", "proven track record", "best of breed"];
const PRONOUN_RE = /\b(I|me|my|mine|we|our)\b/;
const METRIC_RE = /\d|%|\$|\b(one|two|three|four|five|six|seven|eight|nine|ten|dozens|hundreds|thousands|millions)\b/i;

// ---------------------------------------------------------------- text utils

export function stem(tok) {
  // very light stemming so 'mentoring' / 'mentored' / 'mentors' all match 'mentor'
  if (!/^[a-z]+$/i.test(tok)) return tok;
  if (tok.length > 3 && tok.endsWith("s") && !tok.endsWith("ss")) tok = tok.slice(0, -1);
  if (tok.length > 5 && tok.endsWith("ing")) return tok.slice(0, -3);
  if (tok.length > 4 && tok.endsWith("ed")) return tok.slice(0, -2);
  return tok;
}
const trimDots = t => t.replace(/^\.+|\.+$/g, "");
const tokens = text => (text.match(TOKEN_RE) || []).map(trimDots).filter(Boolean).map(t => stem(t.toLowerCase()));
const norm = text => " " + tokens(text).join(" ") + " ";
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const countSub = (hay, needle) => needle ? hay.split(needle).length - 1 : 0;
const NOISE_STEMS = new Set(JD_NOISE.map(stem));

function countTerm(term, text, normed) {
  const key = term.toLowerCase();
  if (CASE_SENSITIVE[key]) return (text.match(new RegExp(`(?<![\\w.])${escRe(CASE_SENSITIVE[key])}(?![\\w])`, "g")) || []).length;
  const t = norm(term);
  return t.trim() ? countSub(normed, t) : 0;
}
function termFound(term, aliases, text, normed) {
  return [term, ...(aliases || []), ...(SYNONYMS[term.toLowerCase()] || [])].some(t => countTerm(t, text, normed) > 0);
}
const isNoise = tok => STOPWORDS.has(tok) || NOISE_STEMS.has(tok) || tok.length < 2 || !/[a-z]/.test(tok);

// ---------------------------------------------------------------- JD keyword extraction

export function extractJdTerms(jd, limit = 40) {
  const jdNorm = norm(jd);
  const scores = new Map(), display = new Map();
  const add = (k, v, d) => { scores.set(k, (scores.get(k) || 0) + v); if (!display.has(k)) display.set(k, d); };

  for (const term of LEXICON) {
    const n = countTerm(term, jd, jdNorm);
    if (n) add(norm(term).trim(), 3 * n, term);
  }
  const raw = (jd.match(TOKEN_RE) || []).map(trimDots).filter(Boolean);
  const toks = raw.map(t => stem(t.toLowerCase()));
  toks.forEach((t, i) => {
    if (isNoise(t)) return;
    const orig = raw[i];
    const techy = /[+#./]|\d/.test(orig) || (orig === orig.toUpperCase() && /[A-Z]/.test(orig) && orig.length >= 2);
    add(t, techy ? 2 : 1, techy ? orig : t);
  });
  for (const n of [2, 3]) {
    const grams = new Map();
    for (let i = 0; i + n <= toks.length; i++) {
      const g = toks.slice(i, i + n);
      if (isNoise(g[0]) || isNoise(g[n - 1]) || g.some(x => STOPWORDS.has(x))) continue;
      const k = g.join(" ");
      grams.set(k, (grams.get(k) || 0) + 1);
    }
    for (const [g, c] of grams) if (c >= 2) add(g, c * (1 + n), g);
  }
  // keep single words only if repeated or tech-looking; drop words swallowed by a kept phrase
  const kept = new Map([...scores].filter(([k, v]) => k.includes(" ") || v >= 2));
  const phrases = [...kept.keys()].filter(k => k.includes(" "));
  for (const [k, v] of [...kept]) {
    if (!k.includes(" ") && phrases.some(p => ` ${p} `.includes(` ${k} `) && kept.get(p) >= v)) kept.delete(k);
  }
  return [...kept].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k, v]) => [display.get(k) || k, v]);
}

/** Whether `text` mentions `term` (or an alias/synonym), using the same matching as scoring. */
export function containsTerm(text, term, aliases = []) {
  return termFound(term, aliases, text, norm(text));
}

/** Free, instant fit estimate: which of the posting's key terms already appear in `text` (e.g. the profile). */
export function matchTerms(jd, text) {
  const normed = norm(text), terms = extractJdTerms(jd, 30);
  const found = [], missing = [];
  let hit = 0, total = 0;
  for (const [t, w] of terms) { total += w; if (termFound(t, [], text, normed)) { found.push(t); hit += w; } else missing.push(t); }
  return { pct: total ? Math.round(100 * hit / total) : 0, found, missing };
}

// ---------------------------------------------------------------- checks

const asItems = lst => (lst || []).map(x => typeof x === "string" ? [x, []] : [x.term, x.aliases || []]).filter(([t]) => t);

function keywordSection(kw, text, normed) {
  const lines = [];
  let hit = 0, total = 0, mustFound = 0, mustTotal = 0;
  const terms = {};
  for (const [label, weight] of [["must_have", 2], ["nice_to_have", 1]]) {
    const items = asItems(kw[label]);
    if (!items.length) continue;
    const found = [], missing = [];
    for (const [t, a] of items) (termFound(t, a, text, normed) ? found : missing).push(t);
    hit += weight * found.length; total += weight * items.length;
    if (label === "must_have") { mustFound = found.length; mustTotal = items.length; }
    terms[label] = { found, missing };
    lines.push(`**${label === "must_have" ? "Must have" : "Nice to have"}**: ${found.length}/${items.length} matched`);
    if (missing.length) lines.push(`- Missing: ${missing.join(", ")}`);
  }
  return { pct: total ? 100 * hit / total : null, lines, mustPct: mustTotal ? 100 * mustFound / mustTotal : null, terms };
}

function bulletChecks(data) {
  const bullets = ["experience", "projects"].flatMap(s => (data[s] || []).flatMap(i => i.bullets || []));
  if (!bullets.length) return [];
  const out = [];
  const rate = 100 * bullets.filter(b => METRIC_RE.test(b)).length / bullets.length;
  out.push([rate >= 50, `${rate.toFixed(0)}% of ${bullets.length} bullets contain a number or metric (aim for 50%+).`]);
  const weak = bullets.filter(b => WEAK_PHRASES.some(w => b.toLowerCase().includes(w)));
  out.push([!weak.length, `${weak.length} bullet(s) use weak phrasing (responsible for, helped, worked on...).` +
    weak.slice(0, 5).map(b => `\n  - "${b.slice(0, 90)}"`).join("")]);
  const long = bullets.filter(b => b.length > 230);
  out.push([!long.length, `${long.length} bullet(s) over ~2 lines (230 chars).` + long.slice(0, 5).map(b => `\n  - "${b.slice(0, 70)}..."`).join("")]);
  const verbs = {};
  for (const b of bullets) { const v = (b.split(/\s+/)[0] || "").toLowerCase().replace(/,$/, ""); if (v) verbs[v] = (verbs[v] || 0) + 1; }
  const repeats = Object.entries(verbs).filter(([, c]) => c > 2).map(([v, c]) => `${v} (x${c})`);
  out.push([!repeats.length, "Opening verbs repeated 3+ times: " + (repeats.length ? repeats.join(", ") : "none")]);
  return out;
}

/**
 * @param jd       job description text
 * @param resume   resume JSON object, or plain text of an existing resume
 * @param kw       optional curated keywords {job_title, must_have, nice_to_have}
 * @returns {{report: string, score: number, mustPct: number|null}}
 */
export function scoreResume(jd, resume, kw = null) {
  const data = typeof resume === "string" ? null : resume;
  const text = data ? toText(data) : resume;
  const normed = norm(text);
  kw = kw || {};
  const fmt = [];
  const body = ["## Keyword coverage"];

  const cur = Object.keys(kw).length ? keywordSection(kw, text, normed) : { pct: null, lines: [], mustPct: null, terms: {} };
  body.push(...cur.lines);
  const heur = extractJdTerms(jd);
  const total = heur.reduce((s, [, v]) => s + v, 0) || 1;
  const heurHit = heur.filter(([t]) => termFound(t, [], text, normed));
  const heurPct = 100 * heurHit.reduce((s, [, v]) => s + v, 0) / total;
  body.push(`\n**Frequent JD terms (auto-extracted, weighted)**: ${heurPct.toFixed(0)}% covered`);
  const missing = heur.filter(([t]) => !termFound(t, [], text, normed)).map(([t]) => t);
  if (missing.length) {
    body.push(`- Not in resume: ${missing.join(", ")}`);
    body.push("  _(auto-extracted terms include some noise; add only real, relevant skills)_");
  }

  if (kw.job_title) fmt.push([countTerm(kw.job_title, text, normed) > 0, `Exact target job title "${kw.job_title}" appears in resume (headline/summary).`]);
  const terms = asItems(kw.must_have).concat(asItems(kw.nice_to_have)).map(([t]) => t);
  const checkTerms = terms.length ? terms : heur.map(([t]) => t);
  const stuffed = checkTerms.map(t => [t, countTerm(t, text, normed)]).filter(([, n]) => n > 5).map(([t, n]) => `${t} (x${n})`);
  fmt.push([!stuffed.length, "No keyword stuffing (any term >5 times): " + (stuffed.length ? stuffed.join(", ") : "ok")]);
  fmt.push([/[\w.+-]+@[\w-]+\.[\w.]+/.test(text), "Email address present."]);
  fmt.push([/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(text), "Phone number present."]);
  fmt.push([/linkedin/i.test(text), "LinkedIn URL present (recommended)."]);
  const lowerLines = new Set(text.split(/\r?\n/).map(l => l.trim().toLowerCase()));
  for (const [sec, names] of Object.entries(STANDARD_HEADINGS))
    fmt.push([names.some(n => lowerLines.has(n)), `Standard "${sec[0].toUpperCase() + sec.slice(1)}" heading present.`]);
  fmt.push([!PRONOUN_RE.test(text), "No first-person pronouns (I, me, my, we, our)."]);
  const cl = CLICHES.filter(c => text.toLowerCase().includes(c) && !jd.toLowerCase().includes(c));
  fmt.push([!cl.length, "No filler cliches: " + (cl.length ? cl.join(", ") : "ok")]);
  const words = text.split(/\s+/).filter(Boolean).length;
  fmt.push([words >= 300 && words <= 900, `Length: ${words} words (typical 1-2 page range is ~350-850).`]);
  if (data) fmt.push(...bulletChecks(data));

  body.push("\n## Format & content checks", ...fmt.map(([ok, m]) => `- [${ok ? "x" : " "}] ${m}`));
  const fmtPct = 100 * fmt.filter(([ok]) => ok).length / fmt.length;
  const kwPct = cur.pct ?? heurPct;
  const score = 0.7 * kwPct + 0.3 * fmtPct;
  const head = [`## Score: ${score.toFixed(0)}/100`,
    `- Keyword match: ${kwPct.toFixed(0)}% (${cur.pct != null ? "curated keywords" : "auto-extracted"})`,
    `- Format/content checks: ${fmtPct.toFixed(0)}% passed`,
    "- Target: 80+ overall with 90%+ of must-haves, without adding anything untrue.", ""];
  return { report: [...head, ...body].join("\n") + "\n", score: Math.round(score), mustPct: cur.mustPct, terms: cur.terms };
}
