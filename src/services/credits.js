// Customer credits: what is left, and giving new ones.
const store = require("../storage");
const { DAY } = require("../config");
const { httpErr } = require("../lib/http");
const { now, uid } = require("../lib/util");
const { audit } = require("./audit");
const { recheckTopup } = require("./topup");

async function creditState(uid, period) {
  const p = period || await store.getPeriod(uid);
  if (!p) return null;
  const [{ used, cost }] = await store.usage([p.id]);
  const expired = now() >= p.endsAt;
  return { ...p, used, cost, expired, left: expired ? 0 : Math.max(0, p.credits - used) };
}

// Checks the form "give credits".
function readGrant(b) {
  const credits = Number(b?.credits), days = Number(b?.days), usd = Number(b?.usd);
  if (!(Number.isInteger(credits) && credits >= 1 && credits <= 1e6)) throw httpErr(400, "Enter the number of credits");
  if (!(Number.isInteger(days) && days >= 1 && days <= 365)) throw httpErr(400, "Enter 1 to 365 days");
  if (!(usd >= 0)) throw httpErr(400, "Enter the amount paid (0 is fine)");
  return { credits, days, usd, note: String(b?.note || "").trim().slice(0, 140) };
}
// Starts fresh credits; unused ones from before end here.
async function giveCredits(u, { credits, days, usd, note }) {
  if (!(await store.claim("grant:" + u.id, 30))) throw httpErr(409, "Already being saved");
  try {
    const t = now(), old = await store.getPeriod(u.id);
    if (old && t - old.startsAt < 5000) throw httpErr(409, "Credits were given a moment ago");
    const p = { id: uid("p"), credits, usd, days, startsAt: t, endsAt: t + days * DAY, note };
    await store.savePeriod(u.id, p);
    await store.addSale({ id: uid("s"), at: t, userId: u.id, type: "credits", credits, days, usd, note, periodId: p.id });
    await audit("allowance", old ? "Credits renewed" : "Credits given", u.name, `${credits.toLocaleString("en-US")} credits for ${days} days · $${usd.toFixed(2)}${note ? ` · “${note}”` : ""}`);
  } finally { await store.unclaim("grant:" + u.id).catch(() => {}); }
  recheckTopup();
}

module.exports = { creditState, readGrant, giveCredits };
