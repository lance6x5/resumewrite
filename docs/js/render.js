// Render resume JSON into ATS-friendly DOCX, PDF, and TXT, entirely in the browser.
// ATS rules: single column, no tables/text boxes/images/headers/footers, standard headings,
// real Word bullets, standard fonts, contact info in the body, selectable PDF text.

const SECTION_TITLES = {
  summary: "Professional Summary", skills: "Skills", experience: "Professional Experience",
  projects: "Projects", education: "Education", certifications: "Certifications",
};
const DEFAULT_ORDER = ["summary", "skills", "experience", "projects", "education", "certifications", "additional"];
const DASH = "–";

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

// ---------------------------------------------------------------- DOCX

export async function buildDocx(d, fontSize = 10.5) {
  const { Document, Packer, Paragraph, TextRun, Tab, TabStopType, AlignmentType, BorderStyle, HeadingLevel, LevelFormat } = window.docx;
  const font = d.font_docx || "Calibri";
  const hp = pt => Math.round(pt * 2); // half-points
  const contentWidth = 12240 - 2 * 1008; // letter width minus 0.7" margins, in twips
  const children = [];
  const centered = (text, size, bold = false) => children.push(new Paragraph({
    alignment: AlignmentType.CENTER, children: [new TextRun({ text, size: hp(size), bold })] }));
  const leftRight = (left, right) => children.push(new Paragraph({
    spacing: { before: 80 }, keepNext: true,
    tabStops: [{ type: TabStopType.RIGHT, position: contentWidth }],
    children: [...left.map(([text, bold]) => new TextRun({ text, bold })), ...(right ? [new TextRun({ children: [new Tab(), right] })] : [])],
  }));
  const bullets = items => items.forEach(b => children.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun(b)] })));
  const heading = title => children.push(new Paragraph({
    heading: HeadingLevel.HEADING_1, children: [new TextRun(title.toUpperCase())],
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 1, color: "000000" } } }));

  centered(d.name || "", fontSize + 8, true);
  if (d.headline) centered(d.headline, fontSize + 1);
  centered(contactLine(d), fontSize - 0.5);

  for (const [key, title, extra] of sections(d)) {
    heading(title);
    if (key === "summary") children.push(new Paragraph({ spacing: { before: 40 }, children: [new TextRun(d.summary)] }));
    else if (key === "skills") {
      for (const [cat, items] of skillGroups(d)) children.push(new Paragraph({ spacing: { before: 20 },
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
      default: { document: { run: { font, size: hp(fontSize), color: "000000" }, paragraph: { spacing: { before: 0, after: 0, line: 240 } } } },
      paragraphStyles: [{ id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font, size: hp(fontSize + 1), bold: true, italics: false, color: "000000" },
        paragraph: { spacing: { before: 160, after: 40 }, keepNext: true } }],
    },
    numbering: { config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•",
      alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 317, hanging: 230 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 864, bottom: 864, left: 1008, right: 1008 } } }, children }],
  });
  return Packer.toBlob(doc);
}

// ---------------------------------------------------------------- PDF

