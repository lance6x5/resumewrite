// Hide personal details from the AI: swap them for placeholders in every prompt, then put the
// real values back into the reply. Location is kept (it matters for tailoring and is low-risk).

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE_RE = /(?<![\w\d])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?![\w\d])/g;
const LINK_RE = /\b(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in\/[\w%-]+|github\.com\/[\w-]+|gitlab\.com\/[\w-]+|behance\.net\/[\w-]+|dribbble\.com\/[\w-]+)\/?/gi;
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The candidate's own details, from the profile and their resumes. */
function personal(db) {
  const field = label => (db.profile.match(new RegExp(`^\\s*-\\s*${label}\\s*:\\s*(.+)$`, "im")) || [])[1]?.trim() || "";
  const latest = db.resumes[0]?.resume || {};
  const name = (field("Name") || latest.name || "").replace(/<[^>]*>/g, "").trim();
  const links = [field("LinkedIn"), field("GitHub \\/ Portfolio"), field("GitHub"), field("Portfolio"), latest.contact?.linkedin, latest.contact?.github, latest.contact?.website]
    .flatMap(v => String(v || "").split(/[\s,|]+/)).filter(v => /\w\.\w/.test(v) && !/@/.test(v));
  return { name, links };
}

/**
 * Build a mask for one AI request. mask(text) hides details; unmask(value) restores them in any
 * string, array, or object (the parsed reply).
 */
export function createMask(db) {
  const { name, links } = personal(db);
  const map = new Map();           // placeholder -> real value
  const seen = new Map();          // real value (normalized) -> placeholder
  const token = (kind, value, n) => {
    const key = kind + ":" + value.toLowerCase().replace(/\s+/g, "");
    if (!seen.has(key)) { const t = n ? `[[${kind}]]` : `[[${kind}_${[...seen.keys()].filter(k => k.startsWith(kind + ":")).length + 1}]]`; seen.set(key, t); map.set(t, value); }
    return seen.get(key);
  };
  const parts = name.split(/\s+/).filter(p => p.length > 1);
  const nameRules = [];
  if (name && parts.length) {
    nameRules.push([new RegExp(`\\b${escRe(name)}\\b`, "gi"), () => token("CANDIDATE_NAME", name, true)]);
    // register first/last name up front: the AI may sign a message with [[FIRST_NAME]] even if only the full name appeared
    if (parts.length > 1) { token("FIRST_NAME", parts[0], true); token("LAST_NAME", parts.at(-1), true); }
    if (parts.length > 1) {
      nameRules.push([new RegExp(`\\b${escRe(parts[0])}\\b`, "g"), () => token("FIRST_NAME", parts[0], true)]);
      nameRules.push([new RegExp(`\\b${escRe(parts.at(-1))}\\b`, "g"), () => token("LAST_NAME", parts.at(-1), true)]);
    }
  }
  const linkRules = links.map(l => [new RegExp(escRe(l.replace(/^https?:\/\//, "").replace(/\/$/, "")), "gi"), m => token("LINK", m)]);

  function mask(text) {
    let t = String(text);
    t = t.replace(EMAIL_RE, m => token("EMAIL", m));          // emails first (they can contain the name)
    for (const [re, fn] of linkRules) t = t.replace(re, fn);
    t = t.replace(LINK_RE, m => token("LINK", m));
    t = t.replace(PHONE_RE, m => (m.replace(/\D/g, "").length >= 9 ? token("PHONE", m) : m)); // skip years, short numbers
    for (const [re, fn] of nameRules) t = t.replace(re, fn);
    if (map.size) t += `\n\n(Privacy note: the candidate's personal details are replaced with placeholders such as ${[...map.keys()].slice(0, 3).join(", ")}. Write each placeholder exactly as shown wherever that detail belongs; never invent real values.)`;
    return t;
  }
  // tolerant of the model dropping brackets or adding spaces: [[EMAIL_1]], [EMAIL_1], [[ EMAIL_1 ]], EMAIL_1
  const K = "(CANDIDATE_NAME|FIRST_NAME|LAST_NAME|EMAIL_\\d+|PHONE_\\d+|LINK_\\d+)";
  const TOKEN_RE = new RegExp(`\\[\\[\\s*${K}\\s*\\]\\]|\\[\\s*${K}\\s*\\]|\\b${K}\\b`, "g");
  const restore = s => s.replace(TOKEN_RE, (m, a, b, c) => map.get(`[[${a || b || c}]]`) ?? m);
  function unmask(v) {
    if (typeof v === "string") return restore(v);
    if (Array.isArray(v)) return v.map(unmask);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unmask(x)]));
    return v;
  }
  return { mask, unmask, get hidden() { return [...map.entries()].map(([t, v]) => ({ token: t, value: v })); } };
}
