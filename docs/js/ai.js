// Claude integration. Two modes:
//  - API key: calls the Messages API directly from the browser with the user's own key.
//  - Copy/paste: builds the same prompt for the user to paste into claude.ai, then parses the reply.

const SDK_URL = "https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.16.0/+esm";
// Rough cost per tailored resume (~15K input + ~8K output tokens) at list prices; estimates only.
export const MODELS = [
  ["claude-opus-5-5", "Claude Opus 5.5 · best quality · ~$0.20 per resume"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5 · great quality · ~$0.10 per resume"],
  ["claude-haiku-5-5", "Claude Haiku 5.5 · fastest · under $0.01 per resume"],
];

// ---------------------------------------------------------------- prompts

const RULES = `You are an expert resume writer and ATS (applicant tracking system) specialist.

TRUTHFULNESS (non-negotiable):
- Never invent employers, titles, dates, degrees, certifications, tools, skills, or metrics. Every claim must trace to the candidate's PROFILE.
- You may reword, reorder, regroup, cut, and emphasize, and use the JD's wording for things the candidate really did (profile "built ETL jobs" + JD "data pipelines" -> "built data pipelines (ETL)").
- If a metric is missing, write the bullet without one and add a question asking for it. Never estimate numbers.
- If a must-have skill has no evidence in the profile, list it under gaps and ask about it; do not add it.

KEYWORDS (keywords object):
- job_title: the exact title from the JD.
- must_have: 10-20 hard skills/tools/certs from required qualifications and repeated responsibilities, in the JD's exact phrasing and capitalization. Use aliases for acronym/full-form pairs, e.g. {"term":"CI/CD","aliases":["continuous integration"]}.
- nice_to_have: preferred/plus items and domain terms. soft_skills: leadership, stakeholder management, etc.

WRITING RULES (resume object):
- headline: the exact target job title + 3-4 top must-have skills the candidate really has.
- summary (2-4 lines): years of experience, target title, top must-have skills, 1-2 quantified wins relevant to THIS role. No pronouns, no cliches ("results-driven", "passionate", "team player").
- skills: grouped by category, ordered by JD relevance, JD wording. Include every must-have the candidate really has.
- experience: reverse-chronological, real titles (a clarifier like "Analyst II (Data Engineering)" is OK). Recent relevant roles 4-6 bullets, older 2-3, roles 10-15+ years old 0-1 or cut. Order bullets by JD relevance.
- Bullet formula: strong verb + what was done (with JD keywords) + scope/tools + measurable result. 1-2 lines (<230 chars). Vary opening verbs. Aim for 50%+ bullets with a number. Map each major JD responsibility to a bullet when evidence exists.
- Every must-have the candidate has should appear at least once, ideally twice (skills + a bullet showing it used). Never more than 4-5 times. No keyword dumps.
- max_pages: 1 for under ~8 years of experience, 2 for senior candidates (or as the user requests). Cut weaker content rather than cramming.
- section_order: usually ["summary","skills","experience","projects","education","certifications","additional"]; new grads/career changers may put education or projects before experience.
- Use "" or [] for anything unknown. Never put placeholders like "[Your Phone]".

NOTES (notes object): tailoring_choices (2-4 key decisions), gaps (must-haves without evidence), questions (things whose answers would truthfully strengthen the resume: missing metrics, unconfirmed skills).
profile_additions: if the user's message contains NEW career facts not already in the profile, write them as markdown bullets to append to the profile; otherwise "".`;

const str = { type: "string" }, strs = { type: "array", items: str };
const obj = props => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
const kwItem = obj({ term: str, aliases: strs });
export const RESULT_SCHEMA = obj({
  keywords: obj({ job_title: str, must_have: { type: "array", items: kwItem }, nice_to_have: { type: "array", items: kwItem }, soft_skills: strs }),
  resume: obj({
    name: str, headline: str,
    contact: obj({ location: str, phone: str, email: str, linkedin: str, github: str, website: str }),
    max_pages: { type: "integer" },
    section_order: strs,
    summary: str,
    skills: { type: "array", items: obj({ category: str, items: strs }) },
    experience: { type: "array", items: obj({ title: str, company: str, location: str, start: str, end: str, bullets: strs }) },
    projects: { type: "array", items: obj({ name: str, tech: str, link: str, start: str, end: str, bullets: strs }) },
    education: { type: "array", items: obj({ degree: str, school: str, location: str, end: str, details: str }) },
    certifications: { type: "array", items: obj({ name: str, issuer: str, date: str }) },
    additional_sections: { type: "array", items: obj({ title: str, items: strs }) },
  }),
  notes: obj({ tailoring_choices: strs, gaps: strs, questions: strs }),
  profile_additions: str,
});

// Shorter rules for the "lighter prompt" option (helps free claude.ai accounts stay within limits).
const RULES_LITE = `You are an expert resume writer. Tailor the candidate's resume to the job using ONLY facts from the profile.
- Never invent employers, titles, dates, degrees, certifications, tools, skills, or numbers.
- Use the job posting's exact keywords for things the candidate really did. List 10-20 must-have skills from the posting in keywords.must_have (exact wording).
- headline: exact job title + 3-4 top skills. summary: 2-4 lines, no pronouns or cliches.
- skills: grouped by category, posting wording first. experience: newest first, 3-6 bullets for recent roles, 1-3 for older ones.
- Each bullet: strong verb + what was done + tools + measurable result, under 230 characters.
- Use "" or [] when unknown; never placeholders. Must-haves with no evidence go in notes.gaps; ask for missing numbers in notes.questions.
- profile_additions: new career facts from the user's message as markdown bullets, else "".`;

// Compact example of the reply shape, generated from the schema (much shorter than the full JSON Schema).
const skeleton = x => x.type === "object" ? Object.fromEntries(Object.entries(x.properties).map(([k, v]) => [k, skeleton(v)]))
  : x.type === "array" ? (x.items.type === "string" ? [] : [skeleton(x.items)]) : x.type === "integer" ? 1 : "";

// Drop template comments, "<placeholder>" lines, and empty "- Label:" lines so prompts carry only real content.
export function cleanProfile(p) {
  const lines = p.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const indent = l => l.match(/^\s*/)[0].length;
  return lines.filter((l, i) => {
    if (/<[^>]+>/.test(l) || /^\s*-\s*$/.test(l)) return false;
    // an empty "- Label:" line goes unless real indented items follow it
    if (/^\s*-\s*[^:]{1,60}:\s*$/.test(l)) { const n = lines[i + 1] || ""; return indent(n) > indent(l) && /\w/.test(n); }
    return true;
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Lighter prompt: drop job-posting boilerplate (benefits, EEO, salary) that doesn't affect tailoring.
const BOILERPLATE = /equal (employment )?opportunity|\beeo\b|reasonable accommodation|disabilit|veteran|benefits|401\(?k\)?|paid time off|\bpto\b|parental leave|salary range|pay range|base pay|compensation|background check|drug[- ]free|e-verify/i;
const trimJd = jd => jd.split("\n").filter(l => !BOILERPLATE.test(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();

// Uploads already merged into the profile (via "Build profile") are left out to keep prompts small.
const pendingUploads = db => db.uploads.filter(u => !u.merged);

function profileBlock(db) {
  const ups = pendingUploads(db).map(u => `--- Uploaded file: ${u.name} ---\n${u.text}`).join("\n\n");
  return `<profile>\n${cleanProfile(db.profile)}\n${ups ? "\n" + ups : ""}\n</profile>`;
}

export function tailorPrompt(db, job, lite = false) {
  return `${profileBlock(db)}

<job_description>
${(lite && job.jd ? trimJd(job.jd) : job.jd) ||`(No JD provided. Infer typical requirements for "${job.role}"${job.company ? ` at ${job.company}` : ""} from common postings and say so in notes.tailoring_choices.)`}
</job_description>

Create a resume tailored to this job from the profile above. Target max_pages: ${job.max_pages || 1}.${job.notes ? `\nAdditional instructions from the candidate: ${job.notes}` : ""}`;
}

export function revisePrompt(db, item, feedback, lite = false) {
  return `${profileBlock(db)}

<job_description>
${lite ? trimJd(item.jd) : item.jd}
</job_description>

<current_keywords>
${JSON.stringify(item.keywords)}
</current_keywords>

<current_resume>
${JSON.stringify(item.resume)}
</current_resume>

${lite ? "" : `<current_notes>\n${JSON.stringify(item.notes)}\n</current_notes>\n\n`}Revise the current resume according to the candidate's feedback below, following all rules. Keep what already works; remove answered questions from notes. If the feedback contains new career facts, use them and also return them in profile_additions.

<feedback>
${feedback}
</feedback>`;
}

export function refinePrompt(db, item, report) {
  return revisePrompt(db, item, `Automatic ATS check results are below. Improve keyword coverage and fix the failed checks ONLY where the profile truthfully supports it; anything unsupported stays a gap/question.\n\n${report}`);
}

export const PROFILE_RULES = `You organize a candidate's career information into a master profile in markdown. Keep the given template's section structure. Keep every existing detail, add every job, accomplishment, metric, tool, skill, degree and certification found in the new material, de-duplicate, and order roles most recent first. Never invent anything; leave unknown fields blank. Remove template placeholder text once a section has real content. Output ONLY the markdown of the full updated profile.`;

export function profilePrompt(db, pasted) {
  const ups = pendingUploads(db).map(u => `--- ${u.name} ---\n${u.text}`).join("\n\n");
  return `<current_profile>\n${db.profile}\n</current_profile>\n\n<new_material>\n${ups}${pasted ? `\n\n--- Pasted text ---\n${pasted}` : ""}\n</new_material>\n\nMerge the new material into the current profile.`;
}

/** Full text for copy/paste mode (claude.ai has no separate system prompt or schema enforcement). */
// claude.ai tends to put long output in an artifact/file, which is harder to copy; ask for one code block in chat.
const CHAT_REPLY = "Put your answer directly in your chat reply as ONE code block (so it has a copy button). Do not create an artifact, document, or file, and do not split it into parts.";

export function copyPasteText(kind, user, lite = false) {
  if (kind === "profile") return `${PROFILE_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a markdown code block containing the full updated profile.`;
  if (lite) return `${RULES_LITE}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object (no indentation) with exactly this shape:\n${JSON.stringify(skeleton(RESULT_SCHEMA))}`;
  return `${RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object (no indentation) that matches this JSON Schema:\n${JSON.stringify(RESULT_SCHEMA)}`;
}

// ---------------------------------------------------------------- parsing

export function parseResult(text) {
  let t = String(text || "").trim();
  if (!t) throw new Error("Paste Claude's reply first.");
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)(```|$)/);
  if (fence) t = fence[1];
  const a = t.indexOf("{");
  if (a < 0) throw new Error("No JSON found. Copy Claude's reply with the copy button on its code block.");
  t = t.slice(a, t.lastIndexOf("}") + 1 || undefined);
  let r;
  try { r = JSON.parse(t); }
  catch {
    try { r = JSON.parse(t.replace(/,\s*([}\]])/g, "$1")); } // tolerate trailing commas
    catch (e) {
      const open = (t.match(/[{[]/g) || []).length, close = (t.match(/[}\]]/g) || []).length;
      if (open > close) throw new Error('Claude\'s reply looks cut off (the JSON is incomplete). In claude.ai, ask: "Please resend the complete JSON in one code block", then paste that.');
      throw new Error(`The JSON in the reply has a syntax error (${e.message}). Ask Claude to resend it as valid JSON.`);
    }
  }
  if (!r.resume || !r.resume.name && !r.resume.experience) throw new Error("This JSON doesn't contain a resume. Make sure you pasted the reply to the ResumeWrite prompt.");
  r.keywords = r.keywords || {}; r.notes = r.notes || {}; r.profile_additions = r.profile_additions || "";
  return r;
}

export function parseProfile(text) {
  let t = String(text || "").trim();
  const fence = t.match(/```(?:markdown|md)?[ \t]*\n([\s\S]*?)(```|$)/);
  if (fence) t = fence[1].trim();
  if (/^\s*[{[]/.test(t)) throw new Error("This looks like a resume JSON, not a profile. Paste the reply to the profile prompt.");
  if (t.length < 40) throw new Error("That reply looks too short to be a profile.");
  return t + "\n";
}

/** One-line description of a parsed reply, shown before applying it. */
export function describeResult(r) {
  const x = r.resume, bullets = (x.experience || []).reduce((n, j) => n + (j.bullets || []).length, 0);
  const n = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
  return `Resume for ${x.name || "(no name)"}: ${n((x.experience || []).length, "role")}, ${n(bullets, "bullet")}, ${n((r.keywords.must_have || []).length, "must-have keyword")}, ${n((r.notes.questions || []).length, "question")} for you.`;
}
export function describeProfile(t) {
  const k = (t.match(/^### /gm) || []).length;
  return `Profile: ${k} ${k === 1 ? "role/project" : "roles/projects"}, ${t.length.toLocaleString()} characters.`;
}

export function notesMarkdown(n = {}) {
  const sec = (title, xs) => `## ${title}\n` + ((xs || []).length ? xs.map(x => `- ${x}`).join("\n") : "- None") + "\n";
  return [sec("Tailoring choices", n.tailoring_choices), sec("Gaps", n.gaps), sec("Questions for you", n.questions)].join("\n");
}

// ---------------------------------------------------------------- API calls

let clientCache = null;
async function client(apiKey) {
  if (clientCache?.key !== apiKey) {
    const { default: Anthropic } = await import(SDK_URL);
    clientCache = { key: apiKey, c: new Anthropic({ apiKey, dangerouslyAllowBrowser: true }) };
  }
  return clientCache.c;
}

function explain(e) {
  const status = e?.status;
  if (status === 401) return new Error("Invalid API key. Check it in Settings.");
  if (status === 403) return new Error("This API key isn't allowed to use that model or feature. (" + (e.message || "") + ")");
  if (status === 429) return new Error("Rate limited by the API. Wait a minute and retry.");
  if (status === 529 || status >= 500) return new Error("The Claude API is overloaded or unavailable right now. Retry shortly.");
  if (e instanceof TypeError) return new Error("Couldn't reach api.anthropic.com (network/proxy blocked?). Try copy/paste mode.");
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * One Messages API call with streaming. Opts into server-side refusal fallbacks; if the
 * account or model rejects that beta, retries once without it.
 */
async function call({ apiKey, model, system, user, schema, tools, onProgress }) {
  const c = await client(apiKey);
  const base = {
    model, max_tokens: 32000, system,
    messages: [{ role: "user", content: user }],
    output_config: { effort: "high", ...(schema ? { format: { type: "json_schema", schema } } : {}) },
    ...(tools ? { tools } : {}),
  };
  const run = async (params, beta) => {
    let chars = 0;
    for (let turn = 0; turn < 4; turn++) {
      const stream = beta ? c.beta.messages.stream(params) : c.messages.stream(params);
      stream.on("text", t => { chars += t.length; onProgress?.(`Writing… ${chars.toLocaleString()} characters`); });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "pause_turn") { // server tool (web fetch) paused a long turn; resume it
        params = { ...params, messages: [...params.messages, { role: "assistant", content: msg.content }] };
        continue;
      }
      if (msg.stop_reason === "refusal") throw new Error("Claude declined this request" + (msg.stop_details?.explanation ? `: ${msg.stop_details.explanation}` : "."));
      if (msg.stop_reason === "max_tokens") throw new Error("The response was cut off (too long). Try trimming the profile or JD.");
      return msg.content.filter(b => b.type === "text").map(b => b.text).join("");
    }
    throw new Error("The request didn't finish after several continuation turns.");
  };
  try {
    try {
      return await run({ ...base, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }, true);
    } catch (e) {
      if (e?.status === 400 && /fallback|beta/i.test(e.message || "")) return await run(base, false);
      throw e;
    }
  } catch (e) { throw explain(e); }
}

export async function apiTailor(settings, db, job, onProgress) {
  const text = await call({ apiKey: settings.apiKey, model: settings.model, system: RULES, user: tailorPrompt(db, job), schema: RESULT_SCHEMA, onProgress });
  return parseResult(text);
}
export async function apiRevise(settings, db, item, feedback, onProgress) {
  const text = await call({ apiKey: settings.apiKey, model: settings.model, system: RULES, user: revisePrompt(db, item, feedback), schema: RESULT_SCHEMA, onProgress });
  return parseResult(text);
}
export async function apiRefine(settings, db, item, report, onProgress) {
  const text = await call({ apiKey: settings.apiKey, model: settings.model, system: RULES, user: refinePrompt(db, item, report), schema: RESULT_SCHEMA, onProgress });
  return parseResult(text);
}
export async function apiProfile(settings, db, pasted, onProgress) {
  const text = await call({ apiKey: settings.apiKey, model: settings.model, system: PROFILE_RULES, user: profilePrompt(db, pasted), onProgress });
  return parseProfile(text);
}
/** Fetch a job posting URL server-side via the web fetch tool (browsers can't fetch other sites directly). */
export async function apiFetchJd(settings, url, onProgress) {
  onProgress?.("Fetching the job posting…");
  const text = await call({
    apiKey: settings.apiKey, model: settings.model,
    system: "You extract job descriptions from web pages.",
    user: `Fetch ${url} and return the complete job description text: title, company, location, responsibilities, qualifications, and anything else about the role. Return only that text, no commentary. If the page can't be fetched or has no job description, return exactly: FETCH_FAILED`,
    tools: [{ type: "web_fetch_20260209", name: "web_fetch", max_uses: 3 }], onProgress,
  });
  if (!text.trim() || text.includes("FETCH_FAILED")) throw new Error("Couldn't read that job posting URL. Paste the job description text instead.");
  return text.trim();
}

/** Cheap key check. */
export async function apiTest(settings) {
  const c = await client(settings.apiKey);
  try { await c.models.retrieve(settings.model); return true; }
  catch (e) { throw explain(e); }
}
