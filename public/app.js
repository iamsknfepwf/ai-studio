/* ─────────────────────────────────────────────────────────────
   Studio — customer app (talks only to our own backend)
   Plain JS, no build step. Models and prices: models.js.
   ───────────────────────────────────────────────────────────── */
(() => {
"use strict";

const C = window.STUDIO_CONFIG;
const { MODELS, quote, applyRates } = window.StudioModels;
let M = MODELS.studio; // the model picked right now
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
function fmtClock(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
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
const noun = (v) => modelOf(v).kind; // "video" or "image"
const Noun = (v) => (noun(v) === "image" ? "Image" : "Video");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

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

// ───────── credits ─────────
// The server takes credits off when something starts and returns them if it fails.
const creditsEnded = () => !!state.me?.creditsEndAt && (state.me.creditsExpired || now() >= state.me.creditsEndAt);
const creditsLeft = () => (!state.me || creditsEnded() ? 0 : state.me.creditsLeft);
function price() {
  const secs = state.refs.video.map((r) => r.seconds ?? r.duration ?? 0);
  return quote({ model: M.id, quality: state.quality, duration: state.duration, images: state.refs.image.length, videoSeconds: secs });
}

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

// ───────── state ─────────
const state = {
  api: httpApi,
  videos: [],
  filter: "all",
  search: "",
  quality: M.defaultQuality,
  planKey: null,
  ratio: M.defaultRatio,
  duration: M.duration.default,
  refs: { image: [], video: [], audio: [] },
  continueFrom: null,
  me: null,
  generating: false,
  skipMentionCheck: false,
};
const subs = new Map(); // video id -> unsubscribe

// ───────── elements ─────────
const els = {
  gallery: $("#gallery"), empty: $("#emptyState"), noResults: $("#noResults"), ideas: $("#ideas"),
  prompt: $("#prompt"), hl: $("#promptHl"), menu: $("#mentionMenu"),
  refs: $("#refs"), fileInput: $("#fileInput"), composer: $("#composer"),
  modelBtn: $("#modelBtn"), modelPop: $("#modelPop"), modelLabel: $("#modelLabel"),
  ratioBtn: $("#ratioBtn"), ratioPop: $("#ratioPop"), ratioIcon: $("#ratioIcon"), ratioLabel: $("#ratioLabel"),
  durBtn: $("#durBtn"), durPop: $("#durPop"), durLabel: $("#durLabel"), durValue: $("#durValue"),
  durRange: $("#durRange"), durPresets: $("#durPresets"),
  estimate: $("#estimate"), generate: $("#generateBtn"), hint: $("#composerHint"),
  continueBar: $("#continueBar"), continueThumb: $("#continueThumb"),
  modal: $("#modal"), balance: $("#balanceValue"), search: $("#search"),
};

// ═════════ Gallery ═════════
function counts() {
  const c = { all: state.videos.length, active: 0, completed: 0, failed: 0 };
  for (const v of state.videos) {
    if (isActive(v)) c.active++; else if (v.status === "completed") c.completed++; else if (v.status === "failed") c.failed++;
  }
  return c;
}
function visibleVideos() {
  const q = state.search.trim().toLowerCase();
  return state.videos.filter((v) => {
    if (state.filter === "active" && !isActive(v)) return false;
    if (state.filter === "completed" && v.status !== "completed") return false;
    if (state.filter === "failed" && v.status !== "failed") return false;
    return !q || v.prompt.toLowerCase().includes(q);
  });
}
function stageText(v) {
  if (v.attempt > 1 && v.status !== "generating") return `Trying again (${v.attempt} of ${v.maxAttempts})`;
  return { queued: "Sending…", waiting: "Waiting in line", queuing: "Starting soon", generating: "Generating" }[v.status] || "";
}
function progressOf(v) {
  if (v.status === "completed") return 100;
  if (v.status === "queued") return 1;
  if (v.status === "waiting") return 3;
  if (v.status === "queuing") return 6;
  if (v.status === "generating") {
    const start = v.timestamps.startedAt || v.timestamps.submittedAt || v.timestamps.requestedAt;
    const typical = (v.typicalSeconds || 120) ;
    return Math.min(95, Math.round(8 + ((now() - start) / 1000 / typical) * 87));
  }
  return 0;
}

const ICON = {
  download: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/></svg>`,
  cont: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h12m0 0-5-5m5 5-5 5"/><path d="M20 5v14"/></svg>`,
  reuse: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4v6h6"/><path d="M20 20v-6h-6"/><path d="M5.5 15a7 7 0 0 0 12.4 2M18.5 9A7 7 0 0 0 6.1 7"/></svg>`,
  image: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>`,
  video: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/></svg>`,
  audio: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>`,
};

function refChips(v) {
  const r = v.references || {};
  return KINDS.map((k) => {
    const n = (r[k + "s"] || []).length;
    return n ? `<span class="chip">${ICON[k]}${n}</span>` : "";
  }).join("");
}
function durText(v) {
  if (v.actualDuration) return `${v.actualDuration}s`;
  return v.duration > 0 ? `${v.duration}s` : "Auto";
}

function cardInner(v) {
  let media;
  if (isActive(v)) {
    const pct = progressOf(v);
    media = `<div class="gen">
      <div class="gen-pct" data-pct>${pct}%</div>
      <div class="gen-bar"><span data-bar style="width:${pct}%"></span></div>
      <div class="gen-stage" data-stage>${esc(stageText(v))}</div>
      <div class="gen-time" data-elapsed>${fmtElapsed(now() - v.timestamps.requestedAt)}</div></div>`;
  } else if (v.status === "failed") {
    media = `<div class="fail"><span class="fail-icon">${ICON.alert}</span><b>This ${noun(v)} couldn't be made</b>
      <span>${v.credits ? "Your credits were returned." : "You weren't charged."}</span></div>`;
  } else if (isExpired(v)) {
    media = `<div class="expired"><b>Expired</b><span>${Noun(v)}s stay available for ${keepText()} after they're ready. Download them right away next time.</span></div>`;
  } else if (v.videoUrl && noun(v) === "image") {
    media = `<img src="${esc(v.videoUrl)}" alt="" loading="lazy" data-result>`;
  } else if (v.videoUrl) {
    media = `<video src="${esc(v.videoUrl)}" muted loop playsinline preload="metadata"></video>`;
  } else media = "";
  const statusClass = isActive(v) ? "s-active" : `s-${v.status}`;
  const statusText = isActive(v) ? stageText(v) : v.status === "completed" ? (isExpired(v) ? "Expired" : "Ready") : "Failed";
  const expChip = v.status === "completed" && !isExpired(v) && v.expiresAt ? `<span class="chip expiring" data-expires="${v.expiresAt}">${esc(expiresText(v))}</span>` : "";
  const actions = v.status === "completed" && !isExpired(v) ? `
    <div class="card-actions">
      <button class="card-action" data-act="download" title="Download">${ICON.download}</button>
      ${modelOf(v).canContinue ? `<button class="card-action" data-act="continue" title="Continue this video">${ICON.cont}</button>` : ""}
    </div>` : v.status === "failed" ? `
    <div class="card-actions"><button class="card-action" data-act="reuse" title="Try again with this prompt">${ICON.reuse}</button></div>` : "";
  return `
    <div class="card-media" style="aspect-ratio:${ratioCss(v)}">${media}</div>
    <div class="card-overlay">
      <div class="card-top">
        <span class="status-pill ${statusClass}"><i></i>${esc(statusText)}</span>
        <span class="card-meta">${expChip}<span class="chip">${esc(noun(v) === "image" ? v.quality : durText(v))}</span></span>
      </div>
      <div class="card-bottom">
        <div class="card-prompt">${esc(v.prompt)}</div>
        <div class="card-meta" style="justify-content:space-between">
          <span class="card-meta"><span class="chip">${esc(v.ratio === "auto" ? "Auto" : v.ratio)}</span>${refChips(v)}</span>
          ${actions}
        </div>
      </div>
    </div>`;
}

const cardKey = (v) => `${v.status}|${v.attempt || 1}|${v.videoUrl || ""}|${v.width || ""}|${isExpired(v) ? "x" : ""}`;

// Finished videos stay available for a set time (admin setting), then expire.
const isExpired = (v) => v.status === "completed" && (v.expired || (v.expiresAt && now() > v.expiresAt));
const keepText = () => { const m = state.me?.keepMinutes || 60; return m % 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`; };
function expiresText(v) {
  const ms = v.expiresAt - now();
  if (ms <= 0) return "Expired";
  const m = Math.ceil(ms / 60000);
  return m >= 60 ? `Expires in ${Math.floor(m / 60)}h ${m % 60}m` : `Expires in ${m}m`;
}
function renderGallery() {
  const c = counts();
  for (const k of Object.keys(c)) { const el = $(`[data-count="${k}"]`); if (el) el.textContent = c[k]; }

  const list = visibleVideos();
  els.empty.hidden = state.videos.length > 0;
  els.noResults.hidden = !(state.videos.length > 0 && list.length === 0);

  const existing = new Map($$(".card", els.gallery).map((el) => [el.dataset.id, el]));
  let prev = null;
  for (const v of list) {
    let el = existing.get(v.id);
    if (!el) {
      el = document.createElement("article");
      el.className = "card";
      el.dataset.id = v.id;
      el.tabIndex = 0;
      el.setAttribute("aria-label", v.prompt.slice(0, 80));
    }
    existing.delete(v.id);
    const key = cardKey(v);
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.innerHTML = cardInner(v);
      el.classList.toggle("is-active", isActive(v));
      el.classList.toggle("is-failed", v.status === "failed");
      // Landscape videos take two columns so they aren't tiny next to portrait ones.
      const landscape = v.width && v.height ? v.width / v.height > 1.2 : ["16:9", "21:9", "4:3", "3:2"].includes(v.ratio) || (v.ratio === "auto" && noun(v) === "video");
      el.classList.toggle("wide", landscape);
    }
    const want = prev ? prev.nextSibling : els.gallery.firstChild;
    if (el !== want) els.gallery.insertBefore(el, want);
    prev = el;
  }
  existing.forEach((el) => el.remove());
}

// live counters without re-rendering videos
setInterval(() => {
  for (const v of state.videos) {
    if (!isActive(v)) continue;
    const el = els.gallery.querySelector(`.card[data-id="${CSS.escape(v.id)}"]`);
    if (el) {
      const pct = progressOf(v);
      const p = el.querySelector("[data-pct]"), b = el.querySelector("[data-bar]"), t = el.querySelector("[data-elapsed]");
      if (p) p.textContent = pct + "%";
      if (b) b.style.width = pct + "%";
      if (t) t.textContent = fmtElapsed(now() - v.timestamps.requestedAt);
    }
  }
  if (modalId) { const v = state.videos.find((x) => x.id === modalId); if (v && isActive(v)) renderModal(v, true); }
}, 1000);

// Images don't report their size: take it from the picture itself, so it isn't cropped.
els.gallery.addEventListener("load", (e) => {
  if (!e.target.matches?.("img[data-result]")) return;
  const v = state.videos.find((x) => x.id === e.target.closest(".card").dataset.id);
  if (!v || v.width) return;
  v.width = e.target.naturalWidth; v.height = e.target.naturalHeight;
  e.target.closest(".card-media").style.aspectRatio = ratioCss(v);
}, true);

// hover-to-play
els.gallery.addEventListener("mouseover", (e) => {
  const vid = e.target.closest(".card")?.querySelector("video");
  if (vid && vid.paused) vid.play().catch(() => {});
});
els.gallery.addEventListener("mouseout", (e) => {
  const card = e.target.closest(".card");
  if (card && !card.contains(e.relatedTarget)) { const vid = card.querySelector("video"); if (vid) { vid.pause(); } }
});
els.gallery.addEventListener("click", (e) => {
  const card = e.target.closest(".card"); if (!card) return;
  const v = state.videos.find((x) => x.id === card.dataset.id); if (!v) return;
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act) { e.stopPropagation(); return doAction(act, v); }
  openModal(v.id);
});
els.gallery.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList.contains("card")) openModal(e.target.dataset.id);
});

function upsertVideo(v) {
  const i = state.videos.findIndex((x) => x.id === v.id);
  const before = i >= 0 ? state.videos[i] : null;
  if (i >= 0) state.videos[i] = { ...before, ...v, width: v.width || before.width, height: v.height || before.height }; else state.videos.unshift(v);
  const cur = state.videos.find((x) => x.id === v.id);
  if (before && isActive(before) && !isActive(cur)) {
    if (cur.status === "completed") toast(`Your ${noun(cur)} is ready`, "ok");
    else toast(cur.credits ? `${Noun(cur)} couldn't be made. ${fmtCredits(cur.credits)} returned` : "A video couldn't be made. You weren't charged", "err");
    refreshMe();
    if (subs.has(cur.id)) { subs.get(cur.id)(); subs.delete(cur.id); }
  }
  renderGallery();
  if (modalId === cur.id) renderModal(cur);
}
function track(v) {
  if (!isActive(v) || subs.has(v.id)) return;
  subs.set(v.id, state.api.subscribe(v.id, (u) => upsertVideo({ ...u, id: v.id })));
}

function doAction(act, v) {
  if ((act === "download" || act === "continue") && isExpired(v)) return toast(`This ${noun(v)} has expired`, "warn");
  if (act === "download") {
    const href = state.api.downloadHref(v);
    const a = document.createElement("a"); a.href = href; a.download = ""; document.body.appendChild(a); a.click(); a.remove();
  } else if (act === "continue") {
    setContinue(v); closeModal(); els.prompt.focus();
  } else if (act === "reuse") {
    reuse(v); closeModal();
  }
}
function reuse(v) {
  els.prompt.value = v.prompt;
  if (state.me?.models?.includes(modelOf(v).id)) setModel(modelOf(v).id, v.quality);
  setRatio(v.ratio);
  setDuration(v.duration > 0 ? v.duration : state.duration);
  syncPrompt(); els.prompt.focus();
  toast("Prompt and settings loaded");
}

// ═════════ Composer: prompt + @mentions ═════════
const MENTION_RE = /@(Image|Video|Audio)(\d+)/g;
const labelsFor = () => KINDS.flatMap((k) => state.refs[k].map((r, i) => ({ kind: k, label: `${LABEL[k]}${i + 1}`, ref: r })));
function mentionValid(kindWord, n) {
  const k = kindWord.toLowerCase();
  return n >= 1 && n <= state.refs[k].length;
}
function highlight(text) {
  let out = "", last = 0;
  text.replace(MENTION_RE, (m, kw, num, idx) => {
    out += esc(text.slice(last, idx));
    const ok = mentionValid(kw, Number(num));
    out += `<mark class="${ok ? "k-" + kw.toLowerCase() : "bad"}">${esc(m)}</mark>`;
    last = idx + m.length;
    return m;
  });
  return out + esc(text.slice(last)) + "\n";
}
function autoGrow() {
  const t = els.prompt;
  t.style.height = "auto";
  t.style.height = Math.min(220, Math.max(52, t.scrollHeight + 2)) + "px";
}
function syncPrompt() {
  els.hl.innerHTML = highlight(els.prompt.value);
  autoGrow();
  els.hl.scrollTop = els.prompt.scrollTop;
  updateHint();
}
els.prompt.addEventListener("input", () => { state.skipMentionCheck = false; syncPrompt(); updateMentionMenu(); });
els.prompt.addEventListener("scroll", () => { els.hl.scrollTop = els.prompt.scrollTop; });
els.prompt.addEventListener("click", updateMentionMenu);
els.prompt.addEventListener("blur", () => setTimeout(() => (els.menu.hidden = true), 150));

let menuItems = [], menuIndex = 0;
function updateMentionMenu() {
  const pos = els.prompt.selectionStart;
  const before = els.prompt.value.slice(0, pos);
  const m = before.match(/(^|[\s(\[{"'])@(\w*)$/);
  const all = labelsFor();
  if (!m || !all.length) { els.menu.hidden = true; return; }
  const q = m[2].toLowerCase();
  menuItems = all.filter((x) => x.label.toLowerCase().startsWith(q));
  if (!menuItems.length) { els.menu.hidden = true; return; }
  menuIndex = Math.min(menuIndex, menuItems.length - 1);
  els.menu.innerHTML = menuItems.map((x, i) => `
    <button class="mention-item ${i === menuIndex ? "is-on" : ""}" data-i="${i}" role="option">
      <span class="mention-thumb">${thumbHTML(x.ref)}</span>
      <span><b>@${esc(x.label)}</b><small>${esc(x.ref.name)}</small></span>
    </button>`).join("");
  els.menu.hidden = false;
}
function insertMention(label) {
  const t = els.prompt, pos = t.selectionStart;
  const before = t.value.slice(0, pos).replace(/@(\w*)$/, "");
  const after = t.value.slice(pos);
  const ins = `@${label}${after.startsWith(" ") ? "" : " "}`;
  t.value = before + ins + after;
  const caret = before.length + ins.length;
  t.setSelectionRange(caret, caret);
  els.menu.hidden = true;
  syncPrompt(); t.focus();
}
function insertAtCaret(text) {
  const t = els.prompt;
  const s = t.selectionStart ?? t.value.length, e = t.selectionEnd ?? t.value.length;
  const pre = t.value.slice(0, s), post = t.value.slice(e);
  const pad = pre && !/\s$/.test(pre) ? " " : "";
  const ins = pad + text + (post.startsWith(" ") ? "" : " ");
  t.value = pre + ins + post;
  t.setSelectionRange(pre.length + ins.length, pre.length + ins.length);
  syncPrompt(); t.focus();
}
els.menu.addEventListener("mousedown", (e) => {
  const b = e.target.closest(".mention-item"); if (!b) return;
  e.preventDefault(); insertMention(menuItems[Number(b.dataset.i)].label);
});
els.prompt.addEventListener("keydown", (e) => {
  if (!els.menu.hidden && menuItems.length) {
    if (e.key === "ArrowDown") { e.preventDefault(); menuIndex = (menuIndex + 1) % menuItems.length; updateMentionMenu(); return; }
    if (e.key === "ArrowUp") { e.preventDefault(); menuIndex = (menuIndex - 1 + menuItems.length) % menuItems.length; updateMentionMenu(); return; }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(menuItems[menuIndex].label); return; }
    if (e.key === "Escape") { els.menu.hidden = true; return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); generate(); }
});

// ═════════ Composer: references ═════════
function kindOf(file) {
  const t = (file.type || "").toLowerCase();
  for (const m of [M, MODELS.studio]) for (const k of KINDS) if (m.types[k].includes(t)) return k;
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (["jpg", "jpeg", "png", "webp"].includes(ext)) return "image";
  if (["mp4", "mov"].includes(ext)) return "video";
  if (["wav", "mp3", "ogg", "flac", "m4a"].includes(ext)) return "audio";
  return null;
}
function mediaDuration(url, kind) {
  return new Promise((resolve) => {
    const el = document.createElement(kind === "video" ? "video" : "audio");
    el.preload = "metadata";
    el.onloadedmetadata = () => resolve(isFinite(el.duration) ? el.duration : null);
    el.onerror = () => resolve(null);
    el.src = url;
  });
}
const totalVideoSeconds = () => state.refs.video.reduce((s, r) => s + (r.duration || 0), 0);
const totalAudioSeconds = () => state.refs.audio.reduce((s, r) => s + (r.duration || 0), 0);
// Files stay attached when you switch model, so check them against the model picked now.
function refIssue() {
  const L = M.limits;
  for (const k of KINDS) {
    const list = state.refs[k], max = L[k + "s"], word = LABEL[k].toLowerCase();
    if (!list.length) continue;
    if (!max) return `${M.name} doesn't use ${word} references. Remove them or pick another model.`;
    if (list.length > max) return `${M.name} takes up to ${max} ${word} references.`;
    const big = list.find((r) => r.size > L[k + "Bytes"]);
    if (big) return `${big.name} is too large for ${M.name} (max ${fmtBytes(L[k + "Bytes"])}).`;
    const odd = list.find((r) => r.type && !M.types[k].includes(r.type));
    if (odd) return `${odd.name}: ${M.name} can't use this file type.`;
  }
  if (totalVideoSeconds() > L.videoTotalSeconds + 0.05) return `${M.name}: reference videos can total up to ${L.videoTotalSeconds}s.`;
  if (L.audioTotalSeconds && totalAudioSeconds() > L.audioTotalSeconds + 0.05) return `${M.name}: reference audio can total up to ${L.audioTotalSeconds}s.`;
  const clip = L.clipMinSeconds && [...state.refs.video, ...state.refs.audio].find((r) => r.duration && r.duration < L.clipMinSeconds);
  if (clip) return `${clip.name} is too short: at least ${L.clipMinSeconds}s.`;
  if (M.billInputVideo && state.refs.video.some((r) => r.status === "ready" && !r.seconds)) return "We couldn't read the length of a reference video. Save it as a normal MP4 and add it again.";
  return null;
}
const totalAudioBytes = () => state.refs.audio.reduce((s, r) => s + r.size, 0);

async function addFiles(fileList) {
  const L = M.limits;
  for (const file of [...fileList]) {
    const kind = kindOf(file);
    if (!kind) { toast(`${file.name}: use JPG/PNG/WEBP images, MP4/MOV videos or WAV/MP3/OGG/FLAC/M4A audio`, "err"); continue; }
    const max = { image: L.images, video: L.videos, audio: L.audios }[kind];
    if (!max) { toast(`${M.name} doesn't use ${LABEL[kind].toLowerCase()} references`, "warn"); continue; }
    if (state.refs[kind].length >= max) { toast(`Up to ${max} ${LABEL[kind].toLowerCase()} references`, "warn"); continue; }
    if (kind === "image" && file.size > L.imageBytes) { toast(`${file.name} is over ${fmtBytes(L.imageBytes)}`, "err"); continue; }
    if (kind === "video" && file.size > L.videoBytes) { toast(`${file.name} is over ${fmtBytes(L.videoBytes)}`, "err"); continue; }
    if (kind === "audio" && totalAudioBytes() + file.size > L.audioTotalBytes) { toast(`Audio references can total up to ${fmtBytes(L.audioTotalBytes)}`, "err"); continue; }

    const ref = { id: uid(), kind, name: file.name, size: file.size, type: (file.type || "").toLowerCase(), seconds: null, previewUrl: URL.createObjectURL(file), url: null, status: "uploading", progress: 0, duration: null, error: null };
    state.refs[kind].push(ref);
    renderRefs(); syncPrompt();

    if (kind !== "image") {
      ref.duration = await mediaDuration(ref.previewUrl, kind);
      if (kind === "video" && totalVideoSeconds() > L.videoTotalSeconds) {
        toast(`Reference videos can total up to ${L.videoTotalSeconds}s (this one is ${Math.round(ref.duration)}s)`, "err");
        removeRef(kind, ref.id, true); continue;
      }
      renderRefs();
    }
    ref.file = file;
    startUpload(ref);
  }
}
function startUpload(ref) {
  ref.status = "uploading"; ref.progress = 0; renderRefs(); updateHint();
  state.api.upload(ref.file, ref.kind, (p) => { ref.progress = p; updateRefProgress(ref); })
    .then((d) => { ref.url = d.url; ref.seconds = d.seconds ?? null; ref.status = "ready"; renderRefs(); updateHint(); })
    .catch((err) => { ref.status = "error"; ref.error = err.message; renderRefs(); updateHint(); });
}
function thumbHTML(r) {
  if (r.kind === "image") return `<img src="${esc(r.previewUrl || r.url)}" alt="">`;
  if (r.kind === "video") return `<video src="${esc(r.previewUrl || r.url)}" muted preload="metadata"></video>`;
  return ICON.audio.replace('width="11" height="11"', 'width="15" height="15"');
}
function waveHTML(seed) {
  let h = ""; let x = seed.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  for (let i = 0; i < 12; i++) { x = (x * 9301 + 49297) % 233280; h += `<i style="height:${4 + (x / 233280) * 16}px"></i>`; }
  return `<div class="wave">${h}</div>`;
}
function renderRefs() {
  if (M.autoNeedsImage) setRatio(state.ratio); // "Auto" is offered only while an image is attached
  updateEstimate();
  const items = KINDS.flatMap((k) => state.refs[k].map((r, i) => ({ r, label: `${LABEL[k]}${i + 1}` })));
  els.refs.hidden = items.length === 0;
  els.refs.innerHTML = items.map(({ r, label }) => {
    const media = r.kind === "image" ? `<img src="${esc(r.previewUrl)}" alt="">`
      : r.kind === "video" ? `<video src="${esc(r.previewUrl)}" muted preload="metadata"></video>`
      : `<div class="ref-audio">${waveHTML(r.id)}<span>${esc(r.name)}</span></div>`;
    const dur = r.duration ? `<span class="ref-dur">${Math.round(r.duration)}s</span>` : "";
    const over = r.status === "uploading" ? `<div class="ref-progress" style="--p:${Math.round(r.progress * 100)}%">${Math.round(r.progress * 100)}%</div>`
      : r.status === "error" ? `<button class="ref-progress" data-retry title="${esc(r.error || "")}">Retry ↻</button>` : "";
    return `<div class="ref ${r.status === "error" ? "is-error" : ""}" data-id="${r.id}" data-kind="${r.kind}" title="${esc(r.name)} · ${fmtBytes(r.size)}">
      ${media}${dur}${over}
      <button class="ref-tag k-${r.kind}" data-insert="${label}" title="Insert @${label} into the prompt">@${label}</button>
      <button class="ref-x" data-remove aria-label="Remove ${esc(r.name)}"><svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="3"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>`;
  }).join("");
}
function updateRefProgress(r) {
  const el = els.refs.querySelector(`.ref[data-id="${r.id}"] .ref-progress`);
  if (el) { const p = Math.round(r.progress * 100); el.style.setProperty("--p", p + "%"); el.textContent = p + "%"; }
}
// Remove a reference and keep the prompt's @tags pointing at the right files.
function removeRef(kind, id, silent = false) {
  const list = state.refs[kind];
  const idx = list.findIndex((r) => r.id === id); if (idx < 0) return;
  const n = idx + 1, word = LABEL[kind];
  const [gone] = list.splice(idx, 1);
  if (gone.previewUrl) setTimeout(() => URL.revokeObjectURL(gone.previewUrl), 2000);
  let removedTag = false;
  els.prompt.value = els.prompt.value.replace(new RegExp(`@${word}(\\d+)`, "g"), (m, num) => {
    num = Number(num);
    if (num === n) { removedTag = true; return ""; }
    return num > n ? `@${word}${num - 1}` : m;
  }).replace(/ {2,}/g, " ");
  if (removedTag && !silent) toast(`Removed @${word}${n} from the prompt`);
  renderRefs(); syncPrompt();
}
els.refs.addEventListener("click", (e) => {
  const card = e.target.closest(".ref"); if (!card) return;
  if (e.target.closest("[data-remove]")) return removeRef(card.dataset.kind, card.dataset.id);
  if (e.target.closest("[data-retry]")) {
    const r = state.refs[card.dataset.kind].find((x) => x.id === card.dataset.id);
    return r && startUpload(r);
  }
  const tag = e.target.closest("[data-insert]");
  if (tag) insertAtCaret("@" + tag.dataset.insert);
});
els.fileInput.addEventListener("change", () => { addFiles(els.fileInput.files); els.fileInput.value = ""; });

// drag & drop anywhere
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
window.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; els.composer.classList.add("is-dragging"); });
window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) els.composer.classList.remove("is-dragging"); });
window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; els.composer.classList.remove("is-dragging");
  addFiles(e.dataTransfer.files);
});
els.prompt.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files); }
});

