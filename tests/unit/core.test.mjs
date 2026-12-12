// Unit tests for the pure logic (no browser needed): node --test tests/unit
import { test } from "node:test";
import assert from "node:assert/strict";

// small browser shims some modules touch at call time
globalThis.localStorage ??= (() => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })();

const { scoreResume, matchTerms } = await import("../../docs/js/ats.js");
const { toText, theme, TEMPLATES } = await import("../../docs/js/render.js");
const ai = await import("../../docs/js/ai.js");
const { createMask } = await import("../../docs/js/privacy.js");
const store = await import("../../docs/js/store.js");
const { SAMPLE } = await import("../../docs/js/sample.js");

// ------------------------------------------------------------ ATS scoring
test("the sample resume scores 100 against its own job", () => {
  const s = scoreResume(SAMPLE.jd, SAMPLE.resume, SAMPLE.keywords);
  assert.equal(s.score, 100);
  assert.equal(s.mustPct, 100);
  assert.deepEqual(s.terms.must_have.missing, []);
});

test("a weak resume scores low and the report names the problems", () => {
  const weak = "Pat\npat@mail.com\nSUMMARY\nI am a results-driven team player.\nWORK HISTORY\n- Responsible for reports";
  const s = scoreResume(SAMPLE.jd, weak, SAMPLE.keywords);
  assert.ok(s.score < 30, `score ${s.score}`);
  assert.match(s.report, /No first-person pronouns/);
  assert.match(s.report, /results-driven/);
});

test("keyword matching handles stems, aliases and synonyms", () => {
  const kw = { must_have: ["mentoring", { term: "CI/CD", aliases: ["continuous integration"] }, "Kubernetes"] };
  const s = scoreResume("x", "Mentored 4 engineers. Set up continuous integration. Ran k8s clusters.", kw);
  assert.deepEqual(s.terms.must_have.missing, []);
});

test("quick fit estimate finds present and missing posting terms", () => {
  const m = matchTerms(SAMPLE.jd, "Python SQL Spark Kafka Snowflake engineer");
  assert.ok(m.found.length > 0 && m.missing.length > 0);
  assert.ok(m.pct > 0 && m.pct < 100);
});

// ------------------------------------------------------------ rendering
test("plain-text resume keeps standard headings in order", () => {
  const t = toText(SAMPLE.resume);
  const order = ["PROFESSIONAL SUMMARY", "SKILLS", "PROFESSIONAL EXPERIENCE", "EDUCATION", "CERTIFICATIONS"].map(h => t.indexOf(h));
  assert.ok(order.every(i => i > 0), "all headings present");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "headings in order");
});

test("templates resolve fonts and accents, falling back to Classic", () => {
  assert.equal(theme({}).key, "classic");
  assert.equal(theme({ template: "executive" }).font.pdf, "times");
  assert.equal(theme({ template: "modern", accent: "teal" }).color, "0F6466");
  assert.equal(theme({ template: "nope" }).key, "classic");
  assert.deepEqual(Object.keys(TEMPLATES), ["classic", "modern", "compact", "executive"]);
});

// ------------------------------------------------------------ AI reply parsing
const reply = JSON.stringify({ keywords: SAMPLE.keywords, resume: SAMPLE.resume, notes: { tailoring_choices: [], gaps: [], questions: [] }, profile_additions: "" });

test("parseResult accepts fenced JSON with prose and trailing commas", () => {
  assert.equal(ai.parseResult("Here you go:\n```json\n" + reply + "\n```\nThanks!").resume.name, "Jordan Example");
  assert.equal(ai.parseResult(reply.replace(/}$/, ",}")).resume.name, "Jordan Example");
});

