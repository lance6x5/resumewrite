// ResumeWrite service worker: offline support and clean updates.
// CACHE changes with every release (scripts/release.py updates it), which installs a fresh copy and drops the old one.
const CACHE = "resumewrite-1.38.0";

// the app shell; requests carry ?v= tags, so offline lookups ignore the query string
const SHELL = ["./", "index.html", "app.css", "fx.css", "features.css", "motion.css", "manifest.webmanifest", "changelog.md",
  "js/app.js", "js/ai.js", "js/ats.js", "js/render.js", "js/extract.js", "js/store.js", "js/lexicon.js", "js/sample.js", "js/fx.js",
  "js/version.js", "js/privacy.js", "js/autosave.js", "js/insights.js", "js/wins.js", "js/lazy.js", "js/tour.js", "js/honesty.js", "js/advice.js", "js/linkedin.js", "js/targets.js", "js/icons.js", "js/sendcheck.js",
  "vendor/jspdf.umd.min.js", "vendor/docx.iife.js", "vendor/mammoth.browser.min.js", "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs",
  "icons/icon-192.png", "icons/icon-512.png",
  "fonts/geologica-latin-400-normal.woff2", "fonts/geologica-latin-500-normal.woff2", "fonts/geologica-latin-600-normal.woff2",
  "fonts/newsreader-latin-600-normal.woff2"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); // best effort: a missing file shouldn't block install
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("resumewrite-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// the page asks the waiting worker to take over when the user clicks "Reload"
self.addEventListener("message", e => { if (e.data === "skip-waiting") self.skipWaiting(); });

const AI_HOSTS = /api\.anthropic\.com|generativelanguage\.googleapis\.com|api\.groq\.com|openrouter\.ai/;

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || AI_HOSTS.test(url.host)) return; // AI calls always go to the network, never cached

  // the page itself: network first (so new releases show up), cached copy when offline
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put("index.html", copy)); return r; })
      .catch(() => caches.match("index.html", { ignoreSearch: true })));
    return;
  }
  // our own files and pinned CDN builds: cache first (URLs are versioned), fall back to any cached version offline
  const ours = url.origin === location.origin, cdn = /cdn\.jsdelivr\.net/.test(url.host);
  if (!ours && !cdn) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req);
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") c.put(req, r.clone());
      return r;
    } catch (err) {
      const any = ours && await c.match(req, { ignoreSearch: true });
      if (any) return any;
      throw err;
    }
  }));
});
