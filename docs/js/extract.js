// Extract plain text from uploaded resumes (PDF, DOCX, TXT, MD) in the browser.
import { need } from "./lazy.js?v=1.36.0-dev";

let pdfjs = null;
async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = await import("../vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
  }
  return pdfjs;
}

async function pdfText(buf) {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    let line = "", out = [];
    for (const item of content.items) {
      line += item.str;
      if (item.hasEOL) { out.push(line); line = ""; }
    }
    if (line) out.push(line);
    pages.push(out.join("\n"));
  }
  return pages.join("\n\n");
}

export async function extractText(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext === "pdf") return pdfText(new Uint8Array(await file.arrayBuffer()));
  if (ext === "docx") { await need("mammoth"); return (await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value; }
  if (ext === "txt" || ext === "md") return file.text();
  throw new Error("Upload a PDF, DOCX, TXT, or MD file.");
}

// exposed for in-browser self-tests of rendered PDFs
export { pdfText };
