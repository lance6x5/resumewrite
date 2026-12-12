// Browser tests for the main user journeys. The AI is never called: copy/paste replies and
// provider responses are simulated, so these run offline and cost nothing.
import { test, expect } from "@playwright/test";

const PROFILE = [
  "# Master Career Profile", "## Contact", "- Name: Jordan Example", "- Phone: (555) 123-4567",
  "- Email: jordan.example@email.com", "- LinkedIn: linkedin.com/in/jordanexample",
  "## Experience", "### Senior Data Engineer | Acme Health Analytics | 2021 – Present",
  "- Built Kafka and Spark streaming pipelines processing 2B events per month",
  "## Skills", "- Technical / tools: Python, SQL, Spark, Kafka, Snowflake, dbt, Airflow, AWS",
].join("\n");

/** Start from a known saved state (runs before the app's scripts on every load). */
async function seed(page, extra = {}) {
  await page.addInitScript(([profile, extra]) => {
    if (sessionStorage.getItem("seeded")) return; // seed once per test, keep changes across reloads
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("resumewrite.v1", JSON.stringify({ profile, uploads: [], resumes: [], settings: { welcomed: true, seenVersion: "9.9.9", ...extra } }));
  }, [PROFILE, extra]);
}
/** Collect page errors so every test also checks the console stays clean. */
function watchErrors(page) {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/favicon|fonts\.g/.test(m.text())) errors.push(m.text()); });
  return errors;
}
const sampleReply = page => page.evaluate(async () => {
  const { SAMPLE } = await import("./js/sample.js");
  const resume = structuredClone(SAMPLE.resume);
  Object.assign(resume, { name: "[[CANDIDATE_NAME]]" });
  resume.contact = { ...resume.contact, email: "[[EMAIL_1]]" };
  return { jd: SAMPLE.jd, reply: JSON.stringify({ keywords: SAMPLE.keywords, resume, notes: { tailoring_choices: [], gaps: [], questions: [] }, profile_additions: "" }) };
});

test("first visit shows the welcome screen without errors", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("./");
  await expect(page.locator("#view-welcome")).toHaveClass(/active/);
  await expect(page.locator("#ver-label")).toHaveText(/^v\d+\.\d+\.\d+$/);
  await page.click("#btn-start");
  await expect(page.locator("#view-profile")).toHaveClass(/active/);
  expect(errors).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 412, height: 915 }, colorScheme: "dark", hasTouch: true, isMobile: true });
  // reported in lance6x5.github.io issue #1: large buttons were squashed to a sliver with their text cut off
  const whole = async (page, sel) => {
    const m = await page.locator(sel).evaluate(b => ({ h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width, cut: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1 }));
    expect(m.h, sel + " height").toBeGreaterThanOrEqual(36);
    expect(m.w, sel + " width").toBeGreaterThanOrEqual(80);
    expect(m.cut, sel + " text clipped").toBe(false);
  };
  test("the button strip fades the edge that still has buttons behind it", async ({ page }) => {
    await seed(page);
    await page.goto("./");
    const strip = page.locator(".sidebar");
    await expect(strip).toHaveAttribute("data-fade", "right"); // more to the right at the start
    await strip.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await expect(strip).toHaveAttribute("data-fade", "left");  // scrolled to the end
  });
  test("the big buttons on the welcome screen and the LinkedIn page are fully visible", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("./");
    await whole(page, "#btn-start");
    await whole(page, "#btn-example");
    await page.click("#btn-start");
    await page.click(".tour [data-t=skip]");
    await page.click("#btn-linkedin");
    await expect(page.locator("#view-linkedin")).toHaveClass(/active/);
    await whole(page, "#view-linkedin .btn.primary.lg");
    expect(errors).toEqual([]);
  });
});

test("Report a problem opens a prefilled issue without any personal data", async ({ page }) => {
  await seed(page);
  await page.goto("./");
  const href = new URL(await page.locator("#btn-report").getAttribute("href"));
  expect(href.pathname).toBe("/lance6x5/resumewrite/issues/new");
  expect(href.searchParams.get("template")).toBe("bug_report.yml");
  expect(href.searchParams.get("version")).toMatch(/^v\d+\.\d+\.\d+$/);
  expect(href.searchParams.get("environment")).toContain("Mozilla");
  expect(href.toString()).not.toMatch(/Jordan|jordan\.example|555/);
});

