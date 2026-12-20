// ─────────────────────────────────────────────────────────────
//  kie.ai client — Muse Video 2.0 ("Studio Video"), HappyWan, Seedream 5.5
//  KIE_API_KEY=mock → simulated kie.ai (local tests, no credits spent)
// ─────────────────────────────────────────────────────────────
const { withRetry, notSent } = require("../lib/retry");
const { key, setKey, isMock, configured, KieError, refused, safeRetry, safe, call } = require("./client");
const { buildTask } = require("./tasks");
const mock = require("./mock");
const UPLOAD_BASES = ["https://kieai.redpandaai.co", "https://api.kie.ai"]; // docs disagree; try both

module.exports = {
  configured, isMock, setKey, KieError, buildTask,
  keyEnd: () => key().slice(-4),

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

  // Is this key accepted? → its balance
  async testKey(k) {
    if (isMock()) { if (k.includes("wrong")) throw new KieError("Unauthorized", 401); return 50000; }
    return Number(await safe("test key", () => call("GET", "/api/v1/chat/credit", undefined, undefined, k)));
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