// ═════════ Composer: ratio & duration ═════════
const unit = (m) => (m.kind === "image" ? "image" : "sec");
function renderModels() {
  const ids = state.me?.models || ["studio"];
  els.modelLabel.textContent = `${M.name} · ${state.quality}`;
  els.modelPop.innerHTML = ids.map((id) => {
    const m = MODELS[id]; if (!m) return "";
    return `<div class="model-opt ${m === M ? "is-on" : ""}">
      <div class="model-text"><b>${esc(m.name)}</b><small>${esc(m.about)}</small></div>
      <div class="model-q">${m.qualities.map((q) => `<button type="button" data-model="${m.id}" data-q="${q.id}" class="${m === M && q.id === state.quality ? "is-on" : ""}" aria-pressed="${m === M && q.id === state.quality}"><span>${q.id}</span><small>${q.rate} / ${unit(m)}</small></button>`).join("")}</div>
    </div>`;
  }).join("") + `<div class="model-note">Prices in credits. Failed generations are free.</div>`;
}
function setModel(id, quality) {
  M = MODELS[id] || MODELS.studio;
  state.quality = M.qualities.some((q) => q.id === quality) ? quality : M.defaultQuality;
  if (state.continueFrom && !M.canContinue) clearContinue();
  const video = M.kind === "video";
  $("#durGroup").hidden = !video; $("#soundBadge").hidden = !video;
  if (video) {
    const D = M.duration;
    els.durRange.min = D.min; els.durRange.max = D.max;
    $("#durTicks").innerHTML = [D.min, Math.round((D.min + D.max) / 2), D.max].map((s) => `<span>${s}s</span>`).join("");
  }
  els.prompt.maxLength = M.promptMax;
  setPlaceholder();
  setRatio(state.ratio); setDuration(state.duration); renderModels(); updateHint();
}
function setPlaceholder() {
  els.prompt.placeholder = state.continueFrom ? "Describe what happens next in the previous video…"
    : M.kind === "image" ? "Describe your image, or add one and say what to change…"
    : "Describe your video — scene, action, camera, dialogue… Type @ to use a reference";
}
els.modelPop.addEventListener("click", (e) => {
  const b = e.target.closest("[data-model]"); if (!b) return;
  setModel(b.dataset.model, b.dataset.q); closePops();
});
function setRatio(r) {
  const list = M.ratios.filter((x) => x.value !== "auto" || !M.autoNeedsImage || state.refs.image.length);
  if (!list.some((x) => x.value === r)) r = M.defaultRatio;
  state.ratio = r;
  els.ratioIcon.innerHTML = ratioBox(r);
  els.ratioLabel.textContent = M.ratios.find((x) => x.value === r).label;
  els.ratioPop.innerHTML = list.map((x) => `
    <button class="ratio-opt ${x.value === r ? "is-on" : ""}" data-r="${x.value}" data-hint="${esc(x.hint)}">
      <span class="ratio-icon">${ratioBox(x.value)}</span>${esc(x.label)}</button>`).join("")
    + `<div class="ratio-hint">${esc(M.ratios.find((x) => x.value === r).hint)}</div>`;
  saveChoices();
}
els.ratioPop.addEventListener("click", (e) => {
  const b = e.target.closest("[data-r]"); if (!b) return;
  setRatio(b.dataset.r); closePops();
});
els.ratioPop.addEventListener("mouseover", (e) => {
  const b = e.target.closest("[data-r]"); const h = $(".ratio-hint", els.ratioPop);
  if (b && h) h.textContent = b.dataset.hint;
});

