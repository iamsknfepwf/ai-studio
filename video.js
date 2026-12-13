// ── Video generation (HappyWan, Seedance 2.5) via Artlist MCP ─────────────
// Each model's settings and reference support come from Artlist's own
// get_model_config (the integration spec files had wrong details), so the
// page shows exactly what the chosen model accepts.
// Flow: refresh token → access token → MCP session → [upload_*/confirm_upload]
//       → generate_video (auto-confirm cost) → poll get_generation_status.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const store = require("./store"); // Upstash Redis on Render, local files otherwise

const AUTH_URL = "https://auth.artlist.io/oauth/token";
const MCP_URL = "https://mcp.artlist.io/mcp";
const CLIENT_ID = "https://vscode.dev/oauth/client-metadata.json";

// The models offered in the dropdown. Settings are NOT listed here: they are
// read from Artlist (get_model_config) for each model. secsPerSec only feeds
// the progress estimate (seconds of waiting per second of video), from the
// typical times in each spec:
//   HappyWan:     480p 30s ≈ 90s · 720p 30s ≈ 120s · 1080p 45s ≈ 180s
//   Seedance 2.5: 480p 10s ≈ 60s · 480p 30s ≈ 150s · 1080p 30s ≈ 200s
const MODELS = [
  { key: "happywan", name: "HappyWan", groupId: 705, secsPerSec: { "480p": 3, "720p": 4, "1080p": 4 } },
  { key: "seedance", name: "Seedance 2.5", groupId: 515, secsPerSec: { "480p": 5.5, "720p": 6, "1080p": 6.7, "4K": 8, "4k": 8 } },
];
const modelByKey = (key) => MODELS.find((m) => m.key === key) || MODELS[0];
const POLL_EVERY_MS = 5000;

// ── Model settings from Artlist ────────────────────────────
// Raw get_model_config → { settings: [{ key, type, options, default }],
//   refs: { image, video, audio, frames, endFrame, max }, promptMax }
function normalizeConfig(raw) {
  const settings = [];
  let promptMax = 20000;
  for (const s of raw.settings || []) {
    if (s.key === "prompt") { if (s.max) promptMax = s.max; continue; }
    if (/_upload$/.test(s.type || "")) continue;              // media inputs go through `input`
    if (!Array.isArray(s.options) || !s.options.length) continue; // only choice settings
    const options = s.options.map((o) => ({ value: o.value, label: o.label ?? String(o.value) }));
    const def = (s.options.find((o) => o.isDefault) || s.options[0]).value;
    settings.push({ key: s.key, type: s.type === "toggle" ? "toggle" : "select", options, default: def });
  }
  return {
    settings,
    promptMax,
    refs: {
      image: !!raw.referenceInput,
      video: !!raw.videoReferenceInput,
      audio: !!raw.audioReferenceInput,
      frames: !!raw.frameInput,
      endFrame: !!raw.frameInput?.hasEndFrame,
      max: raw.referenceInput?.maxReferences || 70,
    },
  };
}

// Cached in memory for 6 hours and in Upstash, so a restart doesn't need Artlist.
const CONFIG_TTL_MS = 6 * 60 * 60 * 1000;
const configCache = new Map(); // key -> { cfg, at }
async function getModelConfig(model) {
  const hit = configCache.get(model.key);
  if (hit && Date.now() - hit.at < CONFIG_TTL_MS) return hit.cfg;
  let saved = null;
  try { saved = await store.getJSON(`model-config:${model.groupId}`); } catch {}
  if (saved?.cfg && Date.now() - saved.at < CONFIG_TTL_MS) {
    configCache.set(model.key, saved);
    return saved.cfg;
  }
  try {
    const raw = await callTool("get_model_config", { modelGroupId: model.groupId });
    const entry = { cfg: normalizeConfig(raw), at: Date.now() };
    configCache.set(model.key, entry);
    store.setJSON(`model-config:${model.groupId}`, entry).catch(() => {});
    return entry.cfg;
  } catch (e) {
    const stale = hit || saved;
    if (stale?.cfg) return stale.cfg; // Artlist unreachable: use the last known settings
    throw e;
  }
}

