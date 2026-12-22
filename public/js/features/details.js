// The window with one video's or image's details.
import { $, esc, now, isActive, fmtDateTime, fmtDur, fmtElapsed, fmtN, modelOf, noun, Noun, toast, qualityOf } from "../core/format.js";
import { state, els } from "../core/state.js";
import { stageText, progressOf, ICON, cardKey, isExpired, keepText, doAction } from "./gallery.js";
import { closePops } from "./options.js";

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
  const btn = e.target.closest("[data-act]"), act = btn?.dataset.act;
  const v = state.videos.find((x) => x.id === modalId);
  if (act && v) doAction(act, v, btn);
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
    `${modelOf(v).name} · ${qualityOf(v)}`,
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
  if (!isActive(v)) $("#modalActions").insertAdjacentHTML("beforeend", `<button class="btn danger full" data-act="delete" data-label="Delete">${ICON.trash}<span>Delete</span></button>`);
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

export { modalId, openModal, closeModal, renderModal };
