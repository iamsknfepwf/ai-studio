// ─────────────────────────────────────────────────────────────
//  Studio server — Muse Video 2.0 (kie.ai) with users, video allowances,
//  full tracking and an admin API. Serves ONLY the ./public folder.
//
//  Env vars:
//    KIE_API_KEY              kie.ai key ("mock" = simulated, for local tests)
//    ADMIN_PASSWORD           admin panel password
//    SESSION_SECRET           long random string (signs login cookies)
//    UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   storage (else memory)
//    PORT                     set by Render
// ─────────────────────────────────────────────────────────────
try { require("dotenv").config(); } catch {}
const express = require("express");
const crypto = require("crypto");
const path = require("path");
const store = require("./store");
const kie = require("./kie");
const forecast = require("./public/admin/forecast");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
const PORT = process.env.PORT || 3000;
const DAY = 86400000;
const ACTIVE = ["queued", "waiting", "queuing", "generating"];
const isActive = (v) => ACTIVE.includes(v.status);
const now = () => Date.now();
const uid = (p) => p + "_" + crypto.randomBytes(8).toString("hex");

const DEFAULT_SETTINGS = {
  paused: false, defaultAllowance: 10, lowBalanceAlert: 5000, creditsPerVideo: 180,
  leadDays: 3,     // ask for a top-up this many days before credits run out
  coverDays: 30,   // suggest a top-up that lasts about this many days
  autoRetries: 2,  // how often a failed, uncharged video is started again by itself
  keepMinutes: 60, // how long a finished video stays playable/downloadable for the user
};
const MODEL = {
  ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "auto"],
  minDur: 4, maxDur: 30, promptMax: 32000,
  limits: { images: 20, videos: 5, audios: 5 },
};
const UPLOAD = {
  image: { types: ["image/jpeg", "image/png", "image/webp"], max: 50_000_000 },
  video: { types: ["video/mp4", "video/quicktime"], max: 50 * 1024 * 1024 },
  audio: { types: ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/ogg", "audio/flac", "audio/x-flac", "audio/mp4", "audio/x-m4a", "audio/m4a"], max: 128 * 1024 * 1024 },
};

// ═════════ helpers ═════════
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"); // random = logins reset on restart
if (!process.env.SESSION_SECRET) console.warn("⚠ SESSION_SECRET not set — everyone is logged out on each restart");
const b64u = (s) => Buffer.from(s).toString("base64url");
const sign = (s) => crypto.createHmac("sha256", SECRET).update(s).digest("base64url");
function makeToken(payload, days) {
  const body = b64u(JSON.stringify({ ...payload, exp: now() + days * DAY }));
  return body + "." + sign(body);
}
function readToken(tok) {
  if (!tok || !tok.includes(".")) return null;
  const [body, sig] = tok.split(".");
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp > now() ? p : null; } catch { return null; }
}
function cookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
function setCookie(res, req, name, value, days) {
  const secure = req.secure ? "; Secure" : "";
  res.append("Set-Cookie", `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.round(days * 86400)}${secure}`);
}
const hashPassword = (pw, salt = crypto.randomBytes(16).toString("hex")) =>
  salt + ":" + crypto.scryptSync(String(pw), salt, 32).toString("hex");
function checkPassword(pw, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, h] = stored.split(":");
  const test = crypto.scryptSync(String(pw), salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(test), Buffer.from(h));
}
function sameText(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => {
  if (!err.status || err.status >= 500) console.error("[api]", req.method, req.path, err.message);
  res.status(err.status && err.status < 600 ? err.status : 500).json({ error: err.status && err.status < 500 ? err.message : "Server error" });
});
const publicUser = (u) => { if (!u) return u; const { passwordHash, ...rest } = u; return rest; };
async function settings() { return { ...DEFAULT_SETTINGS, ...((await store.getJSON("settings")) || {}) }; }
async function audit(type, action, target, detail) {
  await store.addAudit({ id: uid("a"), at: now(), type, action, target, detail, by: "Admin" });
}
// simple in-memory rate limit for logins
const attempts = new Map();
function rateLimit(key, max = 10, windowMs = 10 * 60000) {
  const t = now(), list = (attempts.get(key) || []).filter((x) => t - x < windowMs);
  list.push(t); attempts.set(key, list);
  if (list.length > max) throw httpErr(429, "Too many attempts — try again in a few minutes");
}

