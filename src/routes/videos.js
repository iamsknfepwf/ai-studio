// Customer videos and images: list, create, live updates, download.
const router = require("express").Router();
const crypto = require("crypto");
const store = require("../storage");
const kie = require("../kie");
const costs = require("../kie/costs");
const { wrap, httpErr } = require("../lib/http");
const { HISTORY_FROM } = require("../config");
const { isActive, now, uid, modelOf } = require("../lib/util");
const { requireUser } = require("../middleware/auth");
const { settings } = require("../services/settings");
const { changeUser } = require("../services/users");
const { creditState } = require("../services/credits");
const { userView } = require("../services/views");
const { downloadLink } = require("../services/downloads");
const { hide, reveal, mediaOn } = require("../lib/mediaLinks");
const { latest, submitAttempt, wakeTracker } = require("../services/tracker");
const { MODELS, quote, typicalSeconds } = require("../../public/shared/models");

router.get("/videos", requireUser, wrap(async (req, res) => {
  const s = await settings();
  // The customer's page shows only what is still useful: expired ones, and failures older than an
  // hour (credits already returned), are left out. Admin keeps the full history.
  const hour = now() - 3600000;
  const keep = (x) => !x.expired && !(x.status === "failed" && (x.timestamps.failedAt || x.timestamps.requestedAt) < hour);
  res.json({ videos: (await store.userVideos(req.user.id, 200)).filter((v) => !v.deletedByUser).map((v) => userView(v, s)).filter(keep) });
}));

// The customer's credit history: every generation with what it took or gave back, newest first.
// Deleted ones are included (the credits still moved). Never sent: provider details, our costs, end dates.
router.get("/history", requireUser, wrap(async (req, res) => {
  const [list, period] = await Promise.all([store.userVideos(req.user.id, 500), store.getPeriod(req.user.id)]);
  const c = period ? await creditState(req.user.id, period) : null;
  res.json({
    plan: c ? { credits: c.credits, used: c.used, left: c.left } : null,
    items: list.filter((v) => v.timestamps.requestedAt >= HISTORY_FROM).map((v) => ({
      id: v.id, model: modelOf(v), kind: MODELS[modelOf(v)].kind, quality: v.quality || null, duration: v.duration > 0 ? v.duration : null,
      credits: v.credits || 0, status: isActive(v) ? (v.status === "generating" ? "processing" : "queued") : v.status,
      tries: (v.attempts || []).length + (isActive(v) ? 1 : 0), typicalSeconds: v.typicalSeconds || null,
      prompt: String(v.prompt || "").slice(0, 300), deleted: !!v.deletedByUser, transparent: v.background === "transparent",
      at: { requested: v.timestamps.requestedAt, started: v.timestamps.startedAt || null, done: v.timestamps.completedAt || v.timestamps.failedAt || null },
    })),
  });
}));

// The customer deletes one from their page. It is only hidden from them: admin keeps the record
// (who made it, credits, cost) as proof. A running one can't be deleted: its credits are still on hold.
router.delete("/videos/:id", requireUser, wrap(async (req, res) => {
  const v = await store.getVideo(req.params.id);
  if (!v || v.userId !== req.user.id || v.deletedByUser) throw httpErr(404, "Not found");
  if (isActive(v)) throw httpErr(409, "It's still being made. You can delete it when it's finished");
  v.deletedByUser = true; v.deletedAt = now();
  await store.saveVideo(v);
  res.json({ ok: true });
}));

