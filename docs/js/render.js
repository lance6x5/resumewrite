// Render resume JSON into ATS-friendly DOCX, PDF, and TXT, entirely in the browser.
// ATS rules: single column, no tables/text boxes/images/headers/footers, standard headings,
// real Word bullets, standard fonts, contact info in the body, selectable PDF text.
import { need } from "./lazy.js?v=1.33.4-dev";

const SECTION_TITLES = {
  summary: "Professional Summary", skills: "Skills", experience: "Professional Experience",
  projects: "Projects", education: "Education", certifications: "Certifications",
};
const DEFAULT_ORDER = ["summary", "skills", "experience", "projects", "education", "certifications", "additional"];
const DASH = "–";

// Paper: US Letter or A4 (A4 is the standard almost everywhere outside the US and Canada)
export const PAPERS = { letter: { pdf: "letter", w: 12240, h: 15840, label: "US Letter" }, a4: { pdf: "a4", w: 11906, h: 16838, label: "A4" } };
// Region conventions: paper size, date style and spelling. Stored per resume (like template and font).
export const REGIONS = {
  us: { label: "US & Canada", paper: "letter", dates: "en-US" },
  intl: { label: "UK, Ireland, Europe, India & elsewhere", paper: "a4", dates: "en-GB" },
};
const LETTER_REGIONS = ["US", "CA", "MX", "PH", "CL", "CO", "VE", "CR", "PR", "GT", "DO", "PA"];
/** The region most people in the browser's locale use. */
export function defaultRegion() {
  try { const r = new Intl.Locale(navigator.language).maximize().region; return !r || LETTER_REGIONS.includes(r) ? "us" : "intl"; }
  catch { return "us"; }
}
/** `x` is a resume or a design object; falls back to the browser's region. */
export const regionOf = x => (REGIONS[x?.region] ? x.region : defaultRegion());
/** The paper most people in the browser's region use. */
export function defaultPaper() { return REGIONS[defaultRegion()].paper; }
export const paperOf = d => PAPERS[d?.paper] || PAPERS[REGIONS[regionOf(d)].paper];

// ---------------------------------------------------------------- helpers

export function contactLine(d) {
  const c = d.contact || {};
  return ["location", "phone", "email", "linkedin", "github", "website"].map(k => c[k]).filter(Boolean).join(" | ");
}
function dateRange(i) {
  if (i.start && i.end) return `${i.start} ${DASH} ${i.end}`;
  return i.start || i.end || i.date || "";
}
function skillGroups(d) {
  const s = d.skills || [];
  if (s.length && typeof s[0] === "string") return [[null, s]];
  return s.filter(g => (g.items || []).length).map(g => [g.category || null, g.items || []]);
}
const join = (...xs) => xs.filter(Boolean).join(" | ");
const HEADERS = {
  experience: j => [[[j.title || "", true], ...(join(j.company, j.location) ? [[" | " + join(j.company, j.location), false]] : [])], dateRange(j)],
  projects: p => [[[p.name || "", true], ...(p.tech ? [[" | " + p.tech, false]] : [])], p.link || dateRange(p)],
  education: e => [[[e.degree || "", true], ...(join(e.school, e.location) ? [[" | " + join(e.school, e.location), false]] : [])], dateRange(e)],
};
function certText(c) {
  if (typeof c === "string") return c;
  let s = c.name || "";
  if (c.issuer) s += ` ${DASH} ${c.issuer}`;
  if (c.date) s += ` (${c.date})`;
  return s;
}
function* sections(d) {
  for (const key of d.section_order?.length ? d.section_order : DEFAULT_ORDER) {
    if (key === "additional") {
      for (const x of d.additional_sections || []) if (x.title && (x.items || []).length) yield [key, x.title, x];
    } else if (SECTION_TITLES[key] && (Array.isArray(d[key]) ? d[key].length : d[key])) {
      yield [key, SECTION_TITLES[key], null];
    }
  }
}
export const baseName = d => (d.name || "Resume").trim().replace(/\s+/g, "_").replace(/[^\w-]/g, "") + "_Resume";

// ---------------------------------------------------------------- TXT

