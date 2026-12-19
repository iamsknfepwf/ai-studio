// ─────────────────────────────────────────────────────────────
//  kie.ai client — Muse Video 2.0 (docs: ../kie-ai/KIE_MUSE_VIDEO_2.md)
//  KIE_API_KEY=mock → simulated kie.ai (local tests, no credits spent)
// ─────────────────────────────────────────────────────────────
const crypto = require("crypto");
const API = "https://api.kie.ai";
const UPLOAD_BASES = ["https://kieai.redpandaai.co", "https://api.kie.ai"]; // docs disagree; try both
const MODEL = "muse/video-2-0";

const key = () => (process.env.KIE_API_KEY || "").trim();
const isMock = () => key() === "mock";
const configured = () => !!key();

class KieError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

async function call(method, path, body, base = API) {
  if (!configured()) throw new KieError("KIE_API_KEY is not set", 401);
  const res = await fetch(base + path, {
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
const mock = {
  createTask(input) {
    const id = "task_mock_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex");
    const secs = input.duration > 0 ? input.duration : 12;
    mockTasks.set(id, { at: Date.now(), input, secs, fail: Math.random() < 0.08, total: 25000 + Math.random() * 15000 });
    return id;
  },
  recordInfo(id) {
    const t = mockTasks.get(id);
    if (!t) throw new KieError("recordInfo is null", 422);
    const el = Date.now() - t.at;
    const base = { taskId: id, model: MODEL, param: JSON.stringify({ model: MODEL, input: JSON.stringify(t.input) }), createTime: t.at };
    if (el < 2500) return { ...base, state: "waiting" };
    if (el < 5000) return { ...base, state: "queuing" };
    if (el < t.total) return { ...base, state: "generating" };
    if (t.fail) return { ...base, state: "fail", failCode: "501", failMsg: "Mock: generation failed", costTime: Math.round(t.total / 1000), completeTime: t.at + t.total, creditsConsumed: 0 };
    return {
      ...base, state: "success", costTime: Math.round(t.total / 1000), completeTime: t.at + t.total,
      creditsConsumed: t.secs * 6,
      resultJson: JSON.stringify({ resultUrls: ["https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"] }),
    };
  },
};

module.exports = {
  MODEL, configured, isMock, KieError,

  // Start a Muse Video 2.0 task → taskId
  async createTask({ prompt, ratio, duration, images = [], videos = [], audios = [], previousVideo = null, callBackUrl = null }) {
    const input = { prompt, ratio, duration, resolution: "720p", nsfw_checker: false };
    if (images.length) input.reference_images = images;
    if (videos.length) input.reference_videos = videos;
    if (audios.length) input.reference_audios = audios;
    if (previousVideo) input.previous_video = previousVideo;
    if (isMock()) return mock.createTask(input);
    const body = { model: MODEL, input };
    if (callBackUrl) body.callBackUrl = callBackUrl;
    const d = await call("POST", "/api/v1/jobs/createTask", body);
    if (!d?.taskId) throw new KieError("kie.ai did not return a taskId", 500);
    return d.taskId;
  },

  // Task status → { state, resultUrl, creditsConsumed, costTime, failCode, failMsg, createTime, completeTime, raw }
  async recordInfo(taskId) {
    const d = isMock() ? mock.recordInfo(taskId) : await call("GET", `/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`);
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
    if (isMock()) return 50000;
    const d = await call("GET", "/api/v1/chat/credit");
    return Number(d);
  },

  // Temporary download link for a generated file (valid ~20 min)
  async downloadUrl(url) {
    if (isMock()) return url;
    return call("POST", "/api/v1/common/download-url", { url });
  },

  // Upload a user's reference file → public URL (kept by kie.ai for 24h)
  async upload(buffer, mimeType, fileName) {
    if (isMock()) return `https://example.com/mock-uploads/${encodeURIComponent(fileName)}`;
    let lastErr;
    for (const base of UPLOAD_BASES) {
      try {
        const fd = new FormData();
        fd.append("file", new Blob([buffer], { type: mimeType }), fileName);
        fd.append("uploadPath", "studio/refs");
        fd.append("fileName", fileName);
        const res = await fetch(base + "/api/file-stream-upload", { method: "POST", headers: { Authorization: `Bearer ${key()}` }, body: fd });
        const text = await res.text();
        let data; try { data = JSON.parse(text); } catch { throw new KieError(`upload: non-JSON (HTTP ${res.status}) from ${base}`, res.status); }
        if (!res.ok || (data.code && data.code !== 200) || data.success === false) throw new KieError(data.msg || `upload HTTP ${res.status}`, data.code || res.status);
        const url = data.data?.downloadUrl || data.data?.fileUrl || data.data?.url;
        if (!url) throw new KieError("upload: no downloadUrl in response", 500);
        return url;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  },
};
