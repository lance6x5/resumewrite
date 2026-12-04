// Job-market insights: which skills your saved jobs ask for, and which of them your profile covers.
import { containsTerm } from "./ats.js?v=1.33.4-dev";

/**
 * @param resumes   saved tailored resumes (each with keywords from its job)
 * @param profile   the user's profile text (profile + unmerged uploads)
 * @returns {{ jobCount, rows, gaps, strengths, coverage }}
 *   rows: [{ term, aliases, jobs, must, nice, have, titles }] sorted by demand (must-have jobs first)
 *   coverage: % of all must-have demand (job x skill) that the profile covers
 */
export function analyze(resumes, profile) {
  const jobs = resumes.filter(r => (r.keywords?.must_have || []).length || (r.keywords?.nice_to_have || []).length);
  const map = new Map();
  for (const r of jobs) {
    for (const [list, kind] of [["must_have", "must"], ["nice_to_have", "nice"]]) {
      for (const k of r.keywords[list] || []) {
        const term = (typeof k === "string" ? k : k?.term || "").trim();
        if (!term) continue;
        const key = term.toLowerCase();
        const e = map.get(key) || { term, aliases: new Set(), must: new Set(), nice: new Set(), titles: new Set() };
        for (const a of (typeof k === "object" && k.aliases) || []) e.aliases.add(a);
        e[kind].add(r.id); e.titles.add(r.title);
        map.set(key, e);
      }
    }
  }
  const rows = [...map.values()].map(e => {
    const must = e.must.size, nice = [...e.nice].filter(id => !e.must.has(id)).length; // a job counts once, as must-have if it's both
    return { term: e.term, aliases: [...e.aliases], jobs: must + nice, must, nice, titles: [...e.titles], have: containsTerm(profile, e.term, [...e.aliases]) };
  }).sort((a, b) => b.must - a.must || b.jobs - a.jobs || a.term.localeCompare(b.term));
  const demand = rows.reduce((s, r) => s + r.must, 0), covered = rows.filter(r => r.have).reduce((s, r) => s + r.must, 0);
  return { jobCount: jobs.length, rows, gaps: rows.filter(r => !r.have), strengths: rows.filter(r => r.have),
    coverage: demand ? Math.round(100 * covered / demand) : 0 };
}

/** Add a skill to the profile's Skills section (one "Additional skills" line, created if needed). */
export function addSkillToProfile(profile, skill) {
  const line = /^(\s*-\s*Additional skills:\s*)(.*)$/im;
  if (line.test(profile)) return profile.replace(line, (m, a, list) => `${a}${list.trim() ? list.trim().replace(/,\s*$/, "") + ", " : ""}${skill}`);
  if (/^##\s*Skills\s*$/im.test(profile)) return profile.replace(/^(##\s*Skills\s*)$/im, `$1\n- Additional skills: ${skill}`);
  return `${profile.trimEnd()}\n\n## Skills\n- Additional skills: ${skill}\n`;
}
