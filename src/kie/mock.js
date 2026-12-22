// ── Simulated provider, answering like BeatAPI: queued → processing → succeeded (8% fail) ──
// Used when BEATAPI_API_KEY=mock: local tests, nothing spent.
const crypto = require("crypto");
const { ApiError, USD_PER_UNIT } = require("./client");

const mockTasks = new Map();
const mockSeen = new Map();
const mock = {
  createTask(body, expectedCost) {
    const id = "task_mock_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex");
    const secs = body.duration > 0 ? body.duration : 12;
    // Test prompts: [fail-once] [fail-always] [policy]; otherwise 8% random failures.
    const p = body.prompt, seen = (mockSeen.get(p) || 0) + 1;
    mockSeen.set(p, seen);
    const marked = /\[(fail-once|fail-always|policy|ok)\]/.exec(p)?.[1];
    const fail = marked ? (marked === "fail-once" ? seen === 1 : marked !== "ok") : Math.random() < 0.08;
    const total = Number(process.env.MOCK_MS) || 25000 + Math.random() * 15000;
    // [overcharge] = the provider charges more than expected
    const cost = /\[overcharge\]/.test(p) ? 9999 : expectedCost ?? secs * 2;
    const policy = marked === "policy";
    mockTasks.set(id, { at: Date.now(), body, cost, fail, total, code: policy ? "content_policy_violation" : "processing_failed", failMsg: policy ? "Prompt rejected by safety policy" : "generate task timeout.", retryable: !policy });
    return id;
  },
  recordInfo(id) {
    const t = mockTasks.get(id);
    if (!t) throw new ApiError("Task not found", 404, 404);
    const el = Date.now() - t.at, s = (ms) => Math.round(ms / 1000);
    const base = { id, object: "task", model: t.body.model, created_at: s(t.at), output: null, usage: { credits_reserved: t.cost * USD_PER_UNIT, credits_charged: 0, credits_settled: 0, credits_refunded: 0 } };
    if (el < t.total * 0.2) return { ...base, status: "queued" };
    if (el < t.total) return { ...base, status: "processing" };
    if (t.fail) return { ...base, status: "failed", completed_at: s(t.at + t.total), error_code: t.code, error_message: t.failMsg, retryable: t.retryable };
    const url = /^(seedream|gpt-image|nano-banana)/.test(t.body.model) ? "https://interactive-examples.mdn.mozilla.net/media/cc0-images/grapefruit-slice-332-332.jpg" : "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";
    return {
      ...base, status: "succeeded", completed_at: s(t.at + t.total),
      usage: { ...base.usage, credits_charged: t.cost * USD_PER_UNIT, credits_settled: t.cost * USD_PER_UNIT, billable_duration_seconds: t.body.duration > 0 ? t.body.duration : undefined },
      output: { url, media: [{ type: /\.jpg$/.test(url) ? "image" : "video", url }] },
    };
  },
};

module.exports = mock;