test("the honesty check flags what the profile doesn't back up, and 'I have these' adds skills", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  const box = page.locator("#r-honest");
  await expect(box).toHaveClass(/warn/);
  await expect(box).toContainText("Lakeside Insurance"); // an employer that isn't in the test profile
  await expect(box).toContainText("Scala");
  await page.click("#hon-add");
  await expect(page.locator("#hon-add")).toHaveCount(0);
  expect(await page.evaluate(() => window.__rw.db.profile)).toMatch(/Additional skills:.*Scala/);
  await expect(box).toContainText("Lakeside Insurance"); // employers are never auto-added
  expect(errors).toEqual([]);
});

test("any resume file can be scored against a posting without adding it to the profile", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click('nav.tabs [data-view="job"]');
  const { SAMPLE } = await page.evaluate(async () => (await import("./js/sample.js")));
  await page.fill("#j-jd", SAMPLE.jd);
  await page.locator("details.fold", { has: page.locator("#btn-qs") }).locator("summary").click();
  await page.setInputFiles("#qs-upload", { name: "pat.txt", mimeType: "text/plain",
    buffer: Buffer.from("Pat Doe pat@mail.com (555) 111-2222. Data analyst. Built Python and SQL reports with Snowflake. Managed Kafka feeds and Airflow jobs on AWS. ".repeat(2)) });
  await expect(page.locator("#qs-report .qs-top")).toContainText("pat.txt");
  await expect(page.locator("#qs-report .kw.ok").first()).toBeVisible();
  await expect(page.locator("#qs-report .kw.miss").first()).toBeVisible();
  expect(await page.evaluate(() => window.__rw.db.uploads.length)).toBe(0); // checked, not saved
  expect(errors).toEqual([]);
});

test("one bullet can be improved through copy/paste and replaced in the editor", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  const bt = page.locator("#editor .bt").first();
  await expect(bt).toBeVisible();
  const before = await bt.locator("select[data-b] option").first().textContent();
  expect(before).toMatch(/^1\. /);
  await bt.locator('[data-m="shorter"]').click();
  await expect(page.locator("#cp-dlg")).toBeVisible();
  const prompt = await page.inputValue("#cp-prompt");
  expect(prompt).toContain("Task: Make it shorter");
  expect(prompt).not.toContain("<profile>"); // shortening needs no profile
  await page.fill("#cp-reply", JSON.stringify({ bullet: "Streamed 2B+ claims events monthly with Kafka and Spark.", question: "" }));
  await page.click("#cp-apply");
  await expect(bt.locator(".bt-new")).toContainText("Streamed 2B+ claims events monthly");
  await bt.locator("[data-use]").click();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll("#editor textarea")].some(t => t.value.includes("Streamed 2B+ claims events monthly")))).toBe(true);
  expect(errors).toEqual([]);
});

test("a job link can be read without any key, after asking once", async ({ page }) => {
  const errors = watchErrors(page), asked = [], reads = [];
  await page.route("https://r.jina.ai/**", route => {
    reads.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/plain", headers: { "access-control-allow-origin": "*" },
      body: ["Title: Data Engineer", "URL Source: https://jobs.example.com/1", "Markdown Content:", "# Data Engineer at Initech", "",
        "Build and run Python, SQL and Airflow pipelines on AWS. ".repeat(8)].join(String.fromCharCode(10)) });
  });
  page.on("dialog", d => { asked.push(d.message()); d.accept(); });
  await seed(page);
  await page.goto("./");
  await page.click('nav.tabs [data-view="job"]');
  await page.locator("details.more", { has: page.locator("#j-url") }).locator("summary").click();
  await page.fill("#j-url", "https://jobs.example.com/1");
  await page.click("#btn-readlink");
  await expect(page.locator("#j-jd")).toHaveValue(/Data Engineer at Initech/);
  expect(await page.inputValue("#j-jd")).not.toContain("URL Source");
  expect(asked.length).toBe(1);
  expect(asked[0]).toContain("r.jina.ai");
  expect(reads).toEqual(["https://r.jina.ai/https://jobs.example.com/1"]);
  await page.fill("#j-jd", ""); await page.click("#btn-readlink"); // second use: no new question
  await expect(page.locator("#j-jd")).toHaveValue(/Initech/);
  expect(asked.length).toBe(1);
  expect(errors).toEqual([]);
});

