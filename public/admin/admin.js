/* ─────────────────────────────────────────────────────────────
   Studio — admin panel
   Full control: users & video allowances, every video with exact timings,
   kie.ai credits (usage, balance, top-ups, reconciliation), activity log.
   Demo mode works without a server and is linked to the studio's demo.
   ───────────────────────────────────────────────────────────── */
(() => {
"use strict";

const C = window.STUDIO_CONFIG;
const ACTIVE = ["queued", "waiting", "queuing", "generating"];
const DAY = 86400000;
const CREDITS_PER_SECOND = 6;            // kie.ai Muse Video 2.0: 6 credits per second at 720p

// ───────── helpers ─────────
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

// ═════════ Data layer ═════════
// Real backend: endpoints listed in ../README.md (Admin API). Demo: below.
// Reading is safe to repeat after connection problems or while the server restarts.
async function getRetry(path, tries = 4) {
  for (let n = 1; ; n++) {
    let status = 0;
    try {
      const r = await fetch(C.apiBase + path, { credentials: "include" });
      if (r.ok) return await r.json();
      status = r.status;
    } catch {}
    if (n >= tries || (status && status < 500)) throw Object.assign(new Error(status ? `HTTP ${status}` : "Can't reach the server"), { status });
    await new Promise((res) => setTimeout(res, 1000 * 2 ** (n - 1)));
  }
}
const httpApi = {
  load() { return getRetry("/admin/snapshot"); },
  // Changes (add videos, top-ups…) are NOT repeated automatically: they could apply twice.
  setPassword(id, password) { return this.call("POST", `/users/${id}/password`, { password }); },
  async call(method, path, body) {
    const r = await fetch(`${C.apiBase}/admin${path}`, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  },
  setAllowance(userId, mode, amount, note) { return this.call("POST", `/users/${userId}/allowance`, { mode, amount, note }); },
  addUser(u) { return this.call("POST", "/users", u); },
  setUserStatus(id, status) { return this.call("PATCH", `/users/${id}`, { status }); },
  giveBack(videoId, note) { return this.call("POST", `/videos/${videoId}/give-back`, { note }); },
  recordTopup(t) { return this.call("POST", "/credits/topups", t); },
  recordSale(id, s) { return this.call("POST", `/users/${id}/sales`, s); },
  saveSettings(s) { return this.call("PUT", "/settings", s); },
  refreshBalance() { return this.call("POST", "/credits/refresh"); },
};

const demoApi = (() => {
  const KEY = "studio-admin-demo-v1";
  const STUDIO_KEY = "studio-demo-v2";       // the studio's demo store (shared through localStorage)
  const DEMO_USER = "u_demo";
  let db = null;

  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function seed() {
    const r = rng(20261219);
    const pick = (a) => a[Math.floor(r() * a.length)];
    const t0 = startOfDay(now()) - 27 * DAY;
    const users = [
      { id: DEMO_USER, name: "Demo user", email: "you@studio.local", linked: true },
      { id: "u_ali", name: "Ali Raza", email: "ali.raza@example.com" },
      { id: "u_sara", name: "Sara Khan", email: "sara.k@example.com" },
      { id: "u_omar", name: "Omar Sheikh", email: "omar@example.com" },
      { id: "u_hina", name: "Hina Malik", email: "hina.malik@example.com" },
      { id: "u_bilal", name: "Bilal Ahmed", email: "bilal.a@example.com" },
      { id: "u_zara", name: "Zara Iqbal", email: "zara@example.com" },
      { id: "u_usman", name: "Usman Tariq", email: "usman.t@example.com", status: "blocked" },
    ].map((u, i) => ({ status: "active", videosLeft: [300, 60, 25, 40, 12, 30, 15, 0][i], createdAt: t0 + i * 0.6 * DAY, ...u }));
    const prompts = [
      "A woman in a red dress walks through a rainy neon street and says: \"I told you I'd come back.\"",
      "Golden hour drone shot over a misty mountain lake, slow push in",
      "Product shot: perfume bottle rotating on black marble, slow motion splash",
      "Street chef flips noodles in a night market, sizzling sound, handheld close-up",
      "The woman from @Image1 wears the dress from @Image2, studio lights, slow turn",
      "Two friends laughing in a coffee shop, warm light, shallow depth of field",
      "A sports car drifts around a desert corner at sunset, dust clouds, low angle",
      "Kitchen confessional selfie video, she just hung up the phone, natural daylight",
      "Cinematic aerial of a futuristic city at night, flying cars, rain",
      "A golden retriever runs on the beach in slow motion, waves, sunrise",
    ];
    const ratios = ["9:16", "9:16", "9:16", "16:9", "16:9", "1:1", "4:3", "auto"];
    const videos = [];
    let vid = 0;
    const active = users.filter((u) => u.id !== DEMO_USER);
    for (let d = 0; d < 28; d++) {
      const dayStart = t0 + d * DAY;
      const count = Math.round(3 + r() * 9 + (d > 20 ? 4 : 0));
      for (let k = 0; k < count; k++) {
        const u = pick(active);
        if (u.status === "blocked" && d > 18) continue;
        const req = dayStart + (8 + r() * 15) * 3600000;
        if (req > now() - 10 * 60000) continue;
        const duration = r() < 0.7 ? 30 : pick([10, 15, 20, -1]);
        const actual = duration > 0 ? duration : 8 + Math.round(r() * 12);
        const failed = r() < 0.07;
        const sub = req + (900 + r() * 2200);
        const start = sub + (3 + r() * 40) * 1000;
        const render = (70 + actual * 3.2 + r() * 70) * 1000;
        const end = start + (failed ? render * (0.2 + r() * 0.5) : render);
        const ratio = pick(ratios);
        const sizes = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720], "4:3": [960, 720], auto: [1280, 720] };
        const refs = r() < 0.35 ? { images: Math.ceil(r() * 4), videos: r() < 0.2 ? 1 : 0, audios: r() < 0.25 ? 1 : 0 } : { images: 0, videos: 0, audios: 0 };
        videos.push({
          id: "vid_" + (100000 + vid++).toString(36), taskId: "task_muse_" + Math.floor(req),
          userId: u.id, prompt: pick(prompts), ratio, duration, actualDuration: failed ? null : actual,
          width: failed ? null : sizes[ratio][0], height: failed ? null : sizes[ratio][1],
          status: failed ? "failed" : "completed", usedVideo: !failed, refs, previousVideoId: null,
          kie: failed
            ? { state: "fail", creditsConsumed: 0, costTime: Math.round((end - sub) / 1000), failCode: "501", failMsg: pick(["Content generation failed", "Input video exceeds 30 seconds", "Prompt rejected by safety filter"]) }
            : { state: "success", creditsConsumed: actual * CREDITS_PER_SECOND, costTime: Math.round((end - sub) / 1000), failCode: null, failMsg: null },
          error: failed ? "The model couldn't make this video." : null,
          timestamps: { requestedAt: req, submittedAt: sub, startedAt: start, completedAt: failed ? null : end, failedAt: failed ? end : null },
        });
      }
    }
    videos.sort((a, b) => b.timestamps.requestedAt - a.timestamps.requestedAt);
    const topups = [
      { id: "t1", at: t0 - 0.5 * DAY, credits: 100000, usd: 500, note: "Initial kie.ai purchase" },
      { id: "t2", at: t0 + 14 * DAY, credits: 30000, usd: 150, note: "Top-up" },
    ];
    const used = videos.reduce((s, v) => s + (v.kie?.creditsConsumed || 0), 0);
    const audit = [];
    users.forEach((u) => {
      audit.push({ id: "a" + audit.length, at: u.createdAt, type: "users", action: "User created", target: u.name, detail: `Started with ${u.videosLeft + 30} videos` });
    });
    audit.push({ id: "a" + audit.length, at: topups[0].at, type: "credits", action: "Top-up recorded", target: "kie.ai", detail: "100,000 credits · $500.00" });
    audit.push({ id: "a" + audit.length, at: topups[1].at, type: "credits", action: "Top-up recorded", target: "kie.ai", detail: "30,000 credits · $150.00" });
    audit.push({ id: "a" + audit.length, at: t0 + 19 * DAY, type: "users", action: "User blocked", target: "Usman Tariq", detail: "Status: blocked" });
    audit.sort((a, b) => b.at - a.at);
    return {
      users, videos, topups, audit,
      kie: { balance: 130000 - used, checkedAt: now() },
      settings: { lowBalanceAlert: 5000, creditsPerVideo: 180, defaultAllowance: 10, paused: false, keepMinutes: 60 },
    };
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} }
  function studio() { try { return JSON.parse(localStorage.getItem(STUDIO_KEY)) || null; } catch { return null; } }
  function saveStudio(s) { try { localStorage.setItem(STUDIO_KEY, JSON.stringify(s)); } catch {} }

  // Studio demo videos -> admin video rows (user = Demo user)
  function studioVideos() {
    const s = studio(); if (!s) return [];
    return (s.videos || []).map((v) => {
      const secs = v.actualDuration || (v.duration > 0 ? v.duration : 0);
      const done = v.status === "completed";
      return {
        id: v.id, taskId: v.taskId, userId: DEMO_USER, prompt: v.prompt, ratio: v.ratio, duration: v.duration,
        actualDuration: v.actualDuration, width: v.width, height: v.height, status: v.status, usedVideo: v.usedVideo,
        refs: { images: (v.references?.images || []).length, videos: (v.references?.videos || []).length, audios: (v.references?.audios || []).length },
        previousVideoId: v.previousVideoId, demo: v.demo, error: v.error,
        kie: {
          state: { queued: "waiting", waiting: "waiting", queuing: "queuing", generating: "generating", completed: "success", failed: "fail" }[v.status],
          creditsConsumed: done ? secs * CREDITS_PER_SECOND : 0,
          costTime: (v.timestamps.completedAt || v.timestamps.failedAt) && v.timestamps.submittedAt ? Math.round(((v.timestamps.completedAt || v.timestamps.failedAt) - v.timestamps.submittedAt) / 1000) : null,
          failCode: v.status === "failed" ? "501" : null, failMsg: v.status === "failed" ? v.error : null,
        },
        timestamps: v.timestamps,
        fromStudio: true,
      };
    });
  }
  function view() {
    const sv = studioVideos();
    const s = studio();
    const users = db.users.map((u) => (u.id === DEMO_USER && s ? { ...u, videosLeft: s.videosLeft } : { ...u }));
    const videos = [...sv, ...db.videos].sort((a, b) => b.timestamps.requestedAt - a.timestamps.requestedAt);
    const studioCredits = sv.reduce((t, v) => t + (v.kie.creditsConsumed || 0), 0);
    return {
      users, videos,
      topups: db.topups.map((t) => ({ ...t })),
      sales: (db.sales || []).map((x) => ({ ...x })),
      audit: db.audit.map((a) => ({ ...a })),
      kie: { balance: db.kie.balance - studioCredits, checkedAt: db.kie.checkedAt },
      settings: { keepMinutes: 60, ...db.settings },
    };
  }
  function log(type, action, target, detail) {
    db.audit.unshift({ id: "a" + now() + Math.random().toString(36).slice(2, 6), at: now(), type, action, target, detail });
  }
  function user(id) { const u = db.users.find((x) => x.id === id); if (!u) throw new Error("Unknown user"); return u; }
  function getLeft(u) { const s = studio(); return u.id === DEMO_USER && s ? s.videosLeft : u.videosLeft; }
  function setLeft(u, n) {
    u.videosLeft = n;
    if (u.id === DEMO_USER) { const s = studio() || { videos: [], videosLeft: 0 }; s.videosLeft = n; saveStudio(s); }
  }
  return {
    async load() {
      try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
      if (!db || !db.users) { db = seed(); save(); }
      return view();
    },
    async setAllowance(userId, mode, amount, note) {
      const u = user(userId);
      const before = getLeft(u);
      const after = Math.max(0, mode === "set" ? amount : mode === "add" ? before + amount : before - amount);
      setLeft(u, after);
      log("allowance", mode === "set" ? "Videos set" : mode === "add" ? "Videos added" : "Videos removed", u.name,
        `${n0(before)} → ${n0(after)} videos${note ? ` · “${note}”` : ""}`);
      save(); return view();
    },
    async addUser({ name, email, videos }) {
      if (db.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) throw new Error("A user with this email already exists");
      const u = { id: "u_" + now().toString(36), name, email, videosLeft: videos, status: "active", createdAt: now() };
      db.users.push(u);
      log("users", "User created", name, `${email} · started with ${n0(videos)} videos`);
      save(); return view();
    },
    async setUserStatus(id, status) {
      const u = user(id); u.status = status;
      log("users", status === "blocked" ? "User blocked" : "User unblocked", u.name, `Status: ${status}`);
      save(); return view();
    },
    async giveBack(videoId, note) {
      const v = view().videos.find((x) => x.id === videoId);
      if (!v) throw new Error("Unknown video");
      const u = user(v.userId);
      const before = getLeft(u);
      setLeft(u, before + 1);
      const row = db.videos.find((x) => x.id === videoId); if (row) row.givenBack = true;
      log("videos", "Video given back", u.name, `${videoId} · ${n0(before)} → ${n0(before + 1)} videos${note ? ` · “${note}”` : ""}`);
      save(); return view();
    },
    async recordSale(id, { videos, seconds, usd, note }) {
      const u = user(id), before = getLeft(u);
      setLeft(u, before + videos); u.planSeconds = seconds;
      (db.sales ||= []).push({ id: "s" + now(), at: now(), userId: id, videos, seconds, usd, note });
      log("allowance", "Sale recorded", u.name, `${videos} videos of ${seconds}s · ${money(usd)} · ${n0(before)} → ${n0(before + videos)} videos${note ? ` · “${note}”` : ""}`);
      save(); return view();
    },
    async recordTopup({ credits, usd, note }) {
      db.topups.push({ id: "t" + now(), at: now(), credits, usd, note });
      db.kie.balance += credits; db.kie.checkedAt = now();
      log("credits", "Top-up recorded", "kie.ai", `${n0(credits)} credits · ${money(usd)}${note ? ` · “${note}”` : ""}`);
      save(); return view();
    },
    async saveSettings(s) {
      const changes = Object.keys(s).filter((k) => db.settings[k] !== s[k]).map((k) => `${k}: ${db.settings[k]} → ${s[k]}`);
      Object.assign(db.settings, s);
      if (changes.length) log("settings", "Settings changed", "Settings", changes.join(" · "));
      save(); return view();
    },
    async refreshBalance() { db.kie.checkedAt = now(); save(); return view(); },
    async setPassword(id) { const u = user(id); log("users", "Password changed", u.name, "Signed out of all devices"); save(); return view(); },
    reset() { localStorage.removeItem(KEY); },
    STUDIO_KEY,
  };
})();

