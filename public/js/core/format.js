// Shared helpers: page lookups, dates, sizes, numbers and small messages.

const C = window.STUDIO_CONFIG;
const { MODELS, quote, applyRates, applyCatalog } = window.StudioModels;
applyCatalog(window.STUDIO_START.catalog); // the owner's names for the models

const KINDS = ["image", "video", "audio"];
const LABEL = { image: "Image", video: "Video", audio: "Audio" };
const ACTIVE = ["queued", "waiting", "queuing", "generating"];

// ───────── helpers ─────────
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => Date.now();
const isActive = (v) => ACTIVE.includes(v.status);

function fmtDateTime(ms) {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}
function fmtDur(ms) {
  if (ms == null || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return r ? `${m}m ${r}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}
function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function fmtBytes(b) {
  if (!b) return "0 B";
  const u = ["B", "KB", "MB", "GB"]; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`;
}
const fmtN = (n) => Number(n || 0).toLocaleString();
const fmtCredits = (n) => `${fmtN(n)} credit${n === 1 ? "" : "s"}`;
const modelOf = (v) => MODELS[v.model] || MODELS.studio;
const qualityOf = (v) => { const id = v.quality || "720p"; return modelOf(v).qualities.find((q) => q.id === id)?.label || id; }; // the owner's label
const noun = (v) => modelOf(v).kind; // "video" or "image"
const Noun = (v) => (noun(v) === "image" ? "Image" : "Video");

function toast(msg, type = "") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<i></i><span>${esc(msg)}</span>`;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, 3600);
}

function ratioBox(r) {
  if (!/^\d+:\d+$/.test(r)) return `<i class="auto"></i>`;
  const [w, h] = r.split(":").map(Number);
  const k = 15 / Math.max(w, h);
  return `<i style="width:${Math.max(6, Math.round(w * k))}px;height:${Math.max(6, Math.round(h * k))}px"></i>`;
}
const ratioCss = (v) => {
  if (v.width && v.height) return `${v.width} / ${v.height}`;
  return /^\d+:\d+$/.test(v.ratio) ? v.ratio.replace(":", " / ") : "16 / 9";
};

export { C, MODELS, quote, applyRates, applyCatalog, KINDS, LABEL, $, $$, esc, uid, now, isActive, fmtDateTime, fmtDur, fmtElapsed, fmtBytes, fmtN, fmtCredits, modelOf, qualityOf, noun, Noun, toast, ratioBox, ratioCss };