test("missing keywords come with plain advice on where they honestly fit", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  // strip the example down so most must-have keywords are missing, save it, and reopen it
  await page.evaluate(() => {
    const db = window.__rw.db, r = db.resumes[0].resume;
    r.summary = "Analyst."; r.skills = [{ category: "Core", items: ["Python"] }];
    for (const e of r.experience) e.bullets = ["Wrote reports."];
    localStorage.setItem("resumewrite.v1", JSON.stringify(db));
  });
  await page.reload();
  await page.locator("#hist li[data-id]").first().click();
  const plan = page.locator("#r-kw .adv-plan");
  await expect(plan).toBeVisible();
  await plan.locator("summary").click();
  await expect(plan.locator(".adv-yes").first()).toContainText("Your profile already backs this up");
  await expect(plan.locator(".adv-no").first()).toContainText("Not in your profile");
  await plan.locator("[data-adv]").first().click();
  await expect(page.locator("#feedback")).toHaveValue(/Work .* into my .* bullets, using only what my profile says/);
  expect(errors).toEqual([]);
});

test("the paper size can be switched to A4 and the PDF follows", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  const mediaBox = () => page.evaluate(async () => {
    const t = await (await fetch(document.querySelector("#pdf").src.split("#")[0])).text();
    return /MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(t).slice(1, 3).map(n => Math.round(parseFloat(n)));
  });
  await page.selectOption("#tpl-paper", "letter");
  await expect.poll(mediaBox).toEqual([612, 792]);
  await page.selectOption("#tpl-paper", "a4");
  await expect.poll(mediaBox).toEqual([595, 842]);
  expect(await page.evaluate(() => window.__rw.db.resumes[0].resume.paper)).toBe("a4");
  expect(errors).toEqual([]);
});

test("a clean one-page resume shows no print warnings, and an overlong one does", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await expect(page.locator("#r-pages")).toContainText("1 page");
  await expect(page.locator("#r-print")).toBeHidden();
  // stuff the example with extra experience and reopen it
  await page.evaluate(() => {
    const db = window.__rw.db, r = db.resumes[0].resume;
    r.experience[0].bullets = Array.from({ length: 40 }, (_, i) => `Delivered pipeline improvement number ${i + 1} across the analytics platform for the claims team.`);
    localStorage.setItem("resumewrite.v1", JSON.stringify(db));
  });
  await page.reload();
  await page.locator("#hist li[data-id]").first().click();
  await expect(page.locator("#r-print li").first()).toBeVisible();
  await expect(page.locator("#r-print")).toContainText(/pages|shrunk|small/);
  expect(errors).toEqual([]);
});

test("accessibility basics: every field has a name, dialogs are labelled, tabs say which is selected, and the skip link works", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
  await page.click("#load-sample");
  await expect(page.locator("#view-review")).toHaveClass(/active/);
  const report = await page.evaluate(() => {
    const named = e => !!((e.getAttribute("aria-label") || "").trim() || (e.labels && [...e.labels].some(l => l.textContent.trim()))
      || (e.getAttribute("aria-labelledby") || "").split(" ").some(i => (document.getElementById(i)?.textContent || "").trim()) || (e.title || "").trim());
    const unnamed = [];
    for (const id of ["view-profile", "view-job", "view-review", "view-tracker", "view-insights", "view-linkedin"]) {
      document.querySelectorAll("section.view").forEach(s => s.classList.toggle("active", s.id === id));
      document.querySelectorAll("#" + id + " input:not([type=hidden]):not([type=file]), #" + id + " select, #" + id + " textarea").forEach(e => { if (!named(e)) unnamed.push(id + ":" + (e.id || e.className || e.tagName)); });
    }
    const dialogs = [...document.querySelectorAll("dialog")].filter(d => !(d.getAttribute("aria-labelledby") || "").split(" ").some(i => (document.getElementById(i)?.textContent || "").trim())).map(d => d.id);
    const tabs = [...document.querySelectorAll("#ltabs button, #rtabs button")].filter(b => b.getAttribute("role") !== "tab" || !b.hasAttribute("aria-selected")).length;
    return { unnamed, dialogs, tabs, selected: document.querySelectorAll("#ltabs [aria-selected=true]").length };
  });
  expect(report.unnamed).toEqual([]);
  expect(report.dialogs).toEqual([]);
  expect(report.tabs).toBe(0);
  expect(report.selected).toBe(1);
  expect(errors).toEqual([]);
});

