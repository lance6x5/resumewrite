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

## The Claude step: two modes
Click the mode label at the top right to choose.

| Mode | Setup | How it feels |
|---|---|---|
| **Your API key** | An Anthropic Console key from platform.claude.com (billed per use) | Fully automatic. URL fetching and an auto-improve pass when the ATS score is under 80 |
| **Copy/paste via claude.ai** | None; uses your Claude subscription | The app gives you a prompt to paste into claude.ai, then you paste the reply back |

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
  - `vendor/`: pinned copies of jsPDF 4.2.1, docx 9.16.2, mammoth 1.13.0, and pdf.js 6.5.438. The Anthropic SDK
    (1.16.0) loads from jsDelivr, only in API-key mode.
