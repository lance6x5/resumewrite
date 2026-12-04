// Plain-language advice for missing keywords: is the experience already in the user's profile (so it can honestly be worked
// into the resume), or not (so it should only be added if it's really true)? Free and instant, no AI.
import { containsTerm } from "./ats.js?v=1.35.0-dev";

const HEADING = /^#{2,4}\s+(.*)$/;
const clean = s => s.replace(/^[\s>*-]+/, "").replace(/\s+/g, " ").trim();

/**
 * @param profile  the profile text (markdown-ish, roles under "### Title | Company | dates")
 * @param terms    missing keywords: strings, or {term, aliases}
 * @returns [{term, found, where, snippet}] where `where` is the nearest role/section heading and `snippet` the profile line
 */
export function advise(profile, terms) {
  const lines = String(profile ?? "").split(/\r?\n/);
  const heads = []; // heading in effect at each line
  let head = "";
  for (const l of lines) { const m = HEADING.exec(l); if (m) head = clean(m[1]); heads.push(head); }
  return (terms || []).map(t => {
    const term = typeof t === "string" ? t : t.term, aliases = typeof t === "string" ? [] : t.aliases || [];
    for (let i = 0; i < lines.length; i++) {
      if (HEADING.test(lines[i]) || !lines[i].trim()) continue;
      if (containsTerm(lines[i], term, aliases)) {
        const parts = heads[i].split("|").map(p => p.trim()).filter(Boolean);
        if (parts.length > 1 && /\b(19|20)\d\d\b|present|current/i.test(parts.at(-1))) parts.pop(); // drop the dates
        const where = parts.join(", ");
        const snippet = clean(lines[i]);
        return { term, found: true, where, snippet: snippet.length > 140 ? snippet.slice(0, 137) + "…" : snippet };
      }
    }
    return { term, found: false, where: "", snippet: "" };
  });
}