test("a wrong or damaged backup file is explained, and a partly damaged one imports what is good", async ({ page }) => {
  const errors = watchErrors(page), asked = [];
  page.on("dialog", d => { asked.push(d.message()); d.accept(); });
  await seed(page);
  await page.goto("./");
  await page.setInputFiles("#import-file", { name: "resume.json", mimeType: "application/json", buffer: Buffer.from("this is not json at all") });
  await expect(page.locator(".toast")).toContainText("isn't a ResumeWrite backup");
  expect(asked).toEqual([]); // nothing to confirm, nothing replaced
  const good = { id: "r1", title: "Good one", resume: { name: "Jordan Example" }, created: 1, modified: 1 };
  await page.setInputFiles("#import-file", { name: "backup.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ profile: "# Imported profile", resumes: [good, { id: "broken" }] })) });
  await expect(page.locator(".toast")).toContainText("1 damaged resume was skipped");
  expect(asked.length).toBe(1);
  expect(asked[0]).toContain("1 resume");
  expect(await page.evaluate(() => [window.__rw.db.resumes.length, window.__rw.db.profile])).toEqual([1, "# Imported profile"]);
  expect(errors).toEqual([]);
});

test("region switches the paper size, the date style and the saved resume", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await page.selectOption("#tpl-region", "intl");
  await expect.poll(() => page.evaluate(() => window.__rw.db.resumes[0].resume.region)).toBe("intl");
  await expect.poll(() => page.inputValue("#tpl-paper")).toBe("a4");
  await page.selectOption("#tpl-region", "us");
  await expect.poll(() => page.inputValue("#tpl-paper")).toBe("letter");
  expect(errors).toEqual([]);
});

test("interview practice: an answer gets feedback, and the feedback is kept with the question", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await page.evaluate(() => {
    const db = window.__rw.db, it = db.resumes[0];
    it.prep = { opts: { type: "manager", notes: "" }, practiced: {}, notes: {}, updated: 0, data: {
      questions: [{ question: "Tell me about a pipeline you fixed.", category: "Behavioral", why: "Debugging under pressure",
        answer: { situation: "A nightly job ran late.", task: "Fix it.", action: "Batched the writes.", result: "Finished on time." },
        talking_points: [], has_evidence: true, evidence: "" }],
      ask_them: [], focus_areas: [], gaps: [] } };
    localStorage.setItem("resumewrite.v1", JSON.stringify(db));
  });
  await page.reload();
  await page.locator("#hist li[data-id]").first().click();
  await page.click('#ltabs [data-l="prep"]');
  await page.locator("#ip-list .q summary").first().click();
  await page.fill("#ip-list .q .qnote", "Our nightly load ran late, so I batched the writes into one bulk insert and it finished on time.");
  await page.click("#ip-list .practice-go");
  await expect(page.locator("#cp-dlg")).toBeVisible();
  const prompt = await page.inputValue("#cp-prompt");
  expect(prompt).toContain("Tell me about a pipeline you fixed");
  expect(prompt).toContain("batched the writes");
  await page.fill("#cp-reply", JSON.stringify({ score: "7", verdict: "Good story", strengths: ["Clear action"], improvements: ["Give the time saved"],
    rewrite: "Our nightly load ran late, so I batched the writes and it finished on time.", follow_up: "What did you measure?" }));
  await page.click("#cp-apply");
  await expect(page.locator("#ip-list .pf")).toContainText("Good story");
  await expect(page.locator("#ip-list .pf-score")).toContainText("7");
  expect(await page.evaluate(() => window.__rw.db.resumes[0].prep.feedback[0].score)).toBe(7);
  expect(errors).toEqual([]);
});