function setDuration(d) {
  const D = M.duration;
  if (!D) { updateEstimate(); return saveChoices(); }
  state.duration = Math.min(D.max, Math.max(D.min, Math.round(d)));
  els.durRange.value = state.duration;
  els.durValue.textContent = els.durLabel.textContent = `${state.duration}s`;
  const pct = ((state.duration - D.min) / (D.max - D.min)) * 100;
  els.durRange.style.background = `linear-gradient(90deg, #a855f7 ${pct}%, var(--surface-3) ${pct}%)`;
  els.durPresets.innerHTML = D.presets.map((p) => `<button data-d="${p}" class="${p === state.duration ? "is-on" : ""}">${p}s</button>`).join("");
  updateEstimate(); saveChoices();
}
els.durRange.addEventListener("input", () => setDuration(Number(els.durRange.value)));
els.durPresets.addEventListener("click", (e) => { const b = e.target.closest("[data-d]"); if (b) setDuration(Number(b.dataset.d)); });

// popovers
function togglePop(btn, pop) {
  const open = pop.hidden;
  closePops();
  if (open) { pop.hidden = false; btn.setAttribute("aria-expanded", "true"); }
}
function closePops() {
  [[els.modelBtn, els.modelPop], [els.ratioBtn, els.ratioPop], [els.durBtn, els.durPop]].forEach(([b, p]) => { p.hidden = true; b.setAttribute("aria-expanded", "false"); });
}
els.modelBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(els.modelBtn, els.modelPop); });
els.ratioBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(els.ratioBtn, els.ratioPop); });
els.durBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(els.durBtn, els.durPop); });
document.addEventListener("click", (e) => { if (!e.target.closest(".popover") && !e.target.closest(".ctrl-group")) closePops(); });