export function toText(d) {
  const out = [d.name || ""];
  if (d.headline) out.push(d.headline);
  out.push(contactLine(d), "");
  for (const [key, title, extra] of sections(d)) {
    out.push(title.toUpperCase());
    if (key === "summary") out.push(d.summary);
    else if (key === "skills") for (const [cat, items] of skillGroups(d)) out.push((cat ? `${cat}: ` : "") + items.join(", "));
    else if (HEADERS[key]) {
      d[key].forEach((item, i) => {
        if (i) out.push("");
        const [left, right] = HEADERS[key](item);
        const l = left.map(([t]) => t).join("");
        out.push(right ? `${l} | ${right}` : l);
        if (item.details) out.push(item.details);
        for (const b of item.bullets || []) out.push(`- ${b}`);
      });
    } else if (key === "certifications") for (const c of d.certifications) out.push(`- ${certText(c)}`);
    else if (key === "additional") for (const i of extra.items) out.push(`- ${i}`);
    out.push("");
  }
  return out.join("\n").trim() + "\n";
}

// ---------------------------------------------------------------- templates
// Every template stays ATS-safe: one column, real text, standard headings, no tables or graphics.
// They differ only in alignment, font, color, rules and spacing.

export const TEMPLATES = {
  classic:   { label: "Classic",   blurb: "Centered and traditional", align: "center", rule: "line",   nameUp: 8,  gap: 1,    lead: 1.25, margin: [0.7, 0.6],   accent: "black", font: "sans" },
  modern:    { label: "Modern",    blurb: "Left-aligned with a color accent", align: "left", rule: "accent", nameUp: 10, gap: 1, lead: 1.25, margin: [0.7, 0.6], accent: "navy", font: "sans", bar: true },
  compact:   { label: "Compact",   blurb: "Tighter spacing, fits more", align: "left", rule: "line",   nameUp: 5,  gap: 0.7,  lead: 1.17, margin: [0.5, 0.45], accent: "black", font: "sans", inline: true },
  executive: { label: "Executive", blurb: "Serif, refined, double rule", align: "center", rule: "double", nameUp: 9, gap: 1.15, lead: 1.28, margin: [0.8, 0.65], accent: "navy", font: "serif", caps: true },
};
export const FONTS = {
  sans:     { label: "Calibri",         docx: "Calibri",         pdf: "helvetica" },
  arial:    { label: "Arial",           docx: "Arial",           pdf: "helvetica" },
  serif:    { label: "Georgia",         docx: "Georgia",         pdf: "times" },
  garamond: { label: "Garamond",        docx: "Garamond",        pdf: "times" },
  times:    { label: "Times New Roman", docx: "Times New Roman", pdf: "times" },
};
export const ACCENTS = { black: "000000", navy: "1F3A68", teal: "0F6466", burgundy: "7A1F3D", purple: "5B3CC4", forest: "2F5D3A" };

/** Resolve a resume's look: template defaults, overridden by the resume's own font/accent choice. */
export function theme(d) {
  const key = TEMPLATES[d.template] ? d.template : "classic", T = TEMPLATES[key];
  return { ...T, key, font: FONTS[d.font] || FONTS[T.font], color: ACCENTS[d.accent] || ACCENTS[T.accent] };
}
const rgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
const titleCase = s => s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());

// ---------------------------------------------------------------- DOCX

