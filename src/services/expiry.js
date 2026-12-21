// The moment someone's credits end, open customer pages are told to refresh, so the
// credits drop to 0 right then without anyone reloading. The end time itself is never
// sent to the customer: the server knows it, the page only gets the new balance.
const store = require("../storage");
const { tellPages } = require("./live");
const { now } = require("../lib/util");

const LONGEST_WAIT = 2 ** 31 - 1; // setTimeout's limit (about 24.8 days); longer waits are re-armed
let timer = null;

async function scheduleExpiry() {
  clearTimeout(timer); timer = null;
  const t = now(), next = Object.values(await store.allPeriods()).map((p) => p.endsAt).filter((e) => e > t).sort((a, b) => a - b)[0];
  if (!next) return;
  // +250 ms so the server's own clock is surely past the end when the pages ask again
  timer = setTimeout(() => { tellPages(); scheduleExpiry().catch((e) => console.error("[expiry]", e.message)); }, Math.min(next - t + 250, LONGEST_WAIT));
  timer.unref?.();
}

module.exports = { scheduleExpiry };