function saveChoices() {
  try { localStorage.setItem("studio-choices", JSON.stringify({ model: M.id, quality: state.quality, ratio: state.ratio, duration: state.duration })); } catch {}
}
function loadChoices() {
  try {
    const c = JSON.parse(localStorage.getItem("studio-choices") || "null");
    if (c) { if (MODELS[c.model]) state.savedModel = [c.model, c.quality]; state.ratio = c.ratio || state.ratio; state.duration = c.duration || state.duration; }
  } catch {}
}

// ═════════ Continue a video ═════════
function setContinue(v) {
  if (!state.me?.models?.includes("studio")) return toast("Continue isn't available right now", "warn");
  if (!M.canContinue) setModel("studio");
  state.continueFrom = v;
  els.continueBar.hidden = false;
  els.continueThumb.innerHTML = `<video src="${esc(v.videoUrl)}" muted preload="metadata"></video>`;
  setPlaceholder();
  setRatio(v.ratio);
  updateHint();
}
function clearContinue() {
  state.continueFrom = null;
  els.continueBar.hidden = true;
  setPlaceholder();
  updateHint();
}
$("#continueClear").addEventListener("click", clearContinue);

// ═════════ Estimate, hints, validation ═════════
function updateEstimate() {
  if (!state.me) { els.estimate.innerHTML = ""; return; }
  const p = price(), left = creditsLeft(), q = M.qualities.find((x) => x.id === state.quality);
  const red = (t) => `<b style="color:var(--danger)">${t}</b>`;
  els.estimate.innerHTML = creditsEnded() ? red("Credits ended") : !state.me.creditsEndAt ? red("No credits yet")
    : `Costs ${p.credits > left ? red(fmtCredits(p.credits)) : `<b>${fmtCredits(p.credits)}</b>`}`;
  els.estimate.title = (M.kind === "image"
    ? `${q.rate} per image${state.refs.image.length ? ` + ${state.refs.image.length * M.perImage} for uploaded images` : ""}`
    : `${p.seconds}s${p.inputSeconds ? ` + ${p.inputSeconds}s of reference video` : ""} × ${q.rate} credits`) + ` · you have ${fmtN(left)} · failed ones are free`;
}
function problems() {
  const out = { block: null, warn: null, action: null };
  const allRefs = KINDS.flatMap((k) => state.refs[k]);
  if (allRefs.some((r) => r.status === "uploading")) out.block = "Uploading references…";
  else if (allRefs.some((r) => r.status === "error")) out.block = "A reference failed to upload — tap it to retry, or remove it.";
  if (!out.block) out.block = refIssue();
  const bad = [...els.prompt.value.matchAll(MENTION_RE)].filter((m) => !mentionValid(m[1], Number(m[2])));
  if (!out.block && bad.length) out.block = `${bad.map((m) => m[0]).join(", ")} doesn't match a reference you added.`;
  if (!out.block && allRefs.length && M.kind === "video" && !MENTION_RE.test(els.prompt.value)) {
    out.warn = "Tell the model how to use your references — e.g. \"the woman from @Image1\".";
    out.action = "insertTags";
  }
  MENTION_RE.lastIndex = 0;
  return out;
}
function updateHint() {
  const p = problems();
  els.hint.className = "composer-hint" + (p.block ? " is-error" : "");
  if (p.block) els.hint.textContent = p.block;
  else if (state.refs.video.length && M.billInputVideo) els.hint.textContent = `Your reference video adds ${price().inputSeconds}s to the price.`;
  else if (p.warn) els.hint.innerHTML = `${esc(p.warn)} <button type="button" data-hint-act="${p.action}">Add tags for me</button>`;
  else els.hint.textContent = "";
}
els.hint.addEventListener("click", (e) => {
  if (e.target.closest("[data-hint-act='insertTags']")) {
    const tags = labelsFor().map((x) => "@" + x.label);
    const lead = `Use ${tags.join(", ")} as reference. `;
    els.prompt.value = lead + els.prompt.value;
    syncPrompt(); els.prompt.focus();
  }
});

