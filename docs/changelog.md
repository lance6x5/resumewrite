# Changelog

All notable changes to ResumeWrite are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/):

- **MAJOR** (2.0.0): changes that break saved browser data or backups, or remove a feature.
- **MINOR** (1.6.0): new features, in a backward-compatible way.
- **PATCH** (1.6.1): bug fixes and small tweaks.

Release with `python scripts/release.py patch|minor|major` (see the README).

## [Unreleased]

## [1.38.0] - 2026-12-11
### Added
- **Before you send**, a one-line checklist under the score on every tailored resume: ATS match of 80 or more, every must-have
  keyword present, everything traced back to your profile, within the page target, and email and phone on it. Open it to see
  what's left, with a button to fix each item (Fix to 100, Write a cover letter, Mark as Applied). It runs on your device; no AI.
- **Keyboard shortcuts**: Alt+1, 2 and 3 switch steps, Ctrl+Enter in the job description generates, Ctrl+S saves the resume
  you're editing (or your profile), Alt+N starts a new resume, and ? lists them all. There's also a Shortcuts link in the sidebar.
### Changed
- **A new look: executive stationery.** The app is now a navy leather portfolio with stitched edges, and your work sits on cream
  laid paper with fountain-pen blue for actions and links. The dark theme is a night desk: deep navy with ivory text. Headings
  use Newsreader and the interface uses Geologica, both stored with the app, so no fonts are fetched from the internet any more.
- The resume preview now lies on the portfolio like a loose sheet, and the reports beside it are sheets of their own.
- Every emoji icon is replaced by one set of drawn line icons; small embossed marks head each section.
- Motion is calmer and only shows that something happened: scores fill, steps tick off. The confetti, tilting, drifting
  background, cursor glow, magnetic buttons, ripples and rotating headline are gone. A strong match, an offer, or a fully
  practiced interview now gets a quiet embossed seal instead. With reduced motion turned on, nothing moves.
- Downloads are grouped (Word, PDF, Text) and set apart from Duplicate, History and Delete.
- The Continue bar on the profile page sits on its own strip, so it no longer covers the cards as you scroll.
- Larger touch targets on phones and tablets, and stronger contrast for field borders and focus rings in both themes.
- New app icon to match.
### Fixed
- Cards below the fold no longer start blurred and invisible until you scroll to them.
- The sidebar version button and the Version history list shared a style; each now looks like itself.
- Tooling: a plainer example in the release script's help text.

## [1.37.0] - 2026-12-03
### Added
- **Target role and keywords**, saved per profile. Type the role you're aiming for, pick a role family for suggested skills, and add your own.
  For each keyword: **I have this** confirms it (and adds it to your skills), **Not yet** keeps it as something to learn. Only confirmed
  keywords are emphasised in tailoring, and the AI is told never to add experience for them.

## [1.36.2] - 2026-12-03
### Fixed
- v1.36.1 wasn't published either: its browser test matched a line from the sample profile. The test is now exact. Nothing in the app changed.

## [1.36.1] - 2026-12-03
### Changed
- The AI setup guide now sits inside the **Automatic with an API key** section, next to the key field.
### Fixed
- Importing a LinkedIn export a second time could add a repeated skill. Skills are now checked one by one.
- v1.36.0 (LinkedIn import) wasn't published: its automatic test expected the wrong skill count. Everything in it is included here.

## [1.36.0] - 2026-12-03
### Added
- **Import from LinkedIn**, in two ways, with instructions on the profile page:
  - **Data export (exact):** choose the CSV files from LinkedIn's "Get a copy of your data" archive (Profile, Positions, Education,
    Skills, Certifications). They're read on your device with no AI call, and the jobs, skills, education and certifications are added
    under the matching sections. Importing the same files again adds nothing twice.
  - **Paste profile text:** paste your LinkedIn sections, and the AI sorts them into your profile, the same as "Build my profile".