router.post("/videos", requireUser, wrap(async (req, res) => {
  const s = await settings();
  if (s.paused) throw httpErr(503, "Generation is paused");
  if (req.user.status === "blocked") throw httpErr(403, "Account blocked");
  if (!kie.configured()) throw httpErr(503, "Video service is not configured");
  const b = req.body || {};
  const period = await store.getPeriod(req.user.id);
  if (!period) throw httpErr(402, "You have no credits yet. Ask your admin to add some");
  const M = MODELS[Object.hasOwn(MODELS, String(b.model)) ? b.model : "studio"];
  if (b.model && b.model !== M.id) throw httpErr(400, "Unknown model");
  if (s.modelsOff.includes(M.id)) throw httpErr(403, `${M.name} is switched off right now`);
  const quality = b.quality == null ? M.defaultQuality : M.qualities.find((q) => q.id === b.quality && !q.off)?.id;
  if (!quality) throw httpErr(400, "This quality isn't available");
  const prompt = String(b.prompt || "").trim();
  if (prompt.length < M.promptMin || prompt.length > M.promptMax) throw httpErr(400, `The prompt must be ${M.promptMin} to ${M.promptMax.toLocaleString("en-US")} characters`);
  let ratio = M.ratios.some((r) => r.value === b.ratio) ? b.ratio : M.defaultRatio;
  let duration = null;
  if (M.duration) {
    duration = Math.round(Number(b.duration));
    if (duration === -1) throw httpErr(400, "Choose a length"); // the price must be known first
    duration = Math.min(M.duration.max, Math.max(M.duration.min, Number.isFinite(duration) ? duration : M.duration.default));
  }
  const okUrl = (x) => typeof x === "string" && /^https:\/\/\S+$/i.test(x) && x.length < 2000;
  const refs = b.references || {};
  // the page holds our hidden links; turn them back into the real ones (a changed link is dropped)
  const real = (list) => (Array.isArray(list) ? list : []).map(reveal).filter(okUrl);
  const images = real(refs.images).slice(0, M.limits.images);
  const videos = real(refs.videos).slice(0, M.limits.videos);
  const audios = real(refs.audios).slice(0, M.limits.audios);
  if (M.limits.total && images.length + videos.length + audios.length > M.limits.total) throw httpErr(400, `Up to ${M.limits.total} references in total`);
  if (ratio === "auto" && M.autoNeedsImage && !images.length) ratio = M.defaultRatio;
  const background = M.transparent && b.background === "transparent" ? "transparent" : null;
  let previous = null;
  if (b.previousVideoId) {
    previous = await store.getVideo(String(b.previousVideoId));
    if (!M.canContinue || (previous && modelOf(previous) !== "studio")) throw httpErr(400, `Only ${MODELS.studio.name} videos can be continued`);
    if (!previous || previous.userId !== req.user.id || !previous.videoUrl) throw httpErr(400, "That video can't be continued");
  }
  // The browser sends one key per click, so repeating a request after a lost reply
  // returns the same video instead of starting (and paying for) a second one.
  const key = String(b.requestKey || "").slice(0, 80);
  const id = key ? "vid_" + crypto.createHash("sha256").update(req.user.id + ":" + key).digest("hex").slice(0, 16) : uid("vid");
  const existing = key ? await store.getVideo(id) : null;
  if (existing) return res.json(userView(existing, s));
  // Every reference must be a file this customer uploaded: its real length was measured by
  // our server, so the price is always right.
  const info = await store.getUploads([...images, ...videos, ...audios]);
  if (info.some((x) => !x || x.userId !== req.user.id)) throw httpErr(400, "A reference has expired. Remove it and upload it again");
  const images_ = info.slice(0, images.length), videos_ = info.slice(images.length, images.length + videos.length), audios_ = info.slice(images.length + videos.length);
  if (images_.some((x) => x.kind !== "image" || x.size > M.limits.imageBytes)) throw httpErr(400, "A reference image is too large for this model");
  if (videos_.some((x) => x.kind !== "video")) throw httpErr(400, "A reference video isn't a video");
  if (audios_.some((x) => x.kind !== "audio" || !M.types.audio.includes(x.mime) || x.size > M.limits.audioBytes)) throw httpErr(400, "A reference audio file doesn't work with this model");
  const secs = videos_.map((x) => x.seconds);
  if (M.billInputVideo && secs.some((x) => !x)) throw httpErr(400, "We couldn't read the length of a reference video. Save it as a normal MP4 and try again");
  if (M.limits.clipMinSeconds && secs.some((x) => x < M.limits.clipMinSeconds)) throw httpErr(400, `Reference videos must be at least ${M.limits.clipMinSeconds} seconds`);
  if (secs.reduce((a, x) => a + (x || 0), 0) > M.limits.videoTotalSeconds + 0.05) throw httpErr(400, `Reference videos can total up to ${M.limits.videoTotalSeconds} seconds`);
  const price = quote({ model: M.id, quality, duration, images: images.length, videoSeconds: secs });
  const expectedCost = costs.expected({ model: M.id, quality, duration, images: images.length, inputSeconds: price.inputSeconds });
  // The customer agreed to the price on screen; never charge a different one.
  if (b.credits != null && Number(b.credits) !== price.credits) throw httpErr(400, `The price is ${price.credits} credits. Please check it and press Generate again`);
  const c = await creditState(req.user.id, period);
  if (c.expired) throw httpErr(402, "No credits left");
  if (c.left < price.credits) throw httpErr(402, `Not enough credits: this needs ${price.credits}, you have ${c.left}`);

  if (!(await store.claim("create:" + id, 120))) throw httpErr(409, "This video is already being started");
  const t = now();
  const v = {
    id, attempts: [], attemptAt: t, nextRetryAt: null, previousVideoUrl: previous?.videoUrl || null, userId: req.user.id, taskId: null, status: "queued", prompt, ratio, duration,
    model: M.id, quality, background, credits: price.credits, inputSeconds: price.inputSeconds, expectedCost, periodId: period.id, refunded: false,
    actualDuration: null, width: null, height: null,
    references: { images, videos, audios }, refs: { images: images.length, videos: videos.length, audios: audios.length },
    previousVideoId: previous ? previous.id : null, givenBack: false, videoUrl: null, error: null,
    typicalSeconds: typicalSeconds(M.id, duration),
    kie: { state: null, creditsConsumed: null, costTime: null, failCode: null, failMsg: null },
    timestamps: { requestedAt: t, submittedAt: null, startedAt: null, completedAt: null, failedAt: null },
  };
  await store.saveVideo(v, { isNew: true });
  // Reserve the credits, then look again: if two requests arrived together and there isn't
  // enough for both, this one steps back before anything is sent to the AI provider.
  await store.holdCredits(period.id, v.id, price.credits);
  const { used } = (await store.usage([period.id]))[0];
  if (used > period.credits) {
    await store.releaseCredits(period.id, v.id); await store.deleteVideo(v);
    await store.unclaim("create:" + id).catch(() => {});
    throw httpErr(402, "Not enough credits");
  }
  await submitAttempt(v);
  wakeTracker();
  await changeUser(req.user.id, (u) => { u.lastVideoAt = t; });
  if (v.status === "failed") {
    const status = v.kie.failCode === "402" ? 503 : 502;
    return res.status(status).json({ error: v.kie.failCode === "402" ? "The service is busy right now" : "Couldn't start the video", video: userView(v, s) });
  }
  res.json(userView(v, s));
}));

