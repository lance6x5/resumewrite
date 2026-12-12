// "Before you send": one short checklist for a tailored resume, built from checks the app already runs (ATS score,
// honesty check, page count, contact details, must-have keywords). Free and instant, no AI. Optional items (a cover
// letter, marking the job as Applied) are listed but never block "ready".

/**
 * @param {object} s
 * @param {number|null} s.score        ATS score 0-100, or null when not scored
 * @param {number|null} s.honesty      things the honesty check couldn't trace to the profile, or null when it didn't run
 * @param {number|null} s.pages        rendered page count, or null before the first render
 * @param {number} [s.maxPages]        the page target (1 by default)
 * @param {object} [s.contact]         the resume's contact block
 * @param {number|null} s.mustMissing  must-have keywords missing from the resume, or null without keywords
 * @param {boolean} [s.cover]          a cover letter has been written
 * @param {string} [s.status]          the application status
 */
export function readiness({ score = null, honesty = null, pages = null, maxPages = 1, contact = {}, mustMissing = null, cover = false, status = "saved" } = {}) {
  const items = [];
  const add = (id, label, ok, fix, optional = false) => items.push({ id, label, ok: !!ok, fix: ok ? "" : fix, optional });
  if (score != null) add("score", "ATS match is 80 or higher", score >= 80, `It's ${score} now. Answer the questions in Notes or use Fix to 100.`);
  if (mustMissing != null) add("keywords", "Every must-have keyword appears", mustMissing === 0,
    `${mustMissing} still missing. Add only the ones you really have.`);
  if (honesty != null) add("honesty", "Everything traces back to your profile", honesty === 0,
    `${honesty} thing${honesty === 1 ? "" : "s"} to double-check above.`);
  if (pages != null) add("pages", `Fits the ${maxPages}-page target`, pages <= maxPages, `It runs to ${pages} pages. Cut a bullet or two.`);
  const email = /\S+@\S+\.\S+/.test(contact?.email || ""), phone = /\d{3}/.test(contact?.phone || "");
  add("contact", "Email and phone are on it", email && phone, !email && !phone ? "Add an email and a phone number." : !email ? "Add an email address." : "Add a phone number.");
  add("cover", "Cover letter written", cover, "Optional, but many applications ask for one.", true);
  add("applied", "Marked as Applied once it's sent", ["applied", "interview", "offer"].includes(status), "Do this after you submit, so follow-ups are tracked.", true);
  const required = items.filter(i => !i.optional);
  return { items, done: required.filter(i => i.ok).length, total: required.length, ready: required.every(i => i.ok) };
}