// Checks the user's choices against the model's options; anything not
// allowed falls back to that setting's default.
function cleanSettings(cfg, s = {}) {
  const out = {};
  for (const set of cfg.settings) {
    const match = set.options.find((o) => String(o.value) === String(s[set.key]));
    out[set.key] = match ? match.value : set.default;
  }
  return out;
}

// Builds generate_video's "input" from the chosen reference (null = text only).
// Format per Artlist's tool schema (the integration spec files had it wrong):
//   one reference  → { assetId }
//   several        → [{ assetId }, { assetId }, ...]   (images/videos/audio mixed)
//   frames         → { startFrame: { assetId }, endFrame?: { assetId } }
const ASSET_ID = /^[A-Za-z0-9_.:-]{6,200}$/;
const okId = (x) => typeof x === "string" && ASSET_ID.test(x);
const KIND_WORD = { image: "image", video: "video", audio: "audio" };
function buildInput(cfg, ref) {
  ref = ref || {}; // no reference = the page sends null
  if (ref.type === "refs") {
    const items = (Array.isArray(ref.items) ? ref.items : []).filter((i) => i && okId(i.assetId));
    for (const i of items) {
      if (!cfg.refs[i.kind]) throw httpErr(400, `This model doesn't take ${KIND_WORD[i.kind] || "these"} references`);
    }
    const ids = items.map((i) => i.assetId).slice(0, cfg.refs.max);
    if (!ids.length) throw httpErr(400, "Add at least one reference");
    return ids.length === 1 ? { assetId: ids[0] } : ids.map((assetId) => ({ assetId }));
  }
  if (ref.type === "frames") {
    if (!cfg.refs.frames) throw httpErr(400, "This model doesn't take start/end frames");
    if (!okId(ref.startFrameAssetId)) throw httpErr(400, "Add a start frame");
    const input = { startFrame: { assetId: ref.startFrameAssetId } };
    if (okId(ref.endFrameAssetId)) {
      if (!cfg.refs.endFrame) throw httpErr(400, "This model doesn't take an end frame");
      input.endFrame = { assetId: ref.endFrameAssetId };
    }
    return input;
  }
  return null;
}

// Short summary of the references, saved with the job (shown as tags).
function referenceSummary(ref) {
  if (ref?.type === "frames") return { type: "frames", end: okId(ref.endFrameAssetId) };
  if (ref?.type === "refs") {
    const count = { image: 0, video: 0, audio: 0 };
    for (const i of ref.items || []) if (okId(i?.assetId) && count[i.kind] !== undefined) count[i.kind]++;
    return { type: "refs", ...count };
  }
  return null;
}

// MCP has no real progress, so estimate it like the Artlist UI does:
// elapsed / typical time * 95, capped at 95 until the job is actually done.
const typicalSecs = (model, s) =>
  Math.max(45, Math.round((Number(s?.duration) || 10) * (model.secsPerSec[s?.resolution] || 5)));

function progressPct(job) {
  if (job.status === "completed") return 100;
  if (job.status === "failed") return 0;
  const elapsed = (Date.now() - Date.parse(job.createdAt)) / 1000;
  return Math.min(Math.round((elapsed / (job.typicalSecs || 180)) * 95), 95);
}
const withProgress = (job) => ({ ...job, progress_pct: progressPct(job) });
const GIVE_UP_AFTER_MS = 2 * 60 * 60 * 1000; // stop checking a video after 2 hours
const TIMEOUT_ERROR = "No result after 2 hours";
const DONE_STATES = ["completed", "complete", "succeeded", "success", "successful", "done", "finished", "ready"];
const FAILED_STATES = ["failed", "failure", "error", "errored", "cancelled", "canceled", "rejected"];
const MAX_JOBS_KEPT = 200;

function httpErr(status, message) {
  return Object.assign(new Error(message), { status });
}

// ── Refresh token storage ──────────────────────────────────
// The refresh token rotates on every use, so the newest one is saved in the
// store (Upstash on Render). ARTLIST_REFRESH_TOKEN in the environment seeds
// it; if you paste a NEW value there later, that new value wins.
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const envToken = () => (process.env.ARTLIST_REFRESH_TOKEN || "").trim();

let tokenState = {}; // { refresh_token, env_seed, saved_at } — loaded at startup

