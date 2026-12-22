// Every request to our server, with safe retries.
import { C, uid } from "./format.js";

// ───────── API ─────────
const httpApi = {
  async me() { return getJSON("/me"); },
  async list() { return (await getJSON("/videos")).videos || []; },
  // Safe to repeat: requestKey makes the server return the same video, never a second one.
  async create(payload) {
    const requestKey = uid() + uid();
    return retry(() => sendJSON("POST", "/videos", { ...payload, requestKey }));
  },
  upload(file, kind, onProgress) { return retry(() => this.uploadOnce(file, kind, onProgress), 3); },
  uploadOnce(file, kind, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      // raw file body
      xhr.open("POST", `${C.apiBase}/uploads?kind=${encodeURIComponent(kind)}&name=${encodeURIComponent(file.name)}`);
      xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let d = {};
        try { d = JSON.parse(xhr.responseText); } catch {}
        xhr.status >= 200 && xhr.status < 300 && d.url ? resolve(d) : reject(Object.assign(new Error(d.error || `Upload failed (${xhr.status})`), { status: xhr.status, data: d }));
      };
      xhr.onerror = () => reject(new Error("Network error"));
      xhr.send(file);
    });
  },
  subscribe(id, onUpdate) {
    // The browser reconnects dropped streams itself; a refused one (server restarting) we reopen.
    let es, timer, fails = 0, stopped = false;
    const open = () => {
      es = new EventSource(`${C.apiBase}/videos/${encodeURIComponent(id)}/stream`, { withCredentials: true });
      es.onmessage = (e) => { fails = 0; try { onUpdate(JSON.parse(e.data)); } catch {} };
      es.onerror = () => {
        if (stopped || es.readyState !== EventSource.CLOSED) return;
        timer = setTimeout(open, Math.min(30000, 2000 * 2 ** fails++));
      };
    };
    open();
    return () => { stopped = true; clearTimeout(timer); es.close(); };
  },
  downloadHref(v) { return `${C.apiBase}/videos/${encodeURIComponent(v.id)}/download`; },
  async history() { return getJSON("/history"); },
  remove(id) { return sendJSON("DELETE", `/videos/${encodeURIComponent(id)}`); },
};
// Repeats a call after connection problems or while the server restarts.
// Clear answers from our server (wrong password, no credits left, paused…) are never repeated.
async function retry(fn, tries = 4) {
  for (let n = 1; ; n++) {
    try { return await fn(); }
    catch (e) {
      const answered = e.data?.error && e.status !== 500 && e.status !== 409;
      const again = !e.status || e.status >= 500 || e.status === 409;
      if (n >= tries || answered || !again) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (n - 1)));
    }
  }
}
function getJSON(path) {
  return retry(async () => {
    const r = await fetch(C.apiBase + path, { credentials: "include" });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return r.json();
  });
}
async function sendJSON(method, path, body) {
  const r = await fetch(C.apiBase + path, {
    method, credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `HTTP ${r.status}`), { status: r.status, data: d });
  return d;
}

export { httpApi, sendJSON };
