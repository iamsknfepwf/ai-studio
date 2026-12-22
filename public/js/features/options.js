// Model, shape, length and 'continue this video'.
import { MODELS, $, esc, toast, ratioBox } from "../core/format.js";
import { M, state, els, pickModel } from "../core/state.js";
import { site } from "../core/site.js";
import { updateEstimate, updateHint } from "./generate.js";

// ═════════ Composer: ratio & duration ═════════
const unit = (m) => (m.kind === "image" ? "image" : "sec");
// The menu: search, All / Video / Image, and a list that scrolls inside the screen.
const ICO = {
  video: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="m16 10 5-3v10l-5-3z"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/></svg>',
};
const pick = { q: "", kind: "all" };
function modelShell() {
  if (els.modelPop.querySelector(".model-list")) return;
  els.modelPop.innerHTML = `<div class="model-head">
      <label class="model-search"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="modelSearch" type="search" placeholder="Search models" autocomplete="off" spellcheck="false" aria-label="Search models"></label>
      <div class="model-tabs" role="tablist"></div>
    </div>
    <div class="model-list" role="listbox"></div>
    <div class="model-note"></div>`;
  const input = els.modelPop.querySelector("#modelSearch");
  input.addEventListener("input", () => { pick.q = input.value; renderModels(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); if (input.value) { input.value = pick.q = ""; renderModels(); } else closePops(); }
    if (e.key === "Enter") { e.preventDefault(); const first = els.modelPop.querySelector(".model-list [data-pick]"); if (first) pickFrom(first); }
  });
  els.modelPop.querySelector(".model-tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (b) { pick.kind = b.dataset.kind; renderModels(); } });
}
const row = (m) => `<div class="model-opt ${m === M ? "is-on" : ""}" data-pick="${m.id}" role="option" tabindex="0" aria-selected="${m === M}">
      <span class="model-ico">${ICO[m.kind]}</span>
      <div class="model-text"><b>${esc(m.name)}</b>${m.about ? `<small>${esc(m.about)}</small>` : ""}</div>
      <div class="model-q">${m.qualities.filter((q) => !q.off).map((q) => `<button type="button" data-model="${m.id}" data-q="${q.id}" class="${m === M && q.id === state.quality ? "is-on" : ""}" aria-pressed="${m === M && q.id === state.quality}"><span>${esc(q.label)}</span><small>${q.rate} / ${unit(m)}</small></button>`).join("")}</div>
    </div>`;
