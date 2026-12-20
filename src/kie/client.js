// The connection to kie.ai: key, errors, and which calls may be repeated.
const { withRetry, isNetwork } = require("../lib/retry");
const API = "https://api.kie.ai";

const fromRender = () => (process.env.KIE_API_KEY || "").trim();
let saved = null; // a key saved in the admin panel
const setKey = (k) => { saved = k; };
const key = () => saved || fromRender();
const isMock = () => fromRender() === "mock";
const configured = () => !!key();

class KieError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

// 429 = rate limited, 455 = maintenance: kie.ai refused, nothing was started or charged.
const refused = (e) => [429, 455].includes(Number(e.code)) || e.status === 429;
// For calls that are harmless to repeat (reading status/balance, uploads, links).
const safeRetry = (e) => isNetwork(e) || refused(e) || [408, 500, 502, 503, 504].includes(Number(e.code)) || e.status >= 500;
const safe = (label, fn) => withRetry(fn, { label: "kie " + label, tries: 4, shouldRetry: safeRetry });

async function call(method, path, body, base = API, useKey = key()) {
  if (!useKey) throw new KieError("KIE_API_KEY is not set", 401);
  const res = await fetch(base + path, {
    signal: AbortSignal.timeout(30000),
    method,
    headers: { Authorization: `Bearer ${useKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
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

module.exports = { key, setKey, isMock, configured, KieError, refused, safeRetry, safe, call };
