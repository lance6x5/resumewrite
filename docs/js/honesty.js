// Honesty check: does everything in the tailored resume trace back to the user's own profile?
// The AI is told never to invent anything; this verifies it, so nothing untrue goes out under the user's name.
import { containsTerm } from "./ats.js?v=1.30.0-dev";

const norm = s => ` ${String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9+#.]+/g, " ").replace(/\.(?=\s|$)/g, "").replace(/\s+/g, " ").trim()} `;
const has = (profileNorm, text) => { const t = norm(text).trim(); return !t || profileNorm.includes(` ${t} `); };

/** Numbers such as 35%, $200K, 2B+, 99.9% -> "35", "200", "2", "99.9" (commas and units dropped). */
function numbersIn(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(/(\$)?(\d[\d,]*(?:\.\d+)?)\s*(%|[kKmMbB]\b|x\b|\+)?/g)) {
    const raw = m[2].replace(/,/g, "").replace(/\.0+$/, "");
    const unit = m[3] || "", dollar = !!m[1];
    if (/^(19|20)\d\d$/.test(raw) && !unit && !dollar) continue;        // years are checked with the dates
    if (Number(raw) <= 10 && !unit && !dollar) continue;                 // "3 teams", "5 engineers" are too ordinary to flag
    out.push({ raw, shown: m[0].trim() });
  }
  return out;
}
const profileNumbers = text => new Set(numbersIn(text).map(n => n.raw).concat([...String(text ?? "").matchAll(/\d[\d,]*(?:\.\d+)?/g)].map(m => m[0].replace(/,/g, "").replace(/\.0+$/, ""))));

// "Apache Spark" in the resume is fine when the profile says "Spark" (and the same for other vendor prefixes)
const VENDOR_PREFIX = /^(apache|amazon|aws|google|gcp|microsoft|azure|ibm|oracle|salesforce|adobe)\s+/i;
const skillKnown = (profile, t) => containsTerm(profile, t) || (VENDOR_PREFIX.test(t) && containsTerm(profile, t.replace(VENDOR_PREFIX, "")));

/** Skill entries like "AWS (S3, EMR, Lambda)" -> ["AWS", "S3", "EMR", "Lambda"]. */
function skillTerms(item) {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(item);
  return m ? [m[1], ...m[2].split(/[,;/]/).map(s => s.trim())].filter(Boolean) : [String(item).trim()];
}

/**
 * Compare a resume (the JSON the app renders) with the profile text.
 * Returns { items: [{kind, text, where}], checked } where each item is something not found in the profile.
 * Wording is deliberately "not found", not "false": the profile may simply use different words.
 */
export function check(profile, resume) {
  const items = [], pn = norm(profile), nums = profileNumbers(profile);
  if (!String(profile ?? "").trim() || !resume) return { items, checked: 0, noProfile: true };
  let checked = 0;
  const flag = (kind, text, where) => items.push({ kind, text, where });

  const numbersOf = (text, where) => {
    for (const n of numbersIn(text)) { checked++; if (!nums.has(n.raw)) flag("number", n.shown, where); }
  };
  numbersOf(resume.summary, "Summary");

  for (const e of resume.experience || []) {
    const label = [e.title, e.company].filter(Boolean).join(", ");
    if (e.company) { checked++; if (!has(pn, e.company)) flag("employer", e.company, "Experience"); }
    if (e.title) { checked++; if (!has(pn, e.title)) flag("title", e.title, e.company || "Experience"); }
    for (const y of [e.start, e.end].flatMap(d => String(d ?? "").match(/\b(?:19|20)\d\d\b/g) || [])) {
      checked++; if (!pn.includes(` ${y} `)) flag("date", `${y} (${label})`, "Experience dates");
    }
    for (const b of e.bullets || []) numbersOf(b, label || "Experience");
  }
  for (const p of resume.projects || []) for (const b of p.bullets || []) numbersOf(b, p.name || "Projects");

  for (const ed of resume.education || []) {
    if (ed.school) { checked++; if (!has(pn, ed.school)) flag("school", ed.school, "Education"); }
  }
  for (const c of resume.certifications || []) {
    if (c.name) { checked++; if (!has(pn, c.name)) flag("certification", c.name, "Certifications"); }
  }
  const seen = new Set();
  for (const g of resume.skills || []) for (const item of g.items || []) for (const t of skillTerms(item)) {
    const k = t.toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    checked++; if (!skillKnown(profile, t)) flag("skill", t, g.category || "Skills");
  }
  return { items, checked, noProfile: false };
}

export const KIND_LABEL = { number: "Number", employer: "Employer", title: "Job title", date: "Date", school: "School", certification: "Certification", skill: "Skill" };