test("profiles: a second profile starts blank, keeps its resumes apart, and switches back", async ({ page }) => {
  const errors = watchErrors(page);
  page.on("dialog", d => (d.type() === "prompt" ? d.accept("Data analyst") : d.accept()));
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await expect(page.locator("#hist li[data-id]")).toHaveCount(1);
  await page.click("#btn-profile-new");
  await expect(page.locator("#profile-switch option")).toHaveCount(2);
  await expect(page.locator("#hist li[data-id]")).toHaveCount(0); // the Main resume is in another profile
  expect(await page.evaluate(() => window.__rw.db.profile)).toContain("Master Career Profile"); // starts blank
  await page.selectOption("#profile-switch", { label: "Main" });
  await expect(page.locator("#hist li[data-id]")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("the theme button cycles device, light and dark, and the choice is remembered", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme");
  // the button cycles: device -> light -> dark -> device
  await page.click("#btn-theme");
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.click("#btn-theme");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.click("#btn-theme");
  await expect(html).not.toHaveAttribute("data-theme");
  await page.click("#btn-theme");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light"); // remembered after reload
  expect(errors).toEqual([]);
});

test("resumes from another profile never show up in this profile, and opening one switches to its profile", async ({ page }) => {
  const errors = watchErrors(page);
  page.on("dialog", d => (d.type() === "prompt" ? d.accept("Other work") : d.accept()));
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await page.click("#btn-profile-new"); // now in "Other work"
  await expect(page.locator("#hist li[data-id]")).toHaveCount(0);
  await page.click("#btn-tracker");
  await expect(page.locator("#view-tracker [data-id]")).toHaveCount(0); // the example is in another profile
  await page.evaluate(() => { const db = window.__rw.db; db.resumes[0].title = "Other-profile only"; localStorage.setItem("resumewrite.v1", JSON.stringify(db)); });
  await page.selectOption("#profile-switch", { label: "Main" });
  await page.click("#btn-tracker");
  await expect(page.locator("#view-tracker [data-id]")).toHaveCount(1);
  await page.selectOption("#profile-switch", { label: "Other work" });
  await page.click("#btn-tracker");
  await expect(page.locator("#view-tracker [data-id]")).toHaveCount(0); // still hidden from the other profile
  expect(errors).toEqual([]);
});

test("a resume under 100 offers Fix to 100, which asks for an ATS fix and keeps the profile", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await expect(page.locator("#btn-fix100")).toBeHidden(); // the example scores 100
  await page.evaluate(() => { const db = window.__rw.db; db.resumes[0].score = 80; localStorage.setItem("resumewrite.v1", JSON.stringify(db)); });
  await page.reload();
  await page.locator("#hist li[data-id]").first().click();
  await expect(page.locator("#btn-fix100")).toBeVisible();
  await page.click("#btn-fix100");
  await expect(page.locator("#cp-dlg")).toBeVisible();
  const prompt = await page.inputValue("#cp-prompt");
  expect(prompt).toContain("Automatic ATS check results");
  expect(prompt).toContain("<profile>");
  expect(errors).toEqual([]);
});

test("the resume and cover letter PDFs have no overlapping words and nothing past the margins", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const V = "?v=" + (await import("./js/version.js")).VERSION;
    const { renderAll, renderCover } = await import("./js/render.js" + V);
    const { SAMPLE } = await import("./js/sample.js" + V);
    const pdfjs = await import("./vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.mjs";
    const check = async blob => {
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      let overlaps = 0, past = 0;
      for (let p = 1; p <= doc.numPages; p++) {
        const tc = await (await doc.getPage(p)).getTextContent();
        const rows = {};
        for (const i of tc.items) { if (!i.str.trim()) continue; const y = Math.round(i.transform[5]); (rows[y] = rows[y] || []).push({ x: i.transform[4], w: i.width }); }
        for (const ws of Object.values(rows)) {
          ws.sort((a, b) => a.x - b.x);
          for (let k = 1; k < ws.length; k++) if (ws[k].x < ws[k - 1].x + ws[k - 1].w - 0.5) overlaps++;
          if (ws.some(w => w.x + w.w > 565)) past++;
        }
      }
      return { overlaps, past };
    };
    const c = { greeting: "Dear Hiring Manager,", paragraphs: ["I am excited to apply for the Senior Data Engineer position at Northwind Health, where my track record of scaling high volume healthcare data pipelines aligns directly with your platform needs. At Acme Health Analytics I built Kafka and Spark streaming pipelines.", "I would welcome the chance to discuss how that experience applies to your platform."], closing: "Sincerely,", signature: "Jordan Example" };
    const res = await renderAll(SAMPLE.resume);
    const cov = await renderCover(SAMPLE.resume, c, { company: "Northwind Health", manager: "" });
    return { resume: await check(res.pdf), cover: await check(cov.pdf) };
  });
  expect(result.resume).toEqual({ overlaps: 0, past: 0 });
  expect(result.cover).toEqual({ overlaps: 0, past: 0 });
  expect(errors).toEqual([]);
});

test("LinkedIn export files are imported into the profile without duplicates", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  const positions = "Company Name,Title,Description,Location,Started On,Finished On\nAcme Health,Senior Data Engineer,\"Built Kafka pipelines.\",Minneapolis,Mar 2021,";
  await page.setInputFiles("#li-csv", [
    { name: "Positions.csv", mimeType: "text/csv", buffer: Buffer.from(positions) },
    { name: "Skills.csv", mimeType: "text/csv", buffer: Buffer.from("Name\nPython\nDocker\n") },
  ]);
  await expect(page.locator("#li-csv-status")).toContainText("1 job");
  await page.setInputFiles("#li-csv", [{ name: "Skills.csv", mimeType: "text/csv", buffer: Buffer.from("Name\nDocker\n") }]);
  await expect(page.locator("#li-csv-status")).toContainText("Nothing new");
  expect(await page.evaluate(() => (window.__rw.db.profile.match(/Senior Data Engineer \| Acme Health \| Minneapolis/g) || []).length)).toBe(1);
  await page.setInputFiles("#li-csv", [{ name: "notes.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2") }]);
  await expect(page.locator(".toast")).toContainText("aren't LinkedIn export files");
  expect(errors).toEqual([]);
});