## [1.35.0] - 2026-12-03
### Added
- **AI setup guide** in the AI settings: step-by-step instructions to get a free key from Google Gemini, Groq or OpenRouter (or to use
  copy/paste with a free chatbot, which needs no key), suggested free models, and what to do about quota, rate-limit and key errors.

## [1.34.1] - 2026-12-03
### Fixed
- **Resume and cover letter PDFs were messy.** After each section heading, the letter spacing stayed on, so later lines were spread out and ran past the right margin (for example, "Leadership & Management" and some bullets). Fixed.
- **Cover letter justification overlapped words.** Justified paragraphs now use the PDF library's own justification, so words no longer collide.
- The cover letter fits on one page again (its spacing had pushed the sign-off onto a second page).

## [1.34.0] - 2026-12-03
### Added
- **Fix to 100**: when a resume scores under 100, a "Fix to 100" button asks the AI to close every ATS gap your profile supports. The
  new version is kept only if it scores higher. Anything the profile doesn't back up stays in the report, to add to your profile if it's true.
### Changed
- The profile controls are one compact row: a picker with add, rename and delete buttons.

## [1.33.3] - 2026-12-03
### Fixed
- **Cover letter looked rough.** The PDF and Word versions are now justified (lines run to both margins, except the last line of each paragraph),
  with more comfortable line spacing and clearer gaps between paragraphs.
- **AI details were empty.** The Details panel under a generation now logs each step with its time (start, progress, done or the error),
  so you can see what happened.
- v1.33.2 wasn't published (its test fix was included in this release).

## [1.33.2] - 2026-12-03
### Fixed
- v1.33.1 wasn't published: its automatic test tried to open a resume from another profile, which correctly can't be shown there. The test now checks the hidden list instead. Everything in v1.33.1 is included here.

## [1.33.1] - 2026-12-03
### Fixed
- **Privacy: resumes from another profile could be opened and sent to the AI while a different profile was active.** The tracker,
  Insights, LinkedIn, follow-ups and offers now show only the active profile's resumes, and opening a resume switches to its own profile first.
  Anyone who used the Profiles feature should check the resumes in each profile.
- The profile buttons are now separate **Rename** and **Delete** buttons (they were one button that did both).
### Fixed
- v1.33.0 (theme button) wasn't published: its automatic test expected the wrong first step of the cycle. Everything in it is included here.

## [1.33.0] - 2026-12-03
### Added
- **Theme button** in the top bar: cycle between your device's setting, light and dark. Your choice is remembered, and the page
  opens in the right theme without a flash.

