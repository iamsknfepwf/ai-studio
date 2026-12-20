// ─────────────────────────────────────────────────────────────
//  Storage: Upstash Redis (REST) when UPSTASH_REDIS_REST_URL/TOKEN are set,
//  otherwise an in-memory store (local testing only — wiped on restart).
//  All keys are prefixed "muse:" so they never touch the old app's data.
// ─────────────────────────────────────────────────────────────
const URL_ = (process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
const TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
const P = "muse:";
const useUpstash = !!(URL_ && TOKEN) && process.env.STORE !== "memory";

const { withRetry, isNetwork, notSent } = require("./retry");
const crypto = require("crypto");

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

// ── tiny in-memory Redis for local tests ──
const mem = { kv: new Map(), hash: new Map(), zset: new Map(), set: new Map(), list: new Map() };
const memMap = (m, k) => { if (!m.has(k)) m.set(k, new Map()); return m.get(k); };
function memCmd([c, k, ...a]) {
  c = c.toUpperCase();
  switch (c) {
    case "PING": return "PONG";
    case "GET": return mem.kv.get(k) ?? null;
    case "SET": if (a.includes("NX") && mem.kv.has(k)) return null; mem.kv.set(k, a[0]); return "OK";
    case "DEL": return [k, ...a].reduce((n, key) => n + (["kv", "hash", "zset", "set", "list"].some((t) => mem[t].delete(key)) ? 1 : 0), 0);
    case "HVALS": return [...(mem.hash.get(k) || new Map()).values()];
    case "MGET": return [k, ...a].map((key) => mem.kv.get(key) ?? null);
    case "HSET": { const h = memMap(mem.hash, k); for (let i = 0; i < a.length; i += 2) h.set(a[i], a[i + 1]); return a.length / 2; }
    case "HGET": return mem.hash.get(k)?.get(a[0]) ?? null;
    case "HDEL": return mem.hash.get(k)?.delete(a[0]) ? 1 : 0;
    case "HGETALL": return [...(mem.hash.get(k) || new Map())].flat();
    case "ZADD": { const z = memMap(mem.zset, k); z.set(a[1], Number(a[0])); return 1; }
    case "ZREM": return mem.zset.get(k)?.delete(a[0]) ? 1 : 0;
    case "ZREVRANGE": { const z = [...(mem.zset.get(k) || new Map())].sort((x, y) => y[1] - x[1]).map((x) => x[0]); return z.slice(Number(a[0]), Number(a[1]) === -1 ? undefined : Number(a[1]) + 1); }
    case "ZCARD": return mem.zset.get(k)?.size || 0;
    case "SADD": { const s = memMap(mem.set, k); a.forEach((x) => s.set(x, 1)); return a.length; }
    case "SREM": return mem.set.get(k)?.delete(a[0]) ? 1 : 0;
    case "SMEMBERS": return [...(mem.set.get(k) || new Map()).keys()];
    case "LPUSH": { const l = mem.list.get(k) || []; l.unshift(...a.reverse()); mem.list.set(k, l); return l.length; }
    case "RPUSH": { const l = mem.list.get(k) || []; l.push(...a); mem.list.set(k, l); return l.length; }
    case "LTRIM": { const l = mem.list.get(k) || []; mem.list.set(k, l.slice(Number(a[0]), Number(a[1]) === -1 ? undefined : Number(a[1]) + 1)); return "OK"; }
    case "LRANGE": { const l = mem.list.get(k) || []; return l.slice(Number(a[0]), Number(a[1]) === -1 ? undefined : Number(a[1]) + 1); }
    default: throw new Error("memory store: unsupported " + c);
  }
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
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };

module.exports = {
  kind: useUpstash ? "upstash" : "memory",
  cmd, pipe, P,
  async getJSON(key) { return parse(await cmd("GET", P + key)); },
  async setJSON(key, v) { return cmd("SET", P + key, JSON.stringify(v)); },
  async ping() { return cmd("PING"); },

  // True for exactly one caller per key, even across two servers (Render runs old + new
  // together for a moment during a deploy). The token check makes a repeated SET safe.
  async claim(key, ttlSeconds) {
    const token = crypto.randomUUID();
    if (await cmd("SET", P + "claim:" + key, token, "NX", "EX", ttlSeconds) === "OK") return true;
    return (await cmd("GET", P + "claim:" + key)) === token;
  },
  async unclaim(key) { return cmd("DEL", P + "claim:" + key); },

  // users: hash muse:users  id → JSON
  async getUser(id) { return parse(await cmd("HGET", P + "users", id)); },
  async saveUser(u) { return cmd("HSET", P + "users", u.id, JSON.stringify(u)); },
  async allUsers() {
    const flat = await cmd("HGETALL", P + "users") || [];
    const out = [];
    for (let i = 0; i < flat.length; i += 2) { const u = parse(flat[i + 1]); if (u) out.push(u); }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  },

  // videos: muse:video:<id> JSON · zset muse:videos · zset muse:uvideos:<uid> · set muse:active
  async getVideo(id) { return parse(await cmd("GET", P + "video:" + id)); },
  async saveVideo(v, { isNew = false } = {}) {
    const c = [["SET", P + "video:" + v.id, JSON.stringify(v)]];
    if (isNew) {
      c.push(["ZADD", P + "videos", v.timestamps.requestedAt, v.id]);
      c.push(["ZADD", P + "uvideos:" + v.userId, v.timestamps.requestedAt, v.id]);
    }
    const active = ["queued", "waiting", "queuing", "generating"].includes(v.status);
    c.push(active ? ["SADD", P + "active", v.id] : ["SREM", P + "active", v.id]);
    return pipe(c);
  },
  async videosByIds(ids) {
    if (!ids.length) return [];
    const raw = await cmd("MGET", ...ids.map((id) => P + "video:" + id));
    return raw.map(parse).filter(Boolean);
  },
  async recentVideos(limit = 500) { return this.videosByIds(await cmd("ZREVRANGE", P + "videos", 0, limit - 1) || []); },
  async userVideos(uid, limit = 200) { return this.videosByIds(await cmd("ZREVRANGE", P + "uvideos:" + uid, 0, limit - 1) || []); },
  async activeIds() { return (await cmd("SMEMBERS", P + "active")) || []; },

  async deleteVideo(v) {
    return pipe([["DEL", P + "video:" + v.id], ["ZREM", P + "videos", v.id], ["ZREM", P + "uvideos:" + v.userId, v.id], ["SREM", P + "active", v.id]]);
  },

  // ── Customer credits ──
  // A customer's current credit week: hash muse:periods  userId → JSON {id, credits, startsAt, endsAt…}
  // What was used in it: hash muse:ledger:<periodId>  generation id → credits.
  // Credits left = granted − sum of the ledger. Every write sets or removes one named row, so
  // repeating it changes nothing: a generation can't be charged twice or refunded twice.
  async getPeriod(uid) { return parse(await cmd("HGET", P + "periods", uid)); },
  async savePeriod(uid, p) { return cmd("HSET", P + "periods", uid, JSON.stringify(p)); },
  async endPeriod(uid) { return cmd("HDEL", P + "periods", uid); },
  async allPeriods() {
    const flat = await cmd("HGETALL", P + "periods") || [], out = {};
    for (let i = 0; i < flat.length; i += 2) { const p = parse(flat[i + 1]); if (p) out[flat[i]] = p; }
    return out;
  },
  async holdCredits(periodId, ref, credits) { return cmd("HSET", P + "ledger:" + periodId, ref, credits); },
  async releaseCredits(periodId, ref) { return cmd("HDEL", P + "ledger:" + periodId, ref); },
  async recordCost(periodId, ref, kieCredits) { return cmd("HSET", P + "cost:" + periodId, ref, kieCredits); },
  // [{used, cost}] for several periods in one request
  async usage(periodIds) {
    const r = await pipe(periodIds.flatMap((id) => [["HVALS", P + "ledger:" + id], ["HVALS", P + "cost:" + id]]));
    const sum = (a) => (a || []).reduce((s, x) => s + (Number(x) || 0), 0);
    return periodIds.map((_, i) => ({ used: sum(r[i * 2]), cost: Math.round(sum(r[i * 2 + 1]) * 100) / 100 }));
  },
  // Files a customer uploaded (kie.ai deletes them after 24 h)
  async saveUpload(url, info) { return cmd("SET", P + "upload:" + crypto.createHash("sha256").update(url).digest("hex"), JSON.stringify(info), "EX", 86400); },
  async getUploads(urls) {
    if (!urls.length) return [];
    return (await cmd("MGET", ...urls.map((u) => P + "upload:" + crypto.createHash("sha256").update(u).digest("hex")))).map(parse);
  },

  // audit log (newest first, max 2000) and top-ups
  async addAudit(entry) { return pipe([["LPUSH", P + "audit", JSON.stringify(entry)], ["LTRIM", P + "audit", 0, 1999]]); },
  async audit(limit = 500) { return ((await cmd("LRANGE", P + "audit", 0, limit - 1)) || []).map(parse).filter(Boolean); },
  async addTopup(t) { return cmd("RPUSH", P + "topups", JSON.stringify(t)); },
  async addSale(s) { return cmd("RPUSH", P + "sales", JSON.stringify(s)); },
  async sales() { return ((await cmd("LRANGE", P + "sales", 0, -1)) || []).map(parse).filter(Boolean); },
  async topups() { return ((await cmd("LRANGE", P + "topups", 0, -1)) || []).map(parse).filter(Boolean); },
};
