// Admin: prices, package defaults, models on/off and other settings.
const router = require("express").Router();
const { wrap, httpErr } = require("../../lib/http");
const { audit } = require("../../services/audit");
const { settings, saveSettings } = require("../../services/settings");
const { cleanSite, cleanCatalog } = require("../../services/catalog");
const { snapshot } = require("../../services/overview");
const { MODELS, getRates } = require("../../../public/shared/models");
const { UNITS, NEVER } = require("../../../public/shared/duration");

router.put("/settings", wrap(async (req, res) => {
  const cur = await settings(true), b = req.body || {};
  // Prices: any whole number >= 0. Below cost is allowed (it's your money); the admin page
  // still shows your margin so a loss-making price is visible, never hidden.
  const was = getRates(), rates = structuredClone(was);
  for (const m of Object.keys(was)) for (const k of Object.keys(was[m])) {
    const x = b.rates?.[m]?.[k]; if (x == null) continue;
    if (!Number.isInteger(Number(x)) || Number(x) < 0 || Number(x) > 1000000) throw httpErr(400, `${MODELS[m].name} ${k === "image" ? "uploaded image" : k}: enter a whole number, 0 or more`);
    rates[m][k] = Number(x);
  }
  const next = {
    rates,
    site: cleanSite(b.site, cur.site),
    catalog: cleanCatalog(b.catalog, cur.catalog),
    defaultModel: Object.hasOwn(MODELS, String(b.defaultModel)) ? b.defaultModel : cur.defaultModel,
    packageCredits: Math.max(1, parseInt(b.packageCredits ?? cur.packageCredits, 10) || cur.packageCredits),
    packageAmount: Math.max(1, parseInt(b.packageAmount ?? cur.packageAmount, 10) || cur.packageAmount),
    packageUnit: Object.hasOwn(UNITS, String(b.packageUnit)) || b.packageUnit === NEVER ? String(b.packageUnit) : cur.packageUnit,
    packageUsd: Math.max(0, Number(b.packageUsd ?? cur.packageUsd) || 0),
    modelsOff: Array.isArray(b.modelsOff) ? Object.keys(MODELS).filter((m) => b.modelsOff.includes(m)) : cur.modelsOff,
    paused: !!(b.paused ?? cur.paused),
    lowBalanceAlert: Math.max(0, parseInt(b.lowBalanceAlert ?? cur.lowBalanceAlert, 10) || 0),
    leadDays: Math.min(30, Math.max(0, parseInt(b.leadDays ?? cur.leadDays, 10) || 0)),
    autoRetries: Math.min(5, Math.max(0, Number.isInteger(Number(b.autoRetries ?? cur.autoRetries)) ? Number(b.autoRetries ?? cur.autoRetries) : cur.autoRetries)),
    keepMinutes: Math.min(14 * 24 * 60, Math.max(5, parseInt(b.keepMinutes ?? cur.keepMinutes, 10) || cur.keepMinutes)),
  };
  const changes = Object.keys(next).filter((k) => !["rates", "site", "catalog"].includes(k) && String(cur[k]) !== String(next[k])).map((k) => `${k}: ${cur[k]} → ${next[k]}`);
  for (const m of Object.keys(was)) for (const k of Object.keys(was[m])) if (was[m][k] !== rates[m][k]) changes.push(`${MODELS[m].name} ${k === "image" ? "uploaded image" : k} price: ${was[m][k]} → ${rates[m][k]}`);
  const show = (x) => (Array.isArray(x) ? x.join(", ") : x && typeof x === "object" ? Object.entries(x).map(([q, l]) => `${q} = ${l}`).join(", ") : String(x ?? "")).slice(0, 80) || "(empty)";
  for (const k of Object.keys(next.site)) if (String(cur.site[k]) !== String(next.site[k])) changes.push(k === "ideas" ? "Example ideas changed" : `Website ${k}: ${show(cur.site[k])} → ${show(next.site[k])}`);
  for (const m of Object.keys(next.catalog)) for (const k of Object.keys(next.catalog[m])) if (show(cur.catalog[m][k]) !== show(next.catalog[m][k])) changes.push(`${cur.catalog[m].name} ${k === "off" ? "qualities off" : k}: ${show(cur.catalog[m][k])} → ${show(next.catalog[m][k])}`);
  await saveSettings(next);
  if (changes.length) await audit("settings", "Settings changed", "Settings", changes.join(" · "));
  res.json(await snapshot());
}));

module.exports = router;