export async function buildDocx(d, fontSize = 10.5) {
  const { Document, Packer, Paragraph, TextRun, Tab, TabStopType, AlignmentType, BorderStyle, HeadingLevel, LevelFormat } = window.docx;
  const th = theme(d), font = th.font.docx, color = th.color;
  const hp = pt => Math.round(pt * 2); // half-points
  const tw = inch => Math.round(inch * 1440); // twips
  const mx = tw(th.margin[0]), my = tw(th.margin[1]);
  const contentWidth = paperOf(d).w - 2 * mx;
  const sp = n => Math.round(n * th.gap);
  const align = th.align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT;
  const children = [];
  const header = (runs, extra = {}) => children.push(new Paragraph({ alignment: align, children: runs, ...extra }));
  const leftRight = (left, right) => children.push(new Paragraph({
    spacing: { before: sp(80) }, keepNext: true,
    tabStops: [{ type: TabStopType.RIGHT, position: contentWidth }],
    children: [...left.map(([text, bold]) => new TextRun({ text, bold })), ...(right ? [new TextRun({ children: [new Tab(), right] })] : [])],
  }));
  const bullets = items => items.forEach(b => children.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun(b)] })));
  const ruleBorder = th.rule === "double" ? { style: BorderStyle.DOUBLE, size: 6, space: 1, color }
    : { style: BorderStyle.SINGLE, size: th.rule === "accent" ? 8 : 6, space: 1, color };
  const heading = title => children.push(new Paragraph({
    heading: HeadingLevel.HEADING_1, alignment: th.caps ? align : AlignmentType.LEFT,
    children: [new TextRun({ text: th.caps ? titleCase(title) : title.toUpperCase(), smallCaps: th.caps, color })],
    border: { bottom: ruleBorder } }));

  // header block
  const nameRun = new TextRun({ text: d.name || "", size: hp(fontSize + th.nameUp), bold: true, color: th.bar ? color : "000000" });
  if (th.bar) header([nameRun], { border: { left: { style: BorderStyle.SINGLE, size: 24, space: 8, color } }, indent: { left: 160 } });
  else header([nameRun]);
  const contact = contactLine(d);
  if (th.inline) header([new TextRun({ text: [d.headline, contact].filter(Boolean).join(" | "), size: hp(fontSize - 0.5) })], { spacing: { after: 40 } });
  else {
    if (d.headline) header([new TextRun({ text: d.headline, size: hp(fontSize + 1), color: th.bar ? "333333" : undefined })], th.bar ? { indent: { left: 160 } } : {});
    header([new TextRun({ text: contact, size: hp(fontSize - 0.5) })], th.bar ? { indent: { left: 160 } } : {});
  }

  for (const [key, title, extra] of sections(d)) {
    heading(title);
    if (key === "summary") children.push(new Paragraph({ spacing: { before: sp(40) }, children: [new TextRun(d.summary)] }));
    else if (key === "skills") {
      for (const [cat, items] of skillGroups(d)) children.push(new Paragraph({ spacing: { before: sp(20) },
        children: [...(cat ? [new TextRun({ text: `${cat}: `, bold: true })] : []), new TextRun(items.join(", "))] }));
    } else if (HEADERS[key]) {
      for (const item of d[key]) {
        leftRight(...HEADERS[key](item));
        if (item.details) children.push(new Paragraph({ children: [new TextRun(item.details)] }));
        bullets(item.bullets || []);
      }
    } else if (key === "certifications") bullets(d.certifications.map(certText));
    else if (key === "additional") bullets(extra.items);
  }

  const doc = new Document({
    creator: d.name || "", title: `${d.name || ""} Resume`,
    styles: {
      default: { document: { run: { font, size: hp(fontSize), color: "000000" }, paragraph: { spacing: { before: 0, after: 0, line: Math.round(240 * th.lead / 1.25) } } } },
      paragraphStyles: [{ id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font, size: hp(fontSize + 1), bold: true, italics: false, color },
        paragraph: { spacing: { before: sp(160), after: sp(40) }, keepNext: true } }],
    },
    numbering: { config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•",
      alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 317, hanging: 230 } } } }] }] },
    sections: [{ properties: { page: { size: { width: paperOf(d).w, height: paperOf(d).h }, margin: { top: my, bottom: my, left: mx, right: mx } } }, children }],
  });
  return Packer.toBlob(doc);
}

// ---------------------------------------------------------------- PDF

