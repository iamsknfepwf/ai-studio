// ─────────────────────────────────────────────────────────────
//  kie.ai client — Muse Video 2.0 ("Studio Video"), HappyWan, Seedream 5.5
//  KIE_API_KEY=mock → simulated kie.ai (local tests, no credits spent)
// ─────────────────────────────────────────────────────────────
const crypto = require("crypto");
const { withRetry, isNetwork, notSent } = require("./retry");
const API = "https://api.kie.ai";
const UPLOAD_BASES = ["https://kieai.redpandaai.co", "https://api.kie.ai"]; // docs disagree; try both

// Turns our settings into what each kie.ai model expects.
function buildTask({ model = "studio", quality, prompt, ratio, duration, images = [], videos = [], audios = [], previousVideo = null }) {
  if (model === "happywan") {
    // HappyWan names references "Image1", not "@Image1"
    const input = { prompt: prompt.replace(/@(Image|Video|Audio)(\d+)/g, "$1$2"), resolution: quality.toUpperCase(), aspect_ratio: ratio === "auto" ? "adaptive" : ratio, duration, audio: true, output_format: "mp4", nsfw_checker: false };
    if (images.length) input.reference_image_urls = images;
    if (videos.length) input.reference_video_urls = videos;
    if (audios.length) input.reference_audio_urls = audios;
    if (images.length || videos.length || audios.length) input.reference_task_type = "reference"; // never "edit": its length (and price) can't be set
    return { model: "happywan/video", input };
  }
  if (model === "seedream") {
    const input = { prompt: prompt.replace(/@Image(\d+)/g, "image $1"), aspect_ratio: ratio, size: quality, output_format: "png", background: "auto", nsfw_checker: false };
    if (images.length) input.image_urls = images;
    return { model: images.length ? "seedream/5-5-image-to-image" : "seedream/5-5-text-to-image", input };
  }
  const input = { prompt, ratio, duration, resolution: "720p", nsfw_checker: false };
  if (images.length) input.reference_images = images;
  if (videos.length) input.reference_videos = videos;
  if (audios.length) input.reference_audios = audios;
  if (previousVideo) input.previous_video = previousVideo;
  return { model: "muse/video-2-0", input };
}

const key = () => (process.env.KIE_API_KEY || "").trim();
const isMock = () => key() === "mock";
const configured = () => !!key();

class KieError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

// 429 = rate limited, 455 = maintenance: kie.ai refused, nothing was started or charged.
const refused = (e) => [429, 455].includes(Number(e.code)) || e.status === 429;
// For calls that are harmless to repeat (reading status/balance, uploads, links).
const safeRetry = (e) => isNetwork(e) || refused(e) || [408, 500, 502, 503, 504].includes(Number(e.code)) || e.status >= 500;
const safe = (label, fn) => withRetry(fn, { label: "kie " + label, tries: 4, shouldRetry: safeRetry });

