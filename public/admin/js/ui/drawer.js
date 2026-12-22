// Side panel with one video or one user.
import { D, fmtWhen, serverNow, C, DAY, API_PER_CREDIT, modelOf, isImage, hasCredits, $, esc, now, isActive, n0, money, fmtDT, fmtDate, fmtTime, fmtDur, ICONS } from "../core/format.js";
import { state, stats, userStats, removedName } from "../core/state.js";
import { statusBadge, userCell, endAt, tile } from "./parts.js";

// ═════════ Drawers ═════════
function openDrawer(html) { $("#drawerBody").innerHTML = html; $("#drawer").hidden = false; document.body.style.overflow = "hidden"; }
function closeDrawer() { $("#drawer").hidden = true; $("#drawerBody").innerHTML = ""; document.body.style.overflow = ""; drawerFor = null; }
let drawerFor = null;
$("#drawer").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeDrawer(); });

function timeline(v) {
  const t = v.timestamps, failed = v.status === "failed";
  const steps = [
    ["Requested by user", t.requestedAt], ["Sent to BeatAPI (task created)", t.submittedAt], ["BeatAPI started generating", t.startedAt],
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
      <dt>BeatAPI costTime</dt><dd>${v.kie?.costTime != null ? v.kie.costTime + " s" : "—"}</dd>
    </dl></div>
    <div class="d-section"><div class="section-label">BeatAPI &amp; billing</div><dl class="kv">
      <dt>Task ID</dt><dd>${esc(v.taskId || "—")}</dd>
      <dt>BeatAPI state</dt><dd>${esc(v.kie?.state || "—")}</dd>
      <dt>Credits charged by BeatAPI</dt><dd>${n0(v.kie?.creditsConsumed || 0)}</dd>
      <dt>Cost to you</dt><dd>${money((v.kie?.creditsConsumed || 0) * s.costPerCredit)}</dd>
      <dt>Customer credits</dt><dd class="text">${!v.credits ? "none (older video)" : v.status === "completed" ? (v.givenBack ? `${n0(v.credits)} charged, then given back` : `${n0(v.credits)} charged`) : v.status === "failed" ? `0 (${n0(v.credits)} returned)` : `${n0(v.credits)} reserved`}</dd>
      ${v.kie?.failCode ? `<dt>Fail code</dt><dd>${esc(v.kie.failCode)}</dd><dt>Fail message</dt><dd class="text">${esc(v.kie.failMsg || "")}</dd>` : ""}
    </dl></div>
    ${(v.attempts || []).length > 1 || v.nextRetryAt ? `<div class="d-section"><div class="section-label">Attempts</div><div class="table-wrap"><table class="tbl"><tbody>${v.attempts.map((a) => `<tr><td>${a.n}</td><td class="when">${esc(fmtTime(a.startedAt))}<small>${esc(fmtDur(a.endedAt - a.startedAt))}</small></td><td>${esc(a.result)}<br><small class="dim">${esc(a.failMsg || "")}</small></td><td class="num">${n0(a.credits)} cr</td><td class="mono">${esc((a.taskId || "—").slice(0, 10))}</td></tr>`).join("")}</tbody></table></div>${v.nextRetryAt ? `<div class="tile-foot">Next attempt at ${esc(fmtTime(v.nextRetryAt))}</div>` : ""}</div>` : ""}
    <div class="d-section"><div class="section-label">Request</div><dl class="kv">
      <dt>User</dt><dd class="text"><button class="link-btn" data-open-user="${esc(v.userId)}">${esc(u?.name || removedName(v.userId))}</button></dd>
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
  const hist = state.data.audit.filter((a) => [u.name, ...(u.oldNames || [])].includes(a.target)).slice(0, 12);
  openDrawer(`
    <div class="d-head">${userCell(u)}${u.status === "blocked" ? `<span class="st blocked" style="align-self:flex-start"><i></i>Blocked</span>` : ""}</div>
    <div class="grid g-2">
      ${tile("Credits left", `<span class="big-num" style="font-size:28px">${n0(u.credits?.left)}</span>`, u.credits ? (u.credits.endsAt == null ? "no time limit" : u.credits.expired ? `ended ${esc(fmtWhen(u.credits.endsAt))}` : `ends ${esc(fmtWhen(u.credits.endsAt))} · <b data-left="${u.credits.endsAt}">${esc(D.timeLeft(u.credits.endsAt - serverNow()))} left</b>`) : "no credits yet")}
      ${tile("Made", n0(us.ok), `${us.failed} failed · ${us.active} in progress`)}
    </div>
    <div class="d-actions">
      ${hasCredits(u) ? `<button class="btn primary" data-adjust="${esc(u.id)}">Change credits</button>
      ${u.credits.endsAt == null ? `<button class="btn" data-limit="${esc(u.id)}" title="The 24 hours start the moment you click">Start 24 hours now</button>` : `<button class="btn" data-nolimit="${esc(u.id)}">Remove time limit</button>`}
      <button class="btn" data-week="${esc(u.id)}">Renew</button>
      <button class="btn" data-endcredits="${esc(u.id)}">End credits now</button>` : `<button class="btn primary" data-week="${esc(u.id)}">${u.credits ? "Renew credits" : "Give credits"}</button>${u.credits ? `
      <button class="btn" data-adjust="${esc(u.id)}">Extend old credits</button>` : ""}`}
      <button class="btn" data-edit-user="${esc(u.id)}">Edit name or email</button>
      <button class="btn" data-password="${esc(u.id)}">Set password</button>
      <button class="btn ${u.status === "blocked" ? "" : "danger"}" data-block="${esc(u.id)}">${u.status === "blocked" ? "Unblock" : "Block"}</button>
      <button class="btn danger" data-remove-user="${esc(u.id)}">Remove</button>
    </div>
    ${u.credits ? `<div class="d-section"><div class="section-label">Current credits</div><dl class="kv">
      <dt>Started</dt><dd>${esc(fmtWhen(u.credits.startsAt))}</dd>
      <dt>Ends</dt><dd>${u.credits.endsAt == null ? "No time limit" : esc(fmtWhen(u.credits.endsAt))}</dd>
      <dt>Length</dt><dd class="text">${esc(u.credits.endsAt == null ? "No time limit" : u.credits.length || `${u.credits.days} days`)}</dd>
      <dt>Paid</dt><dd>${money(u.credits.usd)}</dd>
      <dt>Credits used or reserved</dt><dd>${n0(u.credits.used)}</dd>
      <dt>BeatAPI cost so far</dt><dd>${money(u.credits.cost * s.costPerCredit)}</dd>
      <dt>Profit so far</dt><dd>${money(u.credits.usd - u.credits.cost * s.costPerCredit)}</dd>
      <dt>Profit if they use every credit</dt><dd>at least ${money(u.credits.usd - (u.credits.cost + (u.credits.expired ? 0 : u.credits.left * API_PER_CREDIT)) * s.costPerCredit)}</dd>
    </dl></div>` : ""}
    <div class="d-section"><div class="section-label">Account</div><dl class="kv">
      <dt>Email</dt><dd>${esc(u.email)}</dd>
      <dt>Joined</dt><dd>${esc(fmtDT(u.createdAt, false))}</dd>
      <dt>Last used</dt><dd>${esc(us.lastAt ? fmtDT(us.lastAt) : "never")}</dd>
      <dt>API credits used</dt><dd>${n0(us.credits)} · ${money(us.credits * s.costPerCredit)}</dd>
    </dl></div>
    <div class="d-section"><div class="section-label">Recent</div>
      ${vids.length ? `<div class="table-wrap"><table class="tbl"><tbody>${vids.map((v) => `<tr class="clickable" data-video="${esc(v.id)}"><td class="when">${esc(fmtDate(v.timestamps.requestedAt))}<small>${esc(fmtTime(v.timestamps.requestedAt))}</small></td><td class="prompt-cell" style="max-width:200px">${esc(v.prompt)}</td><td>${statusBadge(v)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="tile-foot">Nothing yet.</div>`}
      ${us.total > 12 ? `<button class="link-btn" data-user-videos="${esc(u.id)}">See all ${n0(us.total)} →</button>` : ""}
    </div>
    <div class="d-section"><div class="section-label">Credit &amp; account history</div>
      ${hist.length ? `<div class="table-wrap"><table class="tbl"><tbody>${hist.map((a) => `<tr><td class="when">${esc(fmtDate(a.at))}<small>${esc(fmtTime(a.at))}</small></td><td>${esc(a.action)}</td><td class="dim">${esc(a.detail)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="tile-foot">No changes yet.</div>`}
    </div>`);
}

export { closeDrawer, drawerFor, showVideo, showUser };
