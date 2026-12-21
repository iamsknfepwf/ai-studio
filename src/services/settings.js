// The owner's settings: prices, names, texts and switches.
const store = require("../storage");
const { DEFAULT_SETTINGS } = require("../config");
const { now, OLD_IDS } = require("../lib/util");
const { fullSite, fullCatalog } = require("./catalog");
const { applyRates, applyCatalog } = require("../../public/shared/models");

// Everything filled in, whatever was saved (also by older versions of the site).
function complete(saved) {
  const s = { ...DEFAULT_SETTINGS, ...(saved || {}) };
  s.rates = Object.fromEntries(Object.entries(s.rates || {}).map(([id, r]) => [OLD_IDS[id] || id, r]));
  s.modelsOff = (s.modelsOff || []).map((id) => OLD_IDS[id] || id);
  s.site = fullSite(s.site); s.catalog = fullCatalog(s.catalog);
  // Older settings kept the package length in whole days
  if (saved?.packageDays != null && saved?.packageUnit == null) { s.packageAmount = saved.packageDays; s.packageUnit = "days"; }
  delete s.packageDays;
  return s;
}
let settingsCache = null; // read often, changes rarely: keeps database requests low
function use(saved) {
  settingsCache = { at: now(), value: complete(saved) };
  applyRates(settingsCache.value.rates); applyCatalog(settingsCache.value.catalog);
  return settingsCache.value;
}
async function settings(fresh = false) {
  return fresh || !settingsCache || now() - settingsCache.at > 10000 ? use(await store.getJSON("settings")) : settingsCache.value;
}
async function saveSettings(next) { await store.setJSON("settings", next); use(next); }

module.exports = { settings, saveSettings };