// ═════════ auth middleware ═════════
async function requireUser(req, res, next) {
  const p = readToken(cookie(req, "studio_user"));
  if (!p || p.r !== "user") return res.status(401).json({ error: "Please sign in" });
  const u = await store.getUser(p.u).catch(() => null);
  if (!u) return res.status(401).json({ error: "Please sign in" });
  if (u.sessionVersion && p.v !== u.sessionVersion) return res.status(401).json({ error: "Please sign in again" });
  req.user = u; next();
}
function requireAdmin(req, res, next) {
  const p = readToken(cookie(req, "studio_admin"));
  if (!p || p.r !== "admin" || !process.env.ADMIN_PASSWORD) return res.status(401).json({ error: "Admin sign-in required" });
  next();
}

// ═════════ video views ═════════
function typicalSeconds(duration) { return Math.max(60, Math.round((duration > 0 ? duration : 10) * 5)); }
function userView(v, s) {
  const keep = (s.keepMinutes || 60) * 60000;
  const expiresAt = v.status === "completed" && v.timestamps.completedAt ? v.timestamps.completedAt + keep : null;
  const expired = !!(expiresAt && now() > expiresAt);
  return {
    id: v.id, taskId: v.taskId, status: v.status, prompt: v.prompt, ratio: v.ratio, duration: v.duration,
    actualDuration: v.actualDuration, width: v.width, height: v.height, resolution: "720p", sound: true,
    attempt: isActive(v) ? (v.attempts || []).length + 1 : (v.attempts || []).length || 1, maxAttempts: 1 + s.autoRetries,
    references: v.references, previousVideoId: v.previousVideoId, usedVideo: v.usedVideo,
    typicalSeconds: v.typicalSeconds, timestamps: v.timestamps,
    videoUrl: expired ? null : v.videoUrl, expired, expiresAt,
    error: v.status === "failed" ? "The video couldn't be made." : null,
  };
}

// ═════════ the tracker: follows every running video on kie.ai ═════════
const GIVE_UP_MS = 2 * 60 * 60 * 1000;
const RETRY_DELAY_MS = Number(process.env.RETRY_DELAY_MS) || 20000;
const NO_RETRY = /policy|safety|moderat|nsfw|sensitive|prohibit|violat|reject|copyright|invalid|unsupported|exceed|insufficient/i;
// Start again only when kie.ai says it charged nothing and the same request could work next time.
const worthRetrying = (code, msg, credits) =>
  credits === 0 && ["408", "429", "455", "500", "501", "502", "503", "504"].includes(String(code)) && !NO_RETRY.test(msg || "");
const attemptStart = (v) => v.attemptAt || v.timestamps.requestedAt;

