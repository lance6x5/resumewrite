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
  : x.type === "array" ? (x.items.type === "string" ? [] : [skeleton(x.items)]) : x.type === "integer" ? 1 : x.type === "boolean" ? true : "";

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

/** Spelling and date style the writing should follow for a region (see REGIONS in render.js). */
export const writingNote = region => region === "intl"
  ? "Writing conventions: British English spelling (organised, centre, programme, licence) and day-first dates such as 15 March 2027."
  : "Writing conventions: American English spelling (organized, center, program, license) and US dates such as March 15, 2027.";

export function tailorPrompt(db, job, lite = false) {
  return `${profileBlock(db)}

<job_description>
${(lite && job.jd ? trimJd(job.jd) : job.jd) ||`(No JD provided. Infer typical requirements for "${job.role}"${job.company ? ` at ${job.company}` : ""} from common postings and say so in notes.tailoring_choices.)`}
</job_description>

Create a resume tailored to this job from the profile above. Target max_pages: ${job.max_pages || 1}.${db.targets?.role ? `
Target role: ${db.targets.role}.` : ""}${(db.targets?.keywords || []).some(k => k.status === "have") ? `
The candidate confirmed these keywords. Emphasise them where they genuinely fit the experience above, and never add experience for them: ${db.targets.keywords.filter(k => k.status === "have").map(k => k.term).join(", ")}.` : ""}${job.notes ? `\nAdditional instructions from the candidate: ${job.notes}` : ""}\n${writingNote(job.region)}`;
}

export function revisePrompt(db, item, feedback, lite = false) {
  return `${profileBlock(db)}

<job_description>
${lite ? trimJd(item.jd) : item.jd}
</job_description>
${writingNote(item.resume?.region)}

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
const CHAT_REPLY = "Put your answer directly in your chat reply as ONE code block (so it has a copy button). Do not create an artifact, canvas, document, or file, and do not split it into parts.";

// Chatbots for copy/paste mode; all have free plans.
export const CHATBOTS = [
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com/app" },
  { id: "copilot", label: "Copilot", url: "https://copilot.microsoft.com/" },
  { id: "meta", label: "Meta AI", url: "https://www.meta.ai/" },
];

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

// ---------------------------------------------------------------- provider errors
// Every API failure becomes an AIError with a `kind`, so the UI can explain it in plain language
// and offer the right fix (add credit, continue with copy/paste, switch provider, try again).

const BILLING = {
  anthropic: "https://platform.claude.com/settings/billing",
  gemini: "https://aistudio.google.com/",
  groq: "https://console.groq.com/settings/billing",
  openrouter: "https://openrouter.ai/settings/credits",
};
export class AIError extends Error {
  constructor(kind, provider, detail = "", status = 0) {
    const P = PROVIDERS[provider]?.label || "The AI provider";
    const text = {
      credits: [`Your ${P} account is out of credit`, `${P} says the credit balance is too low to run this. Add credit to your account, or keep going for free with copy/paste or a free provider.`],
      quota: [`You've used up ${P}'s free limit`, `Free tiers reset daily (sometimes per minute). Continue with copy/paste now, switch to another provider, or try again later.`],
      rate: [`${P} is rate-limiting requests`, `Too many requests in a short time. It was retried automatically; wait a minute and try again.`],
      overloaded: [`${P} is overloaded right now`, `This is on the provider's side and usually clears within minutes. Try again shortly, or continue with copy/paste.`],
      auth: [`Your ${P} API key isn't working`, `The key was rejected (it may be mistyped, revoked, or expired). Paste a fresh key in settings.`],
      permission: [`Your ${P} key isn't allowed to do this`, `The key doesn't have access to this model or feature. Pick another model in settings, or check the key's permissions.`],
      model: [`That model isn't available`, `${P} doesn't offer the selected model to your key (it may have been retired or renamed). Pick another model in settings.`],
      too_long: [`Too much text for this model`, `Your profile and the job posting are longer than this model can take. Use copy/paste (try the Lighter prompt), or pick a model with a larger context in settings.`],
      cutoff: [`The reply was cut off`, `The model stopped before finishing. Try again, pick a larger model in settings, or continue with copy/paste.`],
      safety: [`${P} declined this request`, `The provider's safety filter stopped it. This is usually a false alarm on resume text; try again, or continue with copy/paste.`],
      network: [`Couldn't reach ${P}`, `Your network may block it (common on work networks). Continue with copy/paste, or try another provider.`],
      timeout: [`${P} took too long to answer`, `Try again, pick a faster model, or continue with copy/paste.`],
      bad_reply: [`The reply wasn't in the expected format`, `The model returned something the app couldn't read. Try again, or pick a different model in settings.`],
      unknown: [`${P} returned an error`, `Something went wrong on the provider's side. Try again, or continue with copy/paste.`],
    }[kind] || [`${P} returned an error`, ""];
    super(text[0]);
    Object.assign(this, { name: "AIError", kind, provider, title: text[0], help: text[1], detail: String(detail || "").slice(0, 400), status,
      billingUrl: BILLING[provider], retryable: ["rate", "overloaded", "timeout", "network", "cutoff", "unknown", "bad_reply", "safety"].includes(kind) });
  }
}

/** Map an HTTP status + provider message to an error kind. Message patterns first, because providers disagree on status codes. */
export function classify(status, message = "") {
  const m = String(message).toLowerCase();
  if (status === 402 || /credit balance|insufficient (credits|funds|balance)|out of credits|add (more )?credits|purchase credits|payment required|billing (details|hard limit)|plans? (&|and) billing/.test(m)) return "credits";
  if (/context (length|window)|prompt is too long|too many tokens|maximum context|reduce the length|request too large|input is too long|exceeds the (maximum|limit)/.test(m) || status === 413) return "too_long";
  if (/resource_exhausted|quota|per day|daily limit|tokens per day|requests per day|free (tier|plan) limit|limit reached for today|\bt(p|r)d\b/.test(m)) return "quota";
  if (status === 429 || /rate limit|too many requests/.test(m)) return "rate";
  if (status === 529 || /overloaded|capacity|temporarily unavailable|service unavailable/.test(m) || status === 503) return "overloaded";
  if (status === 401 || /invalid (x-)?api.?key|api key not valid|incorrect api key|authentication|unauthorized|invalid.*token/.test(m)) return "auth";
  if (status === 404 || /model.*(not found|does not exist|decommissioned|deprecated|not supported|is not available|no endpoints)|unknown model|no such model/.test(m)) return "model";
  if (status === 403 || /permission|not allowed|forbidden|access denied/.test(m)) return "permission";
  if (/safety|blocked|content (policy|filter)|refus/.test(m)) return "safety";
  if (status >= 500) return "overloaded";
  return "unknown";
}