function renderModels() {
  modelShell();
  els.modelLabel.textContent = `${M.name} · ${M.qualities.find((q) => q.id === state.quality).label}`;
  const all = (state.me?.models || ["studio"]).map((id) => MODELS[id]).filter(Boolean);
  const n = { video: all.filter((m) => m.kind === "video").length, image: all.filter((m) => m.kind === "image").length };
  if (!n[pick.kind]) pick.kind = "all";
  const tabs = els.modelPop.querySelector(".model-tabs");
  tabs.hidden = !n.video || !n.image; // only one kind: nothing to choose between
  tabs.innerHTML = [["all", "All", all.length], ["video", "Video", n.video], ["image", "Image", n.image]]
    .map(([k, l, c]) => `<button type="button" role="tab" data-kind="${k}" class="${pick.kind === k ? "is-on" : ""}" aria-selected="${pick.kind === k}">${l}<span>${c}</span></button>`).join("");
  const q = pick.q.trim().toLowerCase();
  const shown = all.filter((m) => (pick.kind === "all" || m.kind === pick.kind) && (!q || `${m.name} ${m.about}`.toLowerCase().includes(q)));
  const list = els.modelPop.querySelector(".model-list");
  list.innerHTML = !shown.length ? `<div class="model-empty">No model matches “${esc(pick.q.trim())}”</div>`
    : pick.kind === "all" && !q && n.video && n.image
      ? ["video", "image"].map((k) => `<div class="model-sec">${k === "video" ? "Video" : "Image"}</div>` + shown.filter((m) => m.kind === k).map(row).join("")).join("")
      : shown.map(row).join("");
  const note = els.modelPop.querySelector(".model-note");
  note.textContent = site.modelsNote || ""; note.hidden = !site.modelsNote;
}
// Fits the menu into the space above its button, so nothing is cut off and the list scrolls instead.
function fitModelPop() {
  // the menu hangs above its positioned parent: the button's group on desktop, the whole composer on phones
  const top = (els.modelPop.offsetParent || els.modelBtn).getBoundingClientRect().top;
  els.modelPop.style.setProperty("--pop-max", Math.max(240, Math.min(620, top - 24)) + "px");
  els.modelPop.querySelector(".model-opt.is-on")?.scrollIntoView({ block: "nearest" });
  if (matchMedia("(pointer: fine)").matches) els.modelPop.querySelector("#modelSearch")?.focus({ preventScroll: true });
}
function setModel(id, quality) {
  pickModel(id);
  state.quality = M.qualities.some((q) => q.id === quality && !q.off) ? quality : M.defaultQuality;
  if (state.continueFrom && !M.canContinue) clearContinue();
  const video = M.kind === "video";
  $("#durGroup").hidden = !video; $("#soundBadge").hidden = !video || !site.soundLabel;
  els.bgBtn.hidden = !M.transparent; setTransparent(state.transparent);
  if (video) {
    const D = M.duration;
    els.durRange.min = D.min; els.durRange.max = D.max;
    $("#durTicks").innerHTML = [D.min, Math.round((D.min + D.max) / 2), D.max].map((s) => `<span>${s}s</span>`).join("");
  }
  els.prompt.maxLength = M.promptMax;
  setPlaceholder();
  setRatio(state.ratio); setDuration(state.duration); renderModels(); updateHint();
}
// Transparent background: only on models that can make one; the choice is remembered.
function setTransparent(on) {
  state.transparent = !!on;
  els.bgBtn.classList.toggle("is-on", state.transparent);
  els.bgBtn.setAttribute("aria-pressed", String(state.transparent));
  saveChoices();
}
els.bgBtn.addEventListener("click", () => { setTransparent(!state.transparent); if (state.transparent) toast("Transparent background on: only the subject, saved as PNG"); });
function setPlaceholder() {
  els.prompt.placeholder = state.continueFrom ? "Describe what happens next in the previous video…"
    : M.kind === "image" ? site.promptImage
    : site.promptVideo;
}
// A quality button picks that exact quality; anywhere else on the row picks the model
// (keeping the current quality if it is the same model, otherwise its default one).
function pickFrom(target) {
  const b = target.closest("[data-model]"), row = target.closest("[data-pick]");
  if (b) { state.picked = true; setModel(b.dataset.model, b.dataset.q); closePops(); return; }
  if (row) { state.picked = true; setModel(row.dataset.pick, row.dataset.pick === M.id ? state.quality : null); closePops(); }
}
els.modelPop.addEventListener("click", (e) => pickFrom(e.target));
els.modelPop.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-pick]")) { e.preventDefault(); pickFrom(e.target); } });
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
  els.durRange.style.background = `linear-gradient(90deg, var(--range) ${pct}%, var(--surface-3) ${pct}%)`;
  els.durPresets.innerHTML = D.presets.map((p) => `<button data-d="${p}" class="${p === state.duration ? "is-on" : ""}">${p}s</button>`).join("");
  updateEstimate(); saveChoices();
}
els.durRange.addEventListener("input", () => setDuration(Number(els.durRange.value)));
els.durPresets.addEventListener("click", (e) => { const b = e.target.closest("[data-d]"); if (b) setDuration(Number(b.dataset.d)); });

// popovers
function togglePop(btn, pop) {
  const open = pop.hidden;
  closePops();
  if (open) { pop.hidden = false; btn.setAttribute("aria-expanded", "true"); if (pop === els.modelPop) fitModelPop(); }
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePops(); });
addEventListener("resize", () => { if (!els.modelPop.hidden) fitModelPop(); });
function closePops() {
  [[els.modelBtn, els.modelPop], [els.ratioBtn, els.ratioPop], [els.durBtn, els.durPop]].forEach(([b, p]) => { p.hidden = true; b.setAttribute("aria-expanded", "false"); });
}
els.modelBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(els.modelBtn, els.modelPop); });
els.ratioBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(els.ratioBtn, els.ratioPop); });
els.durBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(els.durBtn, els.durPop); });
// composedPath is taken when the click happens, so a button the menu has just redrawn still counts as inside it
document.addEventListener("click", (e) => { if (!e.composedPath().some((n) => n.classList?.contains("popover") || n.classList?.contains("ctrl-group"))) closePops(); });

function saveChoices() {
  try { localStorage.setItem("studio-choices", JSON.stringify({ picked: state.picked, model: M.id, quality: state.quality, ratio: state.ratio, duration: state.duration, transparent: !!state.transparent })); } catch {}
}
function loadChoices() {
  try {
    const c = JSON.parse(localStorage.getItem("studio-choices") || "null");
    if (c) { state.hadChoices = true; state.picked = !!c.picked; if (c.picked && MODELS[c.model]) state.savedModel = [c.model, c.quality]; state.ratio = c.ratio || state.ratio; state.duration = c.duration || state.duration; state.transparent = !!c.transparent; }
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

export { setModel, setRatio, setDuration, closePops, loadChoices, setContinue, clearContinue };