// ═════════ Generate ═════════
async function generate() {
  if (state.generating) return;
  const prompt = els.prompt.value.trim();
  if (!prompt) { toast(`Describe your ${M.kind} first`, "warn"); els.prompt.focus(); return; }
  if (prompt.length > M.promptMax) { toast(`Prompt is too long (max ${M.promptMax.toLocaleString()} characters)`, "err"); return; }
  if (prompt.length < M.promptMin) { toast("Please describe it in a few more words", "warn"); return; }
  const p = problems();
  if (p.block) { toast(p.block, "err"); return; }
  if (p.warn && !state.skipMentionCheck) { state.skipMentionCheck = true; toast("Tip: mention your references with @ — press Generate again to continue anyway", "warn"); return; }
  if (state.continueFrom && !state.continueFrom.videoUrl) { toast("That video isn't available to continue", "err"); return; }

  const cost = price().credits;
  if (cost > creditsLeft()) {
    toast(creditsLeft() ? `Not enough credits: this costs ${fmtN(cost)}, you have ${fmtN(creditsLeft())}` : "No credits left. Ask your admin to add more", "err");
    return;
  }

  const payload = {
    prompt,
    model: M.id, quality: state.quality, credits: cost,
    ratio: state.ratio,
    duration: M.duration ? state.duration : null,
    references: {
      images: state.refs.image.map((r) => r.url),
      videos: state.refs.video.map((r) => r.url),
      audios: state.refs.audio.map((r) => r.url),
    },
    previousVideoId: state.continueFrom?.id || null,
  };

  state.generating = true;
  els.generate.disabled = true;
  els.generate.innerHTML = `<span class="spinner"></span><span class="generate-label">Starting…</span>`;
  try {
    const v = await state.api.create(payload);
    if (v.status === "failed") { upsertVideo(v); throw new Error("Couldn't start"); }
    // keep previews for the detail view
    v.refPreviews = KINDS.flatMap((k) => state.refs[k].map((r, i) => ({ kind: k, label: `${LABEL[k]}${i + 1}`, url: r.previewUrl, name: r.name })));
    upsertVideo(v);
    track(v);
    toast(noun(v) === "image" ? "Image started" : `Video started — usually ready in about ${Math.round((v.typicalSeconds || 120) / 60) || 1}–3 minutes`, "ok");
    els.prompt.value = "";
    KINDS.forEach((k) => (state.refs[k] = []));
    renderRefs(); clearContinue(); syncPrompt();
    refreshMe();
    if (state.filter === "failed" || state.filter === "completed") setFilter("all");
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    console.error("Generate failed:", err);
    if (err.data?.video) refreshMe();
    toast([400, 402, 403].includes(err.status) && err.data?.error ? err.data.error
      : err.status === 503 ? "Generation is paused right now — try again later"
      : err.status === 401 ? "Please sign in again" : "Something went wrong. Please try again.", "err");
    if ([400, 402, 403].includes(err.status)) refreshMe();
  } finally {
    state.generating = false;
    els.generate.disabled = false;
    els.generate.innerHTML = `<span class="generate-label">Generate</span><kbd>Ctrl ↵</kbd>`;
  }
}
els.generate.addEventListener("click", generate);