// ═════════ State ═════════
const state = {
  demo: false, api: null, data: null, page: "overview",
  vf: { range: "7d", status: "all", user: "all", q: "" },
  uf: { q: "", status: "all" },
  af: { type: "all" },
  chartTables: {},
};

// ═════════ Derived numbers ═════════
function stats(d = state.data) {
  const t = now(), today = startOfDay(t);
  const ok = (v) => v.status === "completed";
  const done = (v) => v.status === "completed" || v.status === "failed";
  const endAt = (v) => v.timestamps.completedAt || v.timestamps.failedAt;
  const since = (ms) => d.videos.filter((v) => v.timestamps.requestedAt >= ms);
  const v30 = since(t - 30 * DAY), v7 = since(t - 7 * DAY);
  const vToday = since(today), vYest = d.videos.filter((v) => v.timestamps.requestedAt >= today - DAY && v.timestamps.requestedAt < today);
  const credits = (list) => list.reduce((s, v) => s + (v.kie?.creditsConsumed || 0), 0);
  const creditsSince = (ms) => d.videos.filter((v) => (v.timestamps.completedAt || 0) >= ms).reduce((s, v) => s + (v.kie?.creditsConsumed || 0), 0);
  const finished30 = v30.filter(done);
  const renders7 = v7.filter(ok).map((v) => endAt(v) - v.timestamps.requestedAt);
  const totalTopupCredits = d.topups.reduce((s, x) => s + x.credits, 0);
  const totalTopupUsd = d.topups.reduce((s, x) => s + x.usd, 0);
  const costPerCredit = totalTopupCredits ? totalTopupUsd / totalTopupCredits : 0.005;
  const allUsed = credits(d.videos);
  const perDay7 = creditsSince(t - 7 * DAY) / 7;
  const activeUsers = d.users.filter((u) => u.status === "active");
  const allocated = activeUsers.reduce((s, u) => s + (u.videosLeft || 0), 0);
  const okVideos = d.videos.filter(ok);
  const avgCredits = okVideos.length ? credits(okVideos) / okVideos.length : d.settings.creditsPerVideo;
  return {
    today: { total: vToday.length, ok: vToday.filter(ok).length, failed: vToday.filter((v) => v.status === "failed").length },
    yesterday: { ok: vYest.filter(ok).length },
    m30: { total: v30.length, ok: v30.filter(ok).length, failed: v30.filter((v) => v.status === "failed").length },
    successRate: finished30.length ? finished30.filter(ok).length / finished30.length : null,
    avgTotal7: renders7.length ? renders7.reduce((a, b) => a + b, 0) / renders7.length : null,
    inProgress: d.videos.filter(isActive).length,
    creditsToday: creditsSince(today), credits7: creditsSince(t - 7 * DAY), credits30: creditsSince(t - 30 * DAY),
    perDay7, daysLeft: perDay7 > 0 ? d.kie.balance / perDay7 : null,
    balanceVideos: Math.floor(d.kie.balance / d.settings.creditsPerVideo),
    allocated, allocatedCredits: Math.round(getPlan(d).needed),
    costPerCredit, avgCredits, avgCostPerVideo: avgCredits * costPerCredit,
    totalTopupCredits, totalTopupUsd, allUsed,
    expectedBalance: totalTopupCredits - allUsed,
  };
}
function userStats(uid, d = state.data) {
  const list = d.videos.filter((v) => v.userId === uid);
  return {
    total: list.length,
    ok: list.filter((v) => v.status === "completed").length,
    failed: list.filter((v) => v.status === "failed").length,
    active: list.filter(isActive).length,
    credits: list.reduce((s, v) => s + (v.kie?.creditsConsumed || 0), 0),
    lastAt: list.length ? Math.max(...list.map((v) => v.timestamps.requestedAt)) : null,
  };
}
function series(days, fn) {
  const start = startOfDay(now()) - (days - 1) * DAY;
  const rows = [];
  for (let i = 0; i < days; i++) rows.push({ day: start + i * DAY, key: dayKey(start + i * DAY) });
  const idx = new Map(rows.map((r, i) => [r.key, i]));
  return fn(rows, idx);
}
const videosPerDay = (days) => series(days, (rows, idx) => {
  rows.forEach((r) => { r.completed = 0; r.failed = 0; });
  for (const v of state.data.videos) {
    const i = idx.get(dayKey(v.timestamps.requestedAt)); if (i == null) continue;
    if (v.status === "completed") rows[i].completed++; else if (v.status === "failed") rows[i].failed++;
  }
  return rows;
});
const creditsPerDay = (days) => series(days, (rows, idx) => {
  rows.forEach((r) => { r.credits = 0; });
  for (const v of state.data.videos) {
    if (!v.timestamps.completedAt) continue;
    const i = idx.get(dayKey(v.timestamps.completedAt)); if (i != null) rows[i].credits += v.kie?.creditsConsumed || 0;
  }
  return rows;
});
const userName = (id) => state.data.users.find((u) => u.id === id)?.name || "Unknown";

