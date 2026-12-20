// Tiny in-memory Redis for local tests (wiped on restart).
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

module.exports = { memCmd };
