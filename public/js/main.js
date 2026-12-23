// Starts the customer page and keeps it up to date.
import { C, isActive, toast } from "./core/format.js";
import { M, state, els } from "./core/state.js";
import { isExpired, expiresText, renderGallery, upsertVideo, track } from "./features/gallery.js";
import { site, applySite } from "./core/site.js";
import { syncPrompt } from "./features/prompt.js";
import { renderRefs } from "./features/references.js";
import { setModel, setDuration, loadChoices } from "./features/options.js";
import { refreshMe, showAuth } from "./features/account.js";
import "./features/history.js";

// If a hidden file link can't load (the media service's daily limit, an outage), ask our server for it instead.
document.addEventListener("error", (e) => {
  const el = e.target;
  if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement) || el.dataset.fb || !/\/f\/[\w-]{20,}/.test(el.currentSrc || el.src || "")) return;
  const id = el.closest("[data-id]")?.dataset.id; if (!id) return;
  el.dataset.fb = "1"; el.src = `${C.apiBase}/videos/${encodeURIComponent(id)}/file`;
}, true);

// expiry countdowns, once a minute
setInterval(() => {
  let changed = false;
  for (const v of state.videos) {
    if (v.status !== "completed" || !v.expiresAt) continue;
    const el = els.gallery.querySelector(`.card[data-id="${CSS.escape(v.id)}"] [data-expires]`);
    if (el) el.textContent = expiresText(v);
    if (isExpired(v) && !v._expiredShown) { v._expiredShown = true; changed = true; }
  }
  if (changed) renderGallery();
}, 30000);

// Safety net if live updates are interrupted: re-read running videos now and then,
// and straight away when the internet comes back or the tab is opened again.
async function resync() {
  if (!state.videos.some(isActive)) return;
  try { (await state.api.list()).forEach((v) => { const old = state.videos.find((x) => x.id === v.id); if (!old || isActive(old)) { upsertVideo(v); track(v); } }); } catch {}
}
setInterval(resync, 20000);
addEventListener("online", resync);
document.addEventListener("visibilitychange", () => { if (!document.hidden) resync(); });

async function loadAll() {
  try {
    state.videos = await state.api.list();
  } catch (err) {
    console.error("Could not load videos:", err);
    if (err.status === 401) return showAuth();
    toast("Couldn't load your work", "err");
  }
  renderGallery();
  state.videos.filter(isActive).forEach(track);
  refreshMe(); listen();
}

// The server says "changed" the moment the owner saves something in admin.
let live = null;
function listen() {
  if (live && live.readyState !== EventSource.CLOSED) return;
  live = new EventSource(`${C.apiBase}/live`, { withCredentials: true });
  // a short random wait, so many open pages don't all ask in the same instant
  live.onmessage = () => setTimeout(refreshMe, Math.random() * 500);
}

// ═════════ Init ═════════
async function init() {
  applySite();
  els.ideas.addEventListener("click", (e) => {
    const b = e.target.closest("[data-idea]"); if (!b) return;
    els.prompt.value = site.ideas[Number(b.dataset.idea)]; syncPrompt(); els.prompt.focus();
  });

  loadChoices();
  setModel(...(state.savedModel || [window.STUDIO_START.defaultModel]));
  if (M.duration && !state.hadChoices) setDuration(M.duration.default);
  syncPrompt();
  renderRefs();

  await loadAll();
  // Safety net if the live line drops: look once a minute, and open the line again
  setInterval(() => { if (state.me && !document.hidden) { refreshMe(); listen(); } }, 60000);
}
init();

export { loadAll };