function recordAttempt(v, result) {
  v.attempts = [...(v.attempts || []), {
    n: (v.attempts || []).length + 1, taskId: v.taskId, startedAt: attemptStart(v), endedAt: now(), result,
    credits: v.kie.creditsConsumed || 0, costTime: v.kie.costTime ?? null, failCode: v.kie.failCode || null, failMsg: v.kie.failMsg || null,
  }];
}
// Ends the current attempt as failed; schedules another one if allowed.
async function endFailedAttempt(v, msg, code, { retry }) {
  v.kie.failMsg = msg; v.kie.failCode = code ? String(code) : null;
  recordAttempt(v, "failed");
  const s = await settings(), u = await store.getUser(v.userId);
  if (retry && v.attempts.length <= s.autoRetries && u?.status === "active") {
    console.warn("[tracker] retrying", v.id, "after:", msg);
    v.status = "waiting"; v.taskId = null;
    v.nextRetryAt = now() + RETRY_DELAY_MS * v.attempts.length;
    v.timestamps.submittedAt = null; v.timestamps.startedAt = null;
    v.kie = { state: null, creditsConsumed: null, costTime: null, failCode: null, failMsg: null };
  } else markFailed(v, msg, code ? String(code) : null);
}
// Sends the video to kie.ai. The claim makes sure only one server ever submits a given attempt.
async function submitAttempt(v) {
  if (!(await store.claim(`submit:${v.id}:${(v.attempts || []).length + 1}`, 3600))) return false;
  v.nextRetryAt = null; v.attemptAt = now();
  await store.saveVideo(v);
  try {
    v.taskId = await kie.createTask({ prompt: v.prompt, ratio: v.ratio, duration: v.duration, ...v.references, previousVideo: v.previousVideoUrl || null });
  } catch (e) {
    console.error("[createTask]", v.id, e.code, e.message);
    v.kie.creditsConsumed = 0;
    // Not certain that nothing started (e.g. timeout)? Then don't repeat: it could charge twice.
    const unsure = !e.notStarted && !(e instanceof kie.KieError);
    await endFailedAttempt(v, unsure ? "No answer from kie.ai when starting (check kie.ai logs)" : e.message, unsure ? null : e.code, { retry: !!e.notStarted });
    await store.saveVideo(v);
    return true;
  }
  v.timestamps.submittedAt = now(); v.status = "waiting"; v.kie.state = "waiting";
  try { await store.saveVideo(v); }
  catch (e) { console.error("[tracker] COULD NOT SAVE started task", v.id, v.taskId, e.message); throw e; }
  return true;
}

// With nothing running, look only once a minute: every look is a database request, and
// the free Upstash plan allows 500,000 a month. A new video wakes the tracker at once.
let polling = false, idleUntil = 0, wakes = 0;
const wakeTracker = () => { wakes++; idleUntil = 0; };
async function pollOnce() {
  if (polling || now() < idleUntil || !kie.configured()) return;
  polling = true;
  const before = wakes;
  try {
    const ids = await store.activeIds();
    if (!ids.length && before === wakes) idleUntil = now() + 60000;
    await Promise.all(ids.map(async (id) => {
      const v = await store.getVideo(id);
      if (!v) { await store.cmd("SREM", store.P + "active", id); return; }
      if (!isActive(v)) { await store.saveVideo(v); return; }
      if (!v.taskId) {
        if (v.nextRetryAt) { // waiting for its next automatic attempt
          if (now() >= v.nextRetryAt && !(await settings()).paused) await submitAttempt(v);
        } else if (now() - attemptStart(v) > 5 * 60000) { // the server stopped while starting it
          markFailed(v, "The server restarted while starting this video");
          await store.saveVideo(v);
        }
        return;
      }
      try { await refreshVideo(v); }
      catch (e) {
        v.kie.lastError = e.message;
        if (e.code === 422 && now() - attemptStart(v) > 10 * 60000) markFailed(v, "Task not found on kie.ai");
        else if (now() - attemptStart(v) > GIVE_UP_MS) markFailed(v, "No result after 2 hours");
        await store.saveVideo(v);
      }
    }));
  } catch (e) { console.error("[tracker]", e.message); }
  finally { polling = false; }
}
function markFailed(v, msg, code = null) {
  v.status = "failed"; v.usedVideo = false; v.timestamps.failedAt = v.timestamps.failedAt || now();
  v.kie.failMsg = v.kie.failMsg || msg; v.kie.failCode = v.kie.failCode || code; v.error = msg;
}
async function refreshVideo(v) {
  const r = await kie.recordInfo(v.taskId);
  const t = now();
  v.kie.state = r.state; v.kie.lastCheckAt = t; v.kie.lastError = null;
  if (r.createTime) v.kie.createTime = r.createTime;
  if (r.state === "waiting" || r.state === "queuing") v.status = r.state;
  else if (r.state === "generating") { v.status = "generating"; v.timestamps.startedAt = v.timestamps.startedAt || t; }
  else if (r.state === "success") {
    v.timestamps.startedAt = v.timestamps.startedAt || v.timestamps.submittedAt;
    v.timestamps.completedAt = t;
    v.status = "completed";
    v.videoUrl = r.resultUrl;
    v.kie.creditsConsumed = r.creditsConsumed; v.kie.costTime = r.costTime; v.kie.completeTime = r.completeTime;
    const res = r.result || {};
    v.actualDuration = res.duration || res.video_duration || (v.duration > 0 ? v.duration : null);
    v.width = res.width || null; v.height = res.height || null;
    v.kie.raw = r.raw;
    recordAttempt(v, "completed");
    // 1 successful video = 1 used from the user's allowance. The claim guarantees it is counted
    // exactly once, even if saving fails and this runs again, or two servers overlap in a deploy.
    if (await store.claim("counted:" + v.id, 30 * 86400)) {
      try {
        const u = await store.getUser(v.userId); // read fresh, the admin may have changed it
        if (u) { u.videosLeft = Math.max(0, (u.videosLeft || 0) - 1); u.videosMade = (u.videosMade || 0) + 1; u.lastVideoAt = t; await store.saveUser(u); }
      } catch (e) { await store.unclaim("counted:" + v.id).catch(() => {}); throw e; }
    }
    v.usedVideo = true;
    refreshBalance().catch(() => {});
  } else if (r.state === "fail") {
    v.kie.creditsConsumed = r.creditsConsumed || 0; v.kie.costTime = r.costTime; v.kie.raw = r.raw;
    await endFailedAttempt(v, r.failMsg || "Generation failed", r.failCode, { retry: worthRetrying(r.failCode, r.failMsg, r.creditsConsumed) });
  }
  if (isActive(v) && v.taskId && t - attemptStart(v) > GIVE_UP_MS) markFailed(v, "No result after 2 hours");
  await store.saveVideo(v);
  return v;
}
setInterval(pollOnce, 5000).unref();

