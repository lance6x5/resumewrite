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
const blank = () => ({ profile: PROFILE_TEMPLATE, uploads: [], wins: [], targets: { role: "", keywords: [] }, resumes: [],
  settings: { provider: "anthropic", keys: {}, models: {}, chat: "claude", autoRefine: true, lite: false } });

// Profiles: each one has its own profile text, uploads and wins (for example one for nursing, one for data work).
// The active profile is also kept in db.profile / db.uploads / db.wins, which is what the rest of the app reads.
// Those three fields are written back into db.profiles on every save, and stored only once.
export function ensureProfiles(db) {
  if (!Array.isArray(db.profiles) || !db.profiles.length) {
    db.profiles = [{ id: "main", name: "Main", profile: db.profile ?? PROFILE_TEMPLATE, uploads: db.uploads || [], wins: db.wins || [], targets: db.targets || { role: "", keywords: [] } }];
  }
  if (!db.profiles.some(p => p.id === db.activeProfile)) db.activeProfile = db.profiles[0].id;
  return db;
}
const activeEntry = db => db.profiles.find(p => p.id === db.activeProfile);
export function stashProfile(db) {
  const p = activeEntry(db);
  if (p) Object.assign(p, { profile: db.profile ?? PROFILE_TEMPLATE, uploads: db.uploads || [], wins: db.wins || [], targets: db.targets || { role: "", keywords: [] } });
  return db;
}
export function switchProfile(db, id) {
  stashProfile(db);
  const p = db.profiles.find(x => x.id === id);
  if (!p) return db;
  db.activeProfile = id;
  Object.assign(db, { profile: p.profile, uploads: p.uploads || [], wins: p.wins || [], targets: p.targets || { role: "", keywords: [] } });
  return db;
}
export function addProfile(db, name) {
  stashProfile(db);
  const id = newId();
  db.profiles.push({ id, name, profile: PROFILE_TEMPLATE, uploads: [], wins: [], targets: { role: "", keywords: [] } });
  return switchProfile(db, id);
}
export function renameProfile(db, id, name) {
  const p = db.profiles.find(x => x.id === id);
  if (p) p.name = name;
  return db;
}
/** Deleting a profile moves its resumes to the first remaining profile, so no resume is lost. */
export function deleteProfile(db, id) {
  if (db.profiles.length < 2) throw new Error("You need at least one profile.");
  stashProfile(db);
  const first = db.profiles.find(p => p.id !== id).id;
  db.resumes.forEach(r => { if (resumeProfile(db, r) === id) r.profile = first; });
  db.profiles = db.profiles.filter(p => p.id !== id);
  if (db.activeProfile === id) switchProfile(db, first);
  return db;
}
/** The profile a resume belongs to. Resumes made before profiles existed belong to the first profile. */
export const resumeProfile = (db, r) => r.profile || db.profiles[0].id;
function hydrate(db) {
  ensureProfiles(db);
  const a = activeEntry(db);
  Object.assign(db, { profile: a.profile, uploads: a.uploads || [], wins: a.wins || [], targets: a.targets || { role: "", keywords: [] } });
  return db;
}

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
    if (d) return hydrate({ ...blank(), ...d, settings: migrate({ ...blank().settings, ...(d.settings || {}) }) });
  } catch { /* fall through to blank */ }
  return hydrate(blank());
}

// Browsers give each site about 5 MB of localStorage, counted in characters (UTF-16 code units).
export const QUOTA = 5_000_000;
export const usedBytes = () => (localStorage.getItem(KEY) || "").length;

export function save(db) {
  stashProfile(db);
  const { profile, uploads, wins, targets, ...rest } = db; // the active profile is stored once, inside profiles
  try { localStorage.setItem(KEY, JSON.stringify(rest)); }
  catch (e) { throw new Error("Browser storage is full. Export a backup and delete old resumes. (" + e.message + ")"); }
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Backup without API keys. */
export function exportJson(db) {
  const { settings, ...rest } = stashProfile(structuredClone(db));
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
  const cleanUploads = list => (Array.isArray(list) ? list : []).filter(u => u && typeof u === "object" && typeof u.name === "string" && typeof u.text === "string");
  const badUploads = list => (Array.isArray(list) ? list.length : 0) - cleanUploads(list).length;
  // backups from profile-aware versions carry every profile; older backups hold one profile in the top-level fields
  let profiles = (Array.isArray(d.profiles) ? d.profiles : []).filter(p => p && typeof p === "object" && typeof p.id === "string" && typeof p.name === "string");
  if (Array.isArray(d.profiles) && profiles.length < d.profiles.length) notes.push(skipped(d.profiles.length - profiles.length, "profile", "profiles"));
  if (profiles.length) {
    const skippedUploads = profiles.reduce((n, p) => n + badUploads(p.uploads), 0);
    if (skippedUploads) notes.push(skipped(skippedUploads, "uploaded file", "uploaded files"));
    profiles = profiles.map(p => ({ id: p.id, name: p.name.slice(0, 60), profile: typeof p.profile === "string" ? p.profile : PROFILE_TEMPLATE,
      uploads: cleanUploads(p.uploads), wins: Array.isArray(p.wins) ? p.wins : [], targets: p.targets && typeof p.targets === "object" ? p.targets : { role: "", keywords: [] } }));
  } else {
    const uploads = cleanUploads(d.uploads);
    if (badUploads(d.uploads)) notes.push(skipped(badUploads(d.uploads), "uploaded file", "uploaded files"));
    profiles = [{ id: newId(), name: "Main", profile: d.profile ?? db.profile, uploads, wins: d.wins ?? db.wins ?? [], targets: d.targets ?? db.targets ?? { role: "", keywords: [] } }];
  }
  const incoming = migrate({ ...(d.settings && typeof d.settings === "object" ? d.settings : {}) });
  delete incoming.keys; // keep this browser's keys
  const active = profiles.find(p => p.id === d.activeProfile) || profiles[0];
  const next = { ...db, profiles, activeProfile: active.id, profile: active.profile, uploads: active.uploads, wins: active.wins, targets: active.targets,
           resumes, linkedin: d.linkedin ?? db.linkedin, insightsPlan: d.insightsPlan ?? db.insightsPlan,
           settings: { ...db.settings, ...incoming, keys: db.settings.keys } };
  return { db: next, notes };
}
export const importJson = (text, db) => readBackup(text, db).db;