// ═════════ Detail modal ═════════
let modalId = null;
function openModal(id) {
  const v = state.videos.find((x) => x.id === id); if (!v) return;
  modalId = id;
  els.modal.hidden = false;
  document.body.style.overflow = "hidden";
  renderModal(v);
}
function closeModal() {
  if (!modalId) return;
  modalId = null;
  els.modal.hidden = true;
  document.body.style.overflow = "";
  const media = $("#modalMedia");
  media.innerHTML = "";
  media.dataset.key = ""; media.dataset.id = ""; // so reopening rebuilds the player/progress
}
els.modal.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) return closeModal();
  const act = e.target.closest("[data-act]")?.dataset.act;
  const v = state.videos.find((x) => x.id === modalId);
  if (act && v) doAction(act, v);
  if (e.target.closest("[data-copy]")) {
    navigator.clipboard?.writeText(e.target.closest("[data-copy]").dataset.copy).then(() => toast("Copied"));
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeModal(); closePops(); }
});

function renderModal(v, liveOnly = false) {
  const media = $("#modalMedia");
  const key = cardKey(v);
  if (media.dataset.key !== key || media.dataset.id !== v.id) {
    media.dataset.key = key; media.dataset.id = v.id;
    if (isActive(v)) media.innerHTML = `<div class="gen"><div class="gen-pct" data-pct></div><div class="gen-bar"><span data-bar></span></div><div class="gen-stage" data-stage></div><div class="gen-time" data-elapsed></div></div>`;
    else if (v.status === "failed") media.innerHTML = `<div class="fail"><span class="fail-icon">${ICON.alert}</span><b>This ${noun(v)} couldn't be made</b><span>${esc(v.error || "Please try again.")}</span></div>`;
    else if (isExpired(v)) media.innerHTML = `<div class="expired"><b>This ${noun(v)} has expired</b><span>${Noun(v)}s stay available for ${keepText()} after they're ready.</span></div>`;
    else if (v.videoUrl && noun(v) === "image") media.innerHTML = `<img src="${esc(v.videoUrl)}" alt="">`;
    else if (v.videoUrl) media.innerHTML = `<video src="${esc(v.videoUrl)}" controls autoplay playsinline></video>`;
    else media.innerHTML = "";
  }
  if (isActive(v)) {
    const pct = progressOf(v);
    const set = (sel, fn) => { const el = $(sel, media); if (el) fn(el); };
    set("[data-pct]", (el) => (el.textContent = pct + "%"));
    set("[data-bar]", (el) => (el.style.width = pct + "%"));
    set("[data-stage]", (el) => (el.textContent = stageText(v)));
    set("[data-elapsed]", (el) => (el.textContent = fmtElapsed(now() - v.timestamps.requestedAt)));
  }

  const statusClass = isActive(v) ? "s-active" : `s-${v.status}`;
  const statusText = isActive(v) ? stageText(v) : v.status === "completed" ? "Ready" : "Failed";
  $("#modalStatus").innerHTML = `<span class="status-pill ${statusClass}"><i></i>${esc(statusText)}</span><span>${esc(fmtDateTime(v.timestamps.requestedAt))}</span>`;
  $("#modalTimeline").innerHTML = timelineHTML(v);
  $("#modalFacts").innerHTML = factsHTML(v);
  if (liveOnly) return;

  $("#modalPrompt").innerHTML = esc(v.prompt).replace(/@(Image|Video|Audio)\d+/g, (m) => `<span class="m">${m}</span>`);
  const tags = [
    v.ratio === "auto" ? "Auto ratio" : v.ratio,
    ...(noun(v) === "image" ? [] : [v.duration > 0 ? `${v.duration}s requested` : "Auto length"]),
    `${modelOf(v).name} · ${v.quality || "720p"}`,
  ];
  if (v.previousVideoId) tags.push("Continuation");
  $("#modalTags").innerHTML = tags.map((t) => `<span class="chip">${esc(t)}</span>`).join("");
  const previews = v.refPreviews || [];
  $("#modalRefs").innerHTML = previews.map((r) => `<div class="mref" title="${esc(r.name)}">${r.kind === "image" ? `<img src="${esc(r.url)}" alt="">` : r.kind === "video" ? `<video src="${esc(r.url)}" muted preload="metadata"></video>` : ICON.audio.replace('width="11" height="11"', 'width="18" height="18"')}<span>@${esc(r.label)}</span></div>`).join("");

  const done = v.status === "completed" && !isExpired(v);
  $("#modalActions").innerHTML = done
    ? `<button class="btn primary" data-act="download">${ICON.download}Download ${noun(v) === "image" ? "image" : "MP4"}</button>
       ${modelOf(v).canContinue ? `<button class="btn" data-act="continue">${ICON.cont}Continue</button>` : ""}
       <button class="btn full" data-act="reuse">${ICON.reuse}Reuse prompt & settings</button>`
    : v.status === "failed"
    ? `<button class="btn primary full" data-act="reuse">${ICON.reuse}Try again with this prompt</button>`
    : `<button class="btn full" data-act="reuse">${ICON.reuse}Reuse prompt & settings</button>`;
}

