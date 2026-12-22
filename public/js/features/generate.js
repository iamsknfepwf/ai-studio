// Price line, hints and the Generate button.
import { KINDS, LABEL, esc, fmtN, fmtCredits, noun, toast } from "../core/format.js";
import { creditsEnded, creditsLeft, price } from "../core/credits.js";
import { M, state, els } from "../core/state.js";
import { site } from "../core/site.js";
import { upsertVideo, track, setFilter } from "./gallery.js";
import { MENTION_RE, labelsFor, mentionValid, syncPrompt } from "./prompt.js";
import { refIssue, renderRefs } from "./references.js";
import { clearContinue } from "./options.js";
import { refreshMe } from "./account.js";

// ═════════ Estimate, hints, validation ═════════
function updateEstimate() {
  if (!state.me) { els.estimate.innerHTML = ""; return; }
  const p = price(), left = creditsLeft(), q = M.qualities.find((x) => x.id === state.quality);
  const warn = creditsEnded() ? "No credits left" : state.me.creditsState === "none" ? "No credits yet" : "";
  const html = (warn ? `<span class="est-warn">${warn}</span>` : "") + `<span class="est-cost${p.credits > left ? " short" : ""}">Costs <b>${fmtCredits(p.credits)}</b></span>`;
  if (els.estimate.innerHTML !== html) els.estimate.innerHTML = html; // only redraw (and animate) when it really changes
  // Not enough credits: the button looks switched off. A click still explains why (and the server refuses anyway).
  const short = p.credits > left;
  els.generate.classList.toggle("is-short", short);
  els.generate.setAttribute("aria-disabled", String(short));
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
    toast(creditsLeft() ? `Not enough credits: this costs ${fmtN(cost)}, you have ${fmtN(creditsLeft())}` : site.noCreditsText, "err");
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
    background: M.transparent && state.transparent ? "transparent" : null,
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
    const paused = err.status === 503 && (await state.api.me().catch(() => null))?.paused;
    toast([400, 402, 403].includes(err.status) && err.data?.error ? err.data.error
      : err.status === 503 ? (paused ? site.pausedText : "The service is busy right now. Please try again in a few minutes")
      : err.status === 401 ? "Please sign in again" : "Something went wrong. Please try again.", "err");
    if ([400, 402, 403].includes(err.status)) refreshMe();
  } finally {
    state.generating = false;
    els.generate.disabled = false;
    els.generate.innerHTML = `<span class="generate-label" id="siteGenerate">${esc(site.generateLabel)}</span><kbd>Ctrl ↵</kbd>`;
  }
}
els.generate.addEventListener("click", generate);

export { updateEstimate, updateHint, generate };
