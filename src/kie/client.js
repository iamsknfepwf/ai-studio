// The connection to the AI provider (BeatAPI since 2026-12-22): key, errors, and which calls may be repeated.
// The folder keeps its old name (kie) so nothing else has to move.
const { withRetry, isNetwork } = require("../lib/retry");
const API = "https://api.beatapi.io";
// Costs are kept in "API credits": 1 = $0.005, the same unit as the kie.ai credits used before
// the switch, so old and new records add up. BeatAPI answers in US dollars.
const USD_PER_UNIT = 0.005;
const toUnits = (usd) => Math.round((Number(usd) || 0) / USD_PER_UNIT * 10000) / 10000;

const fromRender = () => (process.env.BEATAPI_API_KEY || "").trim();
let saved = null; // a key saved in the admin panel
const setKey = (k) => { saved = k; };
const key = () => saved || fromRender();
const isMock = () => fromRender() === "mock";
const configured = () => !!key();

// No `.status` on purpose: the error handler shows `.status` < 500 messages to customers,
// and a provider's message must never reach them.
class ApiError extends Error {
  constructor(message, code, httpStatus, extra = {}) { super(message); this.code = code; this.httpStatus = httpStatus; Object.assign(this, extra); }
}

// 429 = too many requests: refused, nothing was started or charged.
const refused = (e) => e?.httpStatus === 429;
// For calls that are harmless to repeat (reading status/balance, uploads).
const safeRetry = (e) => isNetwork(e) || refused(e) || e?.retryable === true || e?.httpStatus >= 500;
const safe = (label, fn) => withRetry(fn, { label: "api " + label, tries: 4, shouldRetry: safeRetry });

async function call(method, path, body, useKey = key(), headers = {}) {
  if (!useKey) throw new ApiError("BEATAPI_API_KEY is not set", 401, 401);
  const raw = Buffer.isBuffer(body);
  const res = await fetch(API + path, {
    signal: AbortSignal.timeout(raw ? 120000 : 60000),
    method,
    headers: { Authorization: `Bearer ${useKey}`, "User-Agent": "studio-server/1.0", ...(body && !raw ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? (raw ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new ApiError(`BeatAPI returned non-JSON (HTTP ${res.status}): ${text.slice(0, 160)}`, res.status, res.status, { retryable: res.status >= 500 || res.status === 429 }); }
  if (!res.ok || data.error) {
    const e = data.error || {};
    throw new ApiError(e.message || `HTTP ${res.status}`, res.status, res.status, { retryable: e.retryable ?? (res.status >= 500 || res.status === 429), errorCode: e.code || null, requestId: e.request_id || null });
  }
  return data.data;
}

module.exports = { key, setKey, isMock, configured, ApiError, KieError: ApiError, refused, safeRetry, safe, call, toUnits, USD_PER_UNIT };
