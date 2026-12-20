// Talks to Upstash Redis (REST), or to the in-memory store when testing.
const { withRetry, isNetwork, notSent } = require("../lib/retry");
const { memCmd } = require("./memory");

const URL_ = (process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
const TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
const P = "muse:";
const useUpstash = !!(URL_ && TOKEN) && process.env.STORE !== "memory";

// Commands that add a row each time they run: repeat only if the first try surely didn't arrive.
const APPENDS = new Set(["LPUSH", "RPUSH"]);
function upstash(path, body) {
  const cmds = path === "/pipeline" ? body : [body];
  const appends = cmds.some((c) => APPENDS.has(String(c[0]).toUpperCase()));
  return withRetry(() => upstashOnce(path, body), {
    label: "upstash " + cmds[0][0], tries: 4, base: 300,
    shouldRetry: (e) => notSent(e) || e.status === 429 || (!appends && (isNetwork(e) || e.status >= 500)),
  });
}
async function upstashOnce(path, body) {
  const res = await fetch(URL_ + path, {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Upstash failed: HTTP ${res.status} ${JSON.stringify(data).slice(0, 200)}`), { status: res.status });
  return data;
}

// One Redis command → result
async function cmd(...args) {
  if (!useUpstash) return memCmd(args.map(String));
  const d = await upstash("", args.map(String));
  if (d.error) throw new Error("Upstash: " + d.error);
  return d.result;
}
// Several commands in one request → results
async function pipe(cmds) {
  if (!cmds.length) return [];
  if (!useUpstash) return cmds.map((c) => memCmd(c.map(String)));
  const d = await upstash("/pipeline", cmds.map((c) => c.map(String)));
  return d.map((x) => { if (x.error) throw new Error("Upstash: " + x.error); return x.result; });
}

module.exports = { cmd, pipe, P, useUpstash };
