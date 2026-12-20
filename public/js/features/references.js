// Reference files: picking, checking, uploading and removing them.
import { MODELS, KINDS, LABEL, esc, uid, fmtBytes, toast } from "../core/format.js";
import { M, state, els } from "../core/state.js";
import { ICON } from "./gallery.js";
import { syncPrompt, insertAtCaret } from "./prompt.js";
import { setRatio } from "./options.js";
import { updateEstimate, updateHint } from "./generate.js";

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

export { refIssue, thumbHTML, renderRefs };