function layoutPdf(d, size) {
  const { jsPDF } = window.jspdf;
  const th = theme(d), face = th.font.pdf, [cr, cg, cb] = rgb(th.color);
  const doc = new jsPDF({ unit: "pt", format: paperOf(d).pdf });
  doc.setProperties({ title: `${d.name || ""} Resume`, author: d.name || "" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const L = th.margin[0] * 72, R = W - L, TOP = th.margin[1] * 72, BOTTOM = H - TOP, width = R - L;
  const lead = size * th.lead, gap = n => n * th.gap;
  let y = TOP;

  const ink = on => on ? doc.setTextColor(cr, cg, cb) : doc.setTextColor(0, 0, 0);
  const font = (bold, s = size) => { doc.setFont(face, bold ? "bold" : "normal"); doc.setFontSize(s); };
  const tw = (t, bold, s = size) => { font(bold, s); return doc.getTextWidth(t); };
  const ensure = h => { if (y + h > BOTTOM) { doc.addPage(); y = TOP; } };
  // word-wrap with a different width for the first line (for "Label: text" lines)
  function wrap(text, firstW, restW, bold = false, s = size) {
    const lines = []; let cur = "", w = firstW;
    for (const word of String(text).split(/\s+/).filter(Boolean)) {
      const t = cur ? cur + " " + word : word;
      if (tw(t, bold, s) <= w || !cur) cur = t;
      else { lines.push(cur); cur = word; w = restW; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }
  const baseline = s => y + s * 0.8;
  function headerLine(text, s, bold, leading, indent = 0) {
    for (const line of wrap(text, width - indent, width - indent, bold, s)) {
      font(bold, s);
      if (th.align === "center") doc.text(line, W / 2, baseline(s), { align: "center" });
      else doc.text(line, L + indent, baseline(s));
      y += leading;
    }
  }
  function paragraph(text, label = null) {
    const lw = label ? tw(label + " ", true) : 0;
    const lines = wrap(text, width - lw, width);
    lines.forEach((line, i) => {
      if (i === 0 && label) { font(true); doc.text(label, L, baseline(size)); }
      font(false); doc.text(line, L + (i === 0 ? lw : 0), baseline(size)); y += lead;
    });
  }
  const bulletLines = b => wrap(b, width - 14, width - 14);
  function bullet(lines) {
    font(false); doc.text("•", L + 3, baseline(size));
    for (const line of lines) { doc.text(line, L + 14, baseline(size)); y += lead; }
  }
  function leftRight(left, right) {
    const lw = left.reduce((s, [t, b]) => s + tw(t, b), 0), rw = right ? tw(right, false) : 0;
    const two = right && lw + rw + 12 > width;
    let x = L;
    for (const [t, b] of left) { font(b); doc.text(t, x, baseline(size)); x += tw(t, b); }
    if (two) y += lead;
    if (right) { font(false); doc.text(right, R, baseline(size), { align: "right" }); }
    y += lead;
    return two;
  }
  const headH = size + 1 + gap(8) + 4;
  function heading(title) {
    y += gap(8);
    const s = size + 1, text = th.caps ? title.toUpperCase() : title.toUpperCase();
    font(true, th.caps ? s - 0.5 : s); ink(true);
    const opts = th.caps ? { charSpace: 0.9 } : {};
    if (th.caps && th.align === "center") doc.text(text, W / 2, baseline(s), { ...opts, align: "center" });
    else doc.text(text, L, baseline(s), opts);
    ink(false);
    y += lead + 1;
    doc.setDrawColor(cr, cg, cb);
    if (th.rule === "double") { doc.setLineWidth(0.45); doc.line(L, y, R, y); doc.line(L, y + 2, R, y + 2); y += 5; }
    else { doc.setLineWidth(th.rule === "accent" ? 1 : 0.6); doc.line(L, y, R, y); y += 3; }
    doc.setDrawColor(0, 0, 0);
  }

  // header block
  const indent = th.bar ? 10 : 0, top = y;
  if (th.bar) ink(true);
  headerLine(d.name || "", size + th.nameUp, true, size + th.nameUp + 3, indent);
  ink(false);
  const contact = contactLine(d);
  if (th.inline) headerLine([d.headline, contact].filter(Boolean).join(" | "), size - 0.5, false, lead, indent);
  else {
    if (d.headline) { if (th.bar) doc.setTextColor(51, 51, 51); headerLine(d.headline, size + 1, false, lead + 1, indent); doc.setTextColor(0, 0, 0); }
    headerLine(contact, size - 0.5, false, lead, indent);
  }
  if (th.bar) { doc.setFillColor(cr, cg, cb); doc.rect(L, top, 3.5, y - top - 3, "F"); }

  for (const [key, title, extra] of sections(d)) {
    // keep each heading with its first line of content
    ensure(headH + lead * 3);
    heading(title);
    if (key === "summary") {
      paragraph(d.summary);
    } else if (key === "skills") {
      for (const [cat, items] of skillGroups(d)) { ensure(lead); y += 1; paragraph(items.join(", "), cat ? `${cat}:` : null); }
    } else if (HEADERS[key]) {
      d[key].forEach((item, i) => {
        const [left, right] = HEADERS[key](item);
        const bl = (item.bullets || []).map(bulletLines);
        // keep the entry header with its first two bullets so it never strands at a page bottom
        const firstH = lead * 2 + (item.details ? lead : 0) + bl.slice(0, 2).reduce((s, l) => s + l.length * lead, 0);
        if (i) y += gap(3);
        ensure(firstH);
        leftRight(left, right);
        if (item.details) paragraph(item.details);
        bl.forEach(lines => { ensure(lines.length * lead); bullet(lines); });
      });
    } else if (key === "certifications" || key === "additional") {
      for (const t of key === "additional" ? extra.items : d.certifications.map(certText)) {
        const lines = bulletLines(t); ensure(lines.length * lead); bullet(lines);
      }
    }
  }
  doc.lastFill = (y - TOP) / (BOTTOM - TOP); // how full the last page is, 0 to 1
  return doc;
}

/** Build the PDF, shrinking the font (to a 9.5pt floor) until it fits max_pages. */
export function buildPdf(d) {
  const maxPages = d.max_pages || 1;
  let size = d.font_size || 10.5, doc;
  for (;;) {
    doc = layoutPdf(d, size);
    if (doc.getNumberOfPages() <= maxPages || size <= 9.5) break;
    size = Math.round((size - 0.25) * 100) / 100;
  }
  const pages = doc.getNumberOfPages();
  return { blob: doc.output("blob"), pages, size, overflow: pages > maxPages, lastFill: doc.lastFill, requested: d.font_size || 10.5 };
}

/**
 * Print-readiness notes for the PDF: a stranded few lines on a last page, text shrunk to fit, or text that's too small to read comfortably.
 * @returns string[]  (empty when the layout is clean)
 */
export function printAdvice({ pages, maxPages = 1, lastFill = 1, size, requested = size }) {
  const notes = [];
  if (pages > 1 && lastFill < 0.2) notes.push(`Only a few lines spill onto page ${pages}. Trim a little to fit on ${pages - 1} page${pages > 2 ? "s" : ""}, or it looks unfinished when printed.`);
  if (pages > maxPages && !(pages > 1 && lastFill < 0.2)) notes.push(`It runs to ${pages} pages, over your ${maxPages}-page target. Cut content rather than shrinking the text.`);
  if (size < requested - 0.01) notes.push(`The text was shrunk from ${requested}pt to ${size}pt to fit. Trimming a few lines keeps it more readable.`);
  if (size < 10) notes.push(`${size}pt is small for print. Aim for 10pt or larger by cutting the least relevant bullets.`);
  return notes;
}

// ---------------------------------------------------------------- cover letter
// d = resume (for the name/contact header), c = {greeting, paragraphs, closing, signature},
// meta = {company, manager, date}. Same fonts and header as the resume so they look like a set.

const longDate = region => new Date().toLocaleDateString(REGIONS[regionOf({ region })].dates, { year: "numeric", month: "long", day: "numeric" });
function coverLines(d, c, meta = {}) {
  const addressee = [meta.manager, meta.company].filter(Boolean);
  return { date: meta.date || longDate(d.region), addressee, greeting: c.greeting, paragraphs: c.paragraphs, closing: c.closing, signature: c.signature || d.name || "" };
}

export function coverText(d, c, meta) {
  const L = coverLines(d, c, meta);
  return [d.name || "", contactLine(d), "", L.date, "", ...L.addressee, ...(L.addressee.length ? [""] : []),
    L.greeting, "", ...L.paragraphs.flatMap(p => [p, ""]), L.closing, L.signature].join("\n").trim() + "\n";
}

export async function buildCoverDocx(d, c, meta, fontSize = 11) {
  const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle } = window.docx;
  const th = theme(d), font = th.font.docx, hp = pt => Math.round(pt * 2), L = coverLines(d, c, meta);
  const head = th.align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT;
  const p = (text, opts = {}) => new Paragraph({ spacing: { after: opts.after ?? 0 }, alignment: opts.align, border: opts.border,
    children: [new TextRun({ text, bold: opts.bold, size: opts.size ? hp(opts.size) : undefined, color: opts.color })] });
  const children = [
    p(d.name || "", { bold: true, size: fontSize + 7, align: head, color: th.bar ? th.color : undefined }),
    p(contactLine(d), { size: fontSize - 1, align: head, after: 360,
      border: { bottom: { style: th.rule === "double" ? BorderStyle.DOUBLE : BorderStyle.SINGLE, size: 6, space: 6, color: th.color } } }),
    p(L.date, { after: 240 }),
    ...L.addressee.map((a, i) => p(a, { after: i === L.addressee.length - 1 ? 240 : 0 })),
    p(L.greeting, { after: 200 }),
    ...L.paragraphs.map(x => p(x, { after: 240, align: AlignmentType.JUSTIFIED })),
    p(L.closing, { after: 480 }),
    p(L.signature),
  ];
  const doc = new Document({ creator: d.name || "", title: `${d.name || ""} Cover Letter`,
    styles: { default: { document: { run: { font, size: hp(fontSize), color: "000000" }, paragraph: { spacing: { line: 312 } } } } },
    sections: [{ properties: { page: { size: { width: paperOf(d).w, height: paperOf(d).h }, margin: { top: 1080, bottom: 1080, left: 1260, right: 1260 } } }, children }] });
  return Packer.toBlob(doc);
}

export function buildCoverPdf(d, c, meta, size = 11) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: paperOf(d).pdf });
  doc.setProperties({ title: `${d.name || ""} Cover Letter`, author: d.name || "" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const Lm = 63, R = W - 63, TOP = 54, BOTTOM = H - 54, width = R - Lm, lead = size * 1.35, L = coverLines(d, c, meta);
  const th = theme(d), [cr, cg, cb] = rgb(th.color), center = th.align === "center";
  let y = TOP;
  const font = (bold, s = size) => { doc.setFont(th.font.pdf, bold ? "bold" : "normal"); doc.setFontSize(s); };
  const line = (t, opts = {}) => {
    font(opts.bold, opts.size || size);
    for (const l of doc.splitTextToSize(String(t), width)) {
      if (y + lead > BOTTOM) { doc.addPage(); y = TOP; }
      doc.text(l, opts.center ? W / 2 : Lm, y + (opts.size || size) * .8, opts.center ? { align: "center" } : undefined);
      y += opts.lead || lead;
    }
  };
  // body paragraphs: justified (each full line's words spread to the margins), with airier leading than the header
  const bodyLead = size * 1.5;
  const body = t => {
    font(false);
    const words = String(t).split(/\s+/).filter(Boolean), rows = [];
    let cur = [];
    for (const wd of words) {
      if (!cur.length || doc.getTextWidth([...cur, wd].join(" ")) <= width) cur.push(wd);
      else { rows.push(cur); cur = [wd]; }
    }
    if (cur.length) rows.push(cur);
    rows.forEach((ws, i) => {
      if (y + bodyLead > BOTTOM) { doc.addPage(); y = TOP; font(false); }
      const natural = ws.reduce((s, wd) => s + doc.getTextWidth(wd), 0);
      const last = i === rows.length - 1;
      const gap = last || ws.length < 2 ? doc.getTextWidth(" ") : (width - natural) / (ws.length - 1);
      let x = Lm;
      ws.forEach(wd => { doc.text(wd, x, y + size * .8); x += doc.getTextWidth(wd) + gap; });
      y += bodyLead;
    });
  };
  if (th.bar) doc.setTextColor(cr, cg, cb);
  line(d.name || "", { bold: true, size: size + 7, center, lead: size + 10 });
  doc.setTextColor(0, 0, 0);
  line(contactLine(d), { size: size - 1, center });
  y += 4; doc.setDrawColor(cr, cg, cb);
  if (th.rule === "double") { doc.setLineWidth(.45); doc.line(Lm, y, R, y); doc.line(Lm, y + 2, R, y + 2); }
  else { doc.setLineWidth(th.rule === "accent" ? 1 : .6); doc.line(Lm, y, R, y); }
  doc.setDrawColor(0, 0, 0); y += 22;
  line(L.date); y += 12;
  L.addressee.forEach(a => line(a)); if (L.addressee.length) y += 12;
  line(L.greeting); y += 8;
  L.paragraphs.forEach(x => { body(x); y += 6; });
  line(L.closing); y += 26;
  line(L.signature);
  return doc.output("blob");
}

export async function renderCover(d, c, meta) {
  await need("jspdf", "docx");
  return { pdf: buildCoverPdf(d, c, meta), docx: await buildCoverDocx(d, c, meta),
    txt: new Blob([coverText(d, c, meta)], { type: "text/plain;charset=utf-8" }), base: baseName(d).replace(/_Resume$/, "_Cover_Letter") };
}

// ---------------------------------------------------------------- interview prep sheet (Word)
export async function buildPrepDocx(title, p, state = {}) {
  await need("docx");
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, LevelFormat, AlignmentType } = window.docx;
  const run = (text, o = {}) => new TextRun({ text, bold: o.bold, italics: o.italics, color: o.color });
  const para = (runs, o = {}) => new Paragraph({ children: Array.isArray(runs) ? runs : [run(runs)], spacing: { after: o.after ?? 60 }, ...(o.bullet ? { numbering: { reference: "b", level: 0 } } : {}), ...(o.heading ? { heading: o.heading } : {}) });
  const kids = [para([run(`Interview prep: ${title}`, { bold: true })], { heading: HeadingLevel.TITLE, after: 200 })];
  p.questions.forEach((q, i) => {
    kids.push(para([run(`${i + 1}. ${q.question}`, { bold: true })], { heading: HeadingLevel.HEADING_2, after: 40 }));
    kids.push(para([run(`${q.category}${q.why ? ` · Why they ask: ${q.why}` : ""}`, { italics: true, color: "555555" })]));
    [["Situation", q.answer.situation], ["Task", q.answer.task], ["Action", q.answer.action], ["Result", q.answer.result]]
      .filter(([, v]) => v).forEach(([k, v]) => kids.push(para([run(`${k}: `, { bold: true }), run(v)])));
    q.talking_points.forEach(t => kids.push(para(t, { bullet: true })));
    if (!q.has_evidence) kids.push(para([run("No direct evidence in your profile: prepare an honest answer.", { italics: true, color: "B42318" })]));
    if (state.notes?.[i]) kids.push(para([run("My notes: ", { bold: true }), run(state.notes[i])]));
    kids.push(para("", { after: 120 }));
  });
  const section = (h, xs) => { if (!xs.length) return; kids.push(para([run(h, { bold: true })], { heading: HeadingLevel.HEADING_1 })); xs.forEach(x => kids.push(para(x, { bullet: true }))); };
  section("Questions to ask them", p.ask_them); section("Focus areas", p.focus_areas); section("Gaps to address", p.gaps);
  const doc = new Document({ title: `Interview prep: ${title}`,
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    numbering: { config: [{ reference: "b", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }] }] },
    sections: [{ properties: { page: { margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } } }, children: kids }] });
  return Packer.toBlob(doc);
}

/** Render all three formats. */
export async function renderAll(d) {
  await need("jspdf", "docx");
  const pdf = buildPdf(d);
  const docx = await buildDocx(d, pdf.size);
  const txt = new Blob([toText(d)], { type: "text/plain;charset=utf-8" });
  return { pdf: pdf.blob, docx, txt, pages: pdf.pages, size: pdf.size, overflow: pdf.overflow, base: baseName(d),
    print: printAdvice({ pages: pdf.pages, maxPages: d.max_pages || 1, lastFill: pdf.lastFill, size: pdf.size, requested: pdf.requested }) };
}