## [1.32.0] - 2026-12-03
### Added
- **Separate profiles for different kinds of work**: a Profile picker in the sidebar. Each profile has its own experience, uploads
  and achievement log, so a nurse and a data analyst don't share one profile. The AI only sees the profile you're using, and each
  resume belongs to the profile it was made in (the resume list shows the current profile's resumes). Add, rename or delete a profile
  with the buttons beside the picker. Deleting a profile moves its resumes to another profile, so none are lost. Backups include all profiles.
- Insights, the Application tracker and API keys still cover all profiles together.

## [1.31.1] - 2026-12-03
### Fixed
- v1.31.0 (interview practice) wasn't published: its automatic test looked for the wrong tab. Everything in it is included here.

## [1.31.0] - 2026-12-03
### Added
- **Interview practice with feedback**: on each interview question, write your answer in the notes box and press "Get feedback on my answer".
  You get a score out of 10, what works, what to improve, a tighter version of your answer (using only facts from your profile and
  your answer), and a likely follow-up question. The answer and feedback are kept with the question. Works with a key or copy/paste.

## [1.30.0] - 2026-12-03
### Added
- **Region conventions**: a Region setting in the Design panel (US & Canada, or UK, Ireland, Europe, India & elsewhere). It sets the
  default paper size, the date style in cover letters (March 15, 2027 or 15 March 2027), and the spelling the AI writes in
  (American or British English). It's saved with each resume and carries over to new ones when you use this look for new resumes.

## [1.29.1] - 2026-12-03
### Fixed
- **Phone: hidden buttons in the top strip are now obvious.** On small screens the sidebar buttons (New resume, Tracker, LinkedIn, Insights, Log a win)
  sit in a sideways-scrolling strip; the edge that has more buttons behind it now fades out so it's clear you can swipe.

## [1.29.0] - 2026-12-03
### Changed
- **Clearer backup restore**: choosing the wrong file (a resume, an empty file, other JSON) now says exactly what's wrong, and a backup
  with a few damaged resumes or uploads imports the good ones and tells you how many were skipped, instead of failing or breaking the app.
  Your current data is only replaced after you confirm.

## [1.28.0] - 2026-12-03
### Changed
- **Accessibility pass** (screen readers, keyboard, low vision):
  - Every field in the resume editor, profile, feedback box and settings now has a name a screen reader can announce
    (about 30 editor fields were unlabeled before). Dialogs are named too.
  - New "Skip to main content" link: press Tab once on any page.
  - The tab bars now tell assistive technology which tab is selected, and the step bar marks the current step.
  - Text colors were darkened where they fell below the 4.5:1 contrast minimum: secondary grey text, the orange warning text, the green
    success text, the red error text, and the purple end of the main buttons.

## [1.27.0] - 2026-12-03
### Added
- **Print-ready check** on the PDF: under the score you now get plain notes when a few lines are stranded alone on the last page,
  when the text had to be shrunk to fit, or when it ended up too small to print comfortably (under 10pt), with advice on what to trim.

## [1.26.0] - 2026-12-03
### Added
- **Paper size: US Letter or A4**, in the Design panel. The PDF and Word files (resume and cover letter) both follow it, and it's
  remembered with the resume. New resumes start on A4 outside the US and Canada and on Letter inside them, based on your browser's region.

## [1.25.0] - 2026-12-03
### Added
- **Plain-language help for missing keywords**: under the keyword chips, a new "Where each missing keyword could honestly go" list
  says, for each one, whether your own profile already backs it up (and where, with the line from your profile) or whether it isn't
  there, so you only add what's true. "Work it in" drafts the request for you. Free and instant, no AI.

### Fixed
- v1.23.0, v1.24.0 and v1.24.1 were never put online: the automatic release tests stopped each one because of mistakes in the tests
  themselves (not in the app). Their features are all included in this version: **Improve one bullet** and
  **Read a job link with any AI option**.

## [1.24.1] - 2026-12-03
### Fixed
- v1.23.0 and v1.24.0 were never put online because one of the automatic release tests failed (a mistake in the test, not in the
  app). Everything from both is included here: **Improve one bullet** and **Read a job link with any AI option**.

## [1.24.0] - 2026-12-03
### Added
- **Read a job link, with any AI option**: paste a posting's link and press "Read link" to fill in the job description. It works
  without a key, with ChatGPT, Gemini, Copilot or any chatbot too. The first time, it explains that the link (never your resume)
  goes to a free reader service, r.jina.ai, and asks before continuing. Sites that need you to sign in can't be read; paste the text instead.

## [1.23.0] - 2026-12-03
### Added
- **Improve one bullet**: in the editor, under any job's or project's bullets, pick a single bullet and make it Shorter,
  Stronger, give it a number, or match it to the job. You see before and after, and choose "Use this" or "Keep mine".
  It never adds a number, tool or outcome that isn't in your bullet, your profile, or a figure you type in yourself.
  Works with a key or through copy/paste with any chatbot.

## [1.22.0] - 2026-12-03
### Changed
- **Check a resume you already have**: "Quick-score a resume you already have" now accepts any file (PDF, Word, text) straight
  from "Check another file…", without adding it to your profile. It shows a score ring, which of the posting's key terms
  are in the resume and which are missing, with the full ATS report one click away. Still free and instant, no AI.

## [1.21.0] - 2026-12-03
### Added
- **Honesty check** on every tailored resume: employers, job titles, schools, certifications, dates, numbers (like 35% or $200K)
  and skills are compared with your profile, and anything that can't be found there is listed before you download.
  Skills you really have can be added to your profile in one click ("I have these"); anything else, edit out or add to your profile.

## [1.20.0] - 2026-12-03
### Added
- **Report a problem** link in the sidebar: opens a ready-made bug form on GitHub with your app version and browser already
  filled in. It never includes your resume, profile or keys.

## [1.19.1] - 2026-12-03
### Fixed
- **Large buttons were squashed on every screen** (reported in lance6x5.github.io issue #1, seen on a Pixel 8 Pro): "Get started",
  "See an example", "Optimize my LinkedIn" and other big buttons shrank to a small sliver with their labels cut off. A style
  meant for the Insights chart legend used the same name as the big-button style. Renamed it; the buttons are back to normal size.

## [1.19.0] - 2026-12-02
### Added
- **Guided tour** for first-time visitors: after "Get started", a short spotlight tour shows where to add your history,
  how to pick an AI option (free chatbots or a key), where to paste the job, the extra tools, and how your data is kept.
  Skip it any time (or press Esc); replay it from "Take a quick tour" in the sidebar. Works with the keyboard and on phones.

## [1.18.0] - 2026-12-02
### Changed
- **Faster first load**: the page now downloads about 380 KB before it's ready instead of about 2.2 MB, and is ready
  roughly 2-3x sooner. The PDF and Word builders load quietly in the background once the page is idle, and the reader
  for uploaded .docx files loads only when you upload one. The web font no longer holds up the first paint.

## [1.17.1] - 2026-12-02
### Added
- **Install as an app**: an "Install app" button (Chrome, Edge, Android) gives ResumeWrite its own window and icon.
  On iPhone, use Share → Add to Home Screen. App shortcuts jump straight to a new resume or the tracker.
- **Works offline** after the first visit: editing, scoring, rendering, and downloads all work without internet.
  Only the AI step needs a connection.
- **Update notice**: when a new version is released, a "new version is ready" bar offers a one-click reload instead
  of mixing old and new files.
### Fixed
- The release script no longer crashes on Windows when the notes contain symbols like →. (v1.17.0 was created by
  mistake during that crash and is identical to v1.16.0.)

## [1.16.0] - 2026-12-02
### Added
- **Achievement log**: "Log a win" in the sidebar captures accomplishments as they happen, with the role and date,
  and a nudge to add a number. Wins are kept in an Achievement log section of your profile, so every future resume,
  cover letter, and interview answer can use them.
- **Polish into a resume bullet** (AI, optional): turns a rough note into a strong bullet without adding facts, and
  asks for a missing number when one would help.
- Achievement log card on the Profile page, with removal (and undo), and a weekly Friday calendar reminder to log wins.

## [1.15.0] - 2026-12-02
### Added
- **Offer details** in the Application tab once a job is marked Offer: base, bonus (amount or %), equity per year,
  sign-on, time off, work setup, currency, start date, decision deadline, and notes, with the first-year total
  calculated for you and a calendar reminder for the deadline.
- **Compare offers** side by side across every job with an offer, with the best value in each row starred.
- **Negotiation kit** (AI): a counter-offer email, phone talking points, acceptance and decline emails, and tips for
  your specific offer, built from your real numbers, target, and priorities. Other offers are mentioned only if you
  choose, and nothing is invented.

## [1.14.1] - 2026-12-02
### Fixed
- Corrected a browser test for Insights. The automatic release check caught it and kept v1.14.0 from going live,
  so this release is the first to ship the Insights page.

## [1.14.0] - 2026-12-02
### Added
- **Insights** page (sidebar): across all your saved jobs, a ranked chart of the most requested skills and whether
  your profile covers each, with must-have coverage, a table view, and hover details.
- **Your biggest gaps**, ranked by demand, each with "I have this" to add it to your profile, plus the in-demand
  skills you already have to lead with.
- **Learning plan** (AI): for your top gaps, why each matters, your head start, efficient learning steps, a project
  that proves the skill, and a time estimate.

## [1.13.1] - 2026-12-02
### Added
- Automated tests: unit tests for scoring, rendering, AI reply parsing, provider error recognition, privacy masking,
  and storage, plus browser tests for the main journeys (with the AI simulated). They run on GitHub on every push.
- The site now deploys only after every test passes, so a broken build can't go live.
### Fixed
- Hiding personal details: a first name used by the AI on its own (for example a sign-off) is now restored even when
  the prompt contained only the full name.

## [1.13.0] - 2026-12-02
### Added
- **Auto-save to a file** (Chrome and Edge on desktop): link a backup file once and every change is saved to it
  automatically. The app remembers the file and asks once per session to resume.
- **Backup reminders**: when there's no auto-save and you haven't backed up in 14 days (or ever), the sidebar shows
  a reminder with a "Back up now" button.
- **Storage meter** in the sidebar, with a warning when browser storage is almost full.
- The app asks the browser to keep its data persistent, so it's less likely to be cleared automatically.
### Changed
- Deleting a resume happens right away with an **Undo** button for 8 seconds, instead of an "are you sure?" prompt.

## [1.12.0] - 2026-12-02
### Added
- **Hide personal details from the AI** (on by default): your name, email addresses, phone numbers, and profile
  links (LinkedIn, GitHub, portfolio) are replaced with placeholders like [[EMAIL_1]] in every prompt, for every
  AI provider and for copy/paste, and put back automatically in the results. Location is kept, since it matters
  for tailoring. The copy/paste window shows what was hidden; the switch is in AI settings.

## [1.11.0] - 2026-12-02
### Added
- **Duplicate & re-target**: copy a tailored resume as the starting point for a similar job. Paste the new
  posting and the AI re-targets the copy (new keywords, headline, summary, ordering), or just make a copy.
  The original, its cover letter, and its interview kit stay untouched.
- **Version history**: every generate, AI revision, saved edit, re-target, and restore is kept (last 15 per
  resume). Compare any version with the current one side by side, with removed words in red and added words in
  green and unchanged stretches folded, and restore any version in one click. Restoring keeps your current
  version in the history.
- **One-click import from job sites**: drag "Send to ResumeWrite" to your bookmarks bar, then click it on a job
  posting (LinkedIn, Indeed, Greenhouse, Lever, Workday, and others). The title, company, link, and description
  arrive already filled in. It reads the page's structured job data when available, otherwise your highlighted
  text or the page's main content. It runs in your browser and sends nothing anywhere else.

## [1.10.0] - 2026-12-02
### Added
- **Resume templates**: Classic, Modern (left-aligned with an accent bar), Compact (tighter, fits more), and
  Executive (serif, double rule). Pick a font (Calibri, Arial, Georgia, Garamond, Times New Roman) and an
  accent color. Every template stays ATS-safe: one column, real text, standard headings.
- Template picker with live previews on the Resume tab, saved per resume, with "Use this look for new resumes".
  The look is kept when the AI revises a resume, and the cover letter matches it.
- **LinkedIn optimizer** (sidebar): 3 headline options, an About section, experience descriptions, skills in
  priority order, "Open to work" titles, Featured ideas, and profile tips, with LinkedIn's character limits
  and copy buttons. Recruiter search keywords from all your tailored jobs show which ones your LinkedIn covers.
- More motion: cards reveal as you scroll, a cursor spotlight on cards, magnetic call-to-action buttons,
  click ripples, background parallax, a word-by-word welcome headline, page-title sheen, an animated ring on
  the current step, and counting numbers on the tracker. All of it is off when your system asks for less motion.
### Changed
- The review page tabs wrap onto two lines on narrower screens instead of scrolling.
### Fixed
- Restoring a backup now keeps LinkedIn optimizer results.

## [1.9.0] - 2026-12-02
### Added
- **Fit check** on the Target Job page, before tailoring: an instant, free keyword estimate of how much
  of the posting your profile already covers, and an AI fit check with an honest score and verdict
  (Strong fit, Good fit, Stretch, Long shot), strengths, gaps by severity, possible deal-breakers,
  a recommendation, and tips. The tips are passed to tailoring, and the score shows on the tracker.
- **Outreach messages** (new Outreach tab): recruiter or hiring manager message, referral request,
  LinkedIn connection note (with a 300-character counter), follow-up after applying, and thank-you
  after the interview. Copy, open in email, or "Log as sent" to record it on the application
  timeline (logging a follow-up schedules the next one).
- **Clear provider errors with one-click fixes.** Out of credit, free limit used up, rate limits,
  overload, invalid key, missing permission, retired model, too much text, safety blocks, network
  blocks, and unreadable replies are each explained in plain language, with the right actions:
  Add credit (opens the provider's billing page), Continue with copy/paste (reruns the same task
  through your chatbot), Switch provider or model, or Try again.
- Temporary errors (rate limits, overloads) are retried automatically, up to twice, with a short wait.
### Changed
- If the optional auto-improve pass fails, Generate keeps the first resume instead of failing.
### Fixed
- Cancelling a copy/paste window could leave its button (Generate, Revise, and others) disabled
  in some browsers.

## [1.8.0] - 2026-12-02
### Added
- **Application tracker**: a board with Saved, Applied, Interviewing, Offer, and Closed columns. Drag cards
  between columns or use each card's status menu (works on phones). Stats show applications, response
  rate, interviews, and offers.
- Per-job application details on the review page: status, applied date, follow-up date, interview
  date and time, posting link, contact, notes, and a timeline of every change.
- Follow-up reminders: marking a job Applied sets a follow-up one week later. Due follow-ups are
  highlighted on the board, in the sidebar, and once a day at startup. "Add to calendar" downloads
  an .ics file so your own calendar reminds you.
- **Interview prep**: likely questions for the job and interview type (recruiter, hiring manager,
  technical, behavioral), each with why they ask it, a STAR answer from your real experience,
  talking points, and the source. Unsupported answers are flagged instead of invented.
- Practice mode (answers hidden until revealed), practiced checkmarks with a progress bar, your own
  notes per question, questions to ask them, focus areas, and gaps. Download as Word or text, or copy.
- The review page's left column has tabs: Resume, Cover letter, Interview prep, Application.
- `scripts/release.py --trailer` adds lines (such as a co-author) to the release commit.
### Changed
- Regenerating interview questions or rewriting a cover letter asks before replacing your work.
- The sidebar shows each job's status and due follow-ups.

## [1.7.0] - 2026-12-02
### Added
- Cover letter generator on the review page: choose a tone (professional, warm, confident, concise)
  and a length, optionally add the hiring manager's name and why you want the job.
  The letter is written from your tailored resume and the job posting, and never invents facts
  about you or the company.
- Works with every AI mode (Claude, Gemini, Groq, OpenRouter, or copy/paste with any chatbot).
- Editable letter with quick checks (length, company and role named, concrete results, no cliches,
  no placeholders) and the AI's questions for making it stronger.
- Cover letter preview tab, Word/PDF/Text downloads with a header matching the resume, and
  "Copy for email" (includes a subject line).
### Changed
- The Delete button on the review page is a clearly labeled red button, set apart from the
  downloads, and its confirmation names the resume (and cover letter) being deleted.

## [1.6.0] - 2026-12-02
### Added
- Version number in the sidebar and a "What's new" window that shows this changelog.
  A dot appears on it when there's an update you haven't seen.
- `CHANGELOG.md`, Git tags and GitHub Releases for every version.
- `scripts/release.py`: one command bumps the version, dates the changelog, updates the
  cache-busting tags, and commits and tags the release.
### Changed
- Cache-busting tags on the page's files now use the version number (`?v=1.6.0`)
  instead of a timestamp.

## [1.5.0] - 2026-12-02
### Added
- Living background (drifting color glows and fine grain) with glassy panels.
- Welcome screen: rotating job titles in the headline, mouse-follow tilt on the resume
  preview, line-draw animation, and a row of trust facts.
- AI progress tracker with animated stages and a progress bar; the raw log moved under "Details".
- Review page: the score ring fills and counts up, confetti on strong matches, and
  matched/missing keyword chips. Clicking a missing keyword drafts a revision note.
- Mini score badges in the sidebar, a stepper line that fills as steps finish,
  a light sweep on buttons, a marching-ants upload border, and a countdown bar on toasts.
### Changed
- All motion turns off for people whose system is set to reduce motion.

## [1.4.0] - 2026-12-02
### Added
- Copy/paste works with Claude, ChatGPT, Gemini, Copilot, or Meta AI (choice remembered).
- Automatic mode with Gemini, Groq, or OpenRouter API keys (free tiers) alongside Claude;
  the app loads the models available to each key.
- Clear errors for bad keys, used-up free limits, cut-off replies, and blocked networks.
### Changed
- Settings redesigned around "chatbot" vs. "API provider". Saved Claude keys migrate automatically.
- Page wording is provider-neutral.
### Fixed
- Returning visitors could briefly load a mix of old and new files; files now carry version tags.

## [1.3.0] - 2026-12-02
### Added
- "Using a free account?" note and a **Lighter prompt** option (about 60% smaller).
- Shortcut from the copy/paste window to API-key settings.
- Rough cost per resume in the Claude model picker.
### Changed
- Prompts leave out profile template placeholders and comments.

## [1.2.0] - 2026-12-02
### Added
- Welcome screen, progress stepper with check marks, and "Continue" buttons.
- Profile strength meter with concrete checks.
- Score ring and plain-language match label on the review page.
- One-click revision suggestions, automatic dark mode, and a better phone layout.
### Changed
- New visual design: gradient brand, Inter font, softer cards, and a friendlier upload area.
### Fixed
- The strength meter counted phone numbers and years as results.

## [1.1.0] - 2026-12-02
### Added
- Step-by-step copy/paste window with "Copy prompt & open claude.ai".
- Automatic pickup of the reply from the clipboard, plus a "Paste from clipboard" button.
- Live check of pasted replies, with a summary or a specific fix (cut-off reply, wrong reply).
### Changed
- The prompt asks for a single code block instead of an artifact or file.
- Uploads already merged into the profile are left out of later prompts.

## [1.0.1] - 2026-12-02
### Changed
- README links to the live site.

## [1.0.0] - 2026-12-02
### Added
- Browser-only app on GitHub Pages: profile from uploaded PDF/DOCX resumes, tailoring via
  Claude (your API key or copy/paste through claude.ai), DOCX/PDF/TXT rendering, ATS scoring,
  an editor, and downloads. Data stays in the browser.
### Removed
- The local Python server and scripts (replaced by the browser app).

## Pre-release history (local Python versions, not in Git)
- **0.3.0**: Claude sign-in from the local web UI.
- **0.2.0**: Local web UI (FastAPI) driving Claude Code headlessly.
- **0.1.0**: Claude Code skill with Python renderer (DOCX/PDF/TXT) and ATS checker.

[Unreleased]: https://github.com/lance6x5/resumewrite/compare/v1.38.0...HEAD
[1.38.0]: https://github.com/lance6x5/resumewrite/compare/v1.37.0...v1.38.0
[1.37.0]: https://github.com/lance6x5/resumewrite/compare/v1.36.2...v1.37.0
[1.36.2]: https://github.com/lance6x5/resumewrite/compare/v1.36.1...v1.36.2
[1.36.1]: https://github.com/lance6x5/resumewrite/compare/v1.36.0...v1.36.1
[1.36.0]: https://github.com/lance6x5/resumewrite/compare/v1.35.0...v1.36.0
[1.35.0]: https://github.com/lance6x5/resumewrite/compare/v1.34.1...v1.35.0
[1.34.1]: https://github.com/lance6x5/resumewrite/compare/v1.34.0...v1.34.1
[1.34.0]: https://github.com/lance6x5/resumewrite/compare/v1.33.3...v1.34.0
[1.33.3]: https://github.com/lance6x5/resumewrite/compare/v1.33.2...v1.33.3
[1.33.2]: https://github.com/lance6x5/resumewrite/compare/v1.33.1...v1.33.2
[1.33.1]: https://github.com/lance6x5/resumewrite/compare/v1.33.0...v1.33.1
[1.33.0]: https://github.com/lance6x5/resumewrite/compare/v1.32.0...v1.33.0
[1.32.0]: https://github.com/lance6x5/resumewrite/compare/v1.31.1...v1.32.0
[1.31.1]: https://github.com/lance6x5/resumewrite/compare/v1.31.0...v1.31.1
[1.31.0]: https://github.com/lance6x5/resumewrite/compare/v1.30.0...v1.31.0
[1.30.0]: https://github.com/lance6x5/resumewrite/compare/v1.29.1...v1.30.0
[1.29.1]: https://github.com/lance6x5/resumewrite/compare/v1.29.0...v1.29.1
[1.29.0]: https://github.com/lance6x5/resumewrite/compare/v1.28.0...v1.29.0
[1.28.0]: https://github.com/lance6x5/resumewrite/compare/v1.27.0...v1.28.0
[1.27.0]: https://github.com/lance6x5/resumewrite/compare/v1.26.0...v1.27.0
[1.26.0]: https://github.com/lance6x5/resumewrite/compare/v1.25.0...v1.26.0
[1.25.0]: https://github.com/lance6x5/resumewrite/compare/v1.24.1...v1.25.0
[1.24.1]: https://github.com/lance6x5/resumewrite/compare/v1.24.0...v1.24.1
[1.24.0]: https://github.com/lance6x5/resumewrite/compare/v1.23.0...v1.24.0
[1.23.0]: https://github.com/lance6x5/resumewrite/compare/v1.22.0...v1.23.0
[1.22.0]: https://github.com/lance6x5/resumewrite/compare/v1.21.0...v1.22.0
[1.21.0]: https://github.com/lance6x5/resumewrite/compare/v1.20.0...v1.21.0
[1.20.0]: https://github.com/lance6x5/resumewrite/compare/v1.19.1...v1.20.0
[1.19.1]: https://github.com/lance6x5/resumewrite/compare/v1.19.0...v1.19.1
[1.19.0]: https://github.com/lance6x5/resumewrite/compare/v1.18.0...v1.19.0
[1.18.0]: https://github.com/lance6x5/resumewrite/compare/v1.17.1...v1.18.0
[1.17.1]: https://github.com/lance6x5/resumewrite/compare/v1.17.0...v1.17.1
[1.16.0]: https://github.com/lance6x5/resumewrite/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/lance6x5/resumewrite/compare/v1.14.1...v1.15.0
[1.14.1]: https://github.com/lance6x5/resumewrite/compare/v1.14.0...v1.14.1
[1.14.0]: https://github.com/lance6x5/resumewrite/compare/v1.13.1...v1.14.0
[1.13.1]: https://github.com/lance6x5/resumewrite/compare/v1.13.0...v1.13.1
[1.13.0]: https://github.com/lance6x5/resumewrite/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/lance6x5/resumewrite/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/lance6x5/resumewrite/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/lance6x5/resumewrite/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/lance6x5/resumewrite/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/lance6x5/resumewrite/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/lance6x5/resumewrite/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/lance6x5/resumewrite/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/lance6x5/resumewrite/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/lance6x5/resumewrite/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/lance6x5/resumewrite/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/lance6x5/resumewrite/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/lance6x5/resumewrite/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/lance6x5/resumewrite/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/lance6x5/resumewrite/releases/tag/v1.0.0
