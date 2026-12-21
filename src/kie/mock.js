// ── Mock kie.ai: waiting → queuing → generating → success (8% fail) ──
// Used when KIE_API_KEY=mock: local tests, no credits spent.
const crypto = require("crypto");
const { KieError } = require("./client");

const mockTasks = new Map();
const mockSeen = new Map();
const mock = {
  createTask({ model, input }, expectedCost) {
    const id = "task_mock_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex");
    const secs = input.duration > 0 ? input.duration : 12;
    // Test prompts: [fail-once] [fail-always] [policy]; otherwise 8% random failures.
    const p = input.prompt, seen = (mockSeen.get(p) || 0) + 1;
    mockSeen.set(p, seen);
    const marked = /\[(fail-once|fail-always|policy|ok)\]/.exec(p)?.[1];
    const fail = marked ? (marked === "fail-once" ? seen === 1 : marked !== "ok") : Math.random() < 0.08;
    const total = Number(process.env.MOCK_MS) || 25000 + Math.random() * 15000;
    // [overcharge] = kie.ai charges more than expected
    const cost = /\[overcharge\]/.test(p) ? 9999 : expectedCost ?? secs * 6;
    mockTasks.set(id, { at: Date.now(), model, input, cost, fail, total, failMsg: marked === "policy" ? "Prompt rejected by safety policy" : "generate task timeout." });
    return id;
  },
  recordInfo(id) {
    const t = mockTasks.get(id);
    if (!t) throw new KieError("recordInfo is null", 422);
    const el = Date.now() - t.at;
    const base = { taskId: id, model: t.model, param: JSON.stringify({ model: t.model, input: JSON.stringify(t.input) }), createTime: t.at };
    if (el < t.total * 0.1) return { ...base, state: "waiting" };
    if (el < t.total * 0.2) return { ...base, state: "queuing" };
    if (el < t.total) return { ...base, state: "generating" };
    if (t.fail) return { ...base, state: "fail", failCode: "500", failMsg: t.failMsg, costTime: Math.round(t.total / 1000), completeTime: t.at + t.total, creditsConsumed: 0 };
    return {
      ...base, state: "success", costTime: Math.round(t.total / 1000), completeTime: t.at + t.total,
      creditsConsumed: t.cost,
      resultJson: JSON.stringify({ resultUrls: [/^(seedream|gpt-image|nano-banana)/.test(t.model) ? "https://interactive-examples.mdn.mozilla.net/media/cc0-images/grapefruit-slice-332-332.jpg" : "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"] }),
    };
  },
};

module.exports = mock;