function explain(e) {
  if (e instanceof AIError) return e;
  if (e instanceof TypeError) return new AIError("network", "anthropic", e.message);
  const status = e?.status || 0;
  const message = e?.error?.error?.message || e?.error?.message || e?.message || String(e);
  return new AIError(classify(status, message), "anthropic", message, status);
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
      if (msg.stop_reason === "refusal") throw new AIError("safety", "anthropic", msg.stop_details?.explanation || "stop_reason: refusal");
      if (msg.stop_reason === "max_tokens") throw new AIError("cutoff", "anthropic", "stop_reason: max_tokens");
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

// ---------------------------------------------------------------- other providers (user's own key)
// Gemini, Groq and OpenRouter have free tiers and accept browser calls. They use plain REST
// (not the Anthropic SDK); the reply format is enforced by prompt + the tolerant parser.

export const PROVIDERS = {
  anthropic: { label: "Claude", by: "Anthropic", free: false, keyUrl: "https://platform.claude.com/settings/keys", placeholder: "sk-ant-…",
    note: "Best results. Pay-as-you-go: add a little credit to your account; each resume costs pennies." },
  gemini: { label: "Gemini", by: "Google", free: true, keyUrl: "https://aistudio.google.com/apikey", placeholder: "AIza…",
    note: "Free tier with daily limits. Google says content sent on the free tier may be used to improve its products, so think about whether you're comfortable sending your resume." },
  groq: { label: "Groq", by: "open models", free: true, keyUrl: "https://console.groq.com/keys", placeholder: "gsk_…",
    note: "Free, no card needed. Fast open models (e.g. gpt-oss) with daily request limits." },
  openrouter: { label: "OpenRouter", by: "free models", free: true, keyUrl: "https://openrouter.ai/settings/keys", placeholder: "sk-or-…",
    note: "Free \":free\" models from many labs, with low daily limits. Data terms depend on which provider serves the model." },
};

const PREFERRED = { gemini: [/flash/i, /pro/i], groq: [/gpt-oss-120b/, /gpt-oss/, /qwen/i, /llama/i], openrouter: [/gpt-oss/, /deepseek/i, /qwen/i, /llama/i, /gemini/i] };
const rank = (provider, id) => { const i = (PREFERRED[provider] || []).findIndex(re => re.test(id)); return i < 0 ? 99 : i; };

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** fetch() with plain-language errors, and up to 2 automatic retries for temporary failures. */
async function http(provider, url, opts = {}, onProgress) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 240000);
    let r;
    try { r = await fetch(url, { ...opts, signal: ctl.signal }); }
    catch (e) { throw new AIError(e.name === "AbortError" ? "timeout" : "network", provider, e.message); }
    finally { clearTimeout(timer); }
    const text = await r.text();
    let body = null; try { body = JSON.parse(text); } catch { /* non-JSON error page */ }
    // some providers report errors inside a 200 response
    const inBody = r.ok && body?.error && !body?.choices && !body?.candidates && !body?.models && !body?.data;
    if (r.ok && !inBody) return body;
    const status = inBody ? (body.error.code || 0) : r.status;
    const msg = body?.error?.message || body?.error?.metadata?.raw || body?.message || text.slice(0, 300);
    const kind = classify(+status || 0, msg);
    if (["rate", "overloaded"].includes(kind) && attempt < 2) {
      const wait = Math.min(20, +(r.headers.get("retry-after") || 0) || (attempt + 1) * 4);
      onProgress?.(`${PROVIDERS[provider].label} is busy, retrying in ${wait}s…`);
      await sleep(wait * 1000);
      continue;
    }
    throw new AIError(kind, provider, msg, +status || 0);
  }
}

