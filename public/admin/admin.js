/* ─────────────────────────────────────────────────────────────
   Studio — admin panel
   Full control: customers and their credits, prices, models, every generation
   with exact timings, kie.ai credits (usage, balance, top-ups), activity log.
   ───────────────────────────────────────────────────────────── */
(() => {
"use strict";

const C = window.STUDIO_CONFIG;
const ACTIVE = ["queued", "waiting", "queuing", "generating"];
const DAY = 86400000;

const { MODELS, applyRates } = window.StudioModels;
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

// ═════════ Data layer ═════════
// Endpoints: ../README.md (Admin API).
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
  // Changes (add credits, top-ups…) are NOT repeated automatically: they could apply twice.
  setPassword(id, password) { return this.call("POST", `/users/${id}/password`, { password }); },
  async call(method, path, body) {
    const r = await fetch(`${C.apiBase}/admin${path}`, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  },
  addUser(u) { return this.call("POST", "/users", u); },
  setUserStatus(id, status) { return this.call("PATCH", `/users/${id}`, { status }); },
  giveBack(videoId, note) { return this.call("POST", `/videos/${videoId}/give-back`, { note }); },
  startCredits(id, p) { return this.call("POST", `/users/${id}/credits`, p); },
  adjustCredits(id, change) { return this.call("POST", `/users/${id}/credits/adjust`, change); },
  endCredits(id) { return this.call("DELETE", `/users/${id}/credits`); },
  recordTopup(t) { return this.call("POST", "/credits/topups", t); },
  saveSettings(s) { return this.call("PUT", "/settings", s); },
  refreshBalance() { return this.call("POST", "/credits/refresh"); },
};

// ═════════ State ═════════
const state = {
  api: httpApi, data: null, page: "overview",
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
  const customerCredits = activeUsers.reduce((s, u) => s + (hasCredits(u) ? u.credits.left : 0), 0);
  const okVideos = d.videos.filter(ok);
  const avgCredits = okVideos.length ? credits(okVideos) / okVideos.length : 0;
  return {
    today: { total: vToday.length, ok: vToday.filter(ok).length, failed: vToday.filter((v) => v.status === "failed").length },
    yesterday: { ok: vYest.filter(ok).length },
    m30: { total: v30.length, ok: v30.filter(ok).length, failed: v30.filter((v) => v.status === "failed").length },
    successRate: finished30.length ? finished30.filter(ok).length / finished30.length : null,
    avgTotal7: renders7.length ? renders7.reduce((a, b) => a + b, 0) / renders7.length : null,
    inProgress: d.videos.filter(isActive).length,
    creditsToday: creditsSince(today), credits7: creditsSince(t - 7 * DAY), credits30: creditsSince(t - 30 * DAY),
    perDay7, daysLeft: perDay7 > 0 ? d.kie.balance / perDay7 : null,
    customerCredits, allocatedCredits: Math.round(getPlan(d).needed),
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
const settingsText = (v) => isImage(v) ? `${modelOf(v).name} ${v.quality} · ${v.ratio === "auto" ? "Auto" : v.ratio}` : `${modelOf(v).name} ${v.quality || "720p"} · ${v.ratio === "auto" ? "Auto" : v.ratio} · ${v.duration > 0 ? v.duration + "s" : "Auto"}`;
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
  if (p.status === "now") return ["bad", `Top up now: ${x}`, why || `The balance (${n0(p.balance)} credits) can't cover what your customers can still use.`];
  if (p.missing) return ["warn", p.topUpBy ? `Top up ${x} by ${fmtDate(p.topUpBy)}` : `Top up ${x} soon`, why || "The balance doesn't cover every credit your customers have left."];
  return ["ok", "No top-up needed", p.needed ? "The balance covers every credit your customers have left." : "No customer has credits right now."];
}
function alertsHTML(s) {
  const d = state.data, out = [];
  if (d.settings.paused) out.push(`<div class="alert warn">${ICONS.warn}<div><b>Generation is paused.</b> Users can't start new videos. Turn it back on in Settings.</div></div>`);
  if (d.kie.balance < d.settings.lowBalanceAlert) out.push(`<div class="alert bad">${ICONS.warn}<div><b>kie.ai balance is low:</b> ${n0(d.kie.balance)} credits (alert at ${n0(d.settings.lowBalanceAlert)}). Top up on kie.ai, then record it under kie.ai credits.</div></div>`);
  const off = (d.settings.modelsOff || []).map((m) => MODELS[m]?.name).filter(Boolean);
  if (off.length) {
    const auto = d.audit.find((a) => a.action === "Model switched off" && off.includes(a.target));
    out.push(`<div class="alert warn">${ICONS.warn}<div><b>${esc(off.join(", "))} ${off.length > 1 ? "are" : "is"} switched off.</b> ${auto ? esc(auto.detail) : "Customers can't use it. Turn it on in Settings."}</div></div>`);
  }
  for (const u of d.users) if (u.credits && u.status === "active") {
    const left = u.credits.endsAt - now();
    if (left <= 0 && left > -7 * DAY) out.push(`<div class="alert warn">${ICONS.warn}<div><b>${esc(u.name)}'s credits ended</b> on ${esc(fmtDT(u.credits.endsAt, false))}. Renew it when they pay.</div></div>`);
  }
  const p = getPlan(d), [cls, head, why] = planText(p);
  if (p.status !== "ok") out.push(`<div class="alert ${cls}">${ICONS.warn}<div><b>${esc(head)}.</b> ${esc(why)} <a class="link-btn" href="#/plan">Open the planner</a></div></div>`);
  if (!out.length) out.push(`<div class="alert ok">${ICONS.ok}<div><b>All good.</b> The kie.ai balance covers every customer's credits and generation is running.</div></div>`);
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
  const rows = [...p.customers].sort((a, b) => b.needed - a.needed);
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
      ${tile("kie.ai balance", `${n0(p.balance)}<small>credits</small>`, `worth ${usdFor(p.balance)}`)}
      ${tile("Needed for what you sold", `${n0(p.needed)}<small>credits</small>`, p.needed ? "at most, if customers use every credit" : "no customer has credits")}
      ${tile("Missing", p.missing ? `${n0(p.missing)}<small>credits</small>` : "0", p.missing ? `≈ ${usdFor(p.missing)} to cover everything sold` : "fully covered")}
      ${tile("Used per day", p.perDay ? `${n0(p.perDay)}<small>credits</small>` : "—", p.perDay ? `${n0(p.sample)} made in the last ${p.days < 1.5 ? "day" : Math.round(p.days) + " days"}${p.sample < 10 ? ", rough estimate" : ""}` : "nothing made in the last 7 days")}
    </div>
    ${chart ? chartPanel("chPlan", "When credits run out", `Estimate: ${n0(p.perDay)} credits a day, without a top-up`) : ""}
    <section class="panel">
      <div class="panel-head"><div><h3>Customers with credits</h3><p>1 customer credit needs at most ${API_PER_CREDIT} kie.ai credits</p></div></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Customer</th><th class="num">Credits left</th><th class="num">kie.ai credits needed</th><th class="num">Ends</th></tr></thead>
      <tbody>${rows.length ? rows.map((u) => `<tr class="clickable" data-user="${esc(u.id)}"><td>${userCell(byId(u.id))}</td><td class="num">${n0(u.left)}</td><td class="num">${n0(u.needed)}</td><td class="num">${esc(fmtDT(u.endsAt, false))}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="4">No customer has credits. Give some under Users.</td></tr>`}</tbody></table></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>Sales</h3><p>${n0(sales.length)} sale${sales.length === 1 ? "" : "s"}, ${money(sales.reduce((s, x) => s + x.usd, 0))} in total. Profit is before payment fees.</p></div></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Customer</th><th>Sold</th><th class="num">Paid</th><th class="num">Est. credit cost</th><th class="num">Est. profit</th><th>Note</th></tr></thead>
      <tbody>${sales.length ? sales.map((x) => { const most = x.type === "credits", cost = (most ? x.credits * API_PER_CREDIT : x.videos * x.seconds * 6) * stats().costPerCredit; return `<tr><td class="when">${esc(fmtDate(x.at))}<small>${esc(fmtTime(x.at))}</small></td><td>${esc(byId(x.userId).name)}</td><td>${most ? `${n0(x.credits)} credits, ${x.days} days` : `${n0(x.videos)} videos of ${x.seconds}s`}</td><td class="num">${money(x.usd)}</td><td class="num">${most ? "max " : ""}${money(cost)}</td><td class="num">${most ? "min " : ""}${money(x.usd - cost)}</td><td class="dim">${esc(x.note || "")}</td></tr>`; }).join("") : `<tr class="empty-row"><td colspan="7">No sales recorded yet.</td></tr>`}</tbody></table></div>
    </section>`;
}
const PAGES = {
  plan: { title: "Top-up planner", sub: () => `Balance checked ${ago(state.data.kie.checkedAt)}`, render: renderPlan },
  overview: { title: "Overview", sub: () => `Updated ${fmtTime(now())}`, render: renderOverview },
  videos: { title: "Generations", sub: () => "Every video and image with exact timings, status and cost", render: renderVideos },
  users: { title: "Users", sub: () => "Customers, their credits and access", render: renderUsers },
  credits: { title: "kie.ai credits", sub: () => `Balance checked ${ago(state.data.kie.checkedAt)}`, render: renderCredits },
  activity: { title: "Activity log", sub: () => "Every admin change, newest first", render: renderActivity },
  settings: { title: "Settings", sub: () => "Prices, models, alerts and generation controls", render: renderSettings },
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
        <div class="tile-foot">worth ${money(d.kie.balance * s.costPerCredit)} · ${s.daysLeft != null ? `~${Math.floor(s.daysLeft)} days at current pace` : "no recent usage"}</div>
      </div>
      ${tile("Made today", `${n0(s.today.ok)}<small>completed</small>`, `<span class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "+" : ""}${delta}</span> vs yesterday · ${s.today.failed} failed · ${s.inProgress} in progress`)}
      ${tile("Success rate", s.successRate == null ? "—" : `${(s.successRate * 100).toFixed(1)}%`, `last 30 days · ${n0(s.m30.ok)} of ${n0(s.m30.ok + s.m30.failed)} finished`)}
      ${tile("Avg. waiting time", s.avgTotal7 == null ? "—" : fmtDur(s.avgTotal7), "request → ready, last 7 days")}
    </div>
    <div class="grid g-21">
      ${chartPanel("chVideos", "Made per day", "Last 14 days, by request date", [{ label: "Completed", color: "var(--c-done)" }, { label: "Failed", color: "var(--c-fail)" }])}
      <section class="panel">
        <div class="panel-head"><div><h3>Customer credits vs balance</h3><p>Can kie.ai cover what customers can still use?</p></div></div>
        <dl class="kv" style="margin-bottom:14px">
          <dt>Customer credits left</dt><dd>${n0(s.customerCredits)}</dd>
          <dt>kie.ai credits needed for them</dt><dd>${n0(s.allocatedCredits)}</dd>
          <dt>kie.ai balance</dt><dd>${n0(d.kie.balance)}</dd>
          <dt>Spare after that</dt><dd style="color:${d.kie.balance - s.allocatedCredits < 0 ? "var(--danger)" : "#53c556"}">${n0(d.kie.balance - s.allocatedCredits)}</dd>
        </dl>
        <div class="meter ${s.allocatedCredits > d.kie.balance ? "bad" : ""}"><span style="width:${Math.min(100, (s.allocatedCredits / Math.max(1, d.kie.balance)) * 100)}%"></span></div>
        <div class="tile-foot" style="margin-top:8px">${Math.round((s.allocatedCredits / Math.max(1, d.kie.balance)) * 100)}% of the balance is promised to customers</div>
        <div style="margin-top:16px"><a class="btn sm" href="#/users">Manage credits</a></div>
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
          <dt>Avg. kie.ai credits each</dt><dd>${n0(s.avgCredits)}</dd>
          <dt>Avg. cost each</dt><dd>${money(s.avgCostPerVideo)}</dd>
          <dt>Spent, 30 days</dt><dd>${money(s.credits30 * s.costPerCredit)}</dd>
        </dl>
      </section>
    </div>
    <section class="panel">
      <div class="panel-head"><div><h3>Latest</h3><p>Click a row for the full timeline</p></div><span class="spacer"></span><a class="link-btn" href="#/videos">See all →</a></div>
      ${videoTable(recent, true)}
    </section>`;
}

function videoTable(list, compactView = false) {
  if (!list.length) return `<div class="table-wrap"><table class="tbl"><tbody><tr class="empty-row"><td>Nothing matches these filters.</td></tr></tbody></table></div>`;
  return `<div class="table-wrap"><table class="tbl"><thead><tr>
      <th>Requested</th><th>User</th><th>Prompt</th><th>Settings</th><th>Status</th><th class="num">Wait</th><th class="num">Render</th><th class="num">Total</th><th class="num">Customer paid</th><th class="num">kie.ai cost</th>${compactView ? "" : `<th>kie.ai task</th>`}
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
        <td class="num">${v.credits && v.status !== "failed" && !v.givenBack ? n0(v.credits) : `<span class="dim">0</span>`}</td>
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
    <div class="result-count" id="vCount">${n0(list.length)} in total · ${n0(list.filter((v) => v.status === "completed").length)} completed · ${n0(list.filter((v) => v.status === "failed").length)} failed · ${n0(credits)} kie.ai credits (${money(credits * s.costPerCredit)})</div>
    <div id="vTable">${videoTable(list)}</div>`;
}

function filteredUsers() {
  const q = state.uf.q.trim().toLowerCase();
  return state.data.users.filter((u) => (state.uf.status === "all" || u.status === state.uf.status) && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));
}
function usersTable(list) {
  if (!list.length) return `<div class="table-wrap"><table class="tbl"><tbody><tr class="empty-row"><td>No users match.</td></tr></tbody></table></div>`;
  return `<div class="table-wrap"><table class="tbl"><thead><tr><th>User</th><th class="num">Credits left</th><th class="num">Made</th><th class="num">Failed</th><th class="num">In progress</th><th class="num">kie.ai credits</th><th>Last used</th><th>Status</th><th></th></tr></thead>
    <tbody>${list.map((u) => {
      const us = userStats(u.id);
      return `<tr class="clickable" data-user="${esc(u.id)}">
        <td>${userCell(u)}</td>
        <td class="num"><span class="big-num">${n0(u.credits?.left)}</span><br><small class="dim">${u.credits ? (u.credits.expired ? "ended" : `until ${esc(fmtDate(u.credits.endsAt))}`) : "no credits yet"}</small></td>
        <td class="num">${n0(us.ok)}</td>
        <td class="num">${us.failed ? n0(us.failed) : `<span class="dim">0</span>`}</td>
        <td class="num">${us.active ? n0(us.active) : `<span class="dim">0</span>`}</td>
        <td class="num">${n0(us.credits)}</td>
        <td class="dim" title="${esc(fmtDT(us.lastAt))}">${esc(ago(us.lastAt))}</td>
        <td>${u.status === "blocked" ? `<span class="st blocked"><i></i>Blocked</span>` : `<span class="st completed"><i></i>Active</span>`}</td>
        <td><div class="row-actions">${hasCredits(u) ? `<button class="btn sm" data-adjust="${esc(u.id)}">Change credits</button>` : `<button class="btn sm primary" data-week="${esc(u.id)}">${u.credits ? "Renew" : "Give credits"}</button>`}</div></td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}
function renderUsers() {
  charts.length = 0;
  const s = stats(), d = state.data;
  return `
    <div class="grid g-4">
      ${tile("Users", n0(d.users.length), `${n0(d.users.filter((u) => u.status === "active").length)} active · ${n0(d.users.filter((u) => u.status === "blocked").length)} blocked`)}
      ${tile("Customer credits left", n0(s.customerCredits), `${n0(d.users.filter(hasCredits).length)} customer${d.users.filter(hasCredits).length === 1 ? "" : "s"} with credits`)}
      ${tile("kie.ai balance", `${n0(d.kie.balance)}<small>credits</small>`, d.kie.balance >= s.allocatedCredits ? `<span class="up">covers everything sold</span>` : `<span class="down">${n0(s.allocatedCredits - d.kie.balance)} short for everything sold</span>`)}
      ${tile("Made, 30 days", n0(s.m30.ok), `${n0(s.m30.failed)} failed (credits returned)`)}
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
        <div class="tile-foot">worth ${money(d.kie.balance * s.costPerCredit)}</div>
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
        <div class="table-wrap"><table class="tbl"><thead><tr><th>User</th><th class="num">Made</th><th class="num">kie.ai credits</th><th class="num">Cost</th></tr></thead>
        <tbody>${byUser.length ? byUser.map((x) => `<tr class="clickable" data-user="${esc(x.u.id)}"><td>${userCell(x.u)}</td><td class="num">${n0(x.n)}</td><td class="num">${n0(x.c)}</td><td class="num">${money(x.c * s.costPerCredit)}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="4">No usage yet.</td></tr>`}</tbody></table></div>
      </section>
    </div>`;
}

function renderActivity() {
  charts.length = 0;
  const types = [["all", "All"], ["allowance", "Customer credits"], ["users", "Users"], ["videos", "Generations"], ["credits", "kie.ai"], ["settings", "Settings"]];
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
      <div class="setting"><div class="setting-text"><b>Automatic retries</b><small>If kie.ai fails a video without charging (e.g. a timeout), start it again up to this many times (0–5). Never used when credits were charged or the prompt was rejected.</small></div><input class="field" id="setRetries" type="number" min="0" max="5" value="${st.autoRetries ?? 2}"></div>
      <div class="setting"><div class="setting-text"><b>Keep finished videos for (minutes)</b><small>Users can play and download a video for this long after it's ready; then it shows as expired. You can still open it here for up to 14 days (kie.ai keeps files that long).</small></div><input class="field" id="setKeep" type="number" min="5" max="20160" value="${st.keepMinutes ?? 60}"></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>Models and prices</h3><p>In customer credits. A change applies to new generations only, never to ones already started.</p></div></div>
      ${Object.values(MODELS).map((m) => `<div class="setting"><div class="setting-text"><b>${esc(m.name)}</b><small>${m.kind === "image" ? "Credits per image" : "Credits per second"}. Switches itself off if kie.ai ever charges more than the price covers.</small></div>
        <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;justify-content:flex-end">
        ${Object.entries(st.rates[m.id]).map(([k, r]) => `<label style="display:grid;gap:4px"><small class="dim">${k === "image" ? "uploaded image" : esc(k)} (min ${state.data.minRates[m.id][k]})</small><input class="field" style="width:110px" type="number" step="1" min="${state.data.minRates[m.id][k]}" max="10000" data-rate="${m.id}|${esc(k)}" value="${r}"></label>`).join("")}
        <label class="toggle" title="On / off" style="align-self:center"><input type="checkbox" data-model-on="${m.id}" ${(st.modelsOff || []).includes(m.id) ? "" : "checked"}><span class="switch"></span></label></div></div>`).join("")}
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>Your package</h3><p>Pre-filled when you give or renew credits. You can change it for each customer.</p></div></div>
      <div class="setting"><div class="setting-text"><b>Credits</b></div><input class="field" id="setPkgCredits" type="number" min="1" value="${st.packageCredits}"></div>
      <div class="setting"><div class="setting-text"><b>Valid for (days)</b></div><input class="field" id="setPkgDays" type="number" min="1" max="365" value="${st.packageDays}"></div>
      <div class="setting"><div class="setting-text"><b>Price (USD)</b></div><input class="field" id="setPkgUsd" type="number" min="0" step="0.01" value="${st.packageUsd}"></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>kie.ai credits</h3><p>Used for estimates and alerts</p></div></div>
      <div class="setting"><div class="setting-text"><b>Low-balance alert</b><small>Warn on the dashboard when the kie.ai balance drops below this many credits.</small></div><input class="field" id="setLow" type="number" min="0" step="100" value="${st.lowBalanceAlert}"></div>
      <div class="setting"><div class="setting-text"><b>Ask for a top-up this early (days)</b><small>How many days before credits run out you want to be warned.</small></div><input class="field" id="setLead" type="number" min="0" max="30" value="${st.leadDays ?? 3}"></div>
      <div class="setting"><div class="setting-text"><b>kie.ai API key</b><small>Kept on the server only (environment variable <code>KIE_API_KEY</code>), never in the browser.</small></div>${(() => {
        const k = state.data.server?.kie;
        const [cls, txt] = { configured: ["completed", "Connected"], mock: ["active", "Mock (test mode)"], missing: ["failed", "Missing — set KIE_API_KEY"] }[k] || ["", "Unknown"];
        return `<span class="st ${cls}"><i></i>${txt}</span>`;
      })()}</div>
    </section>
    <div style="display:flex;gap:8px;justify-content:flex-end">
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
  const fileAge = v.timestamps.completedAt ? now() - v.timestamps.completedAt : 0;
  const media = v.status === "completed"
    ? (v.videoUrl && fileAge < 14 * DAY ? isImage(v) ? `<img src="${esc(v.videoUrl)}" alt="" style="max-width:100%;display:block;margin:0 auto">` : `<video src="${esc(v.videoUrl)}" controls playsinline></video>` : `<div style="aspect-ratio:${v.width && v.height ? `${v.width}/${v.height}` : "16/9"};max-height:300px;margin:0 auto"><div class="poster poster-demo" style="--p1:#4c1d95;--p2:#be185d;position:absolute;inset:0"></div></div>`)
    : "";
  const refsTxt = v.refs ? [v.refs.images && `${v.refs.images} image${v.refs.images > 1 ? "s" : ""}`, v.refs.videos && `${v.refs.videos} video${v.refs.videos > 1 ? "s" : ""}`, v.refs.audios && `${v.refs.audios} audio`].filter(Boolean).join(", ") || "None" : "None";
  openDrawer(`
    <div class="d-head">${statusBadge(v)}<h2>${isImage(v) ? "Image" : "Video"} ${esc(v.id)}</h2></div>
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
      <dt>Customer credits</dt><dd class="text">${!v.credits ? "none (older video)" : v.status === "completed" ? (v.givenBack ? `${n0(v.credits)} charged, then given back` : `${n0(v.credits)} charged`) : v.status === "failed" ? `0 (${n0(v.credits)} returned)` : `${n0(v.credits)} reserved`}</dd>
      ${v.kie?.failCode ? `<dt>Fail code</dt><dd>${esc(v.kie.failCode)}</dd><dt>Fail message</dt><dd class="text">${esc(v.kie.failMsg || "")}</dd>` : ""}
    </dl></div>
    ${(v.attempts || []).length > 1 || v.nextRetryAt ? `<div class="d-section"><div class="section-label">Attempts</div><div class="table-wrap"><table class="tbl"><tbody>${v.attempts.map((a) => `<tr><td>${a.n}</td><td class="when">${esc(fmtTime(a.startedAt))}<small>${esc(fmtDur(a.endedAt - a.startedAt))}</small></td><td>${esc(a.result)}<br><small class="dim">${esc(a.failMsg || "")}</small></td><td class="num">${n0(a.credits)} cr</td><td class="mono">${esc((a.taskId || "—").slice(0, 10))}</td></tr>`).join("")}</tbody></table></div>${v.nextRetryAt ? `<div class="tile-foot">Next attempt at ${esc(fmtTime(v.nextRetryAt))}</div>` : ""}</div>` : ""}
    <div class="d-section"><div class="section-label">Request</div><dl class="kv">
      <dt>User</dt><dd class="text"><button class="link-btn" data-open-user="${esc(v.userId)}">${esc(u?.name || "Unknown")}</button></dd>
      <dt>Model</dt><dd class="text">${esc(modelOf(v).name)} · ${esc(v.quality || "720p")}</dd>
      <dt>Aspect ratio</dt><dd>${esc(v.ratio === "auto" ? "Auto" : v.ratio)}</dd>
      ${isImage(v) ? "" : `<dt>Length requested</dt><dd>${v.duration > 0 ? v.duration + " s" : "Auto"}</dd>
      ${v.inputSeconds ? `<dt>Reference video charged</dt><dd>${v.inputSeconds} s</dd>` : ""}
      <dt>Length delivered</dt><dd>${v.actualDuration ? v.actualDuration + " s" : "—"}</dd>`}
      <dt>Size delivered</dt><dd>${v.width ? `${v.width}×${v.height}` : "—"}</dd>
      <dt>References</dt><dd class="text">${esc(refsTxt)}</dd>
      <dt>Continues a video</dt><dd>${esc(v.previousVideoId || "No")}</dd>
    </dl></div>
    <div class="d-actions">
      ${v.status === "completed" && v.videoUrl && fileAge < 14 * DAY ? `<a class="btn primary" href="${esc(C.apiBase)}/admin/videos/${encodeURIComponent(v.id)}/download" target="_blank" rel="noopener">${ICONS.dl}Download ${isImage(v) ? "image" : "MP4"}</a>` : ""}
      ${v.status === "completed" && v.credits && !v.givenBack ? `<button class="btn" data-giveback="${esc(v.id)}">Give ${n0(v.credits)} credits back</button>` : ""}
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
      ${tile("Credits left", `<span class="big-num" style="font-size:28px">${n0(u.credits?.left)}</span>`, u.credits ? `${u.credits.expired ? "ended" : "until"} ${esc(fmtDT(u.credits.endsAt, false))}` : "no credits yet")}
      ${tile("Made", n0(us.ok), `${us.failed} failed · ${us.active} in progress`)}
    </div>
    <div class="d-actions">
      ${hasCredits(u) ? `<button class="btn primary" data-adjust="${esc(u.id)}">Change credits</button>
      <button class="btn" data-week="${esc(u.id)}">Renew</button>
      <button class="btn" data-endcredits="${esc(u.id)}">End credits now</button>` : `<button class="btn primary" data-week="${esc(u.id)}">${u.credits ? "Renew credits" : "Give credits"}</button>${u.credits ? `
      <button class="btn" data-adjust="${esc(u.id)}">Extend old credits</button>` : ""}`}
      <button class="btn" data-password="${esc(u.id)}">Set password</button>
      <button class="btn ${u.status === "blocked" ? "" : "danger"}" data-block="${esc(u.id)}">${u.status === "blocked" ? "Unblock" : "Block"}</button>
    </div>
    ${u.credits ? `<div class="d-section"><div class="section-label">Current credits</div><dl class="kv">
      <dt>Given</dt><dd>${esc(fmtDT(u.credits.startsAt, false))}</dd>
      <dt>Paid</dt><dd>${money(u.credits.usd)}</dd>
      <dt>Credits used or reserved</dt><dd>${n0(u.credits.used)}</dd>
      <dt>kie.ai cost so far</dt><dd>${money(u.credits.cost * s.costPerCredit)}</dd>
      <dt>Profit so far</dt><dd>${money(u.credits.usd - u.credits.cost * s.costPerCredit)}</dd>
      <dt>Profit if they use every credit</dt><dd>at least ${money(u.credits.usd - (u.credits.cost + (u.credits.expired ? 0 : u.credits.left * API_PER_CREDIT)) * s.costPerCredit)}</dd>
    </dl></div>` : ""}
    <div class="d-section"><div class="section-label">Account</div><dl class="kv">
      <dt>Email</dt><dd>${esc(u.email)}</dd>
      <dt>Joined</dt><dd>${esc(fmtDT(u.createdAt, false))}</dd>
      <dt>Last used</dt><dd>${esc(us.lastAt ? fmtDT(us.lastAt) : "never")}</dd>
      <dt>kie.ai credits used</dt><dd>${n0(us.credits)} · ${money(us.credits * s.costPerCredit)}</dd>
    </dl></div>
    <div class="d-section"><div class="section-label">Recent</div>
      ${vids.length ? `<div class="table-wrap"><table class="tbl"><tbody>${vids.map((v) => `<tr class="clickable" data-video="${esc(v.id)}"><td class="when">${esc(fmtDate(v.timestamps.requestedAt))}<small>${esc(fmtTime(v.timestamps.requestedAt))}</small></td><td class="prompt-cell" style="max-width:200px">${esc(v.prompt)}</td><td>${statusBadge(v)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="tile-foot">Nothing yet.</div>`}
      ${us.total > 12 ? `<button class="link-btn" data-user-videos="${esc(u.id)}">See all ${n0(us.total)} →</button>` : ""}
    </div>
    <div class="d-section"><div class="section-label">Credit &amp; account history</div>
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

function weekDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u) return;
  const st = state.data.settings, s = stats();
  openDialog(`
    <h3>${u.credits ? "Renew" : "Give"} credits: ${esc(u.name)}</h3>
    <p>${hasCredits(u) && u.credits.left ? `<b>The ${n0(u.credits.left)} credits they have left will be lost</b>: this starts fresh now. To keep them, use "Change credits" instead.` : "They start now."}</p>
    <div class="form-row"><label for="wkCredits">Credits</label><input class="field" id="wkCredits" name="credits" type="number" min="1" max="1000000" step="1" required value="${st.packageCredits}"></div>
    <div class="form-row"><label for="wkDays">Valid for (days)</label><input class="field" id="wkDays" name="days" type="number" min="1" max="365" step="1" required value="${st.packageDays}"></div>
    <div class="form-row"><label for="wkUsd">Amount paid (USD)</label><input class="field" id="wkUsd" name="usd" type="number" min="0" step="0.01" required value="${st.packageUsd}"></div>
    <div class="preview-line" id="wkPreview"></div>
    <div class="form-row"><label for="wkNote">Note (optional)</label><input class="field" id="wkNote" name="note" maxlength="140"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Start now</button></div>`,
    async (fd) => {
      state.data = await state.api.startCredits(uid, { credits: Number(fd.get("credits")), days: Number(fd.get("days")), usd: parseFloat(fd.get("usd")), note: String(fd.get("note") || "").trim() });
      toast(`${u.name} has ${n0(fd.get("credits"))} credits`, "ok"); rerender();
    });
  const upd = () => {
    const c = parseInt($("#wkCredits").value, 10) || 0, paid = parseFloat($("#wkUsd").value) || 0, cost = c * API_PER_CREDIT * s.costPerCredit;
    $("#wkPreview").innerHTML = `Costs you at most <b>${money(cost)}</b> (${n0(c * API_PER_CREDIT)} kie.ai credits) · profit at least <b${paid < cost ? ' style="color:var(--danger)"' : ""}>${money(paid - cost)}</b>`;
  };
  ["wkCredits", "wkUsd"].forEach((id) => $("#" + id).addEventListener("input", upd)); upd();
}
const forInput = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function adjustDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u?.credits) return;
  const c = u.credits, real = Math.max(0, c.credits - c.used), end0 = forInput(c.endsAt);
  openDialog(`
    <h3>Change credits: ${esc(u.name)}</h3><p>${n0(real)} left, ${c.expired ? "ended" : "valid until"} ${esc(fmtDT(c.endsAt, false))}.</p>
    <div class="seg" id="adMode"><button type="button" data-v="add" class="is-on">Add</button><button type="button" data-v="remove">Remove</button><button type="button" data-v="set">Set exactly</button></div>
    <input type="hidden" name="mode" value="add">
    <div class="form-row"><label for="adAmt">Credits</label><input class="field" id="adAmt" name="amount" type="number" step="1" min="0" max="1000000" placeholder="leave empty to change only the date">
      <div class="quick">${[100, 500, 1000, 5000, 12000].map((n) => `<button type="button" data-q="${n}">${n0(n)}</button>`).join("")}</div></div>
    <div class="preview-line" id="adPreview"></div>
    <div class="form-row"><label for="adEnd">Valid until</label><input class="field" id="adEnd" name="end" type="datetime-local" required value="${end0}"></div>
    <div class="form-row"><label for="adNote">Note (optional)</label><input class="field" id="adNote" name="note" maxlength="140"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>`,
    async (fd) => {
      const change = { mode: fd.get("mode"), amount: fd.get("amount") === "" ? null : Number(fd.get("amount")), note: String(fd.get("note") || "").trim() };
      if (fd.get("end") !== end0) change.endsAt = new Date(fd.get("end")).getTime();
      if (change.amount == null && !change.endsAt) throw new Error("Nothing changed yet");
      state.data = await state.api.adjustCredits(uid, change);
      toast(`${u.name} now has ${n0(state.data.users.find((x) => x.id === uid).credits.left)} credits`, "ok"); rerender();
    });
  const form = $("#dialogForm"), amt = $("#adAmt"), mode = form.querySelector("[name=mode]");
  const upd = () => {
    const a = Math.max(0, parseInt(amt.value, 10) || 0), m = mode.value, after = amt.value === "" ? real : m === "set" ? a : m === "add" ? real + a : real - a;
    $("#adPreview").innerHTML = `<b>${n0(real)}</b> → <b${after < 0 ? ' style="color:var(--danger)"' : ""}>${n0(after)}</b> credits`;
  };
  $("#adMode").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (!b) return; $$("#adMode button").forEach((x) => x.classList.toggle("is-on", x === b)); mode.value = b.dataset.v; upd(); });
  form.querySelector(".quick").addEventListener("click", (e) => { const q = e.target.closest("[data-q]"); if (q) { amt.value = q.dataset.q; upd(); } });
  amt.addEventListener("input", upd); upd();
}
function addUserDialog() {
  openDialog(`
    <h3>Add user</h3><p>You can give credits now or later.</p>
    <div class="form-row"><label for="nuName">Name</label><input class="field" id="nuName" name="name" required maxlength="80"></div>
    <div class="form-row"><label for="nuEmail">Email</label><input class="field" id="nuEmail" name="email" type="email" required maxlength="120"></div>
    <div class="form-row"><label for="nuPass">Password</label><input class="field" id="nuPass" name="password" type="text" minlength="6" required value="${esc(randomPassword())}"><small>They sign in with their email and this password. Send it to them.</small></div>
    <div class="form-row"><label for="nuCredits">Credits (0 = none yet)</label><input class="field" id="nuCredits" name="credits" type="number" min="0" max="1000000" step="1" value="0" required><small>Your package: ${n0(state.data.settings.packageCredits)}</small></div>
    <div class="form-row"><label for="nuDays">Valid for (days)</label><input class="field" id="nuDays" name="days" type="number" min="1" max="365" step="1" value="${state.data.settings.packageDays}" required></div>
    <div class="form-row"><label for="nuUsd">Amount paid (USD)</label><input class="field" id="nuUsd" name="usd" type="number" min="0" step="0.01" value="0" required></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Add user</button></div>`,
    async (fd) => {
      state.data = await state.api.addUser({ name: String(fd.get("name")).trim(), email: String(fd.get("email")).trim(), password: String(fd.get("password")), credits: Number(fd.get("credits")), days: Number(fd.get("days")), usd: parseFloat(fd.get("usd")) });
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
    <h3>Record a kie.ai top-up</h3><p>After buying credits on kie.ai, record it here so your costs stay accurate.</p>
    <div class="form-row"><label for="tuCredits">Credits bought</label><input class="field" id="tuCredits" name="credits" type="number" min="1" step="1" required placeholder="e.g. 20000"></div>
    <div class="form-row"><label for="tuUsd">Amount paid (USD)</label><input class="field" id="tuUsd" name="usd" type="number" min="0" step="0.01" required placeholder="e.g. 100"><small id="tuRate"></small></div>
    <div class="form-row"><label for="tuNote">Note (optional)</label><input class="field" id="tuNote" name="note" maxlength="140" placeholder="e.g. Invoice #1234"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Record top-up</button></div>`,
    async (fd) => {
      state.data = await state.api.recordTopup({ credits: parseInt(fd.get("credits"), 10), usd: parseFloat(fd.get("usd")), note: String(fd.get("note") || "").trim() });
      toast("Top-up recorded", "ok"); rerender();
    });
  const upd = () => { const c = parseFloat($("#tuCredits").value), u = parseFloat($("#tuUsd").value); $("#tuRate").textContent = c > 0 && u >= 0 ? `${money(u / c)} per credit` : ""; };
  $("#tuCredits").addEventListener("input", upd); $("#tuUsd").addEventListener("input", upd);
}

// ═════════ Router & global handlers ═════════
function setActions() {
  const a = $("#pageActions");
  if (state.page === "videos") a.innerHTML = `<button class="btn sm" id="exportCsv">${ICONS.dl}<span>Export CSV</span></button>`;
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
  applyRates(state.data.settings.rates);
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
  $("#vCount").textContent = `${n0(list.length)} in total · ${n0(list.filter((v) => v.status === "completed").length)} completed · ${n0(list.filter((v) => v.status === "failed").length)} failed · ${n0(credits)} kie.ai credits (${money(credits * stats().costPerCredit)})`;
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
  const wk = e.target.closest("[data-week]"); if (wk) { e.stopPropagation(); return weekDialog(wk.dataset.week); }
  const adj = e.target.closest("[data-adjust]"); if (adj) { e.stopPropagation(); return adjustDialog(adj.dataset.adjust); }
  const ec = e.target.closest("[data-endcredits]");
  if (ec) {
    const u = state.data.users.find((x) => x.id === ec.dataset.endcredits);
    if (!confirm(`End ${u.name}'s credits now? They can't use the ${n0(u.credits.left)} they have left.`)) return;
    try { state.data = await state.api.endCredits(u.id); } catch (err) { return toast(err.message, "err"); }
    toast("Credits ended", "ok"); return rerender();
  }
  const pw = e.target.closest("[data-password]"); if (pw) return passwordDialog(pw.dataset.password);
  const blk = e.target.closest("[data-block]");
  if (blk) {
    const u = state.data.users.find((x) => x.id === blk.dataset.block);
    const next = u.status === "blocked" ? "active" : "blocked";
    if (next === "blocked" && !confirm(`Block ${u.name}? They won't be able to create anything.`)) return;
    state.data = await state.api.setUserStatus(u.id, next);
    toast(next === "blocked" ? `${u.name} blocked` : `${u.name} unblocked`, "ok"); return rerender();
  }
  const gb = e.target.closest("[data-giveback]");
  if (gb) {
    const gv = state.data.videos.find((x) => x.id === gb.dataset.giveback), what = `${n0(gv?.credits)} credits`;
    if (!confirm(`Give this user ${what} back? (e.g. the result was unusable)`)) return;
    try { state.data = await state.api.giveBack(gb.dataset.giveback, ""); } catch (err) { return toast(err.message, "err"); }
    toast(`${what} given back`, "ok"); return rerender();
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
  if (id === "refreshBal" || id === "refreshBal2") { state.data = await state.api.refreshBalance(); toast("Balance refreshed from kie.ai", "ok"); rerender(); }
  if (id === "exportCsv") exportCsv();
  if (id === "saveSettings") {
    const s = { leadDays: Math.max(0, parseInt($("#setLead").value, 10) || 0), paused: $("#setPaused").checked, lowBalanceAlert: Math.max(0, parseInt($("#setLow").value, 10) || 0), keepMinutes: Math.max(5, parseInt($("#setKeep").value, 10) || 60), autoRetries: Math.min(5, Math.max(0, parseInt($("#setRetries").value, 10) || 0)) };
    const rates = {};
    $$("[data-rate]").forEach((x) => { const [m, k] = x.dataset.rate.split("|"); (rates[m] ||= {})[k] = Number(x.value); });
    Object.assign(s, { rates, packageCredits: parseInt($("#setPkgCredits").value, 10), packageDays: parseInt($("#setPkgDays").value, 10), packageUsd: parseFloat($("#setPkgUsd").value) || 0, modelsOff: $$("[data-model-on]").filter((x) => !x.checked).map((x) => x.dataset.modelOn) });
    try { state.data = await state.api.saveSettings(s); } catch (err) { return toast(err.message, "err"); }
    toast("Settings saved", "ok"); rerender();
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDialog(); closeDrawer(); } });

function exportCsv() {
  const list = filteredVideos();
  const iso = (ms) => (ms ? new Date(ms).toISOString() : "");
  const sec = (a, b) => (a && b ? Math.round((b - a) / 1000) : "");
  const cpc = stats().costPerCredit;
  const head = ["video_id", "kie_task_id", "user", "email", "status", "requested_at", "sent_to_kie_at", "started_at", "completed_at", "failed_at", "wait_seconds", "render_seconds", "total_seconds", "model", "quality", "customer_credits", "ratio", "duration_requested", "duration_delivered", "width", "height", "ref_images", "ref_videos", "ref_audios", "kie_credits", "cost_usd", "fail_code", "fail_message", "prompt"];
  const rows = list.map((v) => {
    const u = state.data.users.find((x) => x.id === v.userId) || {};
    const t = v.timestamps, e = endAt(v);
    return [v.id, v.taskId, u.name, u.email, v.status, iso(t.requestedAt), iso(t.submittedAt), iso(t.startedAt), iso(t.completedAt), iso(t.failedAt),
      sec(t.requestedAt, t.startedAt), sec(t.startedAt, e), sec(t.requestedAt, e), modelOf(v).name, v.quality || "720p", v.status === "completed" && !v.givenBack ? v.credits ?? "" : 0, v.ratio, v.duration ?? "", v.actualDuration ?? "", v.width ?? "", v.height ?? "",
      v.refs?.images ?? 0, v.refs?.videos ?? 0, v.refs?.audios ?? 0, v.kie?.creditsConsumed ?? 0, ((v.kie?.creditsConsumed || 0) * cpc).toFixed(4),
      v.kie?.failCode ?? "", v.kie?.failMsg ?? "", v.prompt];
  });
  const csv = [head, ...rows].map((r) => r.map((c) => { const s = String(c ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `generations-${dayKey(now())}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  toast(`Exported ${n0(list.length)} rows`, "ok");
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
  // Live: refresh every 15 seconds
  setInterval(async () => {
    if (!$("#dialog").hidden || !state.data) return;
    try { state.data = await state.api.load(); if (["overview", "videos", "plan"].includes(state.page) && !document.activeElement?.matches("input,select")) rerender(); else sidebarStatus(); } catch {}
  }, 15000);
}
async function init() {
  $("#adminSignOut").hidden = false;
  if (await start()) startLive();
}
init();
})();
