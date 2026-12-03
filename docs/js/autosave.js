// Auto-save a backup to a file on the user's computer (File System Access API: Chrome and Edge on desktop).
// The file handle is remembered in IndexedDB; browsers ask for permission again in each new session.

export const supported = typeof window.showSaveFilePicker === "function";

const DB = "resumewrite-autosave", STORE = "kv";
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result); tx.onerror = () => reject(tx.error);
    };
  });
}
const getHandle = () => idb("readonly", s => s.get("handle")).catch(() => null);
const setHandle = h => idb("readwrite", s => h ? s.put(h, "handle") : s.delete("handle"));

/** Ask the user where to save (needs a click). Returns the file name. */
export async function link() {
  const h = await window.showSaveFilePicker({ suggestedName: "resumewrite-autosave.json",
    types: [{ description: "ResumeWrite backup", accept: { "application/json": [".json"] } }] });
  await setHandle(h);
  return h.name;
}
export const unlink = () => setHandle(null);

/** Current state: "off" | "needs-permission" | "on" (+ file name). ask=true may show a browser prompt (needs a click). */
export async function status(ask = false) {
  if (!supported) return { state: "unsupported" };
  const h = await getHandle();
  if (!h) return { state: "off" };
  const opts = { mode: "readwrite" };
  let p = await h.queryPermission(opts);
  if (p !== "granted" && ask) p = await h.requestPermission(opts);
  return { state: p === "granted" ? "on" : "needs-permission", name: h.name };
}

/** Write the backup text; returns false when not linked or not permitted. */
export async function write(text) {
  const h = await getHandle();
  if (!h || (await h.queryPermission({ mode: "readwrite" })) !== "granted") return false;
  const w = await h.createWritable();
  await w.write(text); await w.close();
  return true;
}
