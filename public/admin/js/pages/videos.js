// Page: Videos, with filters and export.
import { DAY, modelOf, $, esc, now, isActive, n0, money, fmtDate, fmtTime, fmtDur, dayKey, startOfDay, toast, ICONS } from "../core/format.js";
import { state, stats, userName, removedName } from "../core/state.js";
import { charts } from "../ui/charts.js";
import { statusBadge, userCell, settingsText, endAt } from "../ui/parts.js";

function videoTable(list, compactView = false) {
  if (!list.length) return `<div class="table-wrap"><table class="tbl"><tbody><tr class="empty-row"><td>Nothing matches these filters.</td></tr></tbody></table></div>`;
  return `<div class="table-wrap"><table class="tbl"><thead><tr>
      <th>Requested</th><th>User</th><th>Prompt</th><th>Settings</th><th>Status</th><th class="num">Wait</th><th class="num">Render</th><th class="num">Total</th><th class="num">Customer paid</th><th class="num">kie.ai cost</th>${compactView ? "" : `<th>kie.ai task</th>`}
    </tr></thead><tbody>${list.map((v) => {
      const t = v.timestamps, e = endAt(v);
      const u = state.data.users.find((x) => x.id === v.userId) || { id: v.userId, name: removedName(v.userId), email: "" };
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


// filters (update table only, so inputs keep focus)
function updateVideoTable() {
  const list = filteredVideos();
  const credits = list.reduce((s, v) => s + (v.kie?.creditsConsumed || 0), 0);
  $("#vTable").innerHTML = videoTable(list);
  $("#vCount").textContent = `${n0(list.length)} in total · ${n0(list.filter((v) => v.status === "completed").length)} completed · ${n0(list.filter((v) => v.status === "failed").length)} failed · ${n0(credits)} kie.ai credits (${money(credits * stats().costPerCredit)})`;
}


function exportCsv() {
  const list = filteredVideos();
  const iso = (ms) => (ms ? new Date(ms).toISOString() : "");
  const sec = (a, b) => (a && b ? Math.round((b - a) / 1000) : "");
  const cpc = stats().costPerCredit;
  const head = ["video_id", "kie_task_id", "user", "email", "status", "requested_at", "sent_to_kie_at", "started_at", "completed_at", "failed_at", "wait_seconds", "render_seconds", "total_seconds", "model", "quality", "customer_credits", "ratio", "duration_requested", "duration_delivered", "width", "height", "ref_images", "ref_videos", "ref_audios", "kie_credits", "cost_usd", "fail_code", "fail_message", "prompt"];
  const rows = list.map((v) => {
    const u = state.data.users.find((x) => x.id === v.userId) || { name: removedName(v.userId) };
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

export { videoTable, renderVideos, updateVideoTable, exportCsv };