// ═════════ Charts (SVG, hover tooltip, table view) ═════════
function niceMax(v) {
  if (v <= 0) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= v);
  return m * p;
}
function topRounded(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function tipShow(html, e) {
  const tip = $("#chartTip");
  tip.innerHTML = html; tip.hidden = false;
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY - h - pad;
  if (x + w > innerWidth - 8) x = e.clientX - w - pad;
  if (y < 8) y = e.clientY + pad;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
const tipHide = () => { $("#chartTip").hidden = true; };

function axisLabels(rows, plotW, left) {
  const every = rows.length > 20 ? 5 : rows.length > 10 ? 2 : 1;
  const band = plotW / rows.length;
  return rows.map((r, i) => (i % every === 0 || i === rows.length - 1) && !(i !== rows.length - 1 && rows.length - 1 - i < every)
    ? `<text class="tick" x="${left + band * i + band / 2}" text-anchor="middle" y="0">${esc(fmtDate(r.day))}</text>` : "").join("");
}

function stackedColumns(el, rows, keys) {
  const W = Math.max(280, el.clientWidth), H = 220, L = 34, R = 6, T = 10, B = 24;
  const pw = W - L - R, ph = H - T - B;
  const max = niceMax(Math.max(1, ...rows.map((r) => keys.reduce((s, k) => s + r[k.key], 0))));
  const y = (v) => T + ph - (v / max) * ph;
  const band = pw / rows.length, bw = Math.min(24, band * 0.62);
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max].map((v) => Math.round(v));
  let g = ticks.map((v) => `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 3.5}" text-anchor="end">${compact(v)}</text>`).join("");
  let bars = "", hits = "";
  rows.forEach((r, i) => {
    const x = L + band * i + (band - bw) / 2;
    let base = 0;
    const segs = keys.map((k) => ({ k, v: r[k.key] })).filter((s) => s.v > 0);
    segs.forEach((s, si) => {
      const y0 = y(base), y1 = y(base + s.v);
      const gap = si > 0 ? 2 : 0;
      const top = si === segs.length - 1;
      const h = Math.max(1, y0 - y1 - gap);
      bars += top ? `<path d="${topRounded(x, y1, bw, h, 4)}" fill="${s.k.color}"/>` : `<rect x="${x}" y="${y1}" width="${bw}" height="${h}" fill="${s.k.color}"/>`;
      base += s.v;
    });
    hits += `<rect class="hit" data-i="${i}" x="${L + band * i}" y="${T}" width="${band}" height="${ph}"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(keys.map((k) => k.label).join(" and "))} per day">
    ${g}<line class="baseline" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>
    <rect class="hover-band" id="hb" x="0" y="${T}" width="${band}" height="${ph}" opacity="0"/>
    ${bars}<g transform="translate(0 ${H - 6})">${axisLabels(rows, pw, L)}</g>${hits}</svg>`;
  const hb = $("#hb", el);
  $$(".hit", el).forEach((h) => {
    h.addEventListener("mousemove", (e) => {
      const r = rows[+h.dataset.i];
      hb.setAttribute("x", h.getAttribute("x")); hb.setAttribute("opacity", "1");
      const total = keys.reduce((s, k) => s + r[k.key], 0);
      tipShow(`<b>${esc(new Date(r.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</b>` +
        keys.map((k) => `<div class="row"><span><i style="background:${k.color}"></i>${esc(k.label)}</span><em>${n0(r[k.key])}</em></div>`).join("") +
        `<div class="row" style="margin-top:4px;border-top:1px solid var(--line);padding-top:4px"><span>Total</span><em>${n0(total)}</em></div>`, e);
    });
    h.addEventListener("mouseleave", () => { hb.setAttribute("opacity", "0"); tipHide(); });
  });
}

function lineChart(el, rows, key, color, label, fmt = n0) {
  const W = Math.max(280, el.clientWidth), H = 200, L = 44, R = 12, T = 12, B = 24;
  const pw = W - L - R, ph = H - T - B;
  const max = niceMax(Math.max(1, ...rows.map((r) => r[key])));
  const band = pw / rows.length;
  const x = (i) => L + band * i + band / 2;
  const y = (v) => T + ph - (v / max) * ph;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const pts = rows.map((r, i) => [x(i), y(r[key])]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const area = `${line}L${pts[pts.length - 1][0]},${T + ph}L${pts[0][0]},${T + ph}Z`;
  const last = pts[pts.length - 1];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(label)} per day">
    ${ticks.map((v) => `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 3.5}" text-anchor="end">${compact(v)}</text>`).join("")}
    <line class="baseline" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>
    <path d="${area}" fill="${color}" opacity=".1"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <line class="crosshair" id="ch" x1="0" x2="0" y1="${T}" y2="${T + ph}" opacity="0"/>
    <circle id="cd" r="4" fill="${color}" stroke="var(--surface)" stroke-width="2" opacity="0"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${color}" stroke="var(--surface)" stroke-width="2"/>
    <g transform="translate(0 ${H - 6})">${axisLabels(rows, pw, L)}</g>
    <rect class="hit" id="lh" x="${L}" y="${T}" width="${pw}" height="${ph}"/></svg>`;
  const ch = $("#ch", el), cd = $("#cd", el), svg = $("svg", el);
  $("#lh", el).addEventListener("mousemove", (e) => {
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(rows.length - 1, Math.floor((sx - L) / band)));
    ch.setAttribute("x1", x(i)); ch.setAttribute("x2", x(i)); ch.setAttribute("opacity", "1");
    cd.setAttribute("cx", x(i)); cd.setAttribute("cy", y(rows[i][key])); cd.setAttribute("opacity", "1");
    tipShow(`<b>${esc(new Date(rows[i].day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</b><div class="row"><span><i style="background:${color}"></i>${esc(label)}</span><em>${fmt(rows[i][key])}</em></div>`, e);
  });
  $("#lh", el).addEventListener("mouseleave", () => { ch.setAttribute("opacity", "0"); cd.setAttribute("opacity", "0"); tipHide(); });
}

function chartTable(rows, cols) {
  return `<div class="table-wrap" style="margin-top:12px;max-height:260px"><table class="tbl"><thead><tr><th>Day</th>${cols.map((c) => `<th class="num">${esc(c.label)}</th>`).join("")}</tr></thead>
    <tbody>${[...rows].reverse().map((r) => `<tr><td>${esc(new Date(r.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</td>${cols.map((c) => `<td class="num">${(c.fmt || n0)(r[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function chartPanel(id, title, sub, legend) {
  return `<section class="panel">
    <div class="panel-head"><div><h3>${esc(title)}</h3><p>${esc(sub)}</p></div><span class="spacer"></span>
      <button class="link-btn" data-table-toggle="${id}">${state.chartTables[id] ? "Show chart" : "View as table"}</button></div>
    ${legend ? `<div class="legend" style="margin-bottom:10px">${legend.map((l) => `<span><i style="background:${l.color}"></i>${esc(l.label)}</span>`).join("")}</div>` : ""}
    <div class="chart" id="${id}"></div></section>`;
}
const charts = [];
function drawCharts() {
  for (const c of charts) {
    const el = document.getElementById(c.id); if (!el) continue;
    if (state.chartTables[c.id]) el.innerHTML = chartTable(c.rows(), c.cols);
    else c.draw(el);
  }
}
let resizeT;
addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(drawCharts, 150); });
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-table-toggle]"); if (!t) return;
  const id = t.dataset.tableToggle;
  state.chartTables[id] = !state.chartTables[id];
  t.textContent = state.chartTables[id] ? "Show chart" : "View as table";
  drawCharts();
});

// ═════════ Small UI builders ═════════
function statusBadge(v) {
  if (isActive(v)) return `<span class="st active"><i></i>${esc({ queued: "Sending", waiting: "Waiting", queuing: "Queued", generating: "Generating" }[v.status])}</span>`;
  return v.status === "completed" ? `<span class="st completed"><i></i>Completed</span>` : `<span class="st failed"><i></i>Failed</span>`;
}
function userCell(u) {
  return `<div class="user-cell"><span class="av" style="background:${avColor(u.id)}">${esc(initials(u.name))}</span><span style="min-width:0"><b>${esc(u.name)}</b><small>${esc(u.email)}</small></span></div>`;
}
const settingsText = (v) => `${v.ratio === "auto" ? "Auto" : v.ratio} · ${v.duration > 0 ? v.duration + "s" : "Auto"}`;
const endAt = (v) => v.timestamps.completedAt || v.timestamps.failedAt;
function tile(label, value, foot = "", extra = "") {
  return `<div class="tile ${extra}"><div class="tile-label">${label}</div><div class="tile-value">${value}</div>${foot ? `<div class="tile-foot">${foot}</div>` : ""}</div>`;
}
const getPlan = (d = state.data) => StudioForecast.plan(d, now());
const usdFor = (credits) => money(credits * stats().costPerCredit);
// One sentence each: what to do, and why.
function planText(p) {
  const x = `${n0(p.amount)} credits (≈ ${usdFor(p.amount)})`;
  const why = p.runOutAt ? `At the current pace the balance runs out around ${fmtDate(p.runOutAt)}.` : "";
  if (p.status === "now") return ["bad", `Top up now: ${x}`, why || `The balance (${n0(p.balance)} credits) is too low for the next full-length video.`];
  if (p.status === "soon") return ["warn", p.topUpBy ? `Top up ${x} by ${fmtDate(p.topUpBy)}` : `${n0(p.missing)} credits short for the videos you've sold`, why || "There's no recent usage yet, so the date can't be worked out."];
  if (p.missing) return ["ok", `Fine for now. Next top-up by ${fmtDate(p.topUpBy)}`, why];
  return ["ok", p.videosLeft ? "No top-up needed" : "No sold videos waiting", p.videosLeft ? "The balance covers every video you've sold." : "Record a sale to see what it needs."];
}
function alertsHTML(s) {
  const d = state.data, out = [];
  if (d.settings.paused) out.push(`<div class="alert warn">${ICONS.warn}<div><b>Generation is paused.</b> Users can't start new videos. Turn it back on in Settings.</div></div>`);
  if (d.kie.balance < d.settings.lowBalanceAlert) out.push(`<div class="alert bad">${ICONS.warn}<div><b>kie.ai balance is low:</b> ${n0(d.kie.balance)} credits (alert at ${n0(d.settings.lowBalanceAlert)}). Top up on kie.ai, then record it under kie.ai credits.</div></div>`);
  const p = getPlan(d), [cls, head, why] = planText(p);
  if (p.status !== "ok") out.push(`<div class="alert ${cls}">${ICONS.warn}<div><b>${esc(head)}.</b> ${esc(why)} <a class="link-btn" href="#/plan">Open the planner</a></div></div>`);
  if (!out.length) out.push(`<div class="alert ok">${ICONS.ok}<div><b>All good.</b> Balance covers every allocated video and generation is running.</div></div>`);
  return `<div class="alerts">${out.join("")}</div>`;
}

// ═════════ Pages ═════════
function renderPlan() {
  const d = state.data, p = getPlan(d), [cls, head, why] = planText(p);
  charts.length = 0;
  const chart = p.perDay > 0 && p.missing;
  if (chart) {
    const len = Math.min(60, Math.max(7, Math.ceil(p.daysLeft) + 3)), t0 = startOfDay(now());
    const rows = () => Array.from({ length: len }, (_, i) => ({ day: t0 + i * DAY, left: Math.max(0, p.balance - p.perDay * i) }));
    charts.push({ id: "chPlan", draw: (el) => lineChart(el, rows(), "left", "var(--c-credit)", "Estimated credits left"), rows, cols: [{ key: "left", label: "Estimated credits left" }] });
  }
  const sales = [...(d.sales || [])].sort((a, b) => b.at - a.at);
  const byId = (id) => d.users.find((u) => u.id === id) || { id, name: "Unknown", email: "" };
  const rows = p.users.filter((u) => u.left).sort((a, b) => b.needed - a.needed);
  return `
    <section class="panel hero-tile">
      <div class="alert ${cls}">${cls === "ok" ? ICONS.ok : ICONS.warn}<div><b style="font-size:16px">${esc(head)}</b><br>${esc(why)}</div></div>
      <div class="d-actions" style="margin-top:14px">
        ${p.missing ? `<a class="btn primary" href="https://kie.ai/billing" target="_blank" rel="noopener">Top up on kie.ai</a>` : ""}
        <button class="btn" id="addTopup">I topped up: record it</button>
        <button class="btn" id="refreshBal">${ICONS.refresh}Refresh balance</button>
      </div>
    </section>
    <div class="grid g-4">
      ${tile("kie.ai balance", `${n0(p.balance)}<small>credits</small>`, `= ${n0(Math.floor(p.balance / StudioForecast.CREDITS_PER_SECOND))} seconds of video`)}
      ${tile("Needed for sold videos", `${n0(p.needed)}<small>credits</small>`, `${n0(p.videosLeft)} videos still to make`)}
      ${tile("Missing for all of them", p.missing ? `${n0(p.missing)}<small>credits</small>` : "0", p.missing ? `≈ ${usdFor(p.missing)} to cover everything sold` : "fully covered")}
      ${tile("Used per day", p.perDay ? `${n0(p.perDay)}<small>credits</small>` : "—", p.perDay ? `${n0(p.sample)} video${p.sample === 1 ? "" : "s"} in the last${p.days < 1.5 ? "day" : Math.round(p.days) + " days"}${p.sample < 10 ? ", rough estimate" : ""}` : "no videos in the last 7 days")}
    </div>
    ${chart ? chartPanel("chPlan", "When credits run out", `Estimate: ${n0(p.perDay)} credits a day, without a top-up`) : ""}
    <section class="panel">
      <div class="panel-head"><div><h3>Customers with videos left</h3><p>Seconds × 6 = credits per video. After 5 videos, their real average is used.</p></div></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Customer</th><th class="num">Videos left</th><th class="num">Seconds each</th><th class="num">Credits needed</th><th class="num">Videos / day</th><th class="num">Done in</th></tr></thead>
      <tbody>${rows.length ? rows.map((u) => `<tr class="clickable" data-user="${esc(u.id)}"><td>${userCell(byId(u.id))}</td><td class="num">${n0(u.left)}</td><td class="num">${Math.round(u.seconds * 10) / 10}${u.measured ? " avg" : ""}</td><td class="num">${n0(u.needed)}</td><td class="num">${u.videosPerDay ? u.videosPerDay.toFixed(1) : "—"}</td><td class="num">${u.daysToFinish ? `~${n0(Math.ceil(u.daysToFinish))} days` : "—"}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="6">Nobody has videos left.</td></tr>`}</tbody></table></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>Sales</h3><p>${n0(sales.reduce((s, x) => s + x.videos, 0))} videos sold for ${money(sales.reduce((s, x) => s + x.usd, 0))}</p></div></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Customer</th><th class="num">Videos</th><th class="num">Seconds each</th><th class="num">Paid</th><th class="num">Est. credit cost</th><th class="num">Est. profit</th><th>Note</th></tr></thead>
      <tbody>${sales.length ? sales.map((x) => { const cost = x.videos * x.seconds * StudioForecast.CREDITS_PER_SECOND * stats().costPerCredit; return `<tr><td class="when">${esc(fmtDate(x.at))}<small>${esc(fmtTime(x.at))}</small></td><td>${esc(byId(x.userId).name)}</td><td class="num">${n0(x.videos)}</td><td class="num">${x.seconds}</td><td class="num">${money(x.usd)}</td><td class="num">${money(cost)}</td><td class="num">${money(x.usd - cost)}</td><td class="dim">${esc(x.note || "")}</td></tr>`; }).join("") : `<tr class="empty-row"><td colspan="8">No sales recorded yet.</td></tr>`}</tbody></table></div>
    </section>`;
}
function saleDialog() {
  const users = state.data.users.filter((u) => u.status === "active");
  if (!users.length) return toast("Add the customer first, under Users", "warn");
  openDialog(`
    <h3>Record a sale</h3><p>Adds the videos to the customer's account and updates the top-up plan.</p>
    <div class="form-row"><label for="slUser">Customer</label><select class="select" id="slUser" name="user">${users.map((u) => `<option value="${esc(u.id)}">${esc(u.name)} · ${n0(u.videosLeft)} left</option>`).join("")}</select></div>
    <div class="form-row"><label for="slVideos">Videos sold</label><input class="field" id="slVideos" name="videos" type="number" min="1" max="100000" step="1" required placeholder="e.g. 300"></div>
    <div class="form-row"><label for="slSec">Seconds per video</label><input class="field" id="slSec" name="seconds" type="number" min="4" max="30" step="1" value="30" required><small>Used for the estimate. The customer can still choose any length up to 30 s.</small></div>
    <div class="form-row"><label for="slUsd">Amount paid (USD)</label><input class="field" id="slUsd" name="usd" type="number" min="0" step="0.01" required placeholder="e.g. 450"></div>
    <div class="preview-line" id="slPreview"></div>
    <div class="form-row"><label for="slNote">Note (optional)</label><input class="field" id="slNote" name="note" maxlength="140"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Record sale</button></div>`,
    async (fd) => {
      const id = fd.get("user");
      state.data = await state.api.recordSale(id, { videos: parseInt(fd.get("videos"), 10), seconds: parseInt(fd.get("seconds"), 10), usd: parseFloat(fd.get("usd")), note: String(fd.get("note") || "").trim() });
      toast("Sale recorded", "ok"); rerender();
    });
  const upd = () => {
    const v = parseInt($("#slVideos").value, 10) || 0, s = parseInt($("#slSec").value, 10) || 0, paid = parseFloat($("#slUsd").value);
    const credits = v * s * StudioForecast.CREDITS_PER_SECOND, cost = credits * stats().costPerCredit;
    $("#slPreview").innerHTML = credits ? `Needs <b>${n0(credits)}</b> kie.ai credits ≈ <b>${money(cost)}</b>${paid >= 0 ? ` · profit ≈ <b>${money(paid - cost)}</b>` : ""}` : "Enter the number of videos to see the credits needed.";
  };
  ["slVideos", "slSec", "slUsd"].forEach((id) => $("#" + id).addEventListener("input", upd)); upd();
}

const PAGES = {
  plan: { title: "Top-up planner", sub: () => `Balance checked ${ago(state.data.kie.checkedAt)}`, render: renderPlan },
  overview: { title: "Overview", sub: () => `Updated ${fmtTime(now())}`, render: renderOverview },
  videos: { title: "Videos", sub: () => "Every video with exact timings, status and kie.ai credits", render: renderVideos },
  users: { title: "Users", sub: () => "Video allowances and access", render: renderUsers },
  credits: { title: "kie.ai credits", sub: () => `Balance checked ${ago(state.data.kie.checkedAt)}`, render: renderCredits },
  activity: { title: "Activity log", sub: () => "Every admin change, newest first", render: renderActivity },
  settings: { title: "Settings", sub: () => "Limits, alerts and generation controls", render: renderSettings },
};

function renderOverview() {
  const d = state.data, s = stats();
  const delta = s.today.ok - s.yesterday.ok;
  const recent = d.videos.slice(0, 8);
  charts.length = 0;
  charts.push(
    { id: "chVideos", draw: (el) => stackedColumns(el, videosPerDay(14), [{ key: "completed", label: "Completed", color: "var(--c-done)" }, { key: "failed", label: "Failed", color: "var(--c-fail)" }]), rows: () => videosPerDay(14), cols: [{ key: "completed", label: "Completed" }, { key: "failed", label: "Failed" }] },
    { id: "chCredits", draw: (el) => lineChart(el, creditsPerDay(14), "credits", "var(--c-credit)", "kie.ai credits used"), rows: () => creditsPerDay(14), cols: [{ key: "credits", label: "Credits used" }] },
  );
  const balPct = Math.min(100, (d.kie.balance / Math.max(1, s.totalTopupCredits)) * 100);
  return `
    ${alertsHTML(s)}
    <div class="grid g-4">
      <div class="tile hero-tile">
        <div class="tile-label">kie.ai balance</div>
        <div class="tile-value">${compact(d.kie.balance)}<small>credits</small></div>
        <div class="meter ${d.kie.balance < d.settings.lowBalanceAlert ? "bad" : ""}"><span style="width:${balPct}%"></span></div>
        <div class="tile-foot">≈ ${n0(s.balanceVideos)} videos of 30s · ${s.daysLeft != null ? `~${Math.floor(s.daysLeft)} days at current pace` : "no recent usage"}</div>
      </div>
      ${tile("Videos today", `${n0(s.today.ok)}<small>completed</small>`, `<span class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "+" : ""}${delta}</span> vs yesterday · ${s.today.failed} failed · ${s.inProgress} in progress`)}
      ${tile("Success rate", s.successRate == null ? "—" : `${(s.successRate * 100).toFixed(1)}%`, `last 30 days · ${n0(s.m30.ok)} of ${n0(s.m30.ok + s.m30.failed)} finished`)}
      ${tile("Avg. time to video", s.avgTotal7 == null ? "—" : fmtDur(s.avgTotal7), "request → ready, last 7 days")}
    </div>
    <div class="grid g-21">
      ${chartPanel("chVideos", "Videos per day", "Last 14 days, by request date", [{ label: "Completed", color: "var(--c-done)" }, { label: "Failed", color: "var(--c-fail)" }])}
      <section class="panel">
        <div class="panel-head"><div><h3>Allowances vs balance</h3><p>Can kie.ai credits cover what users can still make?</p></div></div>
        <dl class="kv" style="margin-bottom:14px">
          <dt>Videos users have left</dt><dd>${n0(s.allocated)}</dd>
          <dt>Credits needed for them</dt><dd>${n0(s.allocatedCredits)}</dd>
          <dt>kie.ai balance</dt><dd>${n0(d.kie.balance)}</dd>
          <dt>Spare after all allowances</dt><dd style="color:${d.kie.balance - s.allocatedCredits < 0 ? "var(--danger)" : "#53c556"}">${n0(d.kie.balance - s.allocatedCredits)}</dd>
        </dl>
        <div class="meter ${s.allocatedCredits > d.kie.balance ? "bad" : ""}"><span style="width:${Math.min(100, (s.allocatedCredits / Math.max(1, d.kie.balance)) * 100)}%"></span></div>
        <div class="tile-foot" style="margin-top:8px">${Math.round((s.allocatedCredits / Math.max(1, d.kie.balance)) * 100)}% of the balance is promised to users</div>
        <div style="margin-top:16px"><a class="btn sm" href="#/users">Manage allowances</a></div>
      </section>
    </div>
    <div class="grid g-21">
      ${chartPanel("chCredits", "kie.ai credits used per day", "Last 14 days, by completion date")}
      <section class="panel">
        <div class="panel-head"><div><h3>Costs</h3><p>From your recorded kie.ai top-ups</p></div></div>
        <dl class="kv">
          <dt>Credits used today</dt><dd>${n0(s.creditsToday)}</dd>
          <dt>Credits used, 30 days</dt><dd>${n0(s.credits30)}</dd>
          <dt>Cost per credit</dt><dd>${money(s.costPerCredit)}</dd>
          <dt>Avg. credits per video</dt><dd>${n0(s.avgCredits)}</dd>
          <dt>Avg. cost per video</dt><dd>${money(s.avgCostPerVideo)}</dd>
          <dt>Spent, 30 days</dt><dd>${money(s.credits30 * s.costPerCredit)}</dd>
        </dl>
      </section>
    </div>
    <section class="panel">
      <div class="panel-head"><div><h3>Latest videos</h3><p>Click a row for the full timeline</p></div><span class="spacer"></span><a class="link-btn" href="#/videos">All videos →</a></div>
      ${videoTable(recent, true)}
    </section>`;
}

function videoTable(list, compactView = false) {
  if (!list.length) return `<div class="table-wrap"><table class="tbl"><tbody><tr class="empty-row"><td>No videos match these filters.</td></tr></tbody></table></div>`;
  return `<div class="table-wrap"><table class="tbl"><thead><tr>
      <th>Requested</th><th>User</th><th>Prompt</th><th>Settings</th><th>Status</th><th class="num">Wait</th><th class="num">Render</th><th class="num">Total</th><th class="num">Credits</th>${compactView ? "" : `<th>kie.ai task</th>`}
    </tr></thead><tbody>${list.map((v) => {
      const t = v.timestamps, e = endAt(v);
      const u = state.data.users.find((x) => x.id === v.userId) || { id: v.userId, name: "Unknown", email: "" };
      return `<tr class="clickable" data-video="${esc(v.id)}">
        <td class="when">${esc(fmtDate(t.requestedAt))}<small>${esc(fmtTime(t.requestedAt))}</small></td>
        <td>${userCell(u)}</td>
        <td class="prompt-cell" title="${esc(v.prompt)}">${esc(v.prompt)}</td>
        <td class="mono">${esc(settingsText(v))}</td>
        <td>${statusBadge(v)}</td>
        <td class="num">${t.startedAt ? fmtDur(t.startedAt - t.requestedAt) : "—"}</td>
        <td class="num">${t.startedAt && e ? fmtDur(e - t.startedAt) : isActive(v) && t.startedAt ? fmtDur(now() - t.startedAt) + "…" : "—"}</td>
        <td class="num">${e ? fmtDur(e - t.requestedAt) : isActive(v) ? fmtDur(now() - t.requestedAt) + "…" : "—"}</td>
        <td class="num">${v.kie?.creditsConsumed ? n0(v.kie.creditsConsumed) : `<span class="dim">0</span>`}</td>
        ${compactView ? "" : `<td class="mono">${esc(v.taskId || "—")}</td>`}
      </tr>`;
    }).join("")}</tbody></table></div>`;
}

function filteredVideos() {
  const f = state.vf, t = now();
  const from = { today: startOfDay(t), "7d": t - 7 * DAY, "30d": t - 30 * DAY, all: 0 }[f.range];
  const q = f.q.trim().toLowerCase();
  return state.data.videos.filter((v) => {
    if (v.timestamps.requestedAt < from) return false;
    if (f.status === "active" && !isActive(v)) return false;
    if (f.status === "completed" && v.status !== "completed") return false;
    if (f.status === "failed" && v.status !== "failed") return false;
    if (f.user !== "all" && v.userId !== f.user) return false;
    if (q && !(v.prompt.toLowerCase().includes(q) || (v.taskId || "").toLowerCase().includes(q) || v.id.toLowerCase().includes(q) || userName(v.userId).toLowerCase().includes(q))) return false;
    return true;
  });
}
function renderVideos() {
  const f = state.vf, list = filteredVideos();
  const credits = list.reduce((s, v) => s + (v.kie?.creditsConsumed || 0), 0);
  const s = stats();
  charts.length = 0;
  return `
    <div class="toolbar">
      <div class="seg" data-seg="vrange">${[["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["all", "All time"]].map(([k, l]) => `<button data-v="${k}" class="${f.range === k ? "is-on" : ""}">${l}</button>`).join("")}</div>
      <select class="select" id="vStatus">${[["all", "All statuses"], ["active", "In progress"], ["completed", "Completed"], ["failed", "Failed"]].map(([k, l]) => `<option value="${k}" ${f.status === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select class="select" id="vUser"><option value="all">All users</option>${state.data.users.map((u) => `<option value="${esc(u.id)}" ${f.user === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select>
      <label class="search-field">${ICONS.search}<input class="field" id="vSearch" placeholder="Prompt, user, video or task ID" value="${esc(f.q)}"></label>
    </div>
    <div class="result-count" id="vCount">${n0(list.length)} videos · ${n0(list.filter((v) => v.status === "completed").length)} completed · ${n0(list.filter((v) => v.status === "failed").length)} failed · ${n0(credits)} kie.ai credits (${money(credits * s.costPerCredit)})</div>
    <div id="vTable">${videoTable(list)}</div>`;
}

function filteredUsers() {
  const q = state.uf.q.trim().toLowerCase();
  return state.data.users.filter((u) => (state.uf.status === "all" || u.status === state.uf.status) && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));
}
function usersTable(list) {
  if (!list.length) return `<div class="table-wrap"><table class="tbl"><tbody><tr class="empty-row"><td>No users match.</td></tr></tbody></table></div>`;
  return `<div class="table-wrap"><table class="tbl"><thead><tr><th>User</th><th class="num">Videos left</th><th class="num">Made</th><th class="num">Failed</th><th class="num">In progress</th><th class="num">kie.ai credits</th><th>Last video</th><th>Status</th><th></th></tr></thead>
    <tbody>${list.map((u) => {
      const us = userStats(u.id);
      return `<tr class="clickable" data-user="${esc(u.id)}">
        <td>${userCell(u)}</td>
        <td class="num"><span class="big-num">${n0(u.videosLeft)}</span></td>
        <td class="num">${n0(us.ok)}</td>
        <td class="num">${us.failed ? n0(us.failed) : `<span class="dim">0</span>`}</td>
        <td class="num">${us.active ? n0(us.active) : `<span class="dim">0</span>`}</td>
        <td class="num">${n0(us.credits)}</td>
        <td class="dim" title="${esc(fmtDT(us.lastAt))}">${esc(ago(us.lastAt))}</td>
        <td>${u.status === "blocked" ? `<span class="st blocked"><i></i>Blocked</span>` : `<span class="st completed"><i></i>Active</span>`}</td>
        <td><div class="row-actions"><button class="btn sm" data-allow="${esc(u.id)}">Set videos</button></div></td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}
function renderUsers() {
  charts.length = 0;
  const s = stats(), d = state.data;
  return `
    <div class="grid g-4">
      ${tile("Users", n0(d.users.length), `${n0(d.users.filter((u) => u.status === "active").length)} active · ${n0(d.users.filter((u) => u.status === "blocked").length)} blocked`)}
      ${tile("Videos left (all users)", n0(s.allocated), `≈ ${n0(s.allocatedCredits)} kie.ai credits`)}
      ${tile("kie.ai balance covers", `${n0(s.balanceVideos)}<small>videos</small>`, s.balanceVideos >= s.allocated ? `<span class="up">${n0(s.balanceVideos - s.allocated)} more than promised</span>` : `<span class="down">${n0(s.allocated - s.balanceVideos)} short</span>`)}
      ${tile("Made, 30 days", n0(s.m30.ok), `${n0(s.m30.failed)} failed (not counted)`)}
    </div>
    <div class="toolbar">
      <label class="search-field">${ICONS.search}<input class="field" id="uSearch" placeholder="Search name or email" value="${esc(state.uf.q)}"></label>
      <div class="seg" data-seg="ustatus">${[["all", "All"], ["active", "Active"], ["blocked", "Blocked"]].map(([k, l]) => `<button data-v="${k}" class="${state.uf.status === k ? "is-on" : ""}">${l}</button>`).join("")}</div>
    </div>
    <div id="uTable">${usersTable(filteredUsers())}</div>`;
}

function renderCredits() {
  const d = state.data, s = stats();
  const diff = d.kie.balance - s.expectedBalance;
  charts.length = 0;
  charts.push({ id: "chCredits30", draw: (el) => lineChart(el, creditsPerDay(30), "credits", "var(--c-credit)", "kie.ai credits used"), rows: () => creditsPerDay(30), cols: [{ key: "credits", label: "Credits used" }] });
  const byUser = d.users.map((u) => {
    const list = d.videos.filter((v) => v.userId === u.id && v.timestamps.requestedAt >= now() - 30 * DAY);
    const c = list.reduce((t, v) => t + (v.kie?.creditsConsumed || 0), 0);
    return { u, c, n: list.filter((v) => v.status === "completed").length };
  }).filter((x) => x.c > 0).sort((a, b) => b.c - a.c);
  return `
    ${d.kie.balance < d.settings.lowBalanceAlert ? `<div class="alert bad">${ICONS.warn}<div><b>Low balance.</b> Top up on kie.ai, then record the top-up here so costs stay accurate.</div></div>` : ""}
    <div class="grid g-4">
      <div class="tile hero-tile">
        <div class="tile-label">kie.ai balance</div>
        <div class="tile-value">${n0(d.kie.balance)}<small>credits</small></div>
        <div class="tile-foot">≈ ${n0(s.balanceVideos)} videos of 30s · worth ${money(d.kie.balance * s.costPerCredit)}</div>
      </div>
      ${tile("Used today", n0(s.creditsToday), `${money(s.creditsToday * s.costPerCredit)}`)}
      ${tile("Used, 7 days", n0(s.credits7), `${n0(s.perDay7)} per day · ${money(s.credits7 * s.costPerCredit)}`)}
      ${tile("Runway", s.daysLeft == null ? "—" : `${Math.floor(s.daysLeft)}<small>days</small>`, "at the last 7 days' pace")}
    </div>
    <div class="grid g-21">
      ${chartPanel("chCredits30", "Credits used per day", "Last 30 days, by completion date")}
      <section class="panel">
        <div class="panel-head"><div><h3>Reconciliation</h3><p>Do our records match kie.ai?</p></div></div>
        <dl class="kv">
          <dt>Credits bought (top-ups)</dt><dd>${n0(s.totalTopupCredits)}</dd>
          <dt>Used by tracked videos</dt><dd>− ${n0(s.allUsed)}</dd>
          <dt>Expected balance</dt><dd>${n0(s.expectedBalance)}</dd>
          <dt>kie.ai reports</dt><dd>${n0(d.kie.balance)}</dd>
          <dt>Difference</dt><dd style="color:${diff === 0 ? "#53c556" : "var(--warn)"}">${diff > 0 ? "+" : ""}${n0(diff)}</dd>
        </dl>
        <div style="margin-top:14px">${diff === 0
          ? `<div class="alert ok">${ICONS.ok}<div><b>Matches.</b> Every credit kie.ai charged is linked to a tracked video.</div></div>`
          : `<div class="alert warn">${ICONS.warn}<div><b>Doesn't match by ${n0(Math.abs(diff))} credits.</b> ${diff < 0 ? "kie.ai charged more than our videos account for: check for untracked usage of the API key or missing top-ups." : "A top-up may not be recorded here yet."}</div></div>`}</div>
        <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn sm" id="refreshBal">${ICONS.refresh}Refresh from kie.ai</button>
          <span class="tile-foot" style="align-self:center">Checked ${esc(fmtDT(d.kie.checkedAt))}</span>
        </div>
      </section>
    </div>
    <div class="grid g-2">
      <section class="panel">
        <div class="panel-head"><div><h3>Top-ups</h3><p>Credits you bought on kie.ai, and what you paid</p></div><span class="spacer"></span><button class="btn sm primary" id="addTopup">${ICONS.plus}Record top-up</button></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th class="num">Credits</th><th class="num">Paid</th><th class="num">Per credit</th><th>Note</th></tr></thead>
        <tbody>${[...d.topups].sort((a, b) => b.at - a.at).map((t) => `<tr><td class="when">${esc(fmtDate(t.at))}<small>${esc(fmtTime(t.at))}</small></td><td class="num">${n0(t.credits)}</td><td class="num">${money(t.usd)}</td><td class="num">${money(t.usd / t.credits)}</td><td class="dim">${esc(t.note || "")}</td></tr>`).join("")}</tbody></table></div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h3>Usage by user</h3><p>Last 30 days</p></div></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>User</th><th class="num">Videos</th><th class="num">Credits</th><th class="num">Cost</th></tr></thead>
        <tbody>${byUser.length ? byUser.map((x) => `<tr class="clickable" data-user="${esc(x.u.id)}"><td>${userCell(x.u)}</td><td class="num">${n0(x.n)}</td><td class="num">${n0(x.c)}</td><td class="num">${money(x.c * s.costPerCredit)}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="4">No usage yet.</td></tr>`}</tbody></table></div>
      </section>
    </div>`;
}

function renderActivity() {
  charts.length = 0;
  const types = [["all", "All"], ["allowance", "Allowances"], ["users", "Users"], ["videos", "Videos"], ["credits", "Credits"], ["settings", "Settings"]];
  const list = state.data.audit.filter((a) => state.af.type === "all" || a.type === state.af.type);
  return `
    <div class="toolbar"><div class="seg" data-seg="atype">${types.map(([k, l]) => `<button data-v="${k}" class="${state.af.type === k ? "is-on" : ""}">${l}</button>`).join("")}</div><span class="grow"></span><span class="result-count">${n0(list.length)} entries</span></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>When</th><th>Action</th><th>For</th><th>Details</th><th>By</th></tr></thead>
    <tbody>${list.length ? list.map((a) => `<tr><td class="when">${esc(fmtDate(a.at))}<small>${esc(fmtTime(a.at))}</small></td><td>${esc(a.action)}</td><td>${esc(a.target)}</td><td class="dim">${esc(a.detail)}</td><td class="dim">${esc(a.by || "Admin")}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="5">Nothing here yet.</td></tr>`}</tbody></table></div>`;
}

function renderSettings() {
  charts.length = 0;
  const st = state.data.settings;
  return `
    <section class="panel">
      <div class="panel-head"><div><h3>Generation</h3><p>Controls for everyone using the studio</p></div></div>
      <div class="setting"><div class="setting-text"><b>Pause all generation</b><small>Users can still view and download, but can't start new videos. Use during maintenance or if credits run out.</small></div>
        <label class="toggle"><input type="checkbox" id="setPaused" ${st.paused ? "checked" : ""}><span class="switch"></span></label></div>
      <div class="setting"><div class="setting-text"><b>Default videos for new users</b><small>Pre-filled when you add a user.</small></div><input class="field" id="setDefault" type="number" min="0" value="${st.defaultAllowance}"></div>
      <div class="setting"><div class="setting-text"><b>Automatic retries</b><small>If kie.ai fails a video without charging (e.g. a timeout), start it again up to this many times (0–5). Never used when credits were charged or the prompt was rejected.</small></div><input class="field" id="setRetries" type="number" min="0" max="5" value="${st.autoRetries ?? 2}"></div>
      <div class="setting"><div class="setting-text"><b>Keep finished videos for (minutes)</b><small>Users can play and download a video for this long after it's ready; then it shows as expired. You can still open it here for up to 14 days (kie.ai keeps files that long).</small></div><input class="field" id="setKeep" type="number" min="5" max="20160" value="${st.keepMinutes ?? 60}"></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>kie.ai credits</h3><p>Used for estimates and alerts</p></div></div>
      <div class="setting"><div class="setting-text"><b>Low-balance alert</b><small>Warn on the dashboard when the kie.ai balance drops below this many credits.</small></div><input class="field" id="setLow" type="number" min="0" step="100" value="${st.lowBalanceAlert}"></div>
      <div class="setting"><div class="setting-text"><b>Ask for a top-up this early (days)</b><small>How many days before credits run out you want to be warned.</small></div><input class="field" id="setLead" type="number" min="0" max="30" value="${st.leadDays ?? 3}"></div>
      <div class="setting"><div class="setting-text"><b>Top-up should last (days)</b><small>The planner suggests enough credits for about this long, but never more than the videos you've sold need.</small></div><input class="field" id="setCover" type="number" min="1" max="365" value="${st.coverDays ?? 30}"></div>
      <div class="setting"><div class="setting-text"><b>Credits per video (estimate)</b><small>For "videos the balance covers". Muse Video 2.0 = 6 credits per second, so 180 for a 30-second video.</small></div><input class="field" id="setPer" type="number" min="1" value="${st.creditsPerVideo}"></div>
      <div class="setting"><div class="setting-text"><b>kie.ai API key</b><small>Kept on the server only (environment variable <code>KIE_API_KEY</code>), never in the browser.</small></div>${(() => {
        const k = state.demo ? "demo" : state.data.server?.kie;
        const [cls, txt] = { demo: ["", "Demo — not connected"], configured: ["completed", "Connected"], mock: ["active", "Mock (test mode)"], missing: ["failed", "Missing — set KIE_API_KEY"] }[k] || ["", "Unknown"];
        return `<span class="st ${cls}"><i></i>${txt}</span>`;
      })()}</div>
    </section>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      ${state.demo ? `<button class="btn danger" id="resetDemo">Reset demo data</button>` : ""}
      <button class="btn primary" id="saveSettings">Save settings</button>
    </div>`;
}

// ═════════ Drawers ═════════
function openDrawer(html) { $("#drawerBody").innerHTML = html; $("#drawer").hidden = false; document.body.style.overflow = "hidden"; }
function closeDrawer() { $("#drawer").hidden = true; $("#drawerBody").innerHTML = ""; document.body.style.overflow = ""; drawerFor = null; }
let drawerFor = null;
$("#drawer").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeDrawer(); });

function timeline(v) {
  const t = v.timestamps, failed = v.status === "failed";
  const steps = [
    ["Requested by user", t.requestedAt], ["Sent to kie.ai (task created)", t.submittedAt], ["kie.ai started generating", t.startedAt],
    failed ? ["Failed", t.failedAt, true] : ["Completed", t.completedAt],
  ];
  let prev = null;
  return `<div class="timeline"><div class="section-label">Timeline</div><ol>${steps.map(([name, at, fail], i) => {
    let cls = at ? (fail ? "tl-fail" : "tl-done") : (isActive(v) && (i === 0 || steps[i - 1][1]) ? "tl-now" : "tl-wait");
    const delta = at && prev ? `+${fmtDur(at - prev)}` : "";
    if (at) prev = at;
    return `<li class="${cls}"><span class="tl-dot"></span><span><span class="tl-name">${esc(name)}</span><span class="tl-time">${at ? esc(fmtDT(at)) : cls === "tl-now" ? "in progress…" : "—"}</span></span><span class="tl-delta">${delta}</span></li>`;
  }).join("")}</ol></div>`;
}
function showVideo(id) {
  const v = state.data.videos.find((x) => x.id === id); if (!v) return;
  drawerFor = { type: "video", id };
  const u = state.data.users.find((x) => x.id === v.userId);
  const s = stats(), t = v.timestamps, e = endAt(v);
  const p = v.demo || { p1: "#4c1d95", p2: "#be185d" };
  const fileAge = v.timestamps.completedAt ? now() - v.timestamps.completedAt : 0;
  const media = v.status === "completed"
    ? (v.videoUrl && fileAge < 14 * DAY ? `<video src="${esc(v.videoUrl)}" controls playsinline></video>` : `<div style="aspect-ratio:${v.width && v.height ? `${v.width}/${v.height}` : "16/9"};max-height:300px;margin:0 auto"><div class="poster poster-demo" style="--p1:${esc(p.p1)};--p2:${esc(p.p2)};position:absolute;inset:0"></div></div>`)
    : "";
  const refsTxt = v.refs ? [v.refs.images && `${v.refs.images} image${v.refs.images > 1 ? "s" : ""}`, v.refs.videos && `${v.refs.videos} video${v.refs.videos > 1 ? "s" : ""}`, v.refs.audios && `${v.refs.audios} audio`].filter(Boolean).join(", ") || "None" : "None";
  openDrawer(`
    <div class="d-head">${statusBadge(v)}<h2>Video ${esc(v.id)}</h2></div>
    ${media ? `<div class="d-media">${media}</div>` : ""}
    <div class="d-section"><div class="section-label">Prompt</div><div class="d-prompt">${esc(v.prompt)}</div></div>
    ${timeline(v)}
    <div class="d-section"><div class="section-label">Timing</div><dl class="kv">
      <dt>Waiting before render</dt><dd>${t.startedAt ? fmtDur(t.startedAt - t.requestedAt) : "—"}</dd>
      <dt>Render time</dt><dd>${t.startedAt && e ? fmtDur(e - t.startedAt) : "—"}</dd>
      <dt>Total (request → result)</dt><dd>${e ? fmtDur(e - t.requestedAt) : isActive(v) ? fmtDur(now() - t.requestedAt) + "…" : "—"}</dd>
      <dt>kie.ai costTime</dt><dd>${v.kie?.costTime != null ? v.kie.costTime + " s" : "—"}</dd>
    </dl></div>
    <div class="d-section"><div class="section-label">kie.ai &amp; billing</div><dl class="kv">
      <dt>Task ID</dt><dd>${esc(v.taskId || "—")}</dd>
      <dt>kie.ai state</dt><dd>${esc(v.kie?.state || "—")}</dd>
      <dt>Credits charged by kie.ai</dt><dd>${n0(v.kie?.creditsConsumed || 0)}</dd>
      <dt>Cost to you</dt><dd>${money((v.kie?.creditsConsumed || 0) * s.costPerCredit)}</dd>
      <dt>User's allowance</dt><dd class="text">${v.status === "completed" ? (v.givenBack ? "1 used, then given back" : "1 video used") : v.status === "failed" ? "Not counted (failed)" : "1 reserved"}</dd>
      ${v.kie?.failCode ? `<dt>Fail code</dt><dd>${esc(v.kie.failCode)}</dd><dt>Fail message</dt><dd class="text">${esc(v.kie.failMsg || "")}</dd>` : ""}
    </dl></div>
    ${(v.attempts || []).length > 1 || v.nextRetryAt ? `<div class="d-section"><div class="section-label">Attempts</div><div class="table-wrap"><table class="tbl"><tbody>${v.attempts.map((a) => `<tr><td>${a.n}</td><td class="when">${esc(fmtTime(a.startedAt))}<small>${esc(fmtDur(a.endedAt - a.startedAt))}</small></td><td>${esc(a.result)}<br><small class="dim">${esc(a.failMsg || "")}</small></td><td class="num">${n0(a.credits)} cr</td><td class="mono">${esc((a.taskId || "—").slice(0, 10))}</td></tr>`).join("")}</tbody></table></div>${v.nextRetryAt ? `<div class="tile-foot">Next attempt at ${esc(fmtTime(v.nextRetryAt))}</div>` : ""}</div>` : ""}
    <div class="d-section"><div class="section-label">Request</div><dl class="kv">
      <dt>User</dt><dd class="text"><button class="link-btn" data-open-user="${esc(v.userId)}">${esc(u?.name || "Unknown")}</button></dd>
      <dt>Aspect ratio</dt><dd>${esc(v.ratio === "auto" ? "Auto" : v.ratio)}</dd>
      <dt>Length requested</dt><dd>${v.duration > 0 ? v.duration + " s" : "Auto"}</dd>
      <dt>Length delivered</dt><dd>${v.actualDuration ? v.actualDuration + " s" : "—"}</dd>
      <dt>Size delivered</dt><dd>${v.width ? `${v.width}×${v.height}` : "—"}</dd>
      <dt>References</dt><dd class="text">${esc(refsTxt)}</dd>
      <dt>Continues a video</dt><dd>${esc(v.previousVideoId || "No")}</dd>
    </dl></div>
    <div class="d-actions">
      ${v.status === "completed" && v.videoUrl && !state.demo && fileAge < 14 * DAY ? `<a class="btn primary" href="${esc(C.apiBase)}/admin/videos/${encodeURIComponent(v.id)}/download" target="_blank" rel="noopener">${ICONS.dl}Download MP4</a>` : ""}
      ${v.status === "completed" && !v.givenBack ? `<button class="btn" data-giveback="${esc(v.id)}">Give 1 video back to user</button>` : ""}
      <button class="btn ghost" data-copy="${esc(v.taskId || v.id)}">Copy task ID</button>
    </div>`);
}
function showUser(id) {
  const u = state.data.users.find((x) => x.id === id); if (!u) return;
  drawerFor = { type: "user", id };
  const us = userStats(id), s = stats();
  const vids = state.data.videos.filter((v) => v.userId === id).slice(0, 12);
  const hist = state.data.audit.filter((a) => a.target === u.name).slice(0, 12);
  openDrawer(`
    <div class="d-head">${userCell(u)}${u.status === "blocked" ? `<span class="st blocked" style="align-self:flex-start"><i></i>Blocked</span>` : ""}</div>
    <div class="grid g-2">
      ${tile("Videos left", `<span class="big-num" style="font-size:28px">${n0(u.videosLeft)}</span>`)}
      ${tile("Made", n0(us.ok), `${us.failed} failed · ${us.active} in progress`)}
    </div>
    <div class="d-actions">
      <button class="btn primary" data-allow="${esc(u.id)}">Set videos</button>
      <button class="btn" data-quick-add="${esc(u.id)}" data-n="10">+10</button>
      <button class="btn" data-quick-add="${esc(u.id)}" data-n="50">+50</button>
      <button class="btn" data-quick-add="${esc(u.id)}" data-n="100">+100</button>
      <button class="btn" data-password="${esc(u.id)}">Set password</button>
      <button class="btn ${u.status === "blocked" ? "" : "danger"}" data-block="${esc(u.id)}">${u.status === "blocked" ? "Unblock" : "Block"}</button>
    </div>
    <div class="d-section"><div class="section-label">Account</div><dl class="kv">
      <dt>Email</dt><dd>${esc(u.email)}</dd>
      <dt>Joined</dt><dd>${esc(fmtDT(u.createdAt, false))}</dd>
      <dt>Last video</dt><dd>${esc(us.lastAt ? fmtDT(us.lastAt) : "never")}</dd>
      <dt>kie.ai credits used</dt><dd>${n0(us.credits)} · ${money(us.credits * s.costPerCredit)}</dd>
    </dl></div>
    <div class="d-section"><div class="section-label">Recent videos</div>
      ${vids.length ? `<div class="table-wrap"><table class="tbl"><tbody>${vids.map((v) => `<tr class="clickable" data-video="${esc(v.id)}"><td class="when">${esc(fmtDate(v.timestamps.requestedAt))}<small>${esc(fmtTime(v.timestamps.requestedAt))}</small></td><td class="prompt-cell" style="max-width:200px">${esc(v.prompt)}</td><td>${statusBadge(v)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="tile-foot">No videos yet.</div>`}
      ${us.total > 12 ? `<button class="link-btn" data-user-videos="${esc(u.id)}">See all ${n0(us.total)} videos →</button>` : ""}
    </div>
    <div class="d-section"><div class="section-label">Allowance &amp; account history</div>
      ${hist.length ? `<div class="table-wrap"><table class="tbl"><tbody>${hist.map((a) => `<tr><td class="when">${esc(fmtDate(a.at))}<small>${esc(fmtTime(a.at))}</small></td><td>${esc(a.action)}</td><td class="dim">${esc(a.detail)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="tile-foot">No changes yet.</div>`}
    </div>`);
}

// ═════════ Dialogs ═════════
function openDialog(html, onSubmit) {
  const form = $("#dialogForm");
  form.innerHTML = html;
  $("#dialog").hidden = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector("[type=submit]"); if (btn) btn.disabled = true;
    try { await onSubmit(new FormData(form)); closeDialog(); }
    catch (err) { toast(err.message || "Couldn't save", "err"); if (btn) btn.disabled = false; }
  };
  setTimeout(() => form.querySelector("input:not([type=hidden]), select")?.focus(), 30);
}
function closeDialog() { $("#dialog").hidden = true; $("#dialogForm").innerHTML = ""; }
$("#dialog").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeDialog(); });

function allowanceDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u) return;
  const s = stats();
  openDialog(`
    <h3>Videos for ${esc(u.name)}</h3><p>Currently <b>${n0(u.videosLeft)}</b> videos left. Every successful video uses 1; failed ones don't.</p>
    <div class="seg" id="allowMode"><button type="button" data-v="add" class="is-on">Add</button><button type="button" data-v="remove">Remove</button><button type="button" data-v="set">Set exactly</button></div>
    <input type="hidden" name="mode" value="add">
    <div class="form-row"><label for="allowAmt">How many videos</label>
      <div class="stepper"><button type="button" class="btn" data-step="-1">−</button><input class="field" id="allowAmt" name="amount" type="number" min="0" value="10" required><button type="button" class="btn" data-step="1">+</button></div>
      <div class="quick">${[10, 25, 50, 100, 300].map((n) => `<button type="button" data-q="${n}">${n}</button>`).join("")}</div></div>
    <div class="preview-line" id="allowPreview"></div>
    <div class="form-row"><label for="allowNote">Note (optional)</label><input class="field" id="allowNote" name="note" maxlength="140" placeholder="e.g. Paid for 100 videos"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>`,
    async (fd) => {
      const mode = fd.get("mode"), amount = Math.max(0, parseInt(fd.get("amount"), 10) || 0);
      state.data = await state.api.setAllowance(uid, mode, amount, String(fd.get("note") || "").trim());
      toast(`${u.name} now has ${n0(state.data.users.find((x) => x.id === uid).videosLeft)} videos`, "ok");
      rerender();
    });
  const form = $("#dialogForm"), amt = $("#allowAmt"), modeInput = form.querySelector("[name=mode]");
  const update = () => {
    const a = Math.max(0, parseInt(amt.value, 10) || 0), m = modeInput.value;
    const after = Math.max(0, m === "set" ? a : m === "add" ? u.videosLeft + a : u.videosLeft - a);
    const extra = (after - u.videosLeft) * state.data.settings.creditsPerVideo;
    const over = s.allocatedCredits + extra > state.data.kie.balance;
    $("#allowPreview").innerHTML = `<b>${n0(u.videosLeft)}</b> → <b>${n0(after)}</b> videos` + (over && after > u.videosLeft ? ` · <span style="color:var(--warn)">more than the kie.ai balance covers</span>` : "");
  };
  $("#allowMode").addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    $$("#allowMode button").forEach((x) => x.classList.toggle("is-on", x === b));
    modeInput.value = b.dataset.v;
    if (b.dataset.v === "set") amt.value = u.videosLeft;
    update();
  });
  form.addEventListener("click", (e) => {
    const st = e.target.closest("[data-step]"); if (st) { amt.value = Math.max(0, (parseInt(amt.value, 10) || 0) + Number(st.dataset.step)); update(); }
    const q = e.target.closest("[data-q]"); if (q) { amt.value = q.dataset.q; update(); }
  });
  amt.addEventListener("input", update);
  update();
}
function addUserDialog() {
  openDialog(`
    <h3>Add user</h3><p>They'll be able to make videos up to their allowance.</p>
    <div class="form-row"><label for="nuName">Name</label><input class="field" id="nuName" name="name" required maxlength="80"></div>
    <div class="form-row"><label for="nuEmail">Email</label><input class="field" id="nuEmail" name="email" type="email" required maxlength="120"></div>
    <div class="form-row"><label for="nuPass">Password</label><input class="field" id="nuPass" name="password" type="text" minlength="6" required value="${esc(randomPassword())}"><small>They sign in with their email and this password. Send it to them.</small></div>
    <div class="form-row"><label for="nuVideos">Videos to start with</label><input class="field" id="nuVideos" name="videos" type="number" min="0" value="${state.data.settings.defaultAllowance}" required></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Add user</button></div>`,
    async (fd) => {
      state.data = await state.api.addUser({ name: String(fd.get("name")).trim(), email: String(fd.get("email")).trim(), password: String(fd.get("password")), videos: Math.max(0, parseInt(fd.get("videos"), 10) || 0) });
      toast("User added", "ok"); rerender();
    });
}
function randomPassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const a = new Uint32Array(10); crypto.getRandomValues(a);
  return [...a].map((n) => chars[n % chars.length]).join("");
}
function passwordDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u) return;
  openDialog(`
    <h3>New password for ${esc(u.name)}</h3><p>They'll be signed out everywhere and must use the new password.</p>
    <div class="form-row"><label for="pwNew">New password</label><input class="field" id="pwNew" name="password" type="text" minlength="6" required value="${esc(randomPassword())}"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save password</button></div>`,
    async (fd) => { state.data = await state.api.setPassword(uid, String(fd.get("password"))); toast("Password changed", "ok"); rerender(); });
}
function topupDialog() {
  openDialog(`
    <h3>Record a kie.ai top-up</h3><p>After buying credits on kie.ai, record it here so cost per video stays accurate.</p>
    <div class="form-row"><label for="tuCredits">Credits bought</label><input class="field" id="tuCredits" name="credits" type="number" min="1" step="1" required placeholder="e.g. 20000"></div>
    <div class="form-row"><label for="tuUsd">Amount paid (USD)</label><input class="field" id="tuUsd" name="usd" type="number" min="0" step="0.01" required placeholder="e.g. 100"><small id="tuRate"></small></div>
    <div class="form-row"><label for="tuNote">Note (optional)</label><input class="field" id="tuNote" name="note" maxlength="140" placeholder="e.g. Invoice #1234"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Record top-up</button></div>`,
    async (fd) => {
      state.data = await state.api.recordTopup({ credits: parseInt(fd.get("credits"), 10), usd: parseFloat(fd.get("usd")), note: String(fd.get("note") || "").trim() });
      toast("Top-up recorded", "ok"); rerender();
    });
  const upd = () => { const c = parseFloat($("#tuCredits").value), u = parseFloat($("#tuUsd").value); $("#tuRate").textContent = c > 0 && u >= 0 ? `${money(u / c)} per credit · ≈ ${n0(c / state.data.settings.creditsPerVideo)} videos of 30s` : ""; };
  $("#tuCredits").addEventListener("input", upd); $("#tuUsd").addEventListener("input", upd);
}

// ═════════ Router & global handlers ═════════
function setActions() {
  const a = $("#pageActions");
  if (state.page === "videos") a.innerHTML = `<button class="btn sm" id="exportCsv">${ICONS.dl}<span>Export CSV</span></button>`;
  else if (state.page === "plan") a.innerHTML = `<button class="btn sm primary" id="addSale">${ICONS.plus}<span>Record sale</span></button>`;
  else if (state.page === "users") a.innerHTML = `<button class="btn sm primary" id="addUser">${ICONS.plus}<span>Add user</span></button>`;
  else if (state.page === "credits") a.innerHTML = `<button class="btn sm" id="refreshBal2">${ICONS.refresh}<span>Refresh balance</span></button>`;
  else a.innerHTML = "";
}
function sidebarStatus() {
  const d = state.data, s = stats();
  $("#navActive").textContent = s.inProgress ? s.inProgress : "";
  $("#navCreditAlert").hidden = !(d.kie.balance < d.settings.lowBalanceAlert);
  $("#navPlanAlert").hidden = getPlan(d).status === "ok";
  $("#sideStatus").innerHTML = `<b>kie.ai</b> · ${n0(d.kie.balance)} credits<br>${d.settings.paused ? `<span style="color:var(--warn)">Generation paused</span>` : "Generation on"}`;
}
function rerender() {
  tipHide();
  const p = PAGES[state.page] || PAGES.overview;
  $("#pageTitle").textContent = p.title;
  $("#pageSub").textContent = p.sub();
  $$("#sideNav a").forEach((a) => a.classList.toggle("is-on", a.dataset.page === state.page));
  setActions();
  $("#page").innerHTML = p.render();
  sidebarStatus();
  requestAnimationFrame(drawCharts);
  if (drawerFor) (drawerFor.type === "video" ? showVideo : showUser)(drawerFor.id);
}
function route() {
  const page = (location.hash.match(/^#\/(\w+)/) || [])[1] || "overview";
  state.page = PAGES[page] ? page : "overview";
  closeDrawer();
  $("#side").classList.remove("open");
  rerender();
  window.scrollTo(0, 0);
}
addEventListener("hashchange", route);
addEventListener("scroll", tipHide, { passive: true });
$("#menuBtn").addEventListener("click", () => $("#side").classList.toggle("open"));

// filters (update table only, so inputs keep focus)
function updateVideoTable() {
  const list = filteredVideos();
  const credits = list.reduce((s, v) => s + (v.kie?.creditsConsumed || 0), 0);
  $("#vTable").innerHTML = videoTable(list);
  $("#vCount").textContent = `${n0(list.length)} videos · ${n0(list.filter((v) => v.status === "completed").length)} completed · ${n0(list.filter((v) => v.status === "failed").length)} failed · ${n0(credits)} kie.ai credits (${money(credits * stats().costPerCredit)})`;
}
document.addEventListener("input", (e) => {
  if (e.target.id === "vSearch") { state.vf.q = e.target.value; updateVideoTable(); }
  if (e.target.id === "uSearch") { state.uf.q = e.target.value; $("#uTable").innerHTML = usersTable(filteredUsers()); }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "vStatus") { state.vf.status = e.target.value; updateVideoTable(); }
  if (e.target.id === "vUser") { state.vf.user = e.target.value; updateVideoTable(); }
});
document.addEventListener("click", async (e) => {
  const seg = e.target.closest("[data-seg] button");
  if (seg) {
    const which = seg.parentElement.dataset.seg, v = seg.dataset.v;
    if (which === "vrange") { state.vf.range = v; $$("button", seg.parentElement).forEach((b) => b.classList.toggle("is-on", b === seg)); updateVideoTable(); }
    if (which === "ustatus") { state.uf.status = v; $$("button", seg.parentElement).forEach((b) => b.classList.toggle("is-on", b === seg)); $("#uTable").innerHTML = usersTable(filteredUsers()); }
    if (which === "atype") { state.af.type = v; rerender(); }
    return;
  }
  const allow = e.target.closest("[data-allow]"); if (allow) { e.stopPropagation(); return allowanceDialog(allow.dataset.allow); }
  const pw = e.target.closest("[data-password]"); if (pw) return passwordDialog(pw.dataset.password);
  const qa = e.target.closest("[data-quick-add]");
  if (qa) {
    const n = Number(qa.dataset.n);
    state.data = await state.api.setAllowance(qa.dataset.quickAdd, "add", n, "Quick add");
    toast(`Added ${n} videos`, "ok"); return rerender();
  }
  const blk = e.target.closest("[data-block]");
  if (blk) {
    const u = state.data.users.find((x) => x.id === blk.dataset.block);
    const next = u.status === "blocked" ? "active" : "blocked";
    if (next === "blocked" && !confirm(`Block ${u.name}? They won't be able to make videos.`)) return;
    state.data = await state.api.setUserStatus(u.id, next);
    toast(next === "blocked" ? `${u.name} blocked` : `${u.name} unblocked`, "ok"); return rerender();
  }
  const gb = e.target.closest("[data-giveback]");
  if (gb) {
    if (!confirm("Give this user 1 video back? (e.g. the result was unusable)")) return;
    state.data = await state.api.giveBack(gb.dataset.giveback, "");
    toast("1 video given back", "ok"); return rerender();
  }
  const cp = e.target.closest("[data-copy]"); if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); return toast("Copied"); }
  const ou = e.target.closest("[data-open-user]"); if (ou) return showUser(ou.dataset.openUser);
  const uv = e.target.closest("[data-user-videos]");
  if (uv) { state.vf = { range: "all", status: "all", user: uv.dataset.userVideos, q: "" }; location.hash = "#/videos"; return; }
  const vrow = e.target.closest("tr[data-video]"); if (vrow) return showVideo(vrow.dataset.video);
  const urow = e.target.closest("tr[data-user]"); if (urow) return showUser(urow.dataset.user);
  const id = e.target.closest("button")?.id;
  if (id === "addUser") addUserDialog();
  if (id === "addTopup") topupDialog();
  if (id === "addSale") saleDialog();
  if (id === "refreshBal" || id === "refreshBal2") { state.data = await state.api.refreshBalance(); toast("Balance refreshed from kie.ai", "ok"); rerender(); }
  if (id === "exportCsv") exportCsv();
  if (id === "saveSettings") {
    const s = { leadDays: Math.max(0, parseInt($("#setLead").value, 10) || 0), coverDays: Math.max(1, parseInt($("#setCover").value, 10) || 30), paused: $("#setPaused").checked, defaultAllowance: Math.max(0, parseInt($("#setDefault").value, 10) || 0), lowBalanceAlert: Math.max(0, parseInt($("#setLow").value, 10) || 0), creditsPerVideo: Math.max(1, parseInt($("#setPer").value, 10) || 180), keepMinutes: Math.max(5, parseInt($("#setKeep").value, 10) || 60), autoRetries: Math.min(5, Math.max(0, parseInt($("#setRetries").value, 10) || 0)) };
    state.data = await state.api.saveSettings(s); toast("Settings saved", "ok"); rerender();
  }
  if (id === "resetDemo") { if (confirm("Reset all demo data in the admin panel?")) { demoApi.reset(); state.data = await state.api.load(); toast("Demo data reset", "ok"); rerender(); } }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDialog(); closeDrawer(); } });

function exportCsv() {
  const list = filteredVideos();
  const iso = (ms) => (ms ? new Date(ms).toISOString() : "");
  const sec = (a, b) => (a && b ? Math.round((b - a) / 1000) : "");
  const cpc = stats().costPerCredit;
  const head = ["video_id", "kie_task_id", "user", "email", "status", "requested_at", "sent_to_kie_at", "started_at", "completed_at", "failed_at", "wait_seconds", "render_seconds", "total_seconds", "ratio", "duration_requested", "duration_delivered", "width", "height", "ref_images", "ref_videos", "ref_audios", "kie_credits", "cost_usd", "counted_against_allowance", "fail_code", "fail_message", "prompt"];
  const rows = list.map((v) => {
    const u = state.data.users.find((x) => x.id === v.userId) || {};
    const t = v.timestamps, e = endAt(v);
    return [v.id, v.taskId, u.name, u.email, v.status, iso(t.requestedAt), iso(t.submittedAt), iso(t.startedAt), iso(t.completedAt), iso(t.failedAt),
      sec(t.requestedAt, t.startedAt), sec(t.startedAt, e), sec(t.requestedAt, e), v.ratio, v.duration, v.actualDuration ?? "", v.width ?? "", v.height ?? "",
      v.refs?.images ?? 0, v.refs?.videos ?? 0, v.refs?.audios ?? 0, v.kie?.creditsConsumed ?? 0, ((v.kie?.creditsConsumed || 0) * cpc).toFixed(4),
      v.status === "completed" && !v.givenBack ? "yes" : "no", v.kie?.failCode ?? "", v.kie?.failMsg ?? "", v.prompt];
  });
  const csv = [head, ...rows].map((r) => r.map((c) => { const s = String(c ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `videos-${dayKey(now())}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  toast(`Exported ${n0(list.length)} videos`, "ok");
}

// ═════════ Init ═════════
async function start() {
  try { state.data = await state.api.load(); }
  catch (err) {
    if (err.status === 401) { $("#auth").hidden = false; setTimeout(() => $("#authPass").focus(), 50); return false; }
    console.error(err); $("#page").innerHTML = `<div class="alert bad">${ICONS.warn}<div><b>Couldn't load admin data.</b> ${esc(err.message)}</div></div>`; return false;
  }
  $("#auth").hidden = true;
  route();
  return true;
}
$("#authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#authErr").textContent = "";
  const r = await fetch(`${C.apiBase}/admin/login`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#authPass").value }) }).catch(() => null);
  if (!r || !r.ok) { const d = r ? await r.json().catch(() => ({})) : {}; $("#authErr").textContent = d.error || "Couldn't sign in"; return; }
  $("#authPass").value = "";
  if (await start()) startLive();
});
$("#adminSignOut").addEventListener("click", async () => {
  await fetch(`${C.apiBase}/admin/logout`, { method: "POST", credentials: "include" }).catch(() => {});
  location.reload();
});
let live = false;
function startLive() {
  if (live) return; live = true;
  // Live: refresh when the studio (demo) changes, and every 15s for the real backend
  addEventListener("storage", async (e) => { if (state.demo && (e.key === demoApi.STUDIO_KEY)) { state.data = await state.api.load(); rerender(); } });
  setInterval(async () => {
    if (!$("#dialog").hidden || !state.data) return;
    try { state.data = await state.api.load(); if (["overview", "videos", "plan"].includes(state.page) && !document.activeElement?.matches("input,select")) rerender(); else sidebarStatus(); } catch {}
  }, 15000);
}
async function init() {
  if (C.demo === true || location.protocol === "file:") state.demo = true;
  else if (C.demo === false) state.demo = false;
  else { try { await getRetry("/health"); state.demo = false; } catch (e) { state.demo = e.status === 404; } }
  state.api = state.demo ? demoApi : httpApi;
  $("#demoBanner").hidden = !state.demo;
  $("#adminSignOut").hidden = state.demo;
  if (await start()) startLive();
}
init();
})();
