// Small pieces used on several pages: badges, tiles, alerts.
import { DAY, MODELS, modelOf, isImage, esc, now, isActive, n0, money, fmtDT, fmtDate, initials, avColor, ICONS } from "../core/format.js";
import { state, stats } from "../core/state.js";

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
  if (d.kie.balance < d.settings.lowBalanceAlert) out.push(`<div class="alert bad">${ICONS.warn}<div><b>BeatAPI balance is low:</b> ${n0(d.kie.balance)} credits (alert at ${n0(d.settings.lowBalanceAlert)}). Top up on BeatAPI, then record it under API credits.</div></div>`);
  const off = (d.settings.modelsOff || []).map((m) => MODELS[m]?.name).filter(Boolean);
  if (off.length) {
    const auto = d.audit.find((a) => a.action === "Model switched off" && off.includes(a.target));
    out.push(`<div class="alert warn">${ICONS.warn}<div><b>${esc(off.join(", "))} ${off.length > 1 ? "are" : "is"} switched off.</b> ${auto ? esc(auto.detail) : "Customers can't use it. Enable it in Models & pricing."}</div></div>`);
  }
  for (const u of d.users) if (u.credits?.endsAt != null && u.status === "active") {
    const left = u.credits.endsAt - now();
    if (left <= 0 && left > -7 * DAY) out.push(`<div class="alert warn">${ICONS.warn}<div><b>${esc(u.name)}'s credits ended</b> on ${esc(fmtDT(u.credits.endsAt, false))}. Renew it when they pay.</div></div>`);
  }
  const p = getPlan(d), [cls, head, why] = planText(p);
  if (p.status !== "ok") out.push(`<div class="alert ${cls}">${ICONS.warn}<div><b>${esc(head)}.</b> ${esc(why)} <a class="link-btn" href="#/plan">Open the planner</a></div></div>`);
  if (!out.length) out.push(`<div class="alert ok">${ICONS.ok}<div><b>All good.</b> The BeatAPI balance covers every customer's credits and generation is running.</div></div>`);
  return `<div class="alerts">${out.join("")}</div>`;
}

export { statusBadge, userCell, settingsText, endAt, tile, getPlan, usdFor, planText, alertsHTML };
