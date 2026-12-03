// Achievement log: wins are kept in the app and mirrored into a managed section of the master profile,
// so every AI feature (tailoring, cover letters, interview prep) can draw on them.

const HEAD = "## Achievement log";
const NOTE = "<!-- Managed by ResumeWrite's Achievement log. Add or remove wins there. -->";

/** Roles from the profile's "### Title | Company | …" headings (placeholders skipped). */
export function rolesFromProfile(profile) {
  return [...profile.matchAll(/^###\s+(.+)$/gm)].map(m => m[1].trim()).filter(r => !/[<>]/.test(r))
    .map(r => r.split("|").slice(0, 2).map(s => s.trim()).filter(Boolean).join(" | "));
}

/** Rewrite the managed "Achievement log" section from the wins (newest first). Removes it when there are none. */
export function syncWins(profile, wins) {
  const re = new RegExp(`\\n*^${HEAD}\\s*$[\\s\\S]*?(?=^## |(?![\\s\\S]))`, "m");
  let p = profile.replace(re, "\n").trimEnd();
  if (!wins.length) return p + "\n";
  const lines = [...wins].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
    .map(w => `- ${w.date || ""}${w.role ? ` · ${w.role}` : ""}: ${w.text.replace(/\s*\n\s*/g, " ").trim()}`);
  return `${p}\n\n${HEAD}\n${NOTE}\n${lines.join("\n")}\n`;
}

/** True when the note already has a number, %, $, or a count word. */
export const hasMetric = text => /\d|%|\$|\b(one|two|three|four|five|six|seven|eight|nine|ten|dozens?|hundreds?|thousands?|millions?|half|double|triple)\b/i.test(text);
