// ─────────────────────────────────────────────────────────────
//  AI provider client (BeatAPI): every video and image model of the site.
//  BEATAPI_API_KEY=mock → simulated provider (local tests, nothing spent)
//  The rest of the site sees the same shape it saw with kie.ai: costs in API credits (1 = $0.005).
// ─────────────────────────────────────────────────────────────
const { withRetry, notSent, isNetwork } = require("../lib/retry");
const { key, setKey, isMock, configured, ApiError, refused, safeRetry, safe, call, toUnits } = require("./client");
const { buildTask } = require("./tasks");
const mock = require("./mock");

const STATES = { queued: "queuing", processing: "generating", succeeded: "success", failed: "fail" };
// What BeatAPI accepts as an upload; the other names browsers send are mapped to these.
const UPLOAD_TYPE = { "audio/x-wav": "audio/wav", "audio/wave": "audio/wav", "audio/mp3": "audio/mpeg", "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4", "image/jpg": "image/jpeg" };

module.exports = {
  configured, isMock, setKey, KieError: ApiError, ApiError, buildTask,
  keyEnd: () => key().slice(-4),

  // Start a task → task id. expectedCost is only used by the simulation.
  // idemKey: one per attempt. BeatAPI stores it for 24 h, so sending the same request again
  // with it can never start (or charge) a second task: a timeout can be retried safely.
  async createTask(job, expectedCost, idemKey) {
    const { path, body } = buildTask(job);
    if (isMock()) return mock.createTask(body, expectedCost);
    const again = (e) => idemKey ? (isNetwork(e) || e.retryable === true) : (refused(e) || notSent(e));
    let d;
    try {
      d = await withRetry(() => call("POST", path, body, key(), idemKey ? { "Idempotency-Key": idemKey } : {}), { label: "createTask", tries: 4, base: 1500, shouldRetry: again });
    } catch (e) {
      // A 4xx answer means BeatAPI refused it: nothing was created or charged.
      e.notStarted = notSent(e) || (e instanceof ApiError && e.httpStatus >= 400 && e.httpStatus < 500);
      throw e;
    }
    if (!d?.id) throw new ApiError("BeatAPI did not return a task id", 500, 500);
    return d.id;
  },

  // Task status → { state, resultUrl, creditsConsumed, costTime, failCode, failMsg, retryable, createTime, completeTime, raw }
  // state uses the old names the tracker knows: queuing, generating, success, fail.
  async recordInfo(taskId) {
    const d = isMock() ? mock.recordInfo(taskId) : await safe("task status", () => call("GET", `/v1/tasks/${encodeURIComponent(taskId)}`));
    const u = d.usage || {}, done = d.status === "succeeded";
    const usd = done ? (u.credits_settled || u.credits_charged || 0) : (u.credits_charged || 0);
    const sec = (x) => (x ? x * 1000 : null);
    return {
      state: STATES[d.status] || "generating",
      resultUrl: d.output?.url || d.output?.media?.[0]?.url || null,
      result: { duration: u.billable_duration_seconds || null },
      creditsConsumed: done || d.status === "failed" ? toUnits(usd) : null,
      costTime: d.completed_at && d.created_at ? d.completed_at - d.created_at : null,
      failCode: d.error_code || null, failMsg: d.error_message || null, retryable: d.retryable ?? null,
      createTime: sec(d.created_at), completeTime: sec(d.completed_at),
      raw: JSON.stringify(d).slice(0, 1500),
    };
  },

  // Remaining balance, in API credits
  async credit() {
    if (isMock()) return Number(process.env.MOCK_CREDIT) || 50000;
    const d = await safe("balance", () => call("GET", "/v1/usage"));
    return toUnits(d.credit_balance);
  },

  // Is this key accepted? → its balance in API credits
  async testKey(k) {
    if (isMock()) { if (k.includes("wrong")) throw new ApiError("Unauthorized", 401, 401); return 50000; }
    const d = await safe("test key", () => call("GET", "/v1/usage", undefined, k));
    return toUnits(d.credit_balance);
  },

  // BeatAPI's result links are direct file links (kept at least 72 hours).
  async downloadUrl(url) { return url; },

  // Upload a customer's reference file → public URL (kept by BeatAPI at least 72 hours). Free.
  // Safe to repeat: a second upload is only a second copy.
  async upload(buffer, mimeType, fileName) {
    if (isMock()) return `https://example.com/mock-uploads/${encodeURIComponent(fileName)}`;
    const type = UPLOAD_TYPE[mimeType] || mimeType;
    const d = await withRetry(() => call("POST", "/v1/files", buffer, key(), { "Content-Type": type }), { label: "upload", tries: 3, base: 1000, shouldRetry: safeRetry });
    if (!d?.url) throw new ApiError("upload: no url in the answer", 500, 500);
    return d.url;
  },
};