test("parseResult explains cut-off and wrong replies", () => {
  assert.throws(() => ai.parseResult("```json\n" + reply.slice(0, 500)), /cut off/);
  assert.throws(() => ai.parseResult('{"hello":1}'), /doesn't contain a resume/);
  assert.throws(() => ai.parseResult("no json here"), /No JSON found/);
});

test("interview categories are normalized and fit scores clamped", () => {
  const p = ai.parseInterview(JSON.stringify({ questions: [{ category: "role specific", question: "Q?", answer: {} }, { category: "weakness", question: "Q2?", answer: {} }] }));
  assert.deepEqual(p.questions.map(q => q.category), ["Role-specific", "Gap"]);
  const f = ai.parseFit(JSON.stringify({ score: 140, verdict: "nonsense", summary: "s" }));
  assert.equal(f.score, 100); assert.equal(f.verdict, "Strong fit");
});

// ------------------------------------------------------------ provider error recognition
test("provider errors are classified from real-world messages", () => {
  const cases = [
    [400, "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.", "credits"],
    [402, "Insufficient credits. Add more using https://openrouter.ai/credits", "credits"],
    [429, "Resource has been exhausted (e.g. check quota). RESOURCE_EXHAUSTED", "quota"],
    [429, "Rate limit reached for model on tokens per day (TPD): Limit 200000", "quota"],
    [429, "Rate limit reached on requests per minute (RPM): Limit 30", "rate"],
    [413, "Request too large for model on tokens per minute (TPM)", "too_long"],
    [529, "Overloaded", "overloaded"],
    [400, "API key not valid. Please pass a valid API key.", "auth"],
    [404, "No endpoints found for meta-llama/x:free.", "model"],
    [403, "Your API key does not have permission to use the specified resource.", "permission"],
  ];
  for (const [status, msg, kind] of cases) assert.equal(ai.classify(status, msg), kind, msg);
  const e = new ai.AIError("credits", "openrouter", "x", 402);
  assert.match(e.billingUrl, /openrouter\.ai/);
  assert.equal(e.retryable, false);
});

// ------------------------------------------------------------ privacy
test("personal details never reach the prompt and come back in the reply", () => {
  const db = { profile: "## Contact\n- Name: Jordan Example\n- Phone: (555) 123-4567\n- Email: jordan.example@email.com\n- LinkedIn: linkedin.com/in/jordanexample\n## Experience\n- Cut costs 35% in 2021", resumes: [] };
  const m = createMask(db);
  const masked = m.mask(db.profile + "\nJORDAN EXAMPLE, Minneapolis, MN");
  for (const leak of ["Jordan", "JORDAN", "Example", "555", "jordan.example@", "linkedin.com/in/jordan"]) assert.ok(!masked.includes(leak), `leaked ${leak}`);
  for (const kept of ["Minneapolis, MN", "35%", "2021"]) assert.ok(masked.includes(kept), `lost ${kept}`);
  const back = m.unmask({ name: "[[CANDIDATE_NAME]]", email: "[EMAIL_1]", sign: "Best,\n[[FIRST_NAME]]", note: "Call PHONE_1 now" });
  assert.deepEqual(back, { name: "Jordan Example", email: "jordan.example@email.com", sign: "Best,\nJordan", note: "Call (555) 123-4567 now" });
});

// ------------------------------------------------------------ storage
test("old single-key settings migrate, and backups never include API keys", () => {
  localStorage.setItem("resumewrite.v1", JSON.stringify({ profile: "p", uploads: [], resumes: [], settings: { apiKey: "sk-ant-old", model: "claude-sonnet-5-5" } }));
  const db = store.load();
  assert.equal(db.settings.provider, "anthropic");
  assert.deepEqual(db.settings.keys, { anthropic: "sk-ant-old" });
  assert.equal(db.settings.models.anthropic, "claude-sonnet-5-5");
  assert.ok(!("apiKey" in db.settings));
  const backup = store.exportJson(db);
  assert.ok(!backup.includes("sk-ant-old"));
  const back = store.importJson(backup, { ...db, settings: { ...db.settings, keys: { groq: "gsk-mine" } } });
  assert.deepEqual(back.settings.keys, { groq: "gsk-mine" }, "import keeps this browser's keys");
});

// ------------------------------------------------------------ insights
const { analyze, addSkillToProfile } = await import("../../docs/js/insights.js");

test("insights rank skills by demand and mark what the profile covers", () => {
  const job = (id, must, nice = []) => ({ id, title: `Job ${id}`, keywords: { must_have: must, nice_to_have: nice } });
  const res = analyze([job("a", ["Python", "SQL", "Kubernetes"]), job("b", ["Python", { term: "CI/CD", aliases: [] }], ["SQL"]), job("c", ["Python"], ["Kubernetes"])],
    "Python developer. Wrote SQL daily. Set up continuous integration.");
  assert.equal(res.jobCount, 3);
  assert.equal(res.rows[0].term, "Python"); assert.equal(res.rows[0].must, 3); assert.equal(res.rows[0].have, true);
  const sql = res.rows.find(r => r.term === "SQL"); assert.equal(sql.jobs, 2); assert.equal(sql.must, 1);
  assert.deepEqual(res.gaps.map(r => r.term), ["Kubernetes"]);
  assert.equal(res.rows.find(r => r.term === "CI/CD").have, true, "synonym continuous integration counts");
  assert.equal(res.coverage, Math.round(100 * 5 / 6)); // must-have demand: Python 3, SQL 1, CI/CD 1 covered; Kubernetes 1 missing
});

test("adding a skill to the profile keeps one tidy line", () => {
  let p = "# P\n## Skills\n- Technical / tools: Python";
  p = addSkillToProfile(p, "Kubernetes"); p = addSkillToProfile(p, "Terraform");
  assert.match(p, /^- Additional skills: Kubernetes, Terraform$/m);
  assert.equal((p.match(/Additional skills/g) || []).length, 1);
  assert.match(addSkillToProfile("# P", "Go"), /## Skills\n- Additional skills: Go/);
});

// ------------------------------------------------------------ offers
test("offer amounts parse and first-year total adds up", () => {
  assert.equal(ai.num("$150,000"), 150000); assert.equal(ai.num("150k"), 150000); assert.equal(ai.num("1.2M"), 1200000); assert.equal(ai.num(""), 0);
  assert.equal(ai.firstYearTotal({ base: "150000", bonus: "15%", equity: "25k", signon: "10,000" }), 150000 + 22500 + 25000 + 10000);
  assert.equal(ai.firstYearTotal({ base: "100000", bonus: "8000" }), 108000);
  const k = ai.parseOffer(JSON.stringify({ counter_email: { subject: "S", body: "B" }, call_script: ["a"], acceptance_email: {}, decline_email: {}, tips: [] }));
  assert.equal(k.counter_email.body, "B"); assert.equal(k.decline_email.subject, "");
  assert.throws(() => ai.parseOffer('{"x":1}'), /negotiation kit/);
});

// ------------------------------------------------------------ installable app
test("the offline list covers every script, stylesheet and library, and the cache tracks the version", async () => {
  const fs = await import("node:fs"), path = await import("node:path");
  const docs = path.resolve(import.meta.dirname, "../../docs");
  const sw = fs.readFileSync(path.join(docs, "sw.js"), "utf8");
  const shell = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  const needed = [...fs.readdirSync(path.join(docs, "js")).filter(f => f.endsWith(".js")).map(f => `js/${f}`),
    ...fs.readdirSync(docs).filter(f => f.endsWith(".css")), ...fs.readdirSync(path.join(docs, "vendor")).map(f => `vendor/${f}`)];
  assert.deepEqual(needed.filter(f => !shell.includes(f)), [], "files missing from the offline list in sw.js");
  const { VERSION } = await import("../../docs/js/version.js");
  assert.match(sw, new RegExp(`const CACHE = "resumewrite-${VERSION.replace(/\./g, "\\.")}"`), "sw.js cache name matches version.js");
  const manifest = JSON.parse(fs.readFileSync(path.join(docs, "manifest.webmanifest"), "utf8"));
  for (const i of manifest.icons) assert.ok(fs.existsSync(path.join(docs, i.src)), `missing icon ${i.src}`);
});

// ------------------------------------------------------------ achievement log
const wins = await import("../../docs/js/wins.js");

test("wins sync into one managed profile section, newest first", () => {
  const base = "# P\n## Experience\n### Senior Data Engineer | Acme | 2021 – Present\n- Did things\n### <Job Title> | <Company>\n## Skills\n- Python";
  assert.deepEqual(wins.rolesFromProfile(base), ["Senior Data Engineer | Acme"]);
  let p = wins.syncWins(base, [{ date: "2026-11-01", role: "Senior Data Engineer | Acme", text: "Cut costs 35%" }]);
  p = wins.syncWins(p, [{ date: "2026-11-01", role: "", text: "Cut costs 35%" }, { date: "2026-12-01", role: "", text: "Shipped\nv2" }]);
  assert.equal((p.match(/## Achievement log/g) || []).length, 1);
  assert.ok(p.indexOf("Shipped v2") < p.indexOf("Cut costs"), "newest first, one line each");
  assert.match(p, /## Skills\n- Python/, "other sections untouched");
  assert.ok(!wins.syncWins(p, []).includes("Achievement log"), "removed when empty");
  assert.equal(wins.hasMetric("Rebuilt the ETL"), false);
  assert.equal(wins.hasMetric("Cut time by half"), true);
});

// ------------------------------------------------------------ honesty check
const HPROFILE = `## Experience
### Senior Data Engineer | Acme Health Analytics | Mar 2021 – Present
- Built Kafka and Spark pipelines processing 2B events per month; cut costs 35% on AWS
## Education
- B.S. Computer Science, University of Minnesota, 2018
## Skills
- Python, SQL, Spark, Kafka, Snowflake, dbt, Airflow, AWS (S3, Lambda)
- Certifications: SnowPro Core`;

test("honesty check: a resume that sticks to the profile has nothing to flag", async () => {
  const { check } = await import("../../docs/js/honesty.js");
  const r = check(HPROFILE, {
    summary: "Data engineer who cut pipeline costs 35% on AWS.",
    experience: [{ title: "Senior Data Engineer", company: "Acme Health Analytics", start: "Mar 2021", end: "Present",
      bullets: ["Built Kafka and Spark pipelines processing 2B+ events per month."] }],
    education: [{ school: "University of Minnesota", end: "2018" }],
    certifications: [{ name: "SnowPro Core" }],
    skills: [{ category: "Core", items: ["Python", "AWS (S3, Lambda)", "Apache Spark"] }],
  });
  assert.deepEqual(r.items, []);
  assert.ok(r.checked >= 10);
});

test("honesty check: invented numbers, employers, dates, certifications and skills are flagged", async () => {
  const { check } = await import("../../docs/js/honesty.js");
  const r = check(HPROFILE, {
    summary: "Led a team that saved $4M.",
    experience: [{ title: "Principal Architect", company: "Globex Corp", start: "2015", end: "2019",
      bullets: ["Cut load times 80% and grew revenue 12%."] }],
    education: [{ school: "Stanford University" }],
    certifications: [{ name: "CISSP" }],
    skills: [{ category: "Core", items: ["Python", "Kubernetes", "Terraform (EKS)"] }],
  });
  const by = k => r.items.filter(i => i.kind === k).map(i => i.text);
  assert.deepEqual(by("number").sort(), ["$4M", "12%", "80%"]);
  assert.deepEqual(by("employer"), ["Globex Corp"]);
  assert.deepEqual(by("title"), ["Principal Architect"]);
  assert.equal(by("date").length, 2);
  assert.deepEqual(by("school"), ["Stanford University"]);
  assert.deepEqual(by("certification"), ["CISSP"]);
  assert.deepEqual(by("skill").sort(), ["EKS", "Kubernetes", "Terraform"]);
});

test("honesty check: ordinary small numbers and years are not flagged, and no profile means nothing to compare", async () => {
  const { check } = await import("../../docs/js/honesty.js");
  assert.deepEqual(check(HPROFILE, { summary: "Mentored 4 engineers across 3 teams since 2019." }).items, []);
  assert.equal(check("", { summary: "x" }).noProfile, true);
});

// ------------------------------------------------------------ improve one bullet
test("bullet prompts only include the profile when a number or job match needs it, and replies parse", () => {
  const db = { profile: "## Experience - Built pipelines", uploads: [] };
  const base = { bullet: "Responsible for reports", role: "Analyst, Acme", jd: "Looking for SQL and dbt", figure: "" };
  const shorter = ai.bulletPrompt(db, { ...base, mode: "shorter" });
  assert.ok(!shorter.includes("<profile>") && shorter.includes("Bullet: Responsible for reports") && shorter.includes("Task: Make it shorter"));
  const metric = ai.bulletPrompt(db, { ...base, mode: "metric", figure: "40 analysts" });
  assert.ok(metric.includes("<profile>") && metric.includes("Candidate's own figure: 40 analysts"));
  const match = ai.bulletPrompt(db, { ...base, mode: "match" });
  assert.ok(match.includes("<job_description>") && match.includes("SQL and dbt"));
  const r = ai.parseBullet('{"bullet":"- Cut reporting time 50%","question":""}');
  assert.equal(r.bullet, "Cut reporting time 50%");
  assert.throws(() => ai.parseBullet('{"nope":1}'), /doesn't contain a bullet/);
});

// ------------------------------------------------------------ job link reader
test("reader output is cleaned down to the posting text", () => {
  const NL = String.fromCharCode(10);
  const raw = ["Title: Data Engineer", "URL Source: https://x.test/1", "Markdown Content:", "# Data Engineer", "![logo](https://x.test/l.png)",
    "Apply via [our site](https://x.test/apply).", "", "", "", "Build pipelines."].join(NL);
  const t = ai.cleanReaderText(raw);
  assert.ok(!t.includes("URL Source") && !t.includes("logo") && !t.includes("https://x.test/apply"));
  assert.ok(t.startsWith("# Data Engineer") && t.includes("Apply via our site.") && t.includes("Build pipelines."));
  assert.ok(!t.includes(NL + NL + NL));
});

// ------------------------------------------------------------ keyword advice
test("missing keywords are matched to where the profile already backs them up", async () => {
  const { advise } = await import("../../docs/js/advice.js");
  const profile = ["## Experience", "### Senior Data Engineer | Acme Health | Mar 2021 - Present",
    "- Orchestrated 120+ Airflow DAGs and Terraform on AWS", "## Skills", "- Python, SQL"].join(String.fromCharCode(10));
  const [tf, dbt, py] = advise(profile, ["Terraform", "dbt", { term: "Python", aliases: [] }]);
  assert.equal(tf.found, true);
  assert.equal(tf.where, "Senior Data Engineer, Acme Health");
  assert.match(tf.snippet, /Terraform on AWS/);
  assert.equal(dbt.found, false);
  assert.equal(py.found, true);
  assert.equal(py.where, "Skills");
});

// ------------------------------------------------------------ paper size
test("paper size: A4 and US Letter dimensions, with a sensible default", async () => {
  const { PAPERS, paperOf, defaultPaper } = await import("../../docs/js/render.js");
  assert.deepEqual([PAPERS.letter.w, PAPERS.letter.h], [12240, 15840]);
  assert.deepEqual([PAPERS.a4.w, PAPERS.a4.h], [11906, 16838]);
  assert.equal(paperOf({ paper: "a4" }), PAPERS.a4);
  assert.equal(paperOf({ paper: "nonsense" }), PAPERS[defaultPaper()]);
  assert.ok(["letter", "a4"].includes(defaultPaper()));
});

// ------------------------------------------------------------ print-readiness notes
test("print advice flags stranded lines, shrunk text and small text, and stays quiet for a clean layout", async () => {
  const { printAdvice } = await import("../../docs/js/render.js");
  assert.deepEqual(printAdvice({ pages: 1, maxPages: 1, lastFill: 0.8, size: 10.5, requested: 10.5 }), []);
  assert.deepEqual(printAdvice({ pages: 2, maxPages: 2, lastFill: 0.6, size: 10.5, requested: 10.5 }), []);
  const stranded = printAdvice({ pages: 2, maxPages: 2, lastFill: 0.1, size: 10.5, requested: 10.5 });
  assert.equal(stranded.length, 1);
  assert.match(stranded[0], /Only a few lines spill onto page 2/);
  const shrunk = printAdvice({ pages: 1, maxPages: 1, lastFill: 0.9, size: 9.75, requested: 10.5 });
  assert.equal(shrunk.length, 2); // shrunk, and under 10pt
  assert.match(shrunk[0], /shrunk from 10.5pt to 9.75pt/);
  assert.match(printAdvice({ pages: 3, maxPages: 2, lastFill: 0.7, size: 10, requested: 10 })[0], /3 pages, over your 2-page target/);
});

// ------------------------------------------------------------ backup import errors
test("backup import explains problems in plain language and skips only the damaged parts", () => {
  const db = { profile: "mine", uploads: [], resumes: [], settings: { keys: { anthropic: "sk-keep" } } };
  const err = text => { try { store.readBackup(text, db); return null; } catch (e) { return e.message; } };
  assert.match(err(""), /empty/);
  assert.match(err("PK\u0003\u0004 not json"), /isn't a ResumeWrite backup/);
  assert.match(err("[1,2]"), /isn't a ResumeWrite backup/);
  assert.match(err('{"hello":1}'), /no profile or resumes/);
  assert.match(err('{"profile":{"a":1}}'), /profile isn't text/);
  assert.match(err('{"resumes":"nope"}'), /isn't a list/);
  const ok = store.readBackup(JSON.stringify({ profile: "p", resumes: [{ id: "a", resume: { name: "x" } }, { id: "b" }, null], uploads: [{ name: "f", text: "t" }, { name: 3 }], settings: { keys: { anthropic: "sk-leak" } } }), db);
  assert.equal(ok.db.resumes.length, 1);
  assert.equal(ok.db.uploads.length, 1);
  assert.equal(ok.notes.length, 2);
  assert.equal(ok.db.settings.keys.anthropic, "sk-keep"); // keys never come from a backup
  assert.equal(store.importJson(JSON.stringify({ profile: "p" }), db).profile, "p");
});

// ------------------------------------------------------------ region conventions
test("region sets the default paper and the writing conventions; a resume's own choice wins", async () => {
  const { REGIONS, regionOf, paperOf, PAPERS } = await import("../../docs/js/render.js");
  const ai = await import("../../docs/js/ai.js");
  assert.equal(regionOf({ region: "intl" }), "intl");
  assert.equal(regionOf({ region: "nowhere" }) === "us" || regionOf({ region: "nowhere" }) === "intl", true);
  assert.equal(paperOf({ region: "intl" }), PAPERS.a4);
  assert.equal(paperOf({ region: "us" }), PAPERS.letter);
  assert.equal(paperOf({ region: "intl", paper: "letter" }), PAPERS.letter);
  assert.equal(REGIONS.intl.dates, "en-GB");
  assert.match(ai.writingNote("intl"), /British English/);
  assert.match(ai.writingNote("us"), /American English/);
  assert.match(ai.writingNote(undefined), /American English/);
  const prompt = ai.tailorPrompt({ profile: "", uploads: [] }, { jd: "x", role: "Analyst", region: "intl", max_pages: 1 });
  assert.match(prompt, /British English/);
});

// ------------------------------------------------------------ interview practice feedback
test("practice feedback: prompt includes the question and the answer; replies are clamped and validated", () => {
  const db = { profile: "## Experience - Built pipelines", uploads: [] };
  const item = { jd: "Data engineer role" };
  const q = { question: "Tell me about a pipeline you fixed.", why: "Debugging under pressure" };
  const prompt = ai.practicePrompt(db, item, q, "I fixed a slow Airflow DAG by batching writes.");
  assert.match(prompt, /Tell me about a pipeline you fixed/);
  assert.match(prompt, /batching writes/);
  assert.ok(!prompt.includes("undefined"));
  const r = ai.parsePractice('{"score":"14","verdict":"Solid","strengths":["Specific"],"improvements":["Add a result"],"rewrite":"I batched the writes.","follow_up":"What changed?"}');
  assert.equal(r.score, 10); // clamped
  assert.deepEqual(r.improvements, ["Add a result"]);
  assert.throws(() => ai.parsePractice('{"score":"5"}'), /doesn't contain feedback/);
});

// ------------------------------------------------------------ profiles
test("profiles keep their own experience, switch cleanly, and deleting one keeps its resumes", async () => {
  const store = await import("../../docs/js/store.js");
  let db = store.ensureProfiles({ profile: "# Nursing profile", uploads: [{ name: "a.pdf", text: "x" }], wins: [], resumes: [{ id: "r1", resume: {} }], settings: {} });
  assert.equal(db.profiles.length, 1);
  assert.equal(db.profiles[0].name, "Main");
  db = store.addProfile(db, "Data analyst");
  assert.equal(db.profile, store.PROFILE_TEMPLATE); // the new profile starts blank
  assert.equal(db.uploads.length, 0);
  db.profile = "# Data profile";
  db = store.switchProfile(db, "main");
  assert.equal(db.profile, "# Nursing profile");
  assert.equal(db.uploads.length, 1);
  const saved = JSON.parse(JSON.stringify(store.stashProfile(db)));
  assert.equal(saved.profiles.find(p => p.name === "Data analyst").profile, "# Data profile");
  const dataId = db.profiles.find(p => p.name === "Data analyst").id;
  db.resumes[0].profile = dataId;
  db = store.deleteProfile(db, dataId);
  assert.equal(db.profiles.length, 1);
  assert.equal(db.activeProfile, "main");
  assert.equal(store.resumeProfile(db, db.resumes[0]), "main"); // moved, not lost
  assert.throws(() => store.deleteProfile(db, "main"), /at least one profile/);
  // resumes made before profiles existed belong to the first profile
  assert.equal(store.resumeProfile(db, { id: "old" }), "main");
});

// ------------------------------------------------------------ LinkedIn export import
test("LinkedIn export: CSV parsing handles quotes and line breaks; import builds sections and never duplicates", async () => {
  const li = await import("../../docs/js/linkedin.js");
  const rows = li.parseCsv('First Name,Last Name,Headline\r\nJordan,"Example, Jr.","Data ""Engineer"""\r\n');
  assert.deepEqual(rows, [{ "First Name": "Jordan", "Last Name": "Example, Jr.", Headline: 'Data "Engineer"' }]);
  const multi = li.parseCsv('Title,Description\nEngineer,"Built pipelines.\nMentored four people."\n');
  assert.equal(multi[0].Description, "Built pipelines.\nMentored four people.");

  const files = {
    "Profile.csv": "First Name,Last Name,Headline,Summary,Geo Location\nJordan,Example,Data Engineer,Builds pipelines,Minneapolis",
    "Positions.csv": 'Company Name,Title,Description,Location,Started On,Finished On\nAcme Health,Senior Data Engineer,"Built Kafka pipelines.\nCut costs 35%.",Minneapolis,Mar 2021,',
    "Skills.csv": "Name\nPython\nSpark\n",
    "Education.csv": "School Name,Degree Name,Start Date,End Date\nUniversity of Minnesota,B.S. Computer Science,2014,2018",
    "Certifications.csv": "Name,Authority,Started On\nSnowPro Core,Snowflake,2023",
    "random.csv": "a,b\n1,2",
  };
  const sections = li.fromExport(files);
  assert.equal(sections.name, "Jordan Example");
  assert.match(sections.experience[0], /^### Senior Data Engineer \| Acme Health \| Minneapolis \| Mar 2021 – Present\n- Built Kafka pipelines\.\n- Cut costs 35%\.$/);
  assert.equal(sections.skills[0], "- Additional skills: Python, Spark");
  assert.equal(sections.education[0], "- B.S. Computer Science, University of Minnesota, 2018");
  assert.equal(li.fromExport({ "random.csv": "a,b" }), null);

  const base = "# Master Career Profile\n\n## Experience\n\n## Skills\n- Technical / tools: SQL\n\n## Education\n";
  const first = li.mergeExport(base, sections);
  assert.equal(first.added.jobs, 1);
  assert.match(first.profile, /## Skills\n- Technical \/ tools: SQL\n- Additional skills: Python, Spark/);
  const second = li.mergeExport(first.profile, sections);
  assert.equal(second.profile, first.profile); // importing the same export again adds nothing
  assert.deepEqual(second.added, { jobs: 0, skills: 0, education: 0, certifications: 0 });
});

test("LinkedIn skills: a repeat import with one new skill adds only that skill", async () => {
  const li = await import("../../docs/js/linkedin.js");
  const first = li.mergeExport("## Skills\n- Technical / tools: SQL\n", { experience: [], skills: ["- Additional skills: Python, Docker"], education: [], certifications: [] });
  const again = li.mergeExport(first.profile, { experience: [], skills: ["- Additional skills: Docker, Kubernetes"], education: [], certifications: [] });
  assert.equal(again.added.skills, 1);
  assert.equal((again.profile.match(/Docker/g) || []).length, 1);
  assert.match(again.profile, /Kubernetes/);
  assert.equal(li.mergeExport(again.profile, { experience: [], skills: ["- Additional skills: Docker, Kubernetes"], education: [], certifications: [] }).profile, again.profile);
});

test("target keywords: suggestions by role, confirmed-only emphasis, and the list rules", async () => {
  const t = await import("../../docs/js/targets.js");
  assert.equal(t.familyFor("Senior Data Engineer"), "Data engineering");
  assert.equal(t.familyFor("Registered Nurse"), "Nursing");
  assert.equal(t.familyFor("Astronaut"), "");
  let g = t.emptyTargets();
  t.addKeyword(g, "Terraform"); t.addKeyword(g, "terraform"); // no duplicates, capitals ignored
  assert.equal(g.keywords.length, 1);
  t.addKeyword(g, "dbt"); t.setStatus(g, "dbt", "have"); t.setStatus(g, "Terraform", "notyet");
  assert.deepEqual(t.confirmed(g), ["dbt"]); // only confirmed keywords reach the AI
  assert.ok(!t.suggestionsFor("Data engineering", g).includes("dbt"));
  t.removeKeyword(g, "terraform");
  assert.equal(g.keywords.length, 1);
});

// ------------------------------------------------------------ before you send
test("before you send: required checks decide ready, optional ones never block it", async () => {
  const { readiness } = await import("../../docs/js/sendcheck.js");
  const good = { score: 92, honesty: 0, pages: 1, maxPages: 1, contact: { email: "a@b.co", phone: "(555) 123-4567" }, mustMissing: 0, cover: false, status: "saved" };
  let r = readiness(good);
  assert.equal(r.ready, true);
  assert.equal(r.done, r.total);
  assert.deepEqual(r.items.filter(i => i.optional).map(i => i.id), ["cover", "applied"]);
  r = readiness({ ...good, score: 71, pages: 2, contact: { email: "a@b.co" } });
  assert.equal(r.ready, false);
  assert.deepEqual(r.items.filter(i => !i.ok && !i.optional).map(i => i.id), ["score", "pages", "contact"]);
  assert.match(r.items.find(i => i.id === "contact").fix, /phone/);
  r = readiness({ ...good, honesty: null, mustMissing: null, pages: null }); // checks that didn't run are left out, not failed
  assert.deepEqual(r.items.map(i => i.id), ["score", "contact", "cover", "applied"]);
  assert.equal(readiness({ ...good, status: "interview", cover: true }).items.every(i => i.ok), true);
});

// ------------------------------------------------------------ icons
test("every icon the page asks for exists, and no emoji stand in for icons", async () => {
  const fs = await import("node:fs"), path = await import("node:path");
  const docs = path.resolve(import.meta.dirname, "../../docs");
  const { ICONS } = await import("../../docs/js/icons.js");
  const html = fs.readFileSync(path.join(docs, "index.html"), "utf8"), app = fs.readFileSync(path.join(docs, "js/app.js"), "utf8");
  const used = new Set([...html.matchAll(/#i-([a-z-]+)/g)].map(m => m[1]));
  for (const m of app.matchAll(/ic\("([a-z-]+)"/g)) used.add(m[1]);
  assert.deepEqual([...used].filter(n => !ICONS.includes(n)), [], "icons used but not drawn");
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
  for (const [name, text] of [["index.html", html], ["app.js", app]]) assert.ok(!emoji.test(text), `${name} contains an emoji`);
});
