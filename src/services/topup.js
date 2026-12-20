// Does the kie.ai balance still cover what customers can use? Remembered for a minute.
const forecast = require("../../public/admin/shared/forecast");
const { now } = require("../lib/util");
const { snapshot } = require("./overview");

let topupCache = { at: 0, value: "ok" };
async function topupStatus() {
  if (now() - topupCache.at > 60000) topupCache = { at: now(), value: forecast.plan(await snapshot()).status === "now" ? "topup" : "ok" };
  return topupCache.value;
}
const recheckTopup = () => { topupCache.at = 0; }; // after credits change

module.exports = { topupStatus, recheckTopup };
