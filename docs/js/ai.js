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

async function http(provider, url, opts = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 240000);
  let r;
  try { r = await fetch(url, { ...opts, signal: ctl.signal }); }
  catch (e) {
    throw new Error(e.name === "AbortError" ? `${PROVIDERS[provider].label} took too long to answer. Try again or pick a smaller model.`
      : `Couldn't reach ${PROVIDERS[provider].label}. Your network may block it (common on work networks); try another provider or copy/paste.`);
  } finally { clearTimeout(timer); }
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch { /* non-JSON error page */ }
  if (!r.ok) {
    const msg = body?.error?.message || body?.message || text.slice(0, 160);
    if (r.status === 401 || (r.status === 400 && /api.?key/i.test(msg))) throw new Error(`Invalid ${PROVIDERS[provider].label} API key. Check it in settings.`);
    if (r.status === 403) throw new Error(`${PROVIDERS[provider].label} refused the request (403): ${msg}`);
    if (r.status === 429) throw new Error(`${PROVIDERS[provider].label}'s free limit was reached. Wait a bit (limits reset daily), or switch provider in settings.`);
    if (r.status >= 500) throw new Error(`${PROVIDERS[provider].label} is having trouble right now (${r.status}). Retry shortly.`);
    throw new Error(`${PROVIDERS[provider].label} error ${r.status}: ${msg}`);
  }
  return body;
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
      });
      if (b.promptFeedback?.blockReason) throw new Error(`Gemini blocked the request (${b.promptFeedback.blockReason}).`);
      const c = b.candidates?.[0];
      if (c?.finishReason === "MAX_TOKENS") throw new Error("Gemini's reply was cut off (too long). Try a different Gemini model.");
      if (c?.finishReason && !["STOP", "MAX_TOKENS"].includes(c.finishReason)) throw new Error(`Gemini stopped early (${c.finishReason}).`);
      return (c?.content?.parts || []).map(p => p.text || "").join("");
    }
    const url = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
    const headers = { "content-type": "application/json", authorization: `Bearer ${key}`,
      ...(provider === "openrouter" ? { "HTTP-Referer": location.origin, "X-Title": "ResumeWrite" } : {}) };
    const b = await http(provider, url, { method: "POST", headers, body: JSON.stringify({
      model, temperature: 0.4, max_tokens: 8192,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(json && provider === "groq" ? { response_format: { type: "json_object" } } : {}),
    }) });
    const c = b.choices?.[0];
    if (!c) throw new Error(`${PROVIDERS[provider].label} returned no answer${b.error?.message ? `: ${b.error.message}` : "."}`);
    if (c.finish_reason === "length") throw new Error(`The reply was cut off (too long for this model). Try a model with a bigger context in settings.`);
    return c.message?.content || "";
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
  if (!model) throw new Error(`Pick a ${PROVIDERS[p].label} model in settings first.`);
  return chat(p, key, model, system, schema ? user + SHAPE_NOTE(schema) : user, !!schema, onProgress);
}

export async function apiTailor(settings, db, job, onProgress) {
  return parseResult(await generate(settings, RULES, tailorPrompt(db, job), RESULT_SCHEMA, onProgress));
}
export async function apiRevise(settings, db, item, feedback, onProgress) {
  return parseResult(await generate(settings, RULES, revisePrompt(db, item, feedback), RESULT_SCHEMA, onProgress));
}
export async function apiRefine(settings, db, item, report, onProgress) {
  return parseResult(await generate(settings, RULES, refinePrompt(db, item, report), RESULT_SCHEMA, onProgress));
}
export async function apiProfile(settings, db, pasted, onProgress) {
  return parseProfile(await generate(settings, PROFILE_RULES, profilePrompt(db, pasted), null, onProgress));
}
export async function apiCover(settings, db, item, opts, onProgress) {
  return parseCover(await generate(settings, COVER_RULES, coverPrompt(db, item, opts), COVER_SCHEMA, onProgress));
}
export async function apiInterview(settings, db, item, opts, onProgress) {
  return parseInterview(await generate(settings, PREP_RULES, interviewPrompt(db, item, opts), PREP_SCHEMA, onProgress));
}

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
  return `${profileBlock(db)}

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

/** Cheap key check; returns the models available to the key. */
export async function apiTest(provider, key, model) {
  if (provider !== "anthropic") return listModels(provider, key);
  const c = await client(key);
  try { await c.models.retrieve(model || MODELS[0][0]); return listModels(provider, key); }
  catch (e) { throw explain(e); }
}