async function call(method, path, body, base = API) {
  if (!configured()) throw new KieError("KIE_API_KEY is not set", 401);
  const res = await fetch(base + path, {
    signal: AbortSignal.timeout(30000),
    method,
    headers: { Authorization: `Bearer ${key()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new KieError(`kie.ai returned non-JSON (HTTP ${res.status}): ${text.slice(0, 160)}`, res.status, res.status); }
  // kie.ai often answers HTTP 200 with an error code in the body
  if (data.code !== 200 && data.code !== undefined) throw new KieError(data.msg || `kie.ai error ${data.code}`, data.code, res.status);
  if (!res.ok) throw new KieError(data.msg || `HTTP ${res.status}`, res.status, res.status);
  return data.data;
}

// ── Mock kie.ai: waiting → queuing → generating → success (8% fail) ──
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
      resultJson: JSON.stringify({ resultUrls: [t.model.startsWith("seedream") ? "https://interactive-examples.mdn.mozilla.net/media/cc0-images/grapefruit-slice-332-332.jpg" : "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"] }),
    };
  },
};

module.exports = {
  configured, isMock, KieError, buildTask,

  // Start a task → taskId. expectedCost is only used by the simulation.
  async createTask(job, expectedCost) {
    const body = buildTask(job);
    if (isMock()) return mock.createTask(body, expectedCost);
    // This call spends credits, so it is repeated ONLY when kie.ai certainly didn't start
    // anything: it refused (429/455) or the request never left this server. After a timeout
    // or dropped connection the task may exist, so a repeat could charge twice.
    const certain = (e) => refused(e) || notSent(e);
    let d;
    try {
      d = await withRetry(() => call("POST", "/api/v1/jobs/createTask", body), { label: "kie createTask", tries: 4, base: 1500, shouldRetry: certain });
    } catch (e) { e.notStarted = certain(e); throw e; }
    if (!d?.taskId) throw new KieError("kie.ai did not return a taskId", 500);
    return d.taskId;
  },

  // Task status → { state, resultUrl, creditsConsumed, costTime, failCode, failMsg, createTime, completeTime, raw }
  async recordInfo(taskId) {
    const d = isMock() ? mock.recordInfo(taskId) : await safe("recordInfo", () => call("GET", `/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`));
    let result = d.response || null;
    if (!result && d.resultJson) { try { result = JSON.parse(d.resultJson); } catch { result = null; } }
    const urls = result?.resultUrls || result?.result_urls || [];
    return {
      state: d.state, resultUrl: urls[0] || null, result,
      creditsConsumed: typeof d.creditsConsumed === "number" ? d.creditsConsumed : null,
      costTime: d.costTime ?? null, failCode: d.failCode || null, failMsg: d.failMsg || null,
      createTime: d.createTime || null, completeTime: d.completeTime || null,
      raw: JSON.stringify(d).slice(0, 1500),
    };
  },

  // Remaining kie.ai credits (number)
  async credit() {
    if (isMock()) return Number(process.env.MOCK_CREDIT) || 50000;
    const d = await safe("credit", () => call("GET", "/api/v1/chat/credit"));
    return Number(d);
  },

  // Temporary download link for a generated file (valid ~20 min)
  async downloadUrl(url) {
    if (isMock()) return url;
    return safe("download-url", () => call("POST", "/api/v1/common/download-url", { url }));
  },

  // Upload a user's reference file → public URL (kept by kie.ai for 24h)
  // Safe to repeat: uploads are free and the file name is unique.
  async upload(buffer, mimeType, fileName) {
    if (isMock()) return `https://example.com/mock-uploads/${encodeURIComponent(fileName)}`;
    return withRetry(() => this._uploadOnce(buffer, mimeType, fileName), { label: "kie upload", tries: 3, base: 1000, shouldRetry: safeRetry });
  },
  async _uploadOnce(buffer, mimeType, fileName) {
    let lastErr;
    for (const base of UPLOAD_BASES) {
      try {
        const fd = new FormData();
        fd.append("file", new Blob([buffer], { type: mimeType }), fileName);
        fd.append("uploadPath", "studio/refs");
        fd.append("fileName", fileName);
        const res = await fetch(base + "/api/file-stream-upload", { method: "POST", headers: { Authorization: `Bearer ${key()}` }, body: fd, signal: AbortSignal.timeout(120000) });
        const text = await res.text();
        let data; try { data = JSON.parse(text); } catch { throw new KieError(`upload: non-JSON (HTTP ${res.status}) from ${base}`, res.status); }
        if (!res.ok || (data.code && data.code !== 200) || data.success === false) throw new KieError(data.msg || `upload HTTP ${res.status}`, data.code || res.status);
        const url = data.data?.downloadUrl || data.data?.fileUrl || data.data?.url;
        if (!url) throw new KieError("upload: no downloadUrl in response", 500);
        return url;
      } catch (e) { if (!lastErr || safeRetry(e)) lastErr = e; } // keep the more useful error
    }
    throw lastErr;
  },
};