function currentRefreshToken() {
  const envTok = envToken();
  if (envTok && tokenState.env_seed !== sha(envTok)) return envTok; // new token pasted in
  return tokenState.refresh_token || envTok || null;
}

// Must succeed: losing the newest token means signing in again by hand.
async function saveRefreshToken(tok) {
  const envTok = envToken();
  tokenState = { refresh_token: tok, env_seed: envTok ? sha(envTok) : null, saved_at: new Date().toISOString() };
  for (let attempt = 1; attempt <= 5; attempt++) {
    try { await store.setJSON("artlist-token", tokenState); return; }
    catch (e) {
      console.error(`[video] saving refresh token failed (try ${attempt}/5):`, e.message);
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
  console.error("[video] ⚠ could not save the new refresh token — it only lives in memory until the next restart");
}

// ── Access token (cached ~30 min, one refresh at a time) ──
let accessToken = null;
let accessExpires = 0;
let refreshing = null;
let rejectedToken = null; // the last refresh token Artlist refused
let loginProblem = null;  // { at, why } while the Artlist login is broken

async function getAccessToken() {
  if (accessToken && Date.now() < accessExpires - 60_000) return accessToken;
  if (refreshing) return refreshing; // never refresh twice at once: the token rotates
  refreshing = (async () => {
    // A refresh token works only once. Take a lock shared by every running
    // copy of this server, and re-read the newest saved token first, so two
    // copies (e.g. during a Render deploy) never spend the same token.
    let locked = false;
    for (let i = 0; i < 20 && !locked; i++) {
      try { locked = await store.lock("artlist-refresh-lock", 30_000); }
      catch (e) { console.error("[video] refresh lock:", e.message); break; }
      if (!locked) await new Promise((r) => setTimeout(r, 1500));
    }
    // Never refresh without the lock: two copies spending one token breaks the login.
    if (!locked) throw httpErr(503, "Artlist login is busy, try again in a moment");
    try {
      try { tokenState = (await store.getJSON("artlist-token")) || tokenState; }
      catch (e) { console.error("[video] re-read token:", e.message); }

      const rt = currentRefreshToken();
      if (!rt) throw httpErr(500, "ARTLIST_REFRESH_TOKEN is not set");
      // Artlist already refused this exact token: don't keep retrying it.
      // A new ARTLIST_REFRESH_TOKEN (different value) clears this.
      if (rejectedToken && rt === rejectedToken) {
        throw httpErr(503, "Artlist login expired. Set a new ARTLIST_REFRESH_TOKEN and redeploy.");
      }
      const res = await fetch(AUTH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: rt }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) {
        const why = data.error_description || data.error || `HTTP ${res.status}`;
        if (res.status === 400 || res.status === 401) {
          rejectedToken = rt;
          loginProblem = { at: new Date().toISOString(), why };
          console.error("[video] ⚠ Artlist refused the refresh token:", why);
        }
        throw httpErr(502, `Artlist sign-in failed (${why}). The refresh token may be used up: set a new ARTLIST_REFRESH_TOKEN.`);
      }
      if (data.refresh_token) await saveRefreshToken(data.refresh_token);
      rejectedToken = null;
      loginProblem = null;
      accessToken = data.access_token;
      accessExpires = Date.now() + (Number(data.expires_in) || 1800) * 1000;
      return accessToken;
    } finally {
      if (locked) await store.unlock("artlist-refresh-lock").catch(() => {});
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

// ── MCP transport ──────────────────────────────────────────
let rpcId = 1;
let session = null; // { id, token }

async function rpcPost(token, sessionId, body) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "mcp-session-id": sessionId,
    },
    body: JSON.stringify(body),
  });
  return { res, text: await res.text() };
}

// Responses are SSE ("data: {...}") or plain JSON-RPC.
function parseRpc(text) {
  let msg = null;
  const t = text.trim();
  if (t.startsWith("{")) {
    msg = JSON.parse(t);
  } else {
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try {
        const o = JSON.parse(line.slice(5).trim());
        if (o.result !== undefined || o.error) msg = o;
      } catch { /* keep looking */ }
    }
  }
  if (!msg) throw httpErr(502, "Unreadable response from Artlist: " + t.slice(0, 200));
  if (msg.error) throw httpErr(502, "Artlist: " + (msg.error.message || JSON.stringify(msg.error)));
  return msg.result;
}

