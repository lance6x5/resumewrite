// Import from LinkedIn's "Get a copy of your data" export. Everything happens in the browser: the CSV files are read on
// your device, never uploaded, and no AI is needed. Entries are added under the profile's matching sections, skipping any
// line that's already there, so importing the same export twice doesn't duplicate anything.

/** RFC 4180-style CSV: quoted fields, "" escapes, commas and line breaks inside quotes. Returns one object per row. */
export function parseCsv(text) {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head = [], ...body] = rows.filter(r => r.some(x => x.trim()));
  const keys = head.map(h => h.trim());
  return body.map(r => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

/** Finds a file in the chosen set by its name, ignoring folders and capitals (the export may sit in a folder). */
function table(files, base) {
  const name = Object.keys(files).find(n => n.split(/[\/]/).pop().toLowerCase() === base.toLowerCase());
  return name ? parseCsv(files[name]) : null;
}
const range = (start, end) => [start || "", end || "Present"].filter(Boolean).join(" – ");

/**
 * files: { "Positions.csv": "...", "Skills.csv": "...", ... } (any subset of the export).
 * Returns the sections to merge into the profile, or null if none of the files were recognised.
 */
export function fromExport(files) {
  const out = { name: "", headline: "", summary: "", location: "", experience: [], skills: [], education: [], certifications: [] };
  const profile = table(files, "Profile.csv")?.[0];
  if (profile) {
    out.name = [profile["First Name"], profile["Last Name"]].filter(Boolean).join(" ");
    out.headline = profile["Headline"] || ""; out.summary = profile["Summary"] || ""; out.location = profile["Geo Location"] || "";
  }
  for (const p of table(files, "Positions.csv") || []) {
    if (!p["Title"] && !p["Company Name"]) continue;
    const head = `### ${[p["Title"], p["Company Name"], p["Location"]].filter(Boolean).join(" | ")} | ${range(p["Started On"], p["Finished On"])}`;
    const bullets = (p["Description"] || "").split(/\n+/).map(s => s.trim()).filter(Boolean).map(s => `- ${s}`);
    out.experience.push([head, ...bullets].join("\n"));
  }
  const skills = (table(files, "Skills.csv") || []).map(r => r["Name"]).filter(Boolean);
  if (skills.length) out.skills.push(`- Additional skills: ${skills.join(", ")}`);
  for (const e of table(files, "Education.csv") || []) {
    const line = [e["Degree Name"], e["School Name"], e["End Date"] || e["Start Date"]].filter(Boolean).join(", ");
    if (line) out.education.push(`- ${line}`);
  }
  for (const c of table(files, "Certifications.csv") || []) {
    const line = [c["Name"], c["Authority"], c["Started On"]].filter(Boolean).join(", ");
    if (line) out.certifications.push(`- ${line}`);
  }
  const found = out.experience.length + out.skills.length + out.education.length + out.certifications.length + (profile ? 1 : 0);
  return found ? out : null;
}

/** Adds `entries` under the "## heading" section of the profile (creating it if needed), skipping lines already present. */
export function mergeSection(profile, heading, entries) {
  const fresh = entries.filter(e => !profile.includes(e.split("\n")[0]));
  if (!fresh.length) return profile;
  const lines = profile.replace(/\s+$/, "").split("\n");
  const start = lines.findIndex(l => l.toLowerCase().startsWith("## " + heading.toLowerCase()));
  const block = fresh.join("\n");
  if (start < 0) return `${lines.join("\n")}\n\n## ${heading}\n${block}\n`;
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("## ")) end++;
  let at = end; // after the section's last entry, before its blank line
  while (at > start + 1 && !lines[at - 1].trim()) at--;
  lines.splice(at, 0, ...block.split("\n"));
  return lines.join("\n") + "\n";
}

/** Merges everything from an export into the profile text. Returns { profile, added } with counts. */
/** True when the skill name already appears in the text (whole words, any capitals). */
const hasTerm = (text, term) => ` ${text.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").trim()} `.includes(` ${term.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").trim()} `);

export function mergeExport(profile, sections) {
  let next = profile;
  const before = next;
  next = mergeSection(next, "Experience", sections.experience);
  // skills are checked one by one, so a repeat import adds only the names that are really new
  const names = [], seen = new Set();
  for (const line of sections.skills) for (const n of line.replace(/^- Additional skills:\s*/, "").split(",").map(x => x.trim()).filter(Boolean)) {
    if (seen.has(n.toLowerCase()) || hasTerm(before, n)) continue;
    seen.add(n.toLowerCase()); names.push(n);
  }
  next = mergeSection(next, "Skills", names.length ? [`- Additional skills: ${names.join(", ")}`] : []);
  next = mergeSection(next, "Education", sections.education);
  next = mergeSection(next, "Certifications", sections.certifications);
  const isNew = e => !before.includes(e.split("\n")[0]);
  return {
    profile: next,
    added: { jobs: sections.experience.filter(isNew).length, skills: names.length,
      education: sections.education.filter(isNew).length, certifications: sections.certifications.filter(isNew).length },
  };
}
