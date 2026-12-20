// The admin data and the totals worked out from it.
import { DAY, hasCredits, now, isActive, dayKey, startOfDay } from "./format.js";
import { httpApi } from "./api.js";
import { getPlan } from "../ui/parts.js";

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
const userName = (id) => state.data.users.find((u) => u.id === id)?.name || removedName(id);
// Removed customers stay in old records
function removedName(id) { const n = state.data.removed?.[id]; return n ? `${n} (removed)` : "Unknown"; }

export { state, stats, userStats, videosPerDay, creditsPerDay, userName, removedName };