function layoutPdf(d, size) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setProperties({ title: `${d.name || ""} Resume`, author: d.name || "" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const L = 50.4, R = W - 50.4, TOP = 43.2, BOTTOM = H - 43.2, width = R - L;
  const lead = size * 1.25;
  let y = TOP;

  const font = (bold, s = size) => { doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(s); };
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
  function centered(text, s, bold, leading) {
    for (const line of wrap(text, width, width, bold, s)) {
      font(bold, s); doc.text(line, W / 2, baseline(s), { align: "center" }); y += leading;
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
  const headH = size + 1 + 8 + 4;
  function heading(title) {
    y += 8;
    font(true, size + 1); doc.text(title.toUpperCase(), L, baseline(size + 1));
    y += lead + 1;
    doc.setLineWidth(0.6); doc.line(L, y, R, y); y += 3;
  }

  centered(d.name || "", size + 8, true, size + 11);
  if (d.headline) centered(d.headline, size + 1, false, lead + 1);
  centered(contactLine(d), size - 0.5, false, lead);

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
        if (i) y += 3;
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
  return { blob: doc.output("blob"), pages, size, overflow: pages > maxPages };
}

// ---------------------------------------------------------------- cover letter
// d = resume (for the name/contact header), c = {greeting, paragraphs, closing, signature},
// meta = {company, manager, date}. Same fonts and header as the resume so they look like a set.

const longDate = () => new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
function coverLines(d, c, meta = {}) {
  const addressee = [meta.manager, meta.company].filter(Boolean);
  return { date: meta.date || longDate(), addressee, greeting: c.greeting, paragraphs: c.paragraphs, closing: c.closing, signature: c.signature || d.name || "" };
}

export function coverText(d, c, meta) {
  const L = coverLines(d, c, meta);
  return [d.name || "", contactLine(d), "", L.date, "", ...L.addressee, ...(L.addressee.length ? [""] : []),
    L.greeting, "", ...L.paragraphs.flatMap(p => [p, ""]), L.closing, L.signature].join("\n").trim() + "\n";
}

export async function buildCoverDocx(d, c, meta, fontSize = 11) {
  const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle } = window.docx;
  const font = d.font_docx || "Calibri", hp = pt => Math.round(pt * 2), L = coverLines(d, c, meta);
  const p = (text, opts = {}) => new Paragraph({ spacing: { after: opts.after ?? 0 }, alignment: opts.align, border: opts.border,
    children: [new TextRun({ text, bold: opts.bold, size: opts.size ? hp(opts.size) : undefined })] });
  const children = [
    p(d.name || "", { bold: true, size: fontSize + 7, align: AlignmentType.CENTER }),
    p(contactLine(d), { size: fontSize - 1, align: AlignmentType.CENTER, after: 360,
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 6, color: "000000" } } }),
    p(L.date, { after: 240 }),
    ...L.addressee.map((a, i) => p(a, { after: i === L.addressee.length - 1 ? 240 : 0 })),
    p(L.greeting, { after: 200 }),
    ...L.paragraphs.map(x => p(x, { after: 200 })),
    p(L.closing, { after: 480 }),
    p(L.signature),
  ];
  const doc = new Document({ creator: d.name || "", title: `${d.name || ""} Cover Letter`,
    styles: { default: { document: { run: { font, size: hp(fontSize), color: "000000" }, paragraph: { spacing: { line: 264 } } } } },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1080, bottom: 1080, left: 1260, right: 1260 } } }, children }] });
  return Packer.toBlob(doc);
}

export function buildCoverPdf(d, c, meta, size = 11) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setProperties({ title: `${d.name || ""} Cover Letter`, author: d.name || "" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const Lm = 63, R = W - 63, TOP = 54, BOTTOM = H - 54, width = R - Lm, lead = size * 1.35, L = coverLines(d, c, meta);
  let y = TOP;
  const font = (bold, s = size) => { doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(s); };
  const line = (t, opts = {}) => {
    font(opts.bold, opts.size || size);
    for (const l of doc.splitTextToSize(String(t), width)) {
      if (y + lead > BOTTOM) { doc.addPage(); y = TOP; }
      doc.text(l, opts.center ? W / 2 : Lm, y + (opts.size || size) * .8, opts.center ? { align: "center" } : undefined);
      y += opts.lead || lead;
    }
  };
  line(d.name || "", { bold: true, size: size + 7, center: true, lead: size + 10 });
  line(contactLine(d), { size: size - 1, center: true });
  y += 4; doc.setLineWidth(.6); doc.line(Lm, y, R, y); y += 22;
  line(L.date); y += 12;
  L.addressee.forEach(a => line(a)); if (L.addressee.length) y += 12;
  line(L.greeting); y += 8;
  L.paragraphs.forEach(x => { line(x); y += 8; });
  line(L.closing); y += 26;
  line(L.signature);
  return doc.output("blob");
}

export async function renderCover(d, c, meta) {
  return { pdf: buildCoverPdf(d, c, meta), docx: await buildCoverDocx(d, c, meta),
    txt: new Blob([coverText(d, c, meta)], { type: "text/plain;charset=utf-8" }), base: baseName(d).replace(/_Resume$/, "_Cover_Letter") };
}

// ---------------------------------------------------------------- interview prep sheet (Word)
export async function buildPrepDocx(title, p, state = {}) {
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
  const pdf = buildPdf(d);
  const docx = await buildDocx(d, pdf.size);
  const txt = new Blob([toText(d)], { type: "text/plain;charset=utf-8" });
  return { pdf: pdf.blob, docx, txt, pages: pdf.pages, size: pdf.size, overflow: pdf.overflow, base: baseName(d) };
}