/** Models the key can use, best-suited first: [{id, label}]. */
export async function listModels(provider, key) {
  if (provider === "anthropic") return MODELS.map(([id, label]) => ({ id, label }));
  let out = [];
  if (provider === "gemini") {
    const b = await http(provider, "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
    out = (b.models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent") && !/embed|aqa|image|tts|audio|live|vision-only/i.test(m.name))
      .map(m => ({ id: m.name.replace(/^models\//, ""), label: m.displayName || m.name }));
  } else if (provider === "groq") {
    const b = await http(provider, "https://api.groq.com/openai/v1/models", { headers: { authorization: `Bearer ${key}` } });
    out = (b.data || []).filter(m => m.active !== false && !/whisper|tts|guard|embed|vision|distil|playai|orpheus/i.test(m.id)).map(m => ({ id: m.id, label: m.id }));
  } else if (provider === "openrouter") {
    const b = await http(provider, "https://openrouter.ai/api/v1/models", { headers: { authorization: `Bearer ${key}` } });
    out = (b.data || []).filter(m => m.id.endsWith(":free") && (m.context_length || 0) >= 16000)
      .map(m => ({ id: m.id, label: `${m.name || m.id}${m.context_length ? ` · ${Math.round(m.context_length / 1000)}k context` : ""}` }));
  }
  return out.sort((a, b) => rank(provider, a.id) - rank(provider, b.id) || a.label.localeCompare(b.label));
}

/** One chat completion against a non-Anthropic provider; returns the reply text. */
async function chat(provider, key, model, system, user, json, onProgress) {
  const t0 = Date.now(), tick = setInterval(() => onProgress?.(`Waiting for ${PROVIDERS[provider].label}… ${Math.round((Date.now() - t0) / 1000)}s`), 1000);
  try {
    if (provider === "gemini") {
      const b = await http(provider, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { maxOutputTokens: 16384, temperature: 0.4, ...(json ? { responseMimeType: "application/json" } : {}) } }),
      }, onProgress);
      if (b.promptFeedback?.blockReason) throw new AIError("safety", provider, `blockReason: ${b.promptFeedback.blockReason}`);
      const c = b.candidates?.[0];
      if (c?.finishReason === "MAX_TOKENS") throw new AIError("cutoff", provider, "finishReason: MAX_TOKENS");
      if (["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(c?.finishReason)) throw new AIError("safety", provider, `finishReason: ${c.finishReason}`);
      if (c?.finishReason && c.finishReason !== "STOP") throw new AIError("unknown", provider, `finishReason: ${c.finishReason}`);
      const out = (c?.content?.parts || []).map(p => p.text || "").join("");
      if (!out.trim()) throw new AIError("bad_reply", provider, "empty reply");
      return out;
    }
    const url = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
    const headers = { "content-type": "application/json", authorization: `Bearer ${key}`,
      ...(provider === "openrouter" ? { "HTTP-Referer": location.origin, "X-Title": "ResumeWrite" } : {}) };
    const b = await http(provider, url, { method: "POST", headers, body: JSON.stringify({
      model, temperature: 0.4, max_tokens: 8192,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(json && provider === "groq" ? { response_format: { type: "json_object" } } : {}),
    }) }, onProgress);
    const c = b.choices?.[0];
    if (!c) throw new AIError("bad_reply", provider, "no choices in the reply");
    if (c.finish_reason === "length") throw new AIError("cutoff", provider, "finish_reason: length");
    if (c.finish_reason === "content_filter") throw new AIError("safety", provider, "finish_reason: content_filter");
    if (c.error) throw new AIError(classify(c.error.code || 0, c.error.message), provider, c.error.message);
    if (!(c.message?.content || "").trim()) throw new AIError("bad_reply", provider, "empty reply");
    return c.message.content;
  } finally { clearInterval(tick); }
}

// Non-Claude models get the reply shape in the prompt (no schema enforcement).
const SHAPE_NOTE = schema => `\n\nOUTPUT: Reply with ONLY one JSON object (no code fences, no commentary) with exactly this shape:\n${JSON.stringify(skeleton(schema))}`;

export const activeKey = s => (s.keys || {})[s.provider || "anthropic"] || "";
const modelOf = s => (s.models || {})[s.provider || "anthropic"] || (s.provider === "anthropic" || !s.provider ? MODELS[0][0] : "");

/** schema: JSON Schema for a JSON reply, or null for plain text. */
async function generate(settings, system, user, schema, onProgress) {
  const p = settings.provider || "anthropic", key = activeKey(settings), model = modelOf(settings);
  if (p === "anthropic") return call({ apiKey: key, model, system, user, schema, onProgress });
  if (!model) throw new AIError("model", p, "No model selected in settings.");
  return chat(p, key, model, system, schema ? user + SHAPE_NOTE(schema) : user, !!schema, onProgress);
}

// Privacy: the app registers a factory that builds a mask (see privacy.js) per request, or returns null when off.
let maskProvider = null;
export const setMaskProvider = fn => { maskProvider = fn; };
export const newMask = () => maskProvider?.() || null;

/** Generate, then parse; an unreadable reply becomes a "bad_reply" AIError (the parsers' messages are worded for copy/paste). */
async function run(settings, system, user, schema, parse, onProgress) {
  const mask = newMask();
  const text = await generate(settings, system, mask ? mask.mask(user) : user, schema, onProgress);
  let parsed;
  try { parsed = parse(text); }
  catch (e) { throw new AIError("bad_reply", settings.provider || "anthropic", e.message); }
  return mask ? mask.unmask(parsed) : parsed;
}
export const apiTailor = (s, db, job, p) => run(s, RULES, tailorPrompt(db, job), RESULT_SCHEMA, parseResult, p);
export const apiRevise = (s, db, item, fb, p) => run(s, RULES, revisePrompt(db, item, fb), RESULT_SCHEMA, parseResult, p);
export const apiRefine = (s, db, item, report, p) => run(s, RULES, refinePrompt(db, item, report), RESULT_SCHEMA, parseResult, p);
export const apiProfile = (s, db, pasted, p) => run(s, PROFILE_RULES, profilePrompt(db, pasted), null, parseProfile, p);
export const apiCover = (s, db, item, opts, p) => run(s, COVER_RULES, coverPrompt(db, item, opts), COVER_SCHEMA, parseCover, p);
export const apiInterview = (s, db, item, opts, p) => run(s, PREP_RULES, interviewPrompt(db, item, opts), PREP_SCHEMA, parseInterview, p);
export const apiOutreach = (s, db, item, opts, p) => run(s, OUTREACH_RULES, outreachPrompt(db, item, opts), OUTREACH_SCHEMA, parseOutreach, p);
export const apiFit = (s, db, job, p) => run(s, FIT_RULES, fitPrompt(db, job), FIT_SCHEMA, parseFit, p);

// ---------------------------------------------------------------- interview prep

export const INTERVIEW_TYPES = {
  recruiter: "Recruiter screen: motivation, background walkthrough, logistics, salary expectations, high-level fit.",
  manager: "Hiring manager: impact, how the candidate works, collaboration, handling problems, fit for the team's goals.",
  technical: "Technical: the hard skills and tools in the posting, problem-solving and design questions, depth on past technical work.",
  behavioral: "Behavioral / panel: past situations (leadership, conflict, failure, ambiguity, influence), mostly STAR stories.",
};
export const PREP_CATEGORIES = ["Behavioral", "Technical", "Role-specific", "Motivation", "Gap"];

const PREP_RULES = `You are an expert interview coach. Prepare the candidate for an interview for this specific job.

TRUTHFULNESS (non-negotiable):
- Answers use ONLY real experience from the candidate's profile and tailored resume. Never invent projects, numbers, employers, or skills.
- When the profile has no direct evidence for a question, set has_evidence to false and make the answer an honest approach (adjacent experience, how they would learn it), not a made-up story.

CONTENT:
- 12 questions this interviewer is likely to ask, matched to the interview type and the job's top requirements. Mix categories: Behavioral, Technical, Role-specific, Motivation, and Gap (questions probing the candidate's weak spots against this job).
- For each: why they ask it (what they're really assessing, one sentence), a STAR answer (situation, task, action, result: 1-2 sentences each, first person, with real numbers where the profile has them), 2-3 short talking points, and evidence (which role or project the answer draws from).
- ask_them: 5 sharp questions for the candidate to ask, specific to this role and posting.
- focus_areas: the 3-5 things to brush up on before the interview.
- gaps: requirements in the posting the candidate is weakest on, each with a one-line honest way to address it.
Be concise; no filler.`;

const STAR = obj({ situation: str, task: str, action: str, result: str });
export const PREP_SCHEMA = obj({
  questions: { type: "array", items: obj({ category: str, question: str, why: str, answer: STAR, talking_points: strs, evidence: str, has_evidence: { type: "boolean" } }) },
  ask_them: strs, focus_areas: strs, gaps: strs,
});

export function interviewPrompt(db, item, opts = {}) {
  return `${profileBlock(db)}

<tailored_resume>
${JSON.stringify(item.resume)}
</tailored_resume>

<job_description>
${trimJd(item.jd)}
</job_description>

Company: ${item.company || "(see job description)"}
Role: ${item.role || item.keywords?.job_title || "(see job description)"}
Interview type: ${INTERVIEW_TYPES[opts.type] || INTERVIEW_TYPES.manager}${opts.notes ? `\nWhat the candidate knows about the interview: ${opts.notes}` : ""}

Prepare the interview kit.`;
}

export function copyPasteInterview(user) {
  return `${PREP_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(PREP_SCHEMA))}`;
}

export function parseInterview(text) {
  let t = String(text || "").trim();
  if (!t) throw new Error("Paste the chatbot's reply first.");
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)(```|$)/);
  if (fence) t = fence[1];
  const a = t.indexOf("{");
  if (a < 0) throw new Error("No JSON found. Copy the reply with the copy button on its code block.");
  t = t.slice(a, t.lastIndexOf("}") + 1 || undefined);
  let r;
  try { r = JSON.parse(t); }
  catch {
    try { r = JSON.parse(t.replace(/,\s*([}\]])/g, "$1")); }
    catch { throw new Error('The reply looks cut off or invalid. Ask the chatbot: "Please resend the complete JSON in one code block".'); }
  }
  if (!Array.isArray(r.questions) || !r.questions.length) throw new Error("This JSON doesn't contain interview questions. Make sure you pasted the reply to the interview prep prompt.");
  const cat = c => PREP_CATEGORIES.find(x => x.toLowerCase() === String(c || "").toLowerCase().split(/[\s/-]/)[0]) ||
    (/gap|weak/i.test(c) ? "Gap" : /tech/i.test(c) ? "Technical" : /motiv|why/i.test(c) ? "Motivation" : /role|situation|domain/i.test(c) ? "Role-specific" : "Behavioral");
  return {
    questions: r.questions.filter(q => q?.question).map(q => ({
      category: cat(q.category), question: q.question, why: q.why || "",
      answer: { situation: q.answer?.situation || "", task: q.answer?.task || "", action: q.answer?.action || "", result: q.answer?.result || "" },
      talking_points: q.talking_points || [], evidence: q.evidence || "", has_evidence: q.has_evidence !== false,
    })),
    ask_them: r.ask_them || [], focus_areas: r.focus_areas || [], gaps: r.gaps || [],
  };
}

export function describeInterview(p) {
  const weak = p.questions.filter(q => !q.has_evidence).length;
  const n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
  return `Interview kit: ${n(p.questions.length, "question")}${weak ? ` (${weak} flagged as needing an honest answer)` : ""}, ${n(p.ask_them.length, "question")} to ask them.`;
}

/** Interview kit as plain text (for download / copy). */
export function interviewToText(p, item, state = {}) {
  const out = [`INTERVIEW PREP: ${item.title}`, ""];
  p.questions.forEach((q, i) => {
    out.push(`${i + 1}. [${q.category}] ${q.question}`);
    if (q.why) out.push(`   Why they ask: ${q.why}`);
    const a = q.answer;
    [["Situation", a.situation], ["Task", a.task], ["Action", a.action], ["Result", a.result]].forEach(([k, v]) => v && out.push(`   ${k}: ${v}`));
    q.talking_points.forEach(t => out.push(`   - ${t}`));
    if (!q.has_evidence) out.push("   (No direct evidence in your profile: prepare an honest answer.)");
    if (state.notes?.[i]) out.push(`   My notes: ${state.notes[i]}`);
    out.push("");
  });
  const list = (title, xs) => { if (xs.length) out.push(title, ...xs.map(x => `- ${x}`), ""); };
  list("QUESTIONS TO ASK THEM", p.ask_them); list("FOCUS AREAS", p.focus_areas); list("GAPS TO ADDRESS", p.gaps);
  return out.join("\n").trim() + "\n";
}

// ---------------------------------------------------------------- cover letters

export const TONES = {
  professional: "Professional: polished and direct, confident without hype.",
  warm: "Warm: personable and genuine, shows enthusiasm for the team and mission.",
  confident: "Confident: bold, results-first, leads with the strongest achievement.",
  concise: "Concise: tight sentences, no filler, gets to the point fast.",
};
export const LENGTHS = { short: [150, 220], standard: [250, 350], detailed: [350, 450] };

const COVER_RULES = `You are an expert cover letter writer. Write a cover letter for the candidate, for this specific job.

TRUTHFULNESS (non-negotiable):
- Use ONLY facts from the candidate's profile and tailored resume. Never invent employers, titles, skills, numbers, or achievements.
- Say nothing about the company beyond what the job posting or the candidate's note states. No made-up facts about its products, culture, news, or values.
- If something would clearly strengthen the letter but is missing (a metric, why this company), write around it and add a question to "questions".

STRUCTURE:
- greeting: "Dear <hiring manager name>," if given, otherwise "Dear Hiring Manager,".
- body paragraphs:
  1. Hook: name the exact role and company, and lead with the candidate's single most relevant strength or result. Never open with "I am writing to apply" or similar.
  2-3. Proof: map the candidate's strongest relevant achievements (with real numbers) to the job's top 2-3 requirements, using the posting's keywords naturally.
  Last: why this role/company (from the posting or the candidate's note only), then a confident, specific call to action.
- closing: e.g. "Sincerely," or "Best regards,". signature: the candidate's full name.
- subject: a short email subject line, e.g. "Application: <Role> - <Name>".

STYLE: first person, active voice, specific over generic. No cliches ("team player", "passionate", "results-driven", "think outside the box", "I believe I would be a great fit"). No bullet points, no placeholders like [Company]. Match the requested tone and word count (body only).`;

export const COVER_SCHEMA = obj({ subject: str, greeting: str, paragraphs: strs, closing: str, signature: str, questions: strs });

export function coverPrompt(db, item, opts = {}) {
  const [lo, hi] = LENGTHS[opts.length] || LENGTHS.standard;
  return `${profileBlock(db)}\n\n${writingNote(item.resume?.region)}

<tailored_resume>
${JSON.stringify(item.resume)}
</tailored_resume>

<job_description>
${trimJd(item.jd)}
</job_description>

Company: ${item.company || "(see job description)"}
Role: ${item.role || item.keywords?.job_title || "(see job description)"}
Hiring manager: ${opts.manager || "(unknown)"}
Tone: ${TONES[opts.tone] || TONES.professional}
Length: ${lo}-${hi} words in the body paragraphs.${opts.why ? `\nWhy the candidate wants this job (use this, don't embellish): ${opts.why}` : ""}${opts.extra ? `\nOther instructions: ${opts.extra}` : ""}

Write the cover letter.`;
}

export function copyPasteCover(user) {
  return `${COVER_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(COVER_SCHEMA))}`;
}

export function parseCover(text) {
  let t = String(text || "").trim();
  if (!t) throw new Error("Paste the chatbot's reply first.");
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)(```|$)/);
  if (fence) t = fence[1];
  const a = t.indexOf("{");
  if (a < 0) throw new Error("No JSON found. Copy the reply with the copy button on its code block.");
  t = t.slice(a, t.lastIndexOf("}") + 1 || undefined);
  let r;
  try { r = JSON.parse(t); }
  catch {
    try { r = JSON.parse(t.replace(/,\s*([}\]])/g, "$1")); }
    catch { throw new Error('The reply looks cut off or invalid. Ask the chatbot: "Please resend the complete JSON in one code block".'); }
  }
  if (!Array.isArray(r.paragraphs) || !r.paragraphs.length) throw new Error("This JSON doesn't contain a cover letter. Make sure you pasted the reply to the cover letter prompt.");
  return { subject: r.subject || "", greeting: r.greeting || "Dear Hiring Manager,", paragraphs: r.paragraphs.filter(Boolean),
           closing: r.closing || "Sincerely,", signature: r.signature || "", questions: r.questions || [] };
}

export function describeCover(c) {
  const words = c.paragraphs.join(" ").split(/\s+/).filter(Boolean).length;
  return `Cover letter: ${c.paragraphs.length} paragraphs, ${words} words${c.questions.length ? `, ${c.questions.length} question${c.questions.length === 1 ? "" : "s"} for you` : ""}.`;
}

/** Cover letter as editable plain text (body only: greeting, paragraphs, closing, signature). */
export const coverToText = c => [c.greeting, "", ...c.paragraphs.flatMap(p => [p, ""]), c.closing, c.signature].join("\n").trim();
export function textToCover(text, prev = {}) {
  const blocks = text.replace(/\r/g, "").split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
  if (!blocks.length) return { ...prev, paragraphs: [] };
  let greeting = prev.greeting || "Dear Hiring Manager,", closing = prev.closing || "Sincerely,", signature = prev.signature || "";
  if (/^(dear|hello|hi|to whom)\b/i.test(blocks[0])) greeting = blocks.shift();
  const last = blocks.at(-1) || "";
  const m = last.match(/^(sincerely|best regards|kind regards|regards|best|thank you|respectfully|warm regards)[^\n]*\n?([\s\S]*)$/i);
  if (m) { blocks.pop(); const lines = last.split("\n"); closing = lines[0].trim(); signature = lines.slice(1).join(" ").trim() || signature; }
  return { ...prev, greeting, paragraphs: blocks.map(b => b.replace(/\s*\n\s*/g, " ")), closing, signature };
}

/** Quick quality checks for a cover letter: [[ok, message], ...] */
export function coverChecks(c, item, opts = {}) {
  const body = c.paragraphs.join(" "), words = body.split(/\s+/).filter(Boolean).length;
  const [lo, hi] = LENGTHS[opts.length] || LENGTHS.standard;
  const company = (item.company || "").trim(), role = (item.role || item.keywords?.job_title || "").trim();
  const cliches = ["team player", "passionate", "results-driven", "think outside the box", "great fit", "perfect fit", "hard-working", "go-getter", "i am writing to apply", "to whom it may concern"]
    .filter(x => (c.greeting + " " + body).toLowerCase().includes(x));
  return [
    [words >= lo * .85 && words <= hi * 1.15, `${words} words (target ${lo}-${hi})`],
    [!company || body.toLowerCase().includes(company.toLowerCase()), company ? `Mentions ${company}` : "Company named"],
    [!role || body.toLowerCase().includes(role.toLowerCase().split(/\s+/).slice(-2).join(" ")), role ? `Mentions the ${role} role` : "Role named"],
    [(body.match(/\d[\d,.]*\s?(%|\+|x\b|[KkMm]\b)?|\$\s?\d/g) || []).length >= 2, "Includes concrete results (2+ numbers)"],
    [!cliches.length, cliches.length ? `Cliches: ${cliches.join(", ")}` : "No cliches"],
    [!/\[[^\]]+\]/.test(body), "No placeholders"],
  ];
}
/** Fetch a job posting URL server-side via Claude's web fetch tool (browsers can't fetch other sites directly). */
export async function apiFetchJd(settings, url, onProgress) {
  if ((settings.provider || "anthropic") !== "anthropic") throw new Error("Reading a job posting from a URL needs a Claude API key. Paste the job description text instead.");
  onProgress?.("Fetching the job posting…");
  const text = await call({
    apiKey: activeKey(settings), model: modelOf(settings),
    system: "You extract job descriptions from web pages.",
    user: `Fetch ${url} and return the complete job description text: title, company, location, responsibilities, qualifications, and anything else about the role. Return only that text, no commentary. If the page can't be fetched or has no job description, return exactly: FETCH_FAILED`,
    tools: [{ type: "web_fetch_20260209", name: "web_fetch", max_uses: 3 }], onProgress,
  });
  if (!text.trim() || text.includes("FETCH_FAILED")) throw new Error("Couldn't read that job posting URL. Paste the job description text instead.");
  return text.trim();
}