// kie.ai balance, checked every 10 minutes and after each finished video
async function refreshBalance() {
  if (!kie.configured()) return null;
  const balance = await kie.credit();
  const k = { balance, checkedAt: now() };
  await store.setJSON("kie", k);
  return k;
}
setInterval(() => refreshBalance().catch((e) => console.error("[balance]", e.message)), 10 * 60000).unref();

// ═════════ middleware & static ═════════
app.use(express.json({ limit: "200kb" }));
app.use((req, res, next) => { res.set("X-Content-Type-Options", "nosniff"); res.set("Referrer-Policy", "same-origin"); next(); });
const PUBLIC = path.join(__dirname, "public");
app.use(express.static(PUBLIC, {
  index: "index.html",
  setHeaders: (res, file) => { if (/\.(html|js|css)$/.test(file)) res.set("Cache-Control", "no-cache"); },
}));

// ═════════ health (UptimeRobot) ═════════
app.get("/api/health", wrap(async (req, res) => {
  let db = "ok";
  try { await store.ping(); } catch { db = "error"; }
  res.json({ ok: true, db, store: store.kind, kie: kie.configured() ? (kie.isMock() ? "mock" : "configured") : "missing", time: new Date().toISOString() });
}));

// For a second UptimeRobot monitor: it emails the owner when this says "topup".
// Shows no numbers, and is remembered for a minute so it can't be used to flood the database.
let topupCache = { at: 0, value: "ok" };
app.get("/api/health/topup", wrap(async (req, res) => {
  if (now() - topupCache.at > 60000) topupCache = { at: now(), value: forecast.plan(await snapshot()).status === "now" ? "topup" : "ok" };
  res.json({ credits: topupCache.value });
}));

// ═════════ user auth ═════════
app.post("/api/login", wrap(async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase(), pw = String(req.body?.password || "");
  rateLimit("login:" + (req.ip || "") + ":" + email);
  const u = (await store.allUsers()).find((x) => x.email.toLowerCase() === email);
  if (!u || !checkPassword(pw, u.passwordHash)) throw httpErr(401, "Wrong email or password");
  if (u.status === "blocked") throw httpErr(403, "This account is blocked");
  setCookie(res, req, "studio_user", makeToken({ r: "user", u: u.id, v: u.sessionVersion || 0 }, 30), 30);
  res.json({ ok: true });
}));
app.post("/api/logout", (req, res) => { setCookie(res, req, "studio_user", "", 0); res.json({ ok: true }); });

