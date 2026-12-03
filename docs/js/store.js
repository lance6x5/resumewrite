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

export function importJson(text, db) {
  const d = JSON.parse(text);
  if (!d || typeof d !== "object" || !("resumes" in d || "profile" in d)) throw new Error("Not a ResumeWrite backup file.");
  const incoming = migrate({ ...(d.settings || {}) });
  delete incoming.keys; // keep this browser's keys
  return { ...db, profile: d.profile ?? db.profile, uploads: d.uploads || [], resumes: d.resumes || [], linkedin: d.linkedin ?? db.linkedin, insightsPlan: d.insightsPlan ?? db.insightsPlan, wins: d.wins ?? db.wins,
           settings: { ...db.settings, ...incoming, keys: db.settings.keys } };
}