// Live updates for one video (SSE)
router.get("/videos/:id/stream", requireUser, wrap(async (req, res) => {
  const first = await store.getVideo(req.params.id);
  if (!first || first.userId !== req.user.id) throw httpErr(404, "Not found");
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  let closed = false;
  req.on("close", () => { closed = true; });
  const tick = async () => {
    if (closed) return;
    try {
      const v = await latest(req.params.id);
      res.write(`data: ${JSON.stringify(userView(v, await settings()))}\n\n`);
      if (!isActive(v)) { res.end(); return; }
    } catch { /* keep the stream; next tick retries */ }
    setTimeout(tick, 3000);
  };
  tick();
}));

// Download: through our Cloudflare Worker when it is set up (no load on this server, provider link hidden),
// otherwise sent by this server as an attachment so the browser saves it straight away.
router.get("/videos/:id/download", requireUser, wrap(async (req, res) => {
  const v = await readyFile(req);
  const kind = MODELS[modelOf(v)].kind, ext = kind === "image" ? ((v.videoUrl.match(/\.(png|jpe?g|webp)(?:\?|$)/i) || [])[1] || "png").toLowerCase() : "mp4";
  const name = `${kind}-${v.id.slice(-8)}.${ext}`;
  if (mediaOn()) return res.redirect(hide(v.videoUrl, name) + "?dl=1");
  await streamFile(req, res, await downloadLink(v), name);
}));
// Safety net: if the Worker can't serve a file (its free daily limit, an outage), the page asks here instead.
router.get("/videos/:id/file", requireUser, wrap(async (req, res) => { await streamFile(req, res, (await readyFile(req)).videoUrl, null); }));

async function readyFile(req) {
  const v = await store.getVideo(req.params.id);
  if (!v || v.userId !== req.user.id) throw httpErr(404, "Not found");
  if (userView(v, await settings()).expired) throw httpErr(410, "This video has expired");
  if (!v.videoUrl) throw httpErr(409, "Not ready yet");
  return v;
}
// Sends a provider file through this server; seeking works (Range). Never redirects to the provider while links are hidden.
async function streamFile(req, res, link, name) {
  let up;
  try { up = await fetch(link, { headers: req.headers.range ? { range: req.headers.range } : {}, signal: AbortSignal.timeout(30000) }); } catch { up = null; }
  if (!up?.ok || !up.body) { if (mediaOn()) throw httpErr(502, "Not available right now. Please try again"); return res.redirect(link); }
  res.status(up.status);
  for (const k of ["content-type", "content-length", "content-range", "accept-ranges"]) { const x = up.headers.get(k); if (x) res.set(k, x); }
  if (name) res.set("Content-Disposition", `attachment; filename="${name}"`);
  res.set("Cache-Control", "private, no-store");
  require("stream").Readable.fromWeb(up.body).on("error", () => res.destroy()).pipe(res);
}

module.exports = router;