function timelineHTML(v) {
  const t = v.timestamps;
  const failed = v.status === "failed";
  const steps = [
    { name: "Requested", at: t.requestedAt },
    { name: "Accepted by the studio", at: t.submittedAt },
    { name: "Generating", at: t.startedAt },
    failed ? { name: "Failed", at: t.failedAt, fail: true } : { name: "Ready", at: t.completedAt },
  ];
  let prevAt = null;
  const items = steps.map((s, i) => {
    let cls = "tl-wait";
    if (s.at) cls = s.fail ? "tl-fail" : "tl-done";
    else if (!failed && isActive(v) && (i === 0 || steps[i - 1].at)) cls = "tl-now";
    if (failed && !s.at && !s.fail) cls = "tl-wait";
    const delta = s.at && prevAt ? `+${fmtDur(s.at - prevAt)}` : "";
    if (s.at) prevAt = s.at;
    return `<li class="${cls}"><span class="tl-dot"></span>
      <span><span class="tl-name">${esc(s.name)}</span><span class="tl-time">${s.at ? esc(fmtDateTime(s.at)) : cls === "tl-now" ? "in progress…" : "—"}</span></span>
      <span class="tl-delta">${delta}</span></li>`;
  }).join("");
  return `<div class="section-label">Timeline</div><ol>${items}</ol>`;
}
function factsHTML(v) {
  const t = v.timestamps;
  const end = t.completedAt || t.failedAt;
  const rows = [
    ["Total time", end ? fmtDur(end - t.requestedAt) : isActive(v) ? fmtDur(now() - t.requestedAt) + "…" : "—"],
    ["Render time", t.startedAt && end ? fmtDur(end - t.startedAt) : "—"],
    noun(v) === "video" && ["Length", v.actualDuration ? `${v.actualDuration}s` : v.duration > 0 ? `${v.duration}s (requested)` : "Auto"],
    ["Size", v.width && v.height ? `${v.width}×${v.height}` : "—"],
    v.credits && ["Credits", v.status === "completed" ? fmtN(v.credits) : v.status === "failed" ? `0 (${fmtN(v.credits)} returned)` : `${fmtN(v.credits)} reserved`],
    ["ID", `<span data-copy="${esc(v.id)}" title="Copy" style="cursor:copy">${esc(v.id)}</span>`],
  ];
  return `<div class="section-label" style="grid-column:1/-1;margin:0">Details</div>` +
    rows.filter(Boolean).map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val.startsWith("<span") ? val : esc(val)}</dd>`).join("");
}

// ═════════ Filters & search ═════════
function setFilter(f) {
  state.filter = f;
  $$("#filterTabs .tab").forEach((b) => b.classList.toggle("is-active", b.dataset.filter === f));
  renderGallery();
}
$("#filterTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-filter]"); if (b) setFilter(b.dataset.filter); });
els.search.addEventListener("input", () => { state.search = els.search.value; renderGallery(); });

// ═════════ Account ═════════
async function refreshMe() {
  try {
    state.me = await state.api.me();
    applyPlan();
    $("#avatarInitial").textContent = (state.me.name || "U").trim().charAt(0).toUpperCase();
    $("#accName").textContent = state.me.name || "";
    $("#accEmail").textContent = state.me.email || "";
  } catch (err) {
    els.balance.textContent = "—";
    if (err.status === 401) showAuth();
  }
  updateEstimate();
}

const fmtDay = (ms) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
function applyPlan() {
  const me = state.me;
  els.balance.textContent = fmtCredits(creditsLeft());
  const until = !me.creditsEndAt ? "No credits yet" : `${creditsEnded() ? "Credits ended on" : "Valid until"} ${fmtDateTime(me.creditsEndAt)}`;
  $("#balance").title = `${fmtN(creditsLeft())} credits left. ${until}`;
  $("#accPlan").textContent = until;
  applyRates(me.rates);
  // Redraw the controls only if the models or prices changed
  const models = me.models || ["studio"], key = models.join() + JSON.stringify(me.rates);
  if (key === state.planKey) return;
  state.planKey = key;
  const [id, q] = state.savedModel || [M.id, state.quality]; state.savedModel = null;
  setModel(models.includes(id) ? id : models[0] || "studio", q);
}

// Sign in / out (real mode)
function showAuth() {
  $("#auth").hidden = false;
  setTimeout(() => $("#authEmail").focus(), 50);
}
$("#authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#authErr").textContent = "";
  const btn = $(".auth-btn"); btn.disabled = true;
  try {
    await sendJSON("POST", "/login", { email: $("#authEmail").value, password: $("#authPass").value });
    $("#auth").hidden = true; $("#authPass").value = "";
    await loadAll();
  } catch (err) {
    $("#authErr").textContent = err.status === 401 ? "Wrong email or password" : err.message || "Couldn't sign in";
  } finally { btn.disabled = false; }
});
$("#avatar").addEventListener("click", (e) => {
  e.stopPropagation();
  $("#accountMenu").hidden = !$("#accountMenu").hidden;
});
document.addEventListener("click", (e) => { if (!e.target.closest("#accountMenu")) $("#accountMenu").hidden = true; });
$("#signOut").addEventListener("click", async () => {
  await fetch(`${C.apiBase}/logout`, { method: "POST", credentials: "include" }).catch(() => {});
  location.reload();
});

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
  refreshMe();
}

// ═════════ Init ═════════
async function init() {

  els.ideas.innerHTML = C.ideas.map((t, i) => `<button class="idea" data-idea="${i}"><small>Try</small>${esc(t)}</button>`).join("");
  els.ideas.addEventListener("click", (e) => {
    const b = e.target.closest("[data-idea]"); if (!b) return;
    els.prompt.value = C.ideas[Number(b.dataset.idea)]; syncPrompt(); els.prompt.focus();
  });

  loadChoices();
  setModel(...(state.savedModel || ["studio"]));
  syncPrompt();
  renderRefs();

  await loadAll();
  // Credits or prices changed in admin → show it without a reload
  setInterval(() => { if (state.me && !document.hidden) refreshMe(); }, 60000);
}
init();
})();