// ═════════ user API ═════════
app.get("/api/me", requireUser, wrap(async (req, res) => {
  const s = await settings();
  res.json({ name: req.user.name, email: req.user.email, videosLeft: req.user.videosLeft || 0, paused: s.paused, keepMinutes: s.keepMinutes });
}));
app.get("/api/videos", requireUser, wrap(async (req, res) => {
  const s = await settings();
  res.json({ videos: (await store.userVideos(req.user.id, 200)).map((v) => userView(v, s)) });
}));

// Reference upload: raw body, Content-Type = file type, ?kind=image|video|audio&name=…
app.post("/api/uploads", requireUser, wrap(async (req, res) => {
  const kind = UPLOAD[req.query.kind] ? req.query.kind : null;
  const mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!kind || !UPLOAD[kind].types.includes(mime)) throw httpErr(415, "Unsupported file type");
  const chunks = []; let size = 0;
  await new Promise((resolve, reject) => {
    req.on("data", (c) => { size += c.length; if (size > UPLOAD[kind].max) { reject(httpErr(413, "File is too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", resolve); req.on("error", reject);
  });
  const ext = (String(req.query.name || "").match(/\.[a-z0-9]{2,5}$/i) || [""])[0].toLowerCase();
  const fileName = crypto.randomBytes(12).toString("hex") + ext; // unique, so nothing gets overwritten
  const url = await kie.upload(Buffer.concat(chunks), mime, fileName);
  res.json({ url, kind });
}));

app.post("/api/videos", requireUser, wrap(async (req, res) => {
  const s = await settings();
  if (s.paused) throw httpErr(503, "Generation is paused");
  if (req.user.status === "blocked") throw httpErr(403, "Account blocked");
  if (!kie.configured()) throw httpErr(503, "Video service is not configured");
  const b = req.body || {};
  const prompt = String(b.prompt || "").trim();
  if (!prompt || prompt.length > MODEL.promptMax) throw httpErr(400, "Prompt is required (max 32,000 characters)");
  const ratio = MODEL.ratios.includes(b.ratio) ? b.ratio : "16:9";
  let duration = Math.round(Number(b.duration));
  if (duration !== -1) duration = Math.min(MODEL.maxDur, Math.max(MODEL.minDur, Number.isFinite(duration) ? duration : 10));
  const okUrl = (x) => typeof x === "string" && /^https:\/\/\S+$/i.test(x) && x.length < 2000;
  const refs = b.references || {};
  const images = (refs.images || []).filter(okUrl).slice(0, MODEL.limits.images);
  const videos = (refs.videos || []).filter(okUrl).slice(0, MODEL.limits.videos);
  const audios = (refs.audios || []).filter(okUrl).slice(0, MODEL.limits.audios);
  let previous = null;
  if (b.previousVideoId) {
    previous = await store.getVideo(String(b.previousVideoId));
    if (!previous || previous.userId !== req.user.id || !previous.videoUrl) throw httpErr(400, "That video can't be continued");
  }
  // The browser sends one key per click, so repeating a request after a lost reply
  // returns the same video instead of starting (and paying for) a second one.
  const key = String(b.requestKey || "").slice(0, 80);
  const id = key ? "vid_" + crypto.createHash("sha256").update(req.user.id + ":" + key).digest("hex").slice(0, 16) : uid("vid");
  const existing = key ? await store.getVideo(id) : null;
  if (existing) return res.json(userView(existing, s));
  // allowance: videos left minus videos already in progress (they're reserved)
  const mine = await store.userVideos(req.user.id, 50);
  const busy = mine.filter(isActive).length;
  const fresh = await store.getUser(req.user.id);
  if ((fresh.videosLeft || 0) - busy <= 0) throw httpErr(402, "No videos left");

  if (!(await store.claim("create:" + id, 120))) throw httpErr(409, "This video is already being started");
  const t = now();
  const v = {
    id, attempts: [], attemptAt: t, nextRetryAt: null, previousVideoUrl: previous?.videoUrl || null, userId: req.user.id, taskId: null, status: "queued", prompt, ratio, duration,
    actualDuration: null, width: null, height: null,
    references: { images, videos, audios }, refs: { images: images.length, videos: videos.length, audios: audios.length },
    previousVideoId: previous ? previous.id : null, usedVideo: null, givenBack: false, videoUrl: null, error: null,
    typicalSeconds: typicalSeconds(duration),
    kie: { state: null, creditsConsumed: null, costTime: null, failCode: null, failMsg: null },
    timestamps: { requestedAt: t, submittedAt: null, startedAt: null, completedAt: null, failedAt: null },
  };
  await store.saveVideo(v, { isNew: true });
  await submitAttempt(v);
  wakeTracker();
  await store.saveUser({ ...(await store.getUser(req.user.id)), lastVideoAt: t });
  if (v.status === "failed") {
    const status = v.kie.failCode === "402" ? 503 : 502;
    return res.status(status).json({ error: v.kie.failCode === "402" ? "The video service is out of credits" : "Couldn't start the video", video: userView(v, s) });
  }
  res.json(userView(v, s));
}));

// Live updates for one video (SSE)
app.get("/api/videos/:id/stream", requireUser, wrap(async (req, res) => {
  const first = await store.getVideo(req.params.id);
  if (!first || first.userId !== req.user.id) throw httpErr(404, "Not found");
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  let closed = false;
  req.on("close", () => { closed = true; });
  const tick = async () => {
    if (closed) return;
    try {
      const v = await store.getVideo(req.params.id);
      res.write(`data: ${JSON.stringify(userView(v, await settings()))}\n\n`);
      if (!isActive(v)) { res.end(); return; }
    } catch { /* keep the stream; next tick retries */ }
    setTimeout(tick, 3000);
  };
  tick();
}));

app.get("/api/videos/:id/download", requireUser, wrap(async (req, res) => {
  const v = await store.getVideo(req.params.id);
  if (!v || v.userId !== req.user.id) throw httpErr(404, "Not found");
  const view = userView(v, await settings());
  if (view.expired) throw httpErr(410, "This video has expired");
  if (!v.videoUrl) throw httpErr(409, "Not ready yet");
  res.redirect(await downloadLink(v));
}));
// If kie.ai can't make a download link right now, the normal video link still works.
async function downloadLink(v) {
  try { return await kie.downloadUrl(v.videoUrl); }
  catch (e) { console.error("[download-url]", e.message); return v.videoUrl; }
}

// ═════════ admin auth ═════════
app.post("/api/admin/login", wrap(async (req, res) => {
  rateLimit("admin:" + (req.ip || ""), 8);
  if (!process.env.ADMIN_PASSWORD) throw httpErr(503, "ADMIN_PASSWORD is not set on the server");
  if (!sameText(req.body?.password || "", process.env.ADMIN_PASSWORD)) throw httpErr(401, "Wrong password");
  setCookie(res, req, "studio_admin", makeToken({ r: "admin" }, 7), 7);
  res.json({ ok: true });
}));
app.post("/api/admin/logout", (req, res) => { setCookie(res, req, "studio_admin", "", 0); res.json({ ok: true }); });

// ═════════ admin API ═════════
const admin = express.Router();
admin.use(requireAdmin);

async function snapshot() {
  const [users, videos, topups, auditList, s, k, sales] = await Promise.all([
    store.allUsers(), store.recentVideos(500), store.topups(), store.audit(500), settings(), store.getJSON("kie"), store.sales(),
  ]);
  return {
    users: users.map(publicUser),
    videos: videos.map((v) => ({ ...v, kie: { ...v.kie, raw: undefined } })),
    topups, sales, audit: auditList, settings: s,
    kie: k || { balance: 0, checkedAt: null },
    server: { store: store.kind, kie: kie.configured() ? (kie.isMock() ? "mock" : "configured") : "missing" },
  };
}
admin.get("/snapshot", wrap(async (req, res) => res.json(await snapshot())));

admin.post("/users", wrap(async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 80);
  const email = String(req.body?.email || "").trim().toLowerCase().slice(0, 120);
  const password = String(req.body?.password || "");
  const videos = Math.max(0, parseInt(req.body?.videos, 10) || 0);
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw httpErr(400, "Name and a valid email are required");
  if (password.length < 6) throw httpErr(400, "Password must be at least 6 characters");
  if ((await store.allUsers()).some((u) => u.email === email)) throw httpErr(409, "A user with this email already exists");
  const u = { id: uid("u"), name, email, passwordHash: hashPassword(password), videosLeft: videos, videosMade: 0, status: "active", createdAt: now(), sessionVersion: 1 };
  await store.saveUser(u);
  await audit("users", "User created", name, `${email} · started with ${videos} videos`);
  res.json(await snapshot());
}));
admin.patch("/users/:id", wrap(async (req, res) => {
  const u = await store.getUser(req.params.id); if (!u) throw httpErr(404, "Unknown user");
  const status = req.body?.status === "blocked" ? "blocked" : "active";
  u.status = status;
  if (status === "blocked") u.sessionVersion = (u.sessionVersion || 0) + 1; // signs them out
  await store.saveUser(u);
  await audit("users", status === "blocked" ? "User blocked" : "User unblocked", u.name, `Status: ${status}`);
  res.json(await snapshot());
}));
admin.post("/users/:id/password", wrap(async (req, res) => {
  const u = await store.getUser(req.params.id); if (!u) throw httpErr(404, "Unknown user");
  const pw = String(req.body?.password || "");
  if (pw.length < 6) throw httpErr(400, "Password must be at least 6 characters");
  u.passwordHash = hashPassword(pw); u.sessionVersion = (u.sessionVersion || 0) + 1;
  await store.saveUser(u);
  await audit("users", "Password changed", u.name, "Signed out of all devices");
  res.json(await snapshot());
}));
admin.post("/users/:id/allowance", wrap(async (req, res) => {
  const u = await store.getUser(req.params.id); if (!u) throw httpErr(404, "Unknown user");
  const mode = ["add", "remove", "set"].includes(req.body?.mode) ? req.body.mode : "add";
  const amount = Math.max(0, parseInt(req.body?.amount, 10) || 0);
  const note = String(req.body?.note || "").trim().slice(0, 140);
  const before = u.videosLeft || 0;
  u.videosLeft = Math.max(0, mode === "set" ? amount : mode === "add" ? before + amount : before - amount);
  await store.saveUser(u);
  await audit("allowance", mode === "set" ? "Videos set" : mode === "add" ? "Videos added" : "Videos removed", u.name, `${before} → ${u.videosLeft} videos${note ? ` · “${note}”` : ""}`);
  res.json(await snapshot());
}));
admin.post("/videos/:id/give-back", wrap(async (req, res) => {
  const v = await store.getVideo(req.params.id); if (!v) throw httpErr(404, "Unknown video");
  if (v.givenBack || v.status !== "completed") throw httpErr(400, "Only a completed video can be given back once");
  const u = await store.getUser(v.userId); if (!u) throw httpErr(404, "Unknown user");
  const before = u.videosLeft || 0;
  u.videosLeft = before + 1; v.givenBack = true;
  await store.saveUser(u); await store.saveVideo(v);
  await audit("videos", "Video given back", u.name, `${v.id} · ${before} → ${u.videosLeft} videos`);
  res.json(await snapshot());
}));
admin.get("/videos/:id/download", wrap(async (req, res) => {
  const v = await store.getVideo(req.params.id);
  if (!v || !v.videoUrl) throw httpErr(404, "No file");
  res.redirect(await downloadLink(v));
}));
// A customer paid: adds the videos to their account and records the sale.
admin.post("/users/:id/sales", wrap(async (req, res) => {
  const u = await store.getUser(req.params.id); if (!u) throw httpErr(404, "Unknown user");
  const videos = parseInt(req.body?.videos, 10), seconds = parseInt(req.body?.seconds, 10), usd = Number(req.body?.usd);
  if (!(videos >= 1 && videos <= 100000)) throw httpErr(400, "Enter how many videos were sold");
  if (!(seconds >= MODEL.minDur && seconds <= MODEL.maxDur)) throw httpErr(400, "Seconds per video must be 4 to 30");
  if (!(usd >= 0)) throw httpErr(400, "Enter the amount paid (0 is fine)");
  const note = String(req.body?.note || "").trim().slice(0, 140);
  const before = u.videosLeft || 0;
  u.videosLeft = before + videos; u.planSeconds = seconds;
  await store.saveUser(u);
  await store.addSale({ id: uid("s"), at: now(), userId: u.id, videos, seconds, usd, note });
  await audit("allowance", "Sale recorded", u.name, `${videos} videos of ${seconds}s · $${usd.toFixed(2)} · ${before} → ${u.videosLeft} videos${note ? ` · “${note}”` : ""}`);
  topupCache.at = 0;
  res.json(await snapshot());
}));
admin.post("/credits/topups", wrap(async (req, res) => {
  const credits = Math.max(1, parseInt(req.body?.credits, 10) || 0);
  const usd = Math.max(0, Number(req.body?.usd) || 0);
  const note = String(req.body?.note || "").trim().slice(0, 140);
  await store.addTopup({ id: uid("t"), at: now(), credits, usd, note });
  await audit("credits", "Top-up recorded", "kie.ai", `${credits.toLocaleString()} credits · $${usd.toFixed(2)}${note ? ` · “${note}”` : ""}`);
  await refreshBalance().catch(() => {});
  res.json(await snapshot());
}));
admin.post("/credits/refresh", wrap(async (req, res) => {
  await refreshBalance();
  res.json(await snapshot());
}));
admin.put("/settings", wrap(async (req, res) => {
  const cur = await settings(), b = req.body || {};
  const next = {
    paused: !!b.paused,
    defaultAllowance: Math.max(0, parseInt(b.defaultAllowance, 10) || 0),
    lowBalanceAlert: Math.max(0, parseInt(b.lowBalanceAlert, 10) || 0),
    creditsPerVideo: Math.max(1, parseInt(b.creditsPerVideo, 10) || 180),
    leadDays: Math.min(30, Math.max(0, parseInt(b.leadDays ?? cur.leadDays, 10) || 0)),
    coverDays: Math.min(365, Math.max(1, parseInt(b.coverDays ?? cur.coverDays, 10) || 30)),
    autoRetries: Math.min(5, Math.max(0, Number.isInteger(Number(b.autoRetries ?? cur.autoRetries)) ? Number(b.autoRetries ?? cur.autoRetries) : cur.autoRetries)),
    keepMinutes: Math.min(14 * 24 * 60, Math.max(5, parseInt(b.keepMinutes, 10) || cur.keepMinutes)),
  };
  const changes = Object.keys(next).filter((k) => cur[k] !== next[k]).map((k) => `${k}: ${cur[k]} → ${next[k]}`);
  await store.setJSON("settings", next);
  if (changes.length) await audit("settings", "Settings changed", "Settings", changes.join(" · "));
  res.json(await snapshot());
}));
app.use("/api/admin", admin);

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
app.get("/admin", (req, res) => res.redirect("/admin/"));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC, "index.html")));

app.listen(PORT, () => {
  console.log(`Studio running on http://localhost:${PORT} · store: ${store.kind} · kie: ${kie.configured() ? (kie.isMock() ? "MOCK" : "configured") : "MISSING"}`);
  if (!process.env.ADMIN_PASSWORD) console.warn("⚠ ADMIN_PASSWORD not set — the admin panel is locked");
  refreshBalance().catch((e) => console.error("[balance]", e.message));
  pollOnce();
});
