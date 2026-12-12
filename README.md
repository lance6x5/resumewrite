# ResumeWrite

Tailored, ATS-friendly resumes for any role. It runs entirely in your browser and can be hosted for free on GitHub Pages.

**Live site:** https://lance6x5.github.io/resumewrite/

## How it works
1. **Profile**: upload old resumes (PDF/DOCX/TXT) or paste your history, then click *Build / update profile with
   Claude*. You can also edit the master profile directly. It is the only source tailoring draws from.
2. **Target Job**: enter the company and role, then paste the job description (or a URL, or just a title) and click
   *Generate*. *Quick score* rates an existing resume against the JD without Claude.
3. **Review & Download**: see a live PDF preview, the ATS report, and notes/questions. Edit any field and use *Save &
   re-render* (instant), or *Revise with Claude*. Then download the **DOCX** (for ATS uploads), **PDF**, or **TXT**.

## The AI step: two modes
Click the mode label at the top right to choose.

| Mode | Setup | How it feels |
|---|---|---|
| **Copy/paste with a chatbot** | None. Works with free Claude, ChatGPT, Gemini, Copilot, or Meta AI accounts | The app gives you a prompt to paste into the chatbot, then you paste the reply back |
| **Automatic with an API key** | A key from one provider (see below) | Fully automatic, with an optional auto-improve pass when the ATS score is under 80 |

API key providers:

| Provider | Cost | Notes |
|---|---|---|
| **Claude** (Anthropic) | Pay-as-you-go, pennies per resume | Best results. Only provider that can read a job posting from a URL |
| **Gemini** (Google) | Free tier | Google says free-tier content may be used to improve its products |
| **Groq** | Free, no card | Fast open models such as gpt-oss |
| **OpenRouter** | Free `:free` models | Low daily limits; data terms depend on the model's provider |

Free tiers and model lists change often; the app loads the models available to your key when you save it.

Everything else (file reading, the editor, DOCX/PDF/TXT generation, ATS scoring, downloads) runs locally in the browser.

**Free Claude accounts** work with copy/paste. They have lower usage limits, so the dialog offers a **Lighter prompt**
option (shorter instructions, job-posting boilerplate removed). Free users can also use an API key: keys are separate
from claude.ai plans and are billed pay-as-you-go (roughly $0.10 per resume on Sonnet, under $0.01 on Haiku; estimates).

## Privacy
- Your profile, uploads, and resumes are stored only in this browser's `localStorage`. Use *Export backup* and
  *Import* to move them to another computer or browser.
- In API-key mode, your key and prompts go directly from your browser to `api.anthropic.com` and nowhere else.
  The key is stored in this browser only and is never included in backups.
- The hosting site (GitHub Pages) only serves static files and never sees your data.

## What makes the output ATS-safe
- Single column, with no tables, text boxes, images, icons, or header/footer text.
- Standard headings, real Word bullet lists, standard fonts (Calibri in the DOCX, Helvetica in the PDF), selectable text.
- Contact info in the body, the exact target job title in the headline, and JD keywords in the JD's own wording placed
  in both Skills and Experience, without stuffing. The tailoring prompt forbids inventing experience, skills, or numbers.

## What's new in v1.38.0
- **A new look: executive stationery.** A navy leather portfolio with cream laid-paper sheets and fountain-pen blue for actions.
  The dark theme is a night desk with ivory text. Fonts (Newsreader and Geologica) ship with the app, so nothing is fetched from
  a font service. Motion is calm and only marks real changes.
- **Before you send**: a short checklist under the score (ATS match, must-have keywords, honesty check, page target, contact
  details) with a fix for each open item.
- **Keyboard shortcuts**: Alt+1/2/3 for the steps, Ctrl+Enter to generate, Ctrl+S to save, ? for the full list.

Earlier releases are listed in [CHANGELOG.md](CHANGELOG.md).

## Versioning and releases
ResumeWrite uses [semantic versioning](https://semver.org/) (MAJOR.MINOR.PATCH). Every change is recorded in
[CHANGELOG.md](CHANGELOG.md), every release has a Git tag (`v1.6.0`) and a GitHub Release, and the app shows its
version in the sidebar with a **What's new** window.

| Bump | When | Example |
|---|---|---|
| **patch** | Bug fixes, wording, small visual tweaks | 1.6.0 → 1.6.1 |
| **minor** | New features that keep existing saved data and backups working | 1.6.1 → 1.7.0 |
| **major** | Anything that breaks saved browser data or backups, or removes a feature | 1.7.0 → 2.0.0 |

To release:
1. Add notes under `## [Unreleased]` in `CHANGELOG.md` (using `### Added`, `### Changed`, `### Fixed`, `### Removed`).
2. Run the release script. It bumps `docs/js/version.js`, moves the notes under the new version with today's date,
   updates the compare links, copies the changelog to `docs/changelog.md` for the app, sets every cache-busting
   `?v=` tag to the new version, then commits and tags:
   ```bash
   python scripts/release.py minor
   ```
   Use `--dry-run` to preview without changing anything, or `--no-commit` to skip the commit and tag.
3. Publish: `git push && git push --tags`, then optionally create the GitHub Release:
   `gh release create v1.7.0 --notes-from-tag`.

Saved browser data has its own format version (the `resumewrite.v1` storage key). The app migrates older settings
automatically; a change that can't be migrated is a **major** release.

## Run locally
ES modules need an HTTP server (opening `index.html` as a file won't work):
```
python -m http.server 8766 --directory docs
```
Then open http://localhost:8766.

## Project layout
- `docs/`: the whole site (GitHub Pages serves this folder)
  - `js/app.js` (UI), `ai.js` (prompts and Claude calls), `render.js` (DOCX/PDF/TXT), `ats.js` (scoring),
    `extract.js` (reading PDF/DOCX), `store.js` (browser storage), `lexicon.js` (skill vocabulary), `sample.js` (example)
  - `fonts/`: the self-hosted Newsreader and Geologica files (see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md))
  - `js/icons.js` (the line icon set), `js/sendcheck.js` (the Before you send checklist)
  - `vendor/`: pinned copies of jsPDF 4.2.1, docx 9.16.2, mammoth 1.13.0, and pdf.js 6.5.438. The Anthropic SDK
    (1.16.0) loads from jsDelivr, only in API-key mode.
