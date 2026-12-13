// ── Long-term storage ──────────────────────────────────────
// Upstash Redis (free plan, over HTTPS) when UPSTASH_REDIS_REST_URL and
// UPSTASH_REDIS_REST_TOKEN are set — this survives Render restarts.
// Otherwise local JSON files next to this script (fine on a PC, but wiped
// on Render's free plan).
const fs = require("fs");
const path = require("path");

const URL_ = (process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
const TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
const PREFIX = "ai-studio:";
const useUpstash = !!(URL_ && TOKEN);

async function redis(command) {
  const res = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Upstash ${command[0]} failed: ${data.error || "HTTP " + res.status}`);
  return data.result;
}

const fileFor = (key) => path.join(__dirname, `.store-${key}.json`);

async function getJSON(key) {
  if (useUpstash) {
    const raw = await redis(["GET", PREFIX + key]);
    return raw == null ? null : JSON.parse(raw);
  }
  try { return JSON.parse(fs.readFileSync(fileFor(key), "utf8")); } catch { return null; }
}

async function setJSON(key, value) {
  const raw = JSON.stringify(value);
  if (useUpstash) return redis(["SET", PREFIX + key, raw]);
  const file = fileFor(key);
  fs.writeFileSync(file + ".tmp", raw);
  fs.renameSync(file + ".tmp", file);
}

// Short-lived lock shared by every running copy of the server (e.g. old and
// new instance during a Render deploy). Returns true if we got it.
const localLocks = new Map();
async function lock(key, ms) {
  if (useUpstash) return (await redis(["SET", PREFIX + key, String(Date.now()), "NX", "PX", String(ms)])) === "OK";
  const until = localLocks.get(key) || 0;
  if (until > Date.now()) return false;
  localLocks.set(key, Date.now() + ms);
  return true;
}
async function unlock(key) {
  if (useUpstash) return redis(["DEL", PREFIX + key]);
  localLocks.delete(key);
}

// A cheap request so Upstash never counts the free database as inactive.
async function ping() {
  if (useUpstash) return redis(["PING"]);
}

module.exports = { getJSON, setJSON, ping, lock, unlock, kind: useUpstash ? "upstash" : "file" };
