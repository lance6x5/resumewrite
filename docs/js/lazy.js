// Load the big third-party libraries (about 1.8 MB together) only when a feature needs them,
// instead of on every page load. Each is fetched once; later calls reuse it.

const LIBS = {
  jspdf: { src: "vendor/jspdf.umd.min.js", global: "jspdf" },      // PDF building
  docx: { src: "vendor/docx.iife.js", global: "docx" },             // Word building
  mammoth: { src: "vendor/mammoth.browser.min.js", global: "mammoth" }, // reading uploaded .docx files
};
const pending = {};

/** Resolve once every named library is available on window. */
export function need(...names) {
  return Promise.all(names.map(name => {
    const lib = LIBS[name];
    if (typeof window === "undefined" || window[lib.global]) return null;
    return pending[name] ||= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = new URL(`../${lib.src}`, import.meta.url).href;
      s.onload = () => resolve();
      s.onerror = () => { delete pending[name]; s.remove(); reject(new Error(`Couldn't load the ${name} component. Check your connection and try again.`)); };
      document.head.appendChild(s);
    });
  }));
}

/** Warm up the PDF and Word builders in the background once the page is idle, so the first preview is still instant. */
export function preload() {
  const go = () => need("jspdf", "docx").catch(() => {});
  if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 1500);
}