/**
 * Read a job posting through a free public "reader" (r.jina.ai), which fetches the page for us because browsers can't.
 * Works in every mode without a key. The link itself is sent to that service, so the app asks before the first use.
 */
export const READER_HOST = "r.jina.ai";
export function cleanReaderText(raw) {
  let t = String(raw || "").replace(/\r/g, "");
  const i = t.indexOf("Markdown Content:");
  if (i >= 0) t = t.slice(i + "Markdown Content:".length);
  else t = t.replace(/^(Title|URL Source|Published Time|Warning):.*$/gm, "");
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"); // drop images, keep link text
  return t.replace(/\n{3,}/g, "\n\n").trim().slice(0, 20000);
}
export async function fetchJdViaReader(url, signal) {
  if (!/^https?:\/\//i.test(url)) throw new Error("Enter a full link starting with https://");
  let res;
  try { res = await fetch(`https://${READER_HOST}/${url}`, { headers: { Accept: "text/plain" }, signal }); }
  catch { throw new Error("Couldn't reach the link reader. Check your connection, or paste the job description text instead."); }
  if (!res.ok) throw new Error(`The link reader couldn't open that page (error ${res.status}). Paste the job description text instead.`);
  const text = cleanReaderText(await res.text());
  if (text.length < 200) throw new Error("That page had hardly any readable text (many job sites need you to be signed in). Paste the job description text instead.");
  return text;
}

/** Cheap key check; returns the models available to the key. */
export async function apiTest(provider, key, model) {
  if (provider !== "anthropic") return listModels(provider, key);
  const c = await client(key);
  try { await c.models.retrieve(model || MODELS[0][0]); return listModels(provider, key); }
  catch (e) { throw explain(e); }
}

// ---------------------------------------------------------------- shared JSON reply reader (copy/paste + API)
function readJson(text, what) {
  let t = String(text || "").trim();
  if (!t) throw new Error("Paste the chatbot's reply first.");
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)(```|$)/);
  if (fence) t = fence[1];
  const a = t.indexOf("{");
  if (a < 0) throw new Error("No JSON found. Copy the reply with the copy button on its code block.");
  t = t.slice(a, t.lastIndexOf("}") + 1 || undefined);
  try { return JSON.parse(t); } catch { /* try a repair */ }
  try { return JSON.parse(t.replace(/,\s*([}\]])/g, "$1")); }
  catch { throw new Error(`The ${what} reply looks cut off or invalid. Ask the chatbot: "Please resend the complete JSON in one code block".`); }
}

// ---------------------------------------------------------------- outreach messages

export const OUTREACH_TYPES = {
  recruiter: { label: "Recruiter / hiring manager", icon: "briefcase", words: [90, 160], email: true,
    brief: "A short, direct message to a recruiter or hiring manager about this role (LinkedIn InMail or email)." },
  referral: { label: "Referral request", icon: "users", words: [80, 140], email: true,
    brief: "Ask someone who works at the company for a referral or a quick chat. Make it easy to say yes; never pushy." },
  connect: { label: "LinkedIn connection note", icon: "link", chars: 300, email: false,
    brief: "A LinkedIn connection request note. HARD LIMIT: 300 characters including spaces (aim for 200-280)." },
  followup: { label: "Follow-up after applying", icon: "clock", words: [70, 130], email: true,
    brief: "A polite follow-up about the application status, 1-2 weeks after applying. Restate fit in one line." },
  thankyou: { label: "Thank-you after interview", icon: "heart", words: [100, 180], email: true,
    brief: "A thank-you note within 24 hours of the interview. Reference something specific discussed, reinforce one strength." },
};

const OUTREACH_RULES = `You write job-search outreach messages that real people answer.
- Use ONLY facts from the candidate's profile and tailored resume, and only what the job posting or the candidate's notes say about the company or people. Never invent mutual connections, conversations, or achievements.
- Specific beats generic: name the role, one concrete relevant result (with a real number if available), and a clear, low-effort ask.
- Natural and human: no flattery, no cliches ("I hope this finds you well", "passionate", "rockstar"), no placeholders like [Name]. If the recipient's name is unknown, use a neutral greeting ("Hi there," / "Hello,").
- Respect the requested length strictly.
- subject: an email subject line (empty for LinkedIn connection notes). body: the full message, including greeting and sign-off with the candidate's first name. short_version: an alternative under 300 characters for LinkedIn or text.`;

export const OUTREACH_SCHEMA = obj({ subject: str, body: str, short_version: str });

export function outreachPrompt(db, item, opts = {}) {
  const T = OUTREACH_TYPES[opts.type] || OUTREACH_TYPES.recruiter;
  const len = T.chars ? `at most ${T.chars} characters` : `${T.words[0]}-${T.words[1]} words`;
  const a = item.app || {};
  return `${profileBlock(db)}

<tailored_resume>
${JSON.stringify(item.resume)}
</tailored_resume>

<job_description>
${trimJd(item.jd)}
</job_description>

Message type: ${T.label}. ${T.brief}
Length: ${len}.
Company: ${item.company || "(see job description)"} · Role: ${item.role || item.keywords?.job_title || "(see job description)"}
Recipient: ${opts.recipient || "(name unknown)"}${opts.relation ? ` · Relationship / context: ${opts.relation}` : ""}
${a.appliedAt ? `Applied on: ${a.appliedAt}\n` : ""}${a.interviewAt ? `Interview: ${a.interviewAt}\n` : ""}${opts.notes ? `Candidate's notes (use these, don't embellish): ${opts.notes}\n` : ""}
Write the message.`;
}

export function copyPasteOutreach(user) {
  return `${OUTREACH_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(OUTREACH_SCHEMA))}`;
}
export function parseOutreach(text) {
  const r = readJson(text, "message");
  if (!r.body || typeof r.body !== "string") throw new Error("This JSON doesn't contain a message. Make sure you pasted the reply to the outreach prompt.");
  return { subject: r.subject || "", body: r.body.trim(), short_version: (r.short_version || "").trim() };
}
export const describeOutreach = m => `Message: ${m.body.split(/\s+/).filter(Boolean).length} words, ${m.body.length} characters${m.subject ? `, subject "${m.subject}"` : ""}.`;

// ---------------------------------------------------------------- fit check

export const VERDICTS = ["Strong fit", "Good fit", "Stretch", "Long shot"];

const FIT_RULES = `You are a candid, experienced recruiter. Judge how well this candidate fits this job, before they apply.
- Be honest and calibrated. Don't inflate: a good friend tells you when a job is a long shot. Base everything on the profile's real evidence.
- score: 0-100 likelihood of passing a recruiter screen. verdict: exactly one of "Strong fit" (80+), "Good fit" (60-79), "Stretch" (40-59), "Long shot" (<40).
- summary: 2 sentences. strengths: 3-5 specific matches with evidence. gaps: each requirement the candidate is missing or weak on, with severity "must-have" or "nice-to-have" and a one-line honest way to close or address it.
- dealbreakers: hard requirements clearly not met (e.g. required license, clearance, years far below the minimum, required location or work authorization if stated). Empty if none.
- recommendation: one sentence (apply now / apply and address X / build Y first / skip).
- tailoring_tips: 2-4 concrete things to emphasize in the resume for this job.`;

export const FIT_SCHEMA = obj({
  score: { type: "integer" }, verdict: str, summary: str, strengths: strs,
  gaps: { type: "array", items: obj({ requirement: str, severity: str, how_to_address: str }) },
  dealbreakers: strs, recommendation: str, tailoring_tips: strs,
});

export function fitPrompt(db, job) {
  return `${profileBlock(db)}

<job_description>
${trimJd(job.jd)}
</job_description>
${job.role ? `\nRole: ${job.role}` : ""}${job.company ? `\nCompany: ${job.company}` : ""}

Assess the candidate's fit for this job.`;
}
export function copyPasteFit(user) {
  return `${FIT_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(FIT_SCHEMA))}`;
}
export function parseFit(text) {
  const r = readJson(text, "fit check");
  const score = Math.max(0, Math.min(100, Math.round(+r.score)));
  if (!Number.isFinite(score) || !r.summary) throw new Error("This JSON doesn't contain a fit check. Make sure you pasted the reply to the fit check prompt.");
  const verdict = VERDICTS.find(v => v.toLowerCase() === String(r.verdict || "").toLowerCase()) || (score >= 80 ? VERDICTS[0] : score >= 60 ? VERDICTS[1] : score >= 40 ? VERDICTS[2] : VERDICTS[3]);
  return { score, verdict, summary: r.summary, strengths: r.strengths || [], dealbreakers: r.dealbreakers || [], recommendation: r.recommendation || "", tailoring_tips: r.tailoring_tips || [],
    gaps: (r.gaps || []).map(g => typeof g === "string" ? { requirement: g, severity: "nice-to-have", how_to_address: "" }
      : { requirement: g.requirement || "", severity: /must/i.test(g.severity) ? "must-have" : "nice-to-have", how_to_address: g.how_to_address || "" }).filter(g => g.requirement) };
}
export const describeFit = f => `Fit check: ${f.score}/100 (${f.verdict}), ${f.strengths.length} strengths, ${f.gaps.length} gaps${f.dealbreakers.length ? `, ${f.dealbreakers.length} possible deal-breaker${f.dealbreakers.length > 1 ? "s" : ""}` : ""}.`;

// ---------------------------------------------------------------- achievement log: polish a win into a bullet

const WIN_RULES = `Rewrite the candidate's rough note about an accomplishment as ONE strong resume bullet:
strong past-tense verb + what they did + scope/tools + measurable result, under 230 characters.
TRUTHFULNESS: keep every fact; never add numbers, tools, or outcomes that aren't in the note.
If a number would make it much stronger but isn't given, put ONE short question in "question" (e.g. "Roughly how many analysts use the reports?"); otherwise "".`;
export const WIN_SCHEMA = obj({ bullet: str, question: str });
export const winPrompt = (text, role) => `Role: ${role || "(not specified)"}\nRough note: ${text}\n\nWrite the bullet.`;
export function copyPasteWin(user) {
  return `${WIN_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(WIN_SCHEMA))}`;
}
export function parseWin(text) {
  const r = readJson(text, "bullet");
  if (!r.bullet) throw new Error("This JSON doesn't contain a bullet. Make sure you pasted the reply to the achievement prompt.");
  return { bullet: String(r.bullet).replace(/^[-•*]\s*/, "").trim(), question: r.question || "" };
}
export const describeWin = w => `Bullet: "${w.bullet.slice(0, 80)}${w.bullet.length > 80 ? "…" : ""}"`;
export const apiWin = (s, text, role, p) => run(s, WIN_RULES, winPrompt(text, role), WIN_SCHEMA, parseWin, p);

// ---------------------------------------------------------------- improve one bullet

export const BULLET_MODES = {
  shorter: ["Shorter", "Make it shorter and punchier, keeping the key result."],
  stronger: ["Stronger", "Replace weak verbs and filler with a specific, strong action verb and tighten the impact."],
  metric: ["Add a number", "Add a measurable result, but ONLY one supported by the profile or by the candidate's own figure. If there is none, keep the bullet as is and ask ONE short question."],
  match: ["Match the job", "Work in the target job's keywords that are TRUE for this bullet, using the job description. Do not stuff keywords."],
};
const BULLET_RULES = `You improve ONE resume bullet.
TRUTHFULNESS: keep every fact. Never add numbers, tools, employers, scope, or outcomes that are not in the bullet, the profile, or the candidate's own figure.
Write one bullet: strong verb first, under 230 characters, no first-person pronouns, no trailing period needed.
If a number would help but nothing supports one, put ONE short question for the candidate in "question"; otherwise "".`;
export const BULLET_SCHEMA = obj({ bullet: str, question: str });
const BLANK = `

`; // a blank line between prompt sections
export function bulletPrompt(db, { bullet, mode, role, jd, figure }) {
  const parts = [];
  if (mode === "metric" || mode === "match") parts.push(profileBlock(db));
  if (mode === "match" && jd) parts.push(`<job_description>
${trimJd(jd)}
</job_description>`);
  parts.push(`Role: ${role || "(not specified)"}
Bullet: ${bullet}${figure ? `
Candidate's own figure: ${figure}` : ""}`);
  parts.push(`Task: ${BULLET_MODES[mode][1]}`);
  return parts.join(BLANK);
}
export function copyPasteBullet(user) {
  return `${BULLET_RULES}

${user}

OUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:
${JSON.stringify(skeleton(BULLET_SCHEMA))}`;
}
export function parseBullet(text) {
  const r = readJson(text, "bullet");
  if (!r.bullet) throw new Error("This JSON doesn't contain a bullet. Make sure you pasted the reply to the bullet prompt.");
  return { bullet: String(r.bullet).replace(/^[-•*]\s*/, "").trim(), question: r.question || "" };
}
export const describeBullet = b => `Bullet: "${b.bullet.slice(0, 80)}${b.bullet.length > 80 ? "…" : ""}"`;
export const apiBullet = (s, db, params, p) => run(s, BULLET_RULES, bulletPrompt(db, params), BULLET_SCHEMA, parseBullet, p);

// ---------------------------------------------------------------- offer & negotiation

export const PRIORITIES = ["Base salary", "Bonus", "Equity", "Sign-on", "Remote work", "Start date", "Title / level", "Time off"];

const OFFER_RULES = `You are an experienced, candid salary-negotiation coach. Write a negotiation kit for the candidate's job offer.
TRUTHFULNESS: use ONLY the numbers and facts provided. Never invent competing offers, market data, or achievements. Mention other offers only if they are listed. Keep a warm, appreciative, collaborative tone: enthusiastic about the role, firm on the ask.
- counter_email: subject + body. Thank them, restate excitement, make ONE clear, specific ask (anchored at or slightly above the target, justified with the provided reasons and the candidate's strongest relevant results), invite a conversation. 150-220 words.
- call_script: 5-8 short talking points for a phone negotiation, including how to respond to "this is our best offer" and to silence.
- acceptance_email and decline_email: subject + body, gracious and brief (decline keeps the door open).
- tips: 3-5 specific tips for THIS offer (e.g. which component is most negotiable, what to ask for if base is capped).`;

const EMAIL = obj({ subject: str, body: str });
export const OFFER_SCHEMA = obj({ counter_email: EMAIL, call_script: strs, acceptance_email: EMAIL, decline_email: EMAIL, tips: strs });

const money = (v, cur) => v ? `${cur || ""} ${v}`.trim() : "(not given)";
export function offerPrompt(db, item, offer, opts = {}, others = []) {
  const o = offer || {}, c = o.currency || "";
  return `${profileBlock(db)}

<tailored_resume>
${JSON.stringify(item.resume)}
</tailored_resume>

Role: ${item.role || item.keywords?.job_title || item.title} at ${item.company || "(company)"}
Offer: base ${money(o.base, c)}; bonus ${o.bonus || "(not given)"}; equity per year ${money(o.equity, c)}; sign-on ${money(o.signon, c)}; time off ${o.pto || "(not given)"}; work setup ${o.remote || "(not given)"}; start ${o.start || "(not given)"}; decide by ${o.deadline || "(not given)"}${o.notes ? `; other: ${o.notes}` : ""}
Candidate's target: ${opts.target || "(not given; suggest a reasonable ask)"}
Priorities, most important first: ${(opts.priorities || []).join(", ") || "(not given)"}
Reasons / market data the candidate can back up: ${opts.market || "(none given; don't invent any)"}
${others.length ? `Other offers the candidate is willing to mention: ${others.map(x => `${x.company}: base ${money(x.base, x.currency)}${x.total ? `, first-year total about ${x.total}` : ""}`).join("; ")}` : "Other offers: do not mention any."}

Write the negotiation kit.`;
}
export function copyPasteOffer(user) {
  return `${OFFER_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(OFFER_SCHEMA))}`;
}
export function parseOffer(text) {
  const r = readJson(text, "negotiation kit");
  if (!r.counter_email?.body) throw new Error("This JSON doesn't contain a negotiation kit. Make sure you pasted the reply to the negotiation prompt.");
  const em = e => ({ subject: e?.subject || "", body: e?.body || "" });
  return { counter_email: em(r.counter_email), call_script: r.call_script || [], acceptance_email: em(r.acceptance_email), decline_email: em(r.decline_email), tips: r.tips || [] };
}
export const describeOffer = k => `Negotiation kit: counter-offer email, ${k.call_script.length} call talking points, acceptance and decline emails.`;
export const apiOffer = (s, db, item, offer, opts, others, p) => run(s, OFFER_RULES, offerPrompt(db, item, offer, opts, others), OFFER_SCHEMA, parseOffer, p);

/** Parse "150,000", "150k", "$150K" -> 150000; bonus "15%" is a share of base. */
export function num(v) {
  const m = String(v || "").replace(/[, ]/g, "").match(/(-?\d+(?:\.\d+)?)(k|m)?/i);
  if (!m) return 0;
  return +m[1] * ({ k: 1e3, m: 1e6 }[(m[2] || "").toLowerCase()] || 1);
}
export function firstYearTotal(o = {}) {
  const base = num(o.base), bonus = /%/.test(o.bonus || "") ? base * num(o.bonus) / 100 : num(o.bonus);
  return Math.round(base + bonus + num(o.equity) + num(o.signon));
}

// ---------------------------------------------------------------- learning plan (insights)

const PLAN_RULES = `You are a practical career coach. The candidate keeps seeing these skills in job postings but their profile doesn't show them.
For each gap skill, give an honest, efficient plan to close it:
- why: one sentence on why employers in these roles ask for it.
- adjacent: which of the candidate's existing skills (from the profile) give them a head start, or "" if none.
- steps: 2-4 concrete learning steps (official docs, free courses, certifications only if widely recognized), most efficient first.
- project: one small portfolio project that proves the skill and can go on a resume truthfully once done.
- time: a realistic estimate for a working professional (e.g. "2-3 weeks, ~5 h/week").
summary: 2 sentences on which gaps to tackle first and why. Never claim the candidate already has these skills.`;

export const PLAN_SCHEMA = obj({ summary: str, plan: { type: "array", items: obj({ skill: str, why: str, adjacent: str, steps: strs, project: str, time: str }) } });

export function planPrompt(db, gaps, roles) {
  return `${profileBlock(db)}

Target roles: ${roles || "(see the profile)"}
Gap skills, most requested first (with how many saved jobs ask for each):
${gaps.map(g => `- ${g.term} (${g.jobs} job${g.jobs > 1 ? "s" : ""}${g.must ? `, must-have in ${g.must}` : ""})`).join("\n")}

Make the learning plan.`;
}
export function copyPastePlan(user) {
  return `${PLAN_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(PLAN_SCHEMA))}`;
}
export function parsePlan(text) {
  const r = readJson(text, "learning plan");
  if (!Array.isArray(r.plan) || !r.plan.length) throw new Error("This JSON doesn't contain a learning plan. Make sure you pasted the reply to the learning plan prompt.");
  return { summary: r.summary || "", plan: r.plan.filter(p => p?.skill).map(p => ({ skill: p.skill, why: p.why || "", adjacent: p.adjacent || "", steps: p.steps || [], project: p.project || "", time: p.time || "" })) };
}
export const describePlan = p => `Learning plan for ${p.plan.length} skill${p.plan.length === 1 ? "" : "s"}.`;
export const apiPlan = (s, db, gaps, roles, p) => run(s, PLAN_RULES, planPrompt(db, gaps, roles), PLAN_SCHEMA, parsePlan, p);

// ---------------------------------------------------------------- LinkedIn optimizer

export const LI_LIMITS = { headline: 220, about: 2600, experience: 2000 };
export const LI_TONES = {
  professional: "Professional: polished, credible, third-person-free first person.",
  approachable: "Approachable: warm and human, a little personality, still concise.",
  bold: "Bold: confident, results-first, strong verbs.",
};

const LI_RULES = `You are a LinkedIn profile strategist who knows how recruiters search LinkedIn (keyword matching on headline, About, experience, and skills).
TRUTHFULNESS: use ONLY facts from the candidate's profile. Never invent titles, employers, metrics, skills, or certifications.
- headlines: 3 options, each at most 220 characters. Lead with the target title, then 2-4 top skills or domains, then a proof point or value statement. Use separators like " | ". No emojis, no "Seeking opportunities".
- about: at most 2,600 characters, first person, short paragraphs. Hook in the first 2 lines (they show before "see more"), then what they do and for whom, 2-3 quantified wins, core skills woven in naturally, and a closing line on what they're looking for or how to reach them. Include the recruiter keywords provided where the profile supports them.
- experiences: for the 2-4 most relevant roles, a LinkedIn description (at most 2,000 characters): one line of scope, then 3-5 achievement bullets starting with "- " using real numbers.
- skills: the 15 best skills for the target roles, most important first, using standard LinkedIn skill names.
- open_to_work: 3-5 job titles to add to "Open to work".
- featured_ideas: 2-3 ideas for the Featured section, based on real work in the profile.
- tips: 3-5 specific, actionable improvements for this profile (missing info, photo/banner ideas, etc.).`;

export const LI_SCHEMA = obj({
  headlines: strs, about: str,
  experiences: { type: "array", items: obj({ title: str, company: str, description: str }) },
  skills: strs, open_to_work: strs, featured_ideas: strs, tips: strs,
});

export function linkedinPrompt(db, opts = {}) {
  return `${profileBlock(db)}

Target roles: ${opts.roles || "(infer from the profile)"}
Tone: ${LI_TONES[opts.tone] || LI_TONES.professional}
Recruiter keywords to include where the profile truthfully supports them: ${(opts.keywords || []).join(", ") || "(none collected yet; infer from the target roles)"}
${opts.headline ? `\nCurrent LinkedIn headline (keep their voice where good): ${opts.headline}` : ""}${opts.about ? `\nCurrent About section:\n${opts.about}` : ""}

Optimize the candidate's LinkedIn profile.`;
}
export function copyPasteLinkedin(user) {
  return `${LI_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(LI_SCHEMA))}`;
}
export function parseLinkedin(text) {
  const r = readJson(text, "LinkedIn");
  if (!Array.isArray(r.headlines) || !r.headlines.length || !r.about) throw new Error("This JSON doesn't contain LinkedIn sections. Make sure you pasted the reply to the LinkedIn prompt.");
  return { headlines: r.headlines.filter(Boolean), about: r.about, experiences: (r.experiences || []).filter(e => e?.description),
    skills: r.skills || [], open_to_work: r.open_to_work || [], featured_ideas: r.featured_ideas || [], tips: r.tips || [] };
}
export const describeLinkedin = l => `LinkedIn: ${l.headlines.length} headlines, About (${l.about.length} characters), ${l.experiences.length} experience entries, ${l.skills.length} skills.`;
export const apiLinkedin = (s, db, opts, p) => run(s, LI_RULES, linkedinPrompt(db, opts), LI_SCHEMA, parseLinkedin, p);

// ---------------------------------------------------------------- interview practice: feedback on the candidate's own answer

const PRACTICE_RULES = `You are a candid, encouraging interview coach. The candidate answered one interview question out loud or in writing. Give honest feedback.
TRUTHFULNESS (non-negotiable): judge the answer against the candidate's profile. Never add numbers, employers, projects or outcomes that are not in the candidate's answer or profile. If the answer claims something the profile doesn't support, say so in "gaps" and do not repeat that claim in the rewrite.
Judge: does it answer the question directly, is it specific (situation, task, action, result), is it relevant to this job, is it concise (about 60-120 seconds spoken).
Give a score from 1 to 10 (10 = a strong, specific, relevant answer), short strengths, the most important improvements, a rewrite of the answer in the first person that keeps the same facts and stays under 120 words, and one follow-up question the interviewer is likely to ask next.
Be concise and specific. No filler.`;
const PRACTICE_SCHEMA = obj({ score: str, verdict: str, strengths: strs, improvements: strs, rewrite: str, follow_up: str });

export function practicePrompt(db, item, question, answer) {
  return `${profileBlock(db)}

<job_description>
${trimJd(item.jd)}
</job_description>

<question>
${question.question}
</question>
${question.why ? `\nWhat the interviewer is assessing: ${question.why}` : ""}

<candidate_answer>
${answer}
</candidate_answer>

Give feedback on the candidate's answer.`;
}
export function copyPastePractice(user) {
  return `${PRACTICE_RULES}\n\n${user}\n\nOUTPUT FORMAT: ${CHAT_REPLY} Use a json code block containing one compact JSON object with exactly this shape:\n${JSON.stringify(skeleton(PRACTICE_SCHEMA))}`;
}
export function parsePractice(text) {
  const r = readJson(text, "feedback");
  const score = Math.max(1, Math.min(10, Math.round(Number(r.score))));
  if (!Number.isFinite(score) || !r.rewrite) throw new Error("This JSON doesn't contain feedback on an answer. Make sure you pasted the reply to the practice prompt.");
  return { score, verdict: String(r.verdict || ""), strengths: r.strengths || [], improvements: r.improvements || [], rewrite: String(r.rewrite), follow_up: String(r.follow_up || "") };
}
export const describePractice = f => `Answer feedback: ${f.score}/10. ${f.improvements.length} improvement${f.improvements.length === 1 ? "" : "s"} suggested.`;
export const apiPractice = (s, db, item, question, answer, p) => run(s, PRACTICE_RULES, practicePrompt(db, item, question, answer), PRACTICE_SCHEMA, parsePractice, p);
