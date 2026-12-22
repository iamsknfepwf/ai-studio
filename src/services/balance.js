// Provider (BeatAPI) balance in API credits (1 = $0.005), checked every 10 minutes and after each finished video
const store = require("../storage");
const kie = require("../kie");
const { now } = require("../lib/util");

async function refreshBalance() {
  if (!kie.configured()) return null;
  const balance = await kie.credit();
  const k = { balance, checkedAt: now() };
  await store.setJSON("kie", k);
  return k;
}

const startBalanceChecks = () => { setInterval(() => refreshBalance().catch((e) => console.error("[balance]", e.message)), 10 * 60000).unref(); };

module.exports = { refreshBalance, startBalanceChecks };