test("target keywords: only confirmed keywords reach the tailoring prompt", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.fill("#tg-role", "Senior Data Engineer");
  await page.locator("#tg-role").press("Tab");
  await page.selectOption("#tg-family", "Data engineering");
  await page.click('#tg-suggest [data-sug="dbt"]');
  await page.fill("#tg-add", "Terraform");
  await page.click("#btn-tg-add");
  await page.click('#tg-list [data-tg="notyet"][data-term="Terraform"]');
  await page.click('#tg-list [data-tg="have"][data-term="dbt"]');
  await expect(page.locator("#tg-list")).toContainText("I have this");
  expect(await page.evaluate(() => window.__rw.db.profile)).toMatch(/Additional skills:.*dbt/);
  await page.click('nav.tabs [data-view="job"]');
  const { jd } = await page.evaluate(async () => (await import("./js/sample.js")).SAMPLE);
  await page.fill("#j-jd", jd);
  await page.click("#btn-gen");
  await expect(page.locator("#cp-dlg")).toBeVisible();
  const prompt = await page.inputValue("#cp-prompt");
  expect(prompt).toContain("Target role: Senior Data Engineer");
  expect(prompt).toMatch(/confirmed these keywords[^\n]*dbt/);
  expect(prompt).not.toMatch(/confirmed these keywords[^\n]*Terraform/);
  expect(errors).toEqual([]);
});

test("the guided tour runs once after Get started and can be replayed", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("./");
  await page.click("#btn-start");
  const tip = page.locator(".tour-tip");
  await expect(tip).toBeVisible();
  await expect(tip.locator("h3")).toHaveText("Three steps to a tailored resume");
  await page.keyboard.press("ArrowRight");
  await expect(tip.locator("h3")).toHaveText("1. Add your history");
  await page.click('.tour [data-t="back"]');
  await expect(tip.locator("h3")).toHaveText("Three steps to a tailored resume");
  for (let k = 0; k < 10 && await tip.locator('[data-t="next"]').textContent() !== "Finish"; k++) await page.click('.tour [data-t="next"]');
  await expect(tip.locator("h3")).toHaveText("That's it!");
  await page.click('.tour [data-t="next"]');
  await expect(page.locator(".tour")).toHaveCount(0);
  await expect(page.locator("#view-profile")).toHaveClass(/active/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("resumewrite.v1")).settings.toured)).toBe(true);
  await page.reload(); // seen once: it doesn't start again on its own
  await expect(page.locator(".tour")).toHaveCount(0);
  await page.click("#btn-tour");
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".tour")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the example resume renders, scores 100, and downloads", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await expect(page.locator("#view-review")).toHaveClass(/active/);
  await expect(page.locator("#r-ring [data-n]")).toHaveAttribute("data-n", "100");
  await expect(page.locator("#r-kw .kw.ok")).toHaveCount(13);
  await expect(page.locator("#pdf")).toHaveAttribute("src", /^blob:/);
  const download = page.waitForEvent("download");
  await page.click('[data-dl="docx"]');
  expect((await download).suggestedFilename()).toBe("Jordan_Example_Resume.docx");
  expect(errors).toEqual([]);
});

test.describe("first load", () => {
  test.use({ serviceWorkers: "block" }); // the offline cache fetches everything on install; keep it out of the count
  test("the big libraries load only when needed, and the first preview still works", async ({ page }) => {
    const errors = watchErrors(page), vendor = [];
    page.on("request", r => { if (r.url().includes("/vendor/")) vendor.push(r.url().split("/").pop().split("?")[0]); });
    await page.addInitScript(() => { window.requestIdleCallback = () => 0; }); // no background warm-up: the first render must fetch them itself
    await seed(page);
    await page.goto("./");
    await page.waitForLoadState("load");
    expect(vendor).toEqual([]);
    await page.click("#load-sample");
    await expect(page.locator("#pdf")).toHaveAttribute("src", /^blob:/);
    expect(vendor.sort()).toEqual(["docx.iife.js", "jspdf.umd.min.js"]); // the .docx reader stays unloaded until someone uploads one
    expect(errors).toEqual([]);
  });
});

