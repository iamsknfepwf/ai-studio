// Shared helpers: page lookups, dates, money, icons and small messages.

const C = window.STUDIO_CONFIG;
const ACTIVE = ["queued", "waiting", "queuing", "generating"];
const DAY = 86400000;

const { MODELS, BASE, applyRates, applyCatalog } = window.StudioModels;
const D = window.StudioDuration;
// The server's clock, as seen from this computer. Credit end times and countdowns use it,
// so a wrong clock on the admin's computer can't shift them.
let clockSkew = 0;
const setServerClock = (skew) => { if (Number.isFinite(skew)) clockSkew = skew; };
const serverNow = () => Date.now() + clockSkew;
const clockSkewMs = () => clockSkew;
// A moment in the admin's own time zone, with the zone shown, e.g. "Mon 22 Dec, 16:57:03 GMT+5"
const fmtWhen = (ms) => new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
const API_PER_CREDIT = StudioForecast.API_PER_CREDIT; // one customer credit covers at most this many kie.ai credits

// ───────── helpers ─────────
const modelOf = (v) => MODELS[v.model] || MODELS.studio;
const isImage = (v) => modelOf(v).kind === "image";
const hasCredits = (u) => !!u.credits && !u.credits.expired;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const now = () => Date.now();
const isActive = (v) => ACTIVE.includes(v.status);
const n0 = (n) => Math.round(n || 0).toLocaleString();
const money = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 3 : 2 }).format(n || 0);
const compact = (n) => Math.abs(n) >= 10000 ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n) : n0(n);
function fmtDT(ms, withSec = true) {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(undefined, { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", ...(withSec ? { second: "2-digit" } : {}) });
}
const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const fmtTime = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
function fmtDur(ms) {
  if (ms == null || ms < 0 || isNaN(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
function ago(ms) {
  if (!ms) return "never";
  const s = Math.round((now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < DAY / 1000) return `${Math.floor(s / 3600)}h ago`;
  const d = Math.floor(s / 86400);
  return d < 30 ? `${d}d ago` : fmtDate(ms);
}
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const initials = (name) => (name || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const AV = ["#2563eb", "#7c3aed", "#db2777", "#0d9488", "#c2410c", "#4f46e5", "#0891b2", "#9333ea"];
const avColor = (id) => AV[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];
function toast(msg, type = "") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<i></i><span>${esc(msg)}</span>`;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, 3400);
}
const ICONS = {
  warn: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>`,
  ok: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>`,
  dl: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4v6h6"/><path d="M20 20v-6h-6"/><path d="M5.5 15a7 7 0 0 0 12.4 2M18.5 9A7 7 0 0 0 6.1 7"/></svg>`,
  search: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  video: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/></svg>`,
};

export { D, fmtWhen, setServerClock, serverNow, clockSkewMs, C, DAY, MODELS, BASE, applyRates, applyCatalog, API_PER_CREDIT, modelOf, isImage, hasCredits, $, $$, esc, now, isActive, n0, money, compact, fmtDT, fmtDate, fmtTime, fmtDur, ago, dayKey, startOfDay, initials, avColor, toast, ICONS };