async function ensureSession(token) {
  if (session && session.token === token) return session.id;
  let id = crypto.randomUUID();
  const { res, text } = await rpcPost(token, id, {
    jsonrpc: "2.0", id: rpcId++, method: "initialize",
    params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "ai-studio", version: "1.0" } },
  });
  if (!res.ok) throw httpErr(502, `Artlist session start failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
  parseRpc(text);
  id = res.headers.get("mcp-session-id") || id; // use the server's id if it assigns one
  await rpcPost(token, id, { jsonrpc: "2.0", method: "notifications/initialized" }).catch(() => {});
  session = { id, token };
  return id;
}

async function callTool(name, args, retried = false) {
  const token = await getAccessToken();
  const sid = await ensureSession(token);
  const { res, text } = await rpcPost(token, sid, {
    jsonrpc: "2.0", id: rpcId++, method: "tools/call", params: { name, arguments: args },
  });
  // 401 = access token expired, 404 = session gone: start over once.
  if ((res.status === 401 || res.status === 404) && !retried) {
    if (res.status === 401) accessToken = null;
    session = null;
    return callTool(name, args, true);
  }
  if (!res.ok) throw httpErr(502, `Artlist ${name} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  const result = parseRpc(text);
  const raw = result?.content?.[0]?.text ?? "";
  let data;
  try { data = JSON.parse(raw); } catch { data = { message: raw }; }
  if (result?.isError) throw httpErr(502, `Artlist ${name}: ${data.error || data.message || raw}`);
  return data;
}

