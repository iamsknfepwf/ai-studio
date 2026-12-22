// The tracker: follows every running video at the AI provider (BeatAPI), retries safely, and refunds failures.
const store = require("../storage");
const kie = require("../kie");
const costs = require("../kie/costs");
const { isActive, now, modelOf } = require("../lib/util");
const { MODELS } = require("../../public/shared/models");
const { settings, saveSettings } = require("./settings");
const { audit } = require("./audit");
const { changeUser } = require("./users");
const { refreshBalance } = require("./balance");

// Saves a video; if it failed, its credits go back first. Removing the same ledger row twice does
// nothing, so this is safe to repeat and can never refund twice.
async function saveTracked(v) {
  if (v.status === "failed" && v.credits && !v.refunded) { await store.releaseCredits(v.periodId, v.id); v.refunded = true; }
  await store.saveVideo(v);
  live.set(v.id, { v, at: now() });
}
// Latest copy of running videos, so the live updates don't need a database request each.
const live = new Map();
async function latest(id) {
  const x = live.get(id);
  return x && now() - x.at < 12000 ? x.v : store.getVideo(id);
}
setInterval(() => { for (const [id, x] of live) if (now() - x.at > 60000) live.delete(id); }, 60000).unref();

const GIVE_UP_MS = 2 * 60 * 60 * 1000;
const RETRY_DELAY_MS = Number(process.env.RETRY_DELAY_MS) || 20000;
const NO_RETRY = /policy|safety|moderat|nsfw|sensitive|prohibit|violat|reject|copyright|invalid|unsupported|exceed|insufficient/i;
// Start again only when the provider charged nothing and says the same request could work next time.
const worthRetrying = (code, msg, credits, retryable) =>
  credits === 0 && (retryable === true || ["408", "429", "455", "500", "501", "502", "503", "504"].includes(String(code))) && !NO_RETRY.test(msg || "") && !/content_policy|bad_request|cancelled/.test(String(code));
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
// Sends the video to the provider. The claim makes sure only one server ever submits a given attempt.
async function submitAttempt(v) {
  if (!(await store.claim(`submit:${v.id}:${(v.attempts || []).length + 1}`, 3600))) return false;
  v.nextRetryAt = null; v.attemptAt = now();
  await store.saveVideo(v);
  try {
    // One key per attempt: if the answer is lost, sending it again returns the same task, never a second one.
    const idem = `${v.id}-a${(v.attempts || []).length + 1}`;
    v.taskId = await kie.createTask({ model: modelOf(v), quality: v.quality, prompt: v.prompt, ratio: v.ratio, duration: v.duration, ...v.references, previousVideo: v.previousVideoUrl || null, background: v.background || null }, v.expectedCost, idem);
  } catch (e) {
    console.error("[createTask]", v.id, e.code, e.message);
    v.kie.creditsConsumed = 0;
    // Not certain that nothing started (e.g. timeout)? Then don't repeat: it could charge twice.
    const unsure = !e.notStarted && !(e instanceof kie.KieError);
    await endFailedAttempt(v, unsure ? "No answer from BeatAPI when starting (check BeatAPI → Tasks)" : e.message, unsure ? null : e.code, { retry: !!e.notStarted && e.retryable !== false });
    await saveTracked(v);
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
      live.set(v.id, { v, at: now() });
      if (!isActive(v)) { await saveTracked(v); return; }
      if (!v.taskId) {
        if (v.nextRetryAt) { // waiting for its next automatic attempt
          if (now() >= v.nextRetryAt && !(await settings()).paused) await submitAttempt(v);
        } else if (now() - attemptStart(v) > 5 * 60000) { // the server stopped while starting it
          markFailed(v, "The server restarted while starting this video");
          await saveTracked(v);
        }
        return;
      }
      try { await refreshVideo(v); }
      catch (e) {
        v.kie.lastError = e.message;
        if ([404, 422].includes(e.code) && now() - attemptStart(v) > 10 * 60000) markFailed(v, "Task not found at BeatAPI");
        else if (now() - attemptStart(v) > GIVE_UP_MS) markFailed(v, "No result after 2 hours");
        await saveTracked(v);
      }
    }));
  } catch (e) { console.error("[tracker]", e.message); }
  finally { polling = false; }
}
function markFailed(v, msg, code = null) {
  v.status = "failed"; v.timestamps.failedAt = v.timestamps.failedAt || now();
  v.kie.failMsg = v.kie.failMsg || msg; v.kie.failCode = v.kie.failCode || code; v.error = msg;
}
async function refreshVideo(v) {
  const r = await kie.recordInfo(v.taskId);
  const t = now(), before = v.status, hadError = v.kie.lastError, seen = v.kie.lastCheckAt || 0;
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
    v.actualDuration = MODELS[modelOf(v)].kind === "image" ? null : res.duration || res.video_duration || (v.duration > 0 ? v.duration : null);
    v.width = res.width || null; v.height = res.height || null;
    v.kie.raw = r.raw;
    recordAttempt(v, "completed");
    // The claim guarantees a finished one is counted
    // exactly once, even if saving fails and this runs again, or two servers overlap in a deploy.
    if (await store.claim("counted:" + v.id, 30 * 86400)) {
      try {
        await changeUser(v.userId, (u) => { u.videosMade = (u.videosMade || 0) + 1; u.lastVideoAt = t; });
      } catch (e) { await store.unclaim("counted:" + v.id).catch(() => {}); throw e; }
    }
    if (v.credits) await checkCost(v);
    refreshBalance().catch(() => {});
  } else if (r.state === "fail") {
    v.kie.creditsConsumed = r.creditsConsumed || 0; v.kie.costTime = r.costTime; v.kie.raw = r.raw;
    await endFailedAttempt(v, r.failMsg || "Generation failed", r.failCode, { retry: worthRetrying(r.failCode, r.failMsg, r.creditsConsumed, r.retryable) });
  }
  if (isActive(v) && v.taskId && t - attemptStart(v) > GIVE_UP_MS) markFailed(v, "No result after 2 hours");
  // Nothing new? Then one save a minute is enough (the free database plan has a monthly limit).
  if (v.status !== before || hadError || t - seen > 60000) await saveTracked(v);
  else { v.kie.lastCheckAt = seen; live.set(v.id, { v, at: t }); }
  return v;
}
// Records what BeatAPI really charged. If that's more than the customer's credits cover, the model is
// switched off until the owner has looked at it, so a price change can't quietly eat the profit.
async function checkCost(v) {
  const charged = v.attempts.reduce((s, a) => s + (a.credits || 0), 0);
  await store.recordCost(v.periodId, v.id, charged);
  if (v.kie.creditsConsumed > v.credits * costs.API_PER_CREDIT + 0.01) {
    const s = await settings(true), model = modelOf(v), name = MODELS[model].name;
    if (!s.modelsOff.includes(model)) {
      await saveSettings({ ...s, modelsOff: [...s.modelsOff, model] });
      await audit("settings", "Model switched off", name, `BeatAPI charged ${v.kie.creditsConsumed} API credits ($${(v.kie.creditsConsumed * 0.005).toFixed(3)}) for ${v.id}; expected at most ${(v.credits * costs.API_PER_CREDIT).toFixed(2)}. Check the price, then turn it on again in Models.`, "Automatic");
    }
  }
}

const startTracker = () => { setInterval(pollOnce, 5000).unref(); pollOnce(); };

module.exports = { latest, submitAttempt, wakeTracker, startTracker };