test("copy/paste generation hides personal details and restores them", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  const { jd, reply } = await sampleReply(page);
  await page.click('nav.tabs [data-view="job"]');
  await page.fill("#j-role", "Senior Data Engineer");
  await page.fill("#j-company", "Northwind Health");
  await page.fill("#j-jd", jd);
  await page.click("#btn-gen");
  await expect(page.locator("#cp-dlg")).toBeVisible();
  const prompt = await page.inputValue("#cp-prompt");
  for (const leak of ["Jordan", "jordan.example@", "555", "linkedin.com/in/jordan"]) expect(prompt).not.toContain(leak);
  await expect(page.locator("#cp-privacy")).toBeVisible();
  await page.fill("#cp-reply", reply);
  await expect(page.locator("#cp-check")).toHaveClass(/ok/);
  await page.click("#cp-apply");
  await expect(page.locator("#view-review")).toHaveClass(/active/);
  const saved = await page.evaluate(() => window.__rw.db.resumes[0].resume);
  expect(saved.name).toBe("Jordan Example");
  expect(saved.contact.email).toBe("jordan.example@email.com");
  expect(errors).toEqual([]);
});

test("cancelling the copy/paste window re-enables the button", async ({ page }) => {
  await seed(page);
  await page.goto("./");
  await page.click('nav.tabs [data-view="job"]');
  await page.fill("#j-jd", "Data Engineer. Python, SQL, Spark, Kafka. ".repeat(5));
  await page.click("#btn-gen");
  await expect(page.locator("#cp-dlg")).toBeVisible();
  await page.click("#cp-dlg [data-close]");
  await expect(page.locator("#btn-gen")).toBeEnabled();
});

test("templates switch and keep the resume ATS-readable", async ({ page }) => {
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  for (const t of ["modern", "compact", "executive", "classic"]) {
    await page.click(`#tpl-grid [data-tpl="${t}"]`);
    await expect(page.locator(`#tpl-grid [data-tpl="${t}"]`)).toHaveClass(/sel/);
    const r = await page.evaluate(async () => {
      const it = window.__rw.db.resumes[0], out = await window.__rw.renderAll(it.resume);
      const { pdfText } = await import("./js/extract.js");
      const text = await pdfText(new Uint8Array(await out.pdf.arrayBuffer()));
      return { template: it.resume.template, pages: out.pages, score: window.__rw.scoreResume(it.jd, text, it.keywords).score };
    });
    expect(r).toEqual({ template: t, pages: 1, score: 100 });
  }
});

test("tracker: status changes update the board and stats", async ({ page }) => {
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await page.click("#btn-tracker");
  await expect(page.locator('.col[data-col="saved"] .tcard')).toHaveCount(1);
  await page.selectOption(".tcard .tc-status", "interview");
  await expect(page.locator('.col[data-col="interview"] .tcard')).toHaveCount(1);
  await expect(page.locator("#tr-stats .stat.c-interview b")).toHaveText("1");
});

test("delete can be undone", async ({ page }) => {
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await page.click("#btn-del");
  await expect(page.locator("#hist li[data-id]")).toHaveCount(0);
  await page.click("#toast .toast-btn");
  await expect(page.locator("#hist li[data-id]")).toHaveCount(1);
});

test("an out-of-credit provider error offers the right fixes", async ({ page }) => {
  await seed(page, { provider: "openrouter", keys: { openrouter: "sk-or-test" }, models: { openrouter: "openai/gpt-oss-120b:free" } });
  await page.route("https://openrouter.ai/**", route => route.fulfill({ status: 402, contentType: "application/json",
    body: JSON.stringify({ error: { code: 402, message: "Insufficient credits. Add more using https://openrouter.ai/credits" } }) }));
  await page.goto("./");
  await page.click('nav.tabs [data-view="job"]');
  await page.fill("#j-jd", "Data Engineer. Python, SQL, Spark, Kafka. ".repeat(5));
  await page.click("#btn-gen");
  await expect(page.locator("#task-gen [data-l]")).toHaveText(/out of credit/);
  await expect(page.locator("#task-gen .err-acts a")).toHaveAttribute("href", /openrouter\.ai\/settings\/credits/);
  await page.click('#task-gen [data-act="copy"]');
  await expect(page.locator("#cp-dlg")).toBeVisible(); // same task continues through copy/paste
});

test("a job sent by the bookmark is filled in", async ({ page }) => {
  await seed(page);
  const job = { t: "Staff Data Engineer - Fabrikam Health | LinkedIn", r: "", c: "", u: "https://www.linkedin.com/jobs/view/1", j: "We need Kafka experts.\n\n- Build pipelines" };
  await page.goto("./#import=" + encodeURIComponent(JSON.stringify(job)));
  await expect(page.locator("#view-job")).toHaveClass(/active/);
  await expect(page.locator("#j-role")).toHaveValue("Staff Data Engineer");
  await expect(page.locator("#j-company")).toHaveValue("Fabrikam Health");
  await expect(page.locator("#j-url")).toHaveValue(job.u);
});

