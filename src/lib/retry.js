// Shared retry helper: exponential backoff with jitter.
// Only use it where repeating the call can't do harm (no double charge, no duplicate rows).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, { tries = 4, base = 500, max = 8000, shouldRetry = () => true, label = "" } = {}) {
  for (let n = 1; ; n++) {
    try { return await fn(n); }
    catch (e) {
      if (n >= tries || !shouldRetry(e)) throw e;
      const wait = Math.min(max, base * 2 ** (n - 1)) * (0.75 + Math.random() * 0.5);
      console.warn(`[retry] ${label} attempt ${n}/${tries} failed (${e.message}); again in ${Math.round(wait)}ms`);
      await sleep(wait);
    }
  }
}

// Errors where the request certainly never reached the other side.
const NOT_SENT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);
const notSent = (e) => NOT_SENT.has(e?.cause?.code || e?.code);
// Any network-level failure or timeout (the request MAY have arrived).
const isNetwork = (e) => notSent(e) || e?.name === "TimeoutError" || e?.name === "AbortError" || (e instanceof TypeError && /fetch failed|terminated/i.test(e.message));

module.exports = { withRetry, notSent, isNetwork, sleep };
