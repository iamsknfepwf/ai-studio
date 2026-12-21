// Everything the admin panel shows, in one answer.
const store = require("../storage");
const kie = require("../kie");
const costs = require("../kie/costs");
const { now, modelOf } = require("../lib/util");
const { settings } = require("./settings");
const { DEFAULT_SITE, DEFAULT_CATALOG, REAL_NAMES } = require("./catalog");
const { publicUser } = require("./users");
const { getRates } = require("../../public/shared/models");

async function snapshot() {
  const [users, videos, topups, auditList, s, k, sales, periods] = await Promise.all([
    store.allUsers(), store.recentVideos(500), store.topups(), store.audit(500), settings(true), store.getJSON("kie"), store.sales(), store.allPeriods(),
  ]);
  const withCredits = Object.keys(periods), usage = await store.usage(withCredits.map((id) => periods[id].id)), t = now();
  const creditsOf = Object.fromEntries(withCredits.map((id, i) => {
    const p = periods[id], { used, cost } = usage[i], expired = p.endsAt != null && t >= p.endsAt;
    return [id, { ...p, used, cost, expired, left: expired ? 0 : Math.max(0, p.credits - used) }];
  }));
  return {
    users: users.filter((u) => u.status !== "removed").map((u) => ({ ...publicUser(u), credits: creditsOf[u.id] || null })),
    removed: Object.fromEntries(users.filter((u) => u.status === "removed").map((u) => [u.id, u.name])),
    defaults: { site: DEFAULT_SITE, catalog: DEFAULT_CATALOG }, realNames: REAL_NAMES,
    videos: videos.map((v) => ({ ...v, model: modelOf(v), kie: { ...v.kie, raw: undefined } })),
    topups, sales, audit: auditList, settings: { ...s, rates: getRates() }, minRates: costs.minRates, unitCosts: costs.unitCosts,
    kie: k || { balance: 0, checkedAt: null },
    serverNow: now(), // the admin panel uses this, not the admin computer's own clock
    server: { store: store.kind, kie: kie.configured() ? (kie.isMock() ? "mock" : "configured") : "missing", kieKeyEnd: kie.keyEnd() },
  };
}

module.exports = { snapshot };