test("insights rank requested skills and 'I have this' updates the profile", async ({ page }) => {
  const mk = (id, must) => ({ id, title: `Job ${id}`, created: Date.now(), jd: "# Job", keywords: { must_have: must, nice_to_have: [] },
    resume: { name: "Jordan Example", contact: {}, experience: [], skills: [] }, score: 80, app: { status: "saved", history: [] } });
  await page.addInitScript(([profile, resumes]) => {
    if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1");
    localStorage.setItem("resumewrite.v1", JSON.stringify({ profile, uploads: [], resumes, settings: { welcomed: true, seenVersion: "9.9.9" } }));
  }, [PROFILE, [mk("a", ["Python", "Kubernetes"]), mk("b", ["Python", "Kubernetes", "dbt"]), mk("c", ["Python"])]]);
  await page.goto("./");
  await page.click("#btn-insights");
  await expect(page.locator("#in-chart .bar-row").first()).toContainText("Python");
  await expect(page.locator("#in-chart .bar-row.miss").first()).toContainText("Kubernetes");
  await page.click('#in-gaps [data-have="Kubernetes"]');
  // the test profile already lists dbt, so with Kubernetes added there are no gaps left
  await expect(page.locator("#in-gaps .gap-row")).toHaveCount(0);
  await expect(page.locator("#in-gaps")).toContainText("No gaps");
  expect(await page.evaluate(() => window.__rw.db.profile)).toMatch(/Additional skills: Kubernetes/);
});

test("an offer shows its first-year total and appears in the comparison", async ({ page }) => {
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  await page.click('#ltabs [data-l="app"]');
  await expect(page.locator("#offer")).toBeHidden();
  await page.click('#ap-status [data-s="offer"]');
  await expect(page.locator("#offer")).toBeVisible();
  await page.fill("#of-base", "150000");
  await page.fill("#of-bonus", "15%");
  await page.fill("#of-equity", "25k");
  await expect(page.locator("#of-total")).toContainText("197,500");
});

test("a logged win lands in the profile's achievement log", async ({ page }) => {
  await seed(page);
  await page.goto("./");
  await page.click("#btn-win");
  await page.fill("#win-text", "Cut cloud costs 30% by rightsizing clusters");
  await expect(page.locator("#win-check")).toContainText("Has a number");
  await page.click("#btn-win-save");
  await expect(page.locator("#wins-list .win-row")).toHaveCount(1);
  await expect(page.locator("#profile")).toHaveValue(/## Achievement log[\s\S]*Cut cloud costs 30%/);
});

test("works offline after the first visit", async ({ page, context }) => {
  await seed(page);
  await page.goto("./");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now controlled by the service worker
  await page.waitForFunction(async () => !!navigator.serviceWorker.controller && (await caches.keys()).some(k => k.startsWith("resumewrite-")));
  await page.waitForTimeout(1500); // let the shell finish caching
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#view-profile")).toHaveClass(/active/);
  await page.click("#load-sample");
  await expect(page.locator("#r-ring [data-n]")).toHaveAttribute("data-n", "100"); // scoring + rendering work offline
  await context.setOffline(false);
});

test("Before you send: the example gets one checklist, and Mark as Applied ticks it off", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.click("#load-sample");
  const box = page.locator("#r-ready");
  await expect(box).toBeVisible();
  await expect(box.locator("summary")).toContainText("checks done");
  await box.locator("summary").click();
  await box.locator('[data-ready="applied"]').click();
  await expect(page.locator(".toast")).toContainText("Marked as Applied");
  await expect(box.locator('[data-ready="applied"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__rw.db.resumes[0].app.status)).toBe("applied");
  expect(errors).toEqual([]);
});

test("keyboard shortcuts move between steps and list themselves", async ({ page }) => {
  const errors = watchErrors(page);
  await seed(page);
  await page.goto("./");
  await page.keyboard.press("Alt+2");
  await expect(page.locator("#view-job")).toHaveClass(/active/);
  await page.keyboard.press("Alt+1");
  await expect(page.locator("#view-profile")).toHaveClass(/active/);
  await page.keyboard.press("?");
  await expect(page.locator("#keys-dlg")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#keys-dlg")).toBeHidden();
  expect(errors).toEqual([]);
});