// The tools Artlist offers, with the exact input fields each accepts.
async function listTools(retried = false) {
  const token = await getAccessToken();
  const sid = await ensureSession(token);
  const { res, text } = await rpcPost(token, sid, { jsonrpc: "2.0", id: rpcId++, method: "tools/list", params: {} });
  if ((res.status === 401 || res.status === 404) && !retried) {
    if (res.status === 401) accessToken = null;
    session = null;
    return listTools(true);
  }
  if (!res.ok) throw httpErr(502, `Artlist tools/list failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  return parseRpc(text).tools || [];
}

// ── Job tracking ───────────────────────────────────────────
let jobs = []; // loaded at startup

// Writes go out one at a time; a burst of changes becomes a single write.
let saving = null;
let saveAgain = false;
function saveJobs() {
  if (saving) { saveAgain = true; return saving; }
  saving = (async () => {
    do {
      saveAgain = false;
      try { await store.setJSON("jobs", jobs.slice(0, MAX_JOBS_KEPT)); }
      catch (e) { console.error("[video] save jobs:", e.message); }
    } while (saveAgain);
  })().finally(() => { saving = null; });
  return saving;
}
const findJob = (id) => jobs.find((j) => j.id === id);

// ── Startup: load saved token + jobs ───────────────────────
const ready = (async () => {
  try {
    tokenState = (await store.getJSON("artlist-token")) || {};
    jobs = (await store.getJSON("jobs")) || [];
    // Videos given up on only because no "done" reply was recognised in time
    // get checked again (if started in the last 24 hours).
    // Videos marked "unavailable" (the status tool's 9-minute limit) in the
    // last 24 hours get looked up again with download_generation.
    for (const j of jobs) {
      const recent = Date.now() - Date.parse(j.createdAt) < DAY;
      if (recent && j.status === "failed" && /^No result after/.test(j.error || "")) {
        j.status = "pending"; j.error = null;
      }
      if (recent && j.status === "unavailable") {
        j.status = "pending"; j.error = null; j.late = true; j.nextLateCheck = 0; j.lateChecks = 0;
      }
    }
    console.log(`[video] storage: ${store.kind} · ${jobs.length} saved jobs · token ${currentRefreshToken() ? "present" : "MISSING"}`);
  } catch (e) {
    console.error("[video] ⚠ could not load saved data:", e.message);
  }
})();

// ── Daily check-in ─────────────────────────────────────────
// Keeps the free Upstash database active (it is removed after ~30 days with
// no requests) and keeps the Artlist sign-in fresh, so neither expires while
// nobody is making videos. Needs the server to be awake (see keep-alive ping).
const DAY = 24 * 60 * 60 * 1000;
async function dailyCheckIn() {
  try { await store.ping(); } catch (e) { console.error("[video] store ping:", e.message); }
  const last = Date.parse(tokenState.saved_at || 0) || 0;
  if (currentRefreshToken() && Date.now() - last > DAY) {
    try { accessToken = null; await getAccessToken(); console.log("[video] daily token refresh ok"); }
    catch (e) { console.error("[video] daily token refresh:", e.message); }
  }
}
ready.then(dailyCheckIn);
setInterval(dailyCheckIn, 6 * 60 * 60 * 1000).unref();

async function startGeneration(modelKey, prompt, rawSettings, reference) {
  const model = modelByKey(modelKey);
  const cfg = await getModelConfig(model);
  if (prompt.length > cfg.promptMax) throw httpErr(400, `Prompt is too long (max ${cfg.promptMax} characters)`);
  const settings = cleanSettings(cfg, rawSettings);
  const input = buildInput(cfg, reference);
  const args = { modelGroupId: model.groupId, prompt, settings };
  if (input) args.input = input;

  let data = await callTool("generate_video", args);
  if (data.status === "confirmation_required") {
    data = await callTool("generate_video", { ...args, confirmCost: true });
  }
  const generationId = data.generationId || data.generation_id || data.id;
  if (!generationId) throw httpErr(502, "Artlist did not return a generationId: " + JSON.stringify(data).slice(0, 300));

  const now = new Date().toISOString();
  const job = {
    id: generationId, prompt, status: "pending", stage: data.status || "queued",
    model: model.key, modelName: model.name,
    settings,
    reference: input ? referenceSummary(reference) : null,
    price: typeof data.price === "number" ? data.price : null, // credits charged (kept for records, not shown)
    typicalSecs: typicalSecs(model, settings),
    createdAt: now, updatedAt: now, completedAt: null,
    videoUrl: null, downloadUrl: null, error: null,
  };
  jobs.unshift(job);
  saveJobs();
  return job;
}

// get_generation_status stops watching a generation 9 minutes after it was
// created and then answers "unavailable" — but slow videos (e.g. HappyWan
// 1080p with several references) can finish later. So after that, check
// with download_generation (no time limit), which returns the link once the
// video exists. Checked every 30 s, for up to LATE_GIVE_UP_MS after creation.
const LATE_CHECK_EVERY_MS = 30 * 1000;
const LATE_GIVE_UP_MS = 3 * 60 * 60 * 1000;

async function checkLateJob(job) {
  if (job.nextLateCheck && Date.now() < job.nextLateCheck) return job;
  job.nextLateCheck = Date.now() + LATE_CHECK_EVERY_MS;
  job.lateChecks = (job.lateChecks || 0) + 1;
  job.updatedAt = new Date().toISOString();
  let data = null;
  try {
    data = await callTool("download_generation", { generationId: job.id });
  } catch (e) {
    data = { status: "not_ready", message: e.message }; // not finished yet (or a passing error)
  }
  const d = { ...(data.result || {}), ...data };
  job.lastCheck = { at: job.updatedAt, status: "late:" + String(d.status || ""), raw: JSON.stringify(data).slice(0, 800) };
  const url = d.fileUrl || d.file_url || d.url || d.downloadUrl || d.download_url;
  if (url) {
    job.status = "completed";
    job.completedAt = job.updatedAt;
    job.videoUrl = url;
    job.downloadUrl = d.downloadUrl || d.download_url || url;
    job.error = null;
    job.late = false;
  } else if (Date.now() - Date.parse(job.createdAt) > LATE_GIVE_UP_MS && job.lateChecks > 1) {
    job.status = "unavailable";
    job.late = false;
    job.error = "The result is unavailable";
  }
  saveJobs();
  return job;
}

async function refreshJob(job) {
  if (job.late) return checkLateJob(job);
  // maxWaitSeconds: by default this call waits up to 40s for the result; a
  // short wait keeps our 5-second checks (and several videos at once) quick.
  const data = await callTool("get_generation_status", { generationId: job.id, maxWaitSeconds: 2 });
  // The reply may nest its fields (e.g. under "generation" or "result").
  const d = { ...(data.result || {}), ...(data.generation || {}), ...data };
  const st = String(d.status || d.state || "").toLowerCase();
  job.updatedAt = new Date().toISOString();
  // Keep the last raw reply (trimmed) so the exact format can be checked later.
  job.lastCheck = { at: job.updatedAt, status: st, raw: JSON.stringify(data).slice(0, 800) };

  // fileUrl = direct CDN MP4 (preferred), downloadUrl = MCP-proxied.
  job.lastCheckError = null;

  const fileUrl = d.fileUrl || d.file_url || d.videoUrl || d.video_url || d.url || d.downloadUrl || d.download_url;
  if (st === "unavailable") {
    // "Unavailable" = the status tool stopped watching (9 minutes), not that
    // the video failed. Keep it as generating and look it up with
    // download_generation instead (see checkLateJob).
    job.late = true;
    job.nextLateCheck = 0;
    job.stage = "still processing";
    saveJobs();
    return checkLateJob(job);
  } else if (DONE_STATES.includes(st) || (fileUrl && !FAILED_STATES.includes(st))) {
    job.status = "completed";
    job.completedAt = job.completedAt || job.updatedAt;
    job.videoUrl = fileUrl || job.videoUrl;
    job.downloadUrl = d.downloadUrl || d.download_url || job.downloadUrl;
    job.error = null;
  } else if (FAILED_STATES.includes(st)) {
    job.status = "failed";
    job.error = d.error || d.message || d.reason || "Generation failed";
  } else {
    job.stage = st || job.stage;
    if (Date.now() - Date.parse(job.createdAt) > GIVE_UP_AFTER_MS) {
      job.status = "failed";
      job.error = TIMEOUT_ERROR;
    }
  }
  saveJobs();
  return job;
}

// Background poller: keeps tracking pending jobs even with no browser open.
let polling = false;
setInterval(async () => {
  if (polling) return;
  const pending = jobs.filter((j) => j.status === "pending");
  if (!pending.length || !currentRefreshToken()) return;
  polling = true;
  try {
    await Promise.all(pending.map(async (job) => {
      try { await refreshJob(job); }
      catch (e) { job.lastCheckError = e.message; console.error("[video] poll", job.id, e.message); }
    }));
  } finally { polling = false; }
}, POLL_EVERY_MS).unref();

// ── Routes (mounted at /api/video) ─────────────────────
const router = express.Router();
router.use(async (req, res, next) => { await ready; next(); });

// ── Password lock ──────────────────────────────────────────
// Set STUDIO_PASSWORD to require it. Signing in sets an httpOnly cookie, so
// video links, downloads and live streams work without the password in URLs.
// Changing the password signs everyone out.
const COOKIE = "studio_auth";
const password = () => (process.env.STUDIO_PASSWORD || "").trim();
const authValue = () => sha("ai-studio:" + password());

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
function sameText(a, b) {
  const x = Buffer.from(sha(String(a))), y = Buffer.from(sha(String(b)));
  return crypto.timingSafeEqual(x, y);
}
const isAuthed = (req) => !password() || sameText(readCookie(req, COOKIE) || "", authValue());

router.get("/status", (req, res) => {
  res.json({
    configured: !!currentRefreshToken(),
    login_ok: !loginProblem, // false after Artlist refused the token (for the owner; not shown on the page)
    login_problem: loginProblem,
    auth_required: !!password(),
    authed: isAuthed(req),
    models: MODELS.map((m) => ({ key: m.key, name: m.name })),
  });
});

// ── Reference uploads ──────────────────────────────────────
// Main way: Artlist's presigned upload (upload_* with mimeType + fileName →
// uploadUrl + uploadId, PUT the bytes, then confirm_upload → assetId).
// Fallback: give upload_* a temporary public link to the file on this
// server (imageUrl / videoUrl / audioUrl). Those links use a random,
// unguessable name, work without the password (Artlist's servers fetch
// them) and are deleted after 15 minutes.
const UPLOAD_DIR = path.join(os.tmpdir(), "ai-studio-uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const UPLOAD_TTL_MS = 15 * 60 * 1000;
const UPLOAD_TYPES = {
  image: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" },
  video: { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" },
  audio: { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
           "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/ogg": "ogg" },
};
const UPLOAD_LIMIT = { image: 20 * 1024 * 1024, video: 200 * 1024 * 1024, audio: 50 * 1024 * 1024 };
const UPLOAD_TOOL = { image: "upload_image", video: "upload_video", audio: "upload_audio" };
const URL_FIELD = { image: "imageUrl", video: "videoUrl", audio: "audioUrl" };
const TYPE_HINT = { image: "Use a JPG, PNG, WebP or GIF image", video: "Use an MP4, MOV or WebM video", audio: "Use an MP3, WAV, M4A/AAC or OGG audio file" };
const tempFiles = new Map(); // name -> { file, mime }

const pickAssetId = (d) => d?.assetId || d?.asset_id || d?.asset?.id || d?.id || null;

async function presignedUpload(kind, file, mime, fileName, size) {
  const start = await callTool(UPLOAD_TOOL[kind], { mimeType: mime, fileName });
  if (pickAssetId(start) && !start.uploadUrl) return pickAssetId(start);
  const uploadUrl = start.uploadUrl || start.upload_url || start.url;
  const uploadId = start.uploadId || start.upload_id;
  if (!uploadUrl || !uploadId) throw new Error("no uploadUrl/uploadId: " + JSON.stringify(start).slice(0, 200));

  const put = await fetch(uploadUrl, {
    method: start.method || "PUT",
    headers: { "Content-Type": mime, "Content-Length": String(size), ...(start.headers || start.uploadHeaders || {}) },
    body: fs.createReadStream(file),
    duplex: "half",
  });
  if (!put.ok) throw new Error(`PUT to uploadUrl failed (HTTP ${put.status}): ${(await put.text()).slice(0, 200)}`);

  const done = await callTool("confirm_upload", { uploadId, mimeType: mime, fileName });
  const assetId = pickAssetId(done);
  if (!assetId) throw new Error("confirm_upload gave no assetId: " + JSON.stringify(done).slice(0, 200));
  return assetId;
}

router.get("/files/:name", (req, res) => {
  const f = tempFiles.get(req.params.name);
  if (!f) return res.status(404).end();
  res.set("Content-Type", f.mime);
  res.sendFile(f.file);
});

router.post("/login", (req, res) => {
  if (!password()) return res.json({ ok: true });
  if (!sameText(req.body?.password || "", password())) {
    return res.status(401).json({ error: "Wrong password" });
  }
  const secure = req.secure || req.headers["x-forwarded-proto"] === "https";
  res.setHeader("Set-Cookie",
    `${COOKIE}=${authValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure ? "; Secure" : ""}`);
  res.json({ ok: true });
});

// Everything below needs the password (when one is set).
router.use((req, res, next) => {
  if (isAuthed(req)) return next();
  res.status(401).json({ error: "Password required", auth_required: true });
});

// For the site owner: what Artlist's tools accept (names, descriptions, input schemas).
router.get("/tools", async (req, res) => {
  try {
    const tools = await listTools();
    const only = String(req.query.only || "").split(",").filter(Boolean);
    res.json(only.length ? tools.filter((t) => only.includes(t.name)) : tools);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// For the site owner: HappyWan's real settings and reference limits from Artlist.
router.get("/model-config", async (req, res) => {
  try { res.json(await callTool("get_model_config", { modelGroupId: modelByKey(req.query.model).groupId })); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

// Every model with the settings and references it supports (what the page builds its controls from).
router.get("/models", async (req, res) => {
  try {
    const list = await Promise.all(MODELS.map(async (m) => ({
      key: m.key, name: m.name, secsPerSec: m.secsPerSec, config: await getModelConfig(m),
    })));
    res.json({ models: list });
  } catch (err) {
    console.error("[video/models]", err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Upload one reference file (raw body, Content-Type = the file's type).
//   POST /upload?kind=image|video|audio&name=<file name>   →   { assetId, kind }
router.post("/upload", async (req, res) => {
  const kind = UPLOAD_TYPES[req.query.kind] ? req.query.kind : "image";
  const mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  const ext = UPLOAD_TYPES[kind][mime];
  if (!ext) return res.status(415).json({ error: TYPE_HINT[kind] });
  const fileName = String(req.query.name || `reference.${ext}`).replace(/[^\w .()-]/g, "_").slice(0, 200) || `reference.${ext}`;
  const name = crypto.randomBytes(16).toString("hex") + "." + ext;
  const file = path.join(UPLOAD_DIR, name);

  // Save the upload to disk, stopping if it is too big.
  let size = 0;
  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(file);
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > UPLOAD_LIMIT[kind]) {
          req.unpipe(out); out.destroy();
          reject(httpErr(413, `File is too large (max ${UPLOAD_LIMIT[kind] / 1024 / 1024} MB)`));
        }
      });
      req.on("error", reject);
      out.on("error", reject);
      out.on("finish", resolve);
      req.pipe(out);
    });
  } catch (err) {
    fs.rm(file, { force: true }, () => {});
    return res.status(err.status || 500).json({ error: err.message });
  }

  try {
    let assetId;
    try {
      assetId = await presignedUpload(kind, file, mime, fileName, size);
    } catch (e) {
      // Fallback: let Artlist fetch the file from a temporary public link.
      console.error("[video/upload] presigned upload failed, trying link upload:", e.message);
      tempFiles.set(name, { file, mime });
      setTimeout(() => { tempFiles.delete(name); fs.rm(file, { force: true }, () => {}); }, UPLOAD_TTL_MS).unref();
      const proto = String(req.headers["x-forwarded-proto"] || req.protocol).split(",")[0];
      const url = `${proto}://${req.headers.host}/api/video/files/${name}`;
      const data = await callTool(UPLOAD_TOOL[kind], { [URL_FIELD[kind]]: url, fileName });
      assetId = pickAssetId(data);
      if (!assetId) throw httpErr(502, "Artlist did not return an assetId: " + JSON.stringify(data).slice(0, 200));
    }
    if (!tempFiles.has(name)) fs.rm(file, { force: true }, () => {});
    res.json({ assetId, kind });
  } catch (err) {
    if (!tempFiles.has(name)) fs.rm(file, { force: true }, () => {});
    console.error("[video/upload]", err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.post("/generate", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt) return res.status(400).json({ error: "Prompt is required" });
  try {
    res.json(withProgress(await startGeneration(req.body?.model, prompt, req.body?.settings, req.body?.reference)));
  } catch (err) {
    console.error("[video/generate]", err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get("/jobs", (req, res) => res.json({ jobs: jobs.slice(0, 50).map(withProgress) }));

router.get("/jobs/:id", async (req, res) => {
  const job = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Unknown job" });
  if (job.status === "pending") {
    try { await refreshJob(job); } catch (e) { job.lastCheckError = e.message; }
  }
  res.json(withProgress(job));
});

// Real-time updates (SSE): an event every 5s until the job completes or fails.
//   { status, progress_pct, download_url, error }
router.get("/stream/:id", (req, res) => {
  const job = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Unknown job" });
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  const send = () => {
    const j = findJob(req.params.id) || job;
    res.write(`data: ${JSON.stringify({
      id: j.id,
      status: j.status,
      progress_pct: progressPct(j),
      download_url: j.status === "completed" ? j.videoUrl : null,
      error: j.error || null,
    })}\n\n`);
    if (j.status !== "pending") { clearInterval(timer); res.end(); }
  };
  const timer = setInterval(send, 5000);
  req.on("close", () => clearInterval(timer));
  send();
});

// Download: the CDN fileUrl from the completed status. If it is missing,
// ask for the status once more to get a fresh one.
router.get("/jobs/:id/download", async (req, res) => {
  const job = findJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Unknown job" });
  try {
    if (!job.videoUrl) await refreshJob(job);
    const url = job.videoUrl || job.downloadUrl;
    if (!url) throw httpErr(job.status === "pending" ? 409 : 502, job.status === "pending" ? "Video is not ready yet" : "No download link returned");
    res.redirect(url);
  } catch (err) {
    console.error("[video/download]", err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = { router, MODELS, normalizeConfig, cleanSettings, buildInput, typicalSecs };
