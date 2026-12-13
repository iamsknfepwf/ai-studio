// ── HappyWan video generation (Alibaba) via Artlist MCP ───────────────────
// Fixed settings: 9:16 | 1080p | 45s | Standard | audio on — 23,175 credits each.
// Text-to-video only (no image/video references).
// Flow: refresh token → access token → MCP session → generate_video
//       (auto-confirm cost) → poll get_generation_status (fileUrl when done).
const crypto = require("crypto");
const express = require("express");
const store = require("./store"); // Upstash Redis on Render, local files otherwise

const AUTH_URL = "https://auth.artlist.io/oauth/token";
const MCP_URL = "https://mcp.artlist.io/mcp";
const CLIENT_ID = "https://vscode.dev/oauth/client-metadata.json";

const MODEL_NAME = "HappyWan";
const MODEL_GROUP_ID = 705;
const FIXED_SETTINGS = {
  aspect_ratio: "9:16",
  duration: 45,
  resolution: "1080p",
  arlist_model: "standard", // spelled this way in the Artlist API
  generate_audio: "true",
};
const COST_CREDITS = 23175;
const POLL_EVERY_MS = 5000;
const TYPICAL_SECS = 180; // HappyWan 1080p 45s usually takes ~180s

// MCP has no real progress, so estimate it like the Artlist UI does:
// elapsed / 180s * 95, capped at 95 until the job is actually done.
function progressPct(job) {
  if (job.status === "completed") return 100;
  if (job.status === "failed") return 0;
  const elapsed = (Date.now() - Date.parse(job.createdAt)) / 1000;
  return Math.min(Math.round((elapsed / TYPICAL_SECS) * 95), 95);
}
const withProgress = (job) => ({ ...job, progress_pct: progressPct(job) });
const GIVE_UP_AFTER_MS = 30 * 60 * 1000;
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
    try {
      try { tokenState = (await store.getJSON("artlist-token")) || tokenState; }
      catch (e) { console.error("[video] re-read token:", e.message); }

      const rt = currentRefreshToken();
      if (!rt) throw httpErr(500, "ARTLIST_REFRESH_TOKEN is not set");
      const res = await fetch(AUTH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: rt }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) {
        const why = data.error_description || data.error || `HTTP ${res.status}`;
        throw httpErr(502, `Artlist sign-in failed (${why}). The refresh token may be used up: set a new ARTLIST_REFRESH_TOKEN.`);
      }
      if (data.refresh_token) await saveRefreshToken(data.refresh_token);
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

async function startGeneration(prompt) {
  const args = { modelGroupId: MODEL_GROUP_ID, prompt, settings: { ...FIXED_SETTINGS } };
  let data = await callTool("generate_video", args);
  if (data.status === "confirmation_required") {
    data = await callTool("generate_video", { ...args, confirmCost: true });
  }
  const generationId = data.generationId || data.generation_id || data.id;
  if (!generationId) throw httpErr(502, "Artlist did not return a generationId: " + JSON.stringify(data).slice(0, 300));

  const now = new Date().toISOString();
  const job = {
    id: generationId, prompt, status: "pending", stage: data.status || "queued",
    createdAt: now, updatedAt: now, completedAt: null,
    videoUrl: null, downloadUrl: null, error: null,
  };
  jobs.unshift(job);
  saveJobs();
  return job;
}

async function refreshJob(job) {
  const data = await callTool("get_generation_status", { generationId: job.id });
  const st = String(data.status || "").toLowerCase();
  job.updatedAt = new Date().toISOString();

  if (st === "completed") {
    // The completed status already carries the links:
    // fileUrl = direct CDN MP4 (preferred), downloadUrl = MCP-proxied.
    job.status = "completed";
    job.completedAt = job.completedAt || job.updatedAt;
    job.videoUrl = data.fileUrl || data.videoUrl || data.downloadUrl || data.url || job.videoUrl;
    job.downloadUrl = data.downloadUrl || job.downloadUrl;
    job.error = null;
  } else if (st === "failed" || st === "error" || st === "cancelled") {
    job.status = "failed";
    job.error = data.error || data.message || "Generation failed";
  } else {
    job.stage = st || job.stage;
    if (Date.now() - Date.parse(job.createdAt) > GIVE_UP_AFTER_MS) {
      job.status = "failed";
      job.error = "No result after 30 minutes";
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
    for (const job of pending) {
      try { await refreshJob(job); }
      catch (e) { job.lastCheckError = e.message; console.error("[video] poll", job.id, e.message); }
    }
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
    auth_required: !!password(),
    authed: isAuthed(req),
    model: MODEL_NAME,
    settings: FIXED_SETTINGS,
    cost: COST_CREDITS,
  });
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

router.post("/generate", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt) return res.status(400).json({ error: "Prompt is required" });
  try {
    res.json(withProgress(await startGeneration(prompt)));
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

module.exports = { router, FIXED_SETTINGS, COST_CREDITS };
