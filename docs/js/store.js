// All data lives in this browser's localStorage. Nothing is sent anywhere except
// prompts sent to the Claude API when you use API-key mode.

const KEY = "resumewrite.v1";

export const PROFILE_TEMPLATE = `# Master Career Profile

<!-- Your single source of truth. Put EVERYTHING here: every job, project, tool, metric and award.
Tailoring picks the most relevant pieces for each role and never adds anything that isn't here. -->

## Contact
- Name:
- Location (City, State):
- Phone:
- Email:
- LinkedIn:
- GitHub / Portfolio:

## Target preferences
- Roles I'm targeting:
- Industries / domains:
- Preferred resume length (1 or 2 pages):
- Anything to downplay or omit:

## Experience
<!-- One block per role, most recent first. More detail = better tailoring. -->
### <Job Title> | <Company> | <City, State> | <Mon YYYY> – <Mon YYYY or Present>
- Team / scope: (team size, budget, users, data volume, regions)
- Tools & tech used:
- Accomplishments (with numbers: %, $, time saved, volume, # people):
  -
- Other responsibilities:
  -

## Projects
### <Project name> | <tech stack> | <link/date>
-

## Skills
- Technical / tools:
- Domain knowledge:
- Methodologies:

## Education
- <Degree>, <School>, <Year>

## Certifications & licenses
- <Name>, <Issuer>, <Year>

## Awards, publications, talks, volunteering
-
`;

// provider: which API the automatic mode uses; keys/models are per provider. chat: copy/paste chatbot.
const blank = () => ({ profile: PROFILE_TEMPLATE, uploads: [], resumes: [],
  settings: { provider: "anthropic", keys: {}, models: {}, chat: "claude", autoRefine: true, lite: false } });

function migrate(s) {
  // v1 stored a single Anthropic key/model
  if (s.apiKey !== undefined || s.model !== undefined) {
    s.keys = { anthropic: s.apiKey || "", ...(s.keys || {}) };
    s.models = { anthropic: s.model || "claude-opus-5-5", ...(s.models || {}) };
    delete s.apiKey; delete s.model;
  }
  return s;
}

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d) return { ...blank(), ...d, settings: migrate({ ...blank().settings, ...(d.settings || {}) }) };
  } catch { /* fall through to blank */ }
  return blank();
}

// Browsers give each site about 5 MB of localStorage, counted in characters (UTF-16 code units).
export const QUOTA = 5_000_000;
export const usedBytes = () => (localStorage.getItem(KEY) || "").length;

export function save(db) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { throw new Error("Browser storage is full. Export a backup and delete old resumes. (" + e.message + ")"); }
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Backup without API keys. */
export function exportJson(db) {
  const { settings, ...rest } = db;
  return JSON.stringify({ ...rest, settings: { ...settings, keys: {} }, exported: new Date().toISOString() }, null, 2);
}

/**
 * Read a backup file's text. Throws a plain-language error when it can't be used; otherwise returns the new data plus
 * `notes` about anything that was skipped (damaged resumes or uploads) so the user knows what they're getting.
 */
export function readBackup(text, db) {
  const raw = String(text ?? "").replace(/^﻿/, "").trim();
  if (!raw) throw new Error("That file is empty. Choose the .json backup you saved with Backup.");
  let d;
  try { d = JSON.parse(raw); }
  catch { throw new Error("That isn't a ResumeWrite backup: it couldn't be read as a backup file. Choose the .json file you saved with Backup, not a resume or another document."); }
  if (!d || typeof d !== "object" || Array.isArray(d) || !("resumes" in d || "profile" in d)) throw new Error("That file is valid JSON but isn't a ResumeWrite backup: it has no profile or resumes in it.");
  if ("profile" in d && d.profile != null && typeof d.profile !== "string") throw new Error("This backup looks damaged: its profile isn't text, so it was not imported. Your current data is untouched.");
  if ("resumes" in d && d.resumes != null && !Array.isArray(d.resumes)) throw new Error("This backup looks damaged: its list of resumes isn't a list, so it was not imported. Your current data is untouched.");
  const notes = [], skipped = (n, one, many) => `${n} damaged ${n === 1 ? one + " was" : many + " were"} skipped`;
  const resumes = (d.resumes || []).filter(r => r && typeof r === "object" && r.id && r.resume && typeof r.resume === "object");
  if (resumes.length < (d.resumes || []).length) notes.push(skipped((d.resumes || []).length - resumes.length, "resume", "resumes"));
  const uploads = (Array.isArray(d.uploads) ? d.uploads : []).filter(u => u && typeof u === "object" && typeof u.name === "string" && typeof u.text === "string");
  if (uploads.length < (Array.isArray(d.uploads) ? d.uploads.length : 0)) notes.push(skipped(d.uploads.length - uploads.length, "uploaded file", "uploaded files"));
  const incoming = migrate({ ...(d.settings && typeof d.settings === "object" ? d.settings : {}) });
  delete incoming.keys; // keep this browser's keys
  const next = { ...db, profile: d.profile ?? db.profile, uploads, resumes, linkedin: d.linkedin ?? db.linkedin, insightsPlan: d.insightsPlan ?? db.insightsPlan, wins: d.wins ?? db.wins,
           settings: { ...db.settings, ...incoming, keys: db.settings.keys } };
  return { db: next, notes };
}
export const importJson = (text, db) => readBackup(text, db).db;
