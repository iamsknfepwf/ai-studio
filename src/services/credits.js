// Customer credits: what is left, and giving new ones.
const store = require("../storage");
const { httpErr } = require("../lib/http");
const { now, uid } = require("../lib/util");
const { audit } = require("./audit");
const { recheckTopup } = require("./topup");
const { UNITS, NEVER, isEnded, MIN_MS, MAX_MS, addDuration, describe } = require("../../public/shared/duration");

// Exact to the millisecond: from endsAt on, there are no credits left.
// endsAt null = no time limit: the credits never run out by time.
async function creditState(uid, period) {
  const p = period || await store.getPeriod(uid);
  if (!p) return null;
  const [{ used, cost }] = await store.usage([p.id]);
  const expired = isEnded(p.endsAt, now());
  return { ...p, used, cost, expired, left: expired ? 0 : Math.max(0, p.credits - used) };
}

// Checks the form "give credits". How long they last is one of:
//   { unit: "never" } no time limit (the default) - also when nothing is sent
//   { amount, unit }  e.g. 24 hours, 90 minutes, 1 month (counted from the moment it is saved)
//   { endsAt }        an exact moment (ms, UTC)
//   { days }          older forms and scripts
function readGrant(b) {
  const credits = Number(b?.credits), usd = Number(b?.usd);
  if (!(Number.isInteger(credits) && credits >= 1 && credits <= 1e6)) throw httpErr(400, "Enter the number of credits");
  if (!(usd >= 0)) throw httpErr(400, "Enter the amount paid (0 is fine)");
  let span;
  if (b?.endsAt != null && b.endsAt !== "") {
    const endsAt = Number(b.endsAt);
    if (!Number.isFinite(endsAt)) throw httpErr(400, "Choose a valid end date and time");
    span = { endsAt };
  } else if (b?.unit === NEVER || b?.noLimit === true) {
    span = { never: true };
  } else if (b?.unit != null) {
    const amount = Number(b.amount), unit = String(b.unit);
    if (!Object.hasOwn(UNITS, unit)) throw httpErr(400, "Choose minutes, hours, days, weeks or months");
    if (!(Number.isInteger(amount) && amount >= 1)) throw httpErr(400, "Enter how long the credits last (a whole number)");
    span = { amount, unit };
  } else if (b?.days == null || b.days === "") {
    span = { never: true };
  } else {
    const days = Number(b?.days);
    if (!(Number.isInteger(days) && days >= 1)) throw httpErr(400, "Enter how long the credits last");
    span = { amount: days, unit: "days" };
  }
  return { credits, usd, span, note: String(b?.note || "").trim().slice(0, 140) };
}
const checkEnd = (endsAt, t, min = MIN_MS) => {
  if (!Number.isFinite(endsAt)) throw httpErr(400, "Choose a valid end date and time");
  if (endsAt - t < min) throw httpErr(400, min >= MIN_MS ? "Credits must last at least 1 minute from now" : "The end must be in the future");
  if (endsAt - t > MAX_MS) throw httpErr(400, "Credits can last at most 2 years");
};
const utc = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ") + " UTC";

// Starts fresh credits right now; unused ones from before end here.
async function giveCredits(u, { credits, usd, span, note }) {
  if (!(await store.claim("grant:" + u.id, 30))) throw httpErr(409, "Already being saved");
  try {
    const t = now(), old = await store.getPeriod(u.id);
    if (old && t - old.startsAt < 5000) throw httpErr(409, "Credits were given a moment ago");
    const endsAt = span.never ? null : span.endsAt ?? addDuration(t, span.amount, span.unit);
    if (endsAt != null) checkEnd(endsAt, t);
    const length = span.never ? "no time limit" : span.endsAt == null ? describe(span.amount, span.unit) : `until ${utc(endsAt)}`;
    const p = { id: uid("p"), credits, usd, startsAt: t, endsAt, length, days: endsAt == null ? null : +((endsAt - t) / 864e5).toFixed(2), note };
    await store.savePeriod(u.id, p);
    await store.addSale({ id: uid("s"), at: t, userId: u.id, type: "credits", credits, length, days: p.days, endsAt, usd, note, periodId: p.id });
    await audit("allowance", old ? "Credits renewed" : "Credits given", u.name, `${credits.toLocaleString("en-US")} credits ${span.never ? "· no time limit" : `${span.endsAt == null ? "for " : ""}${length} · ends ${utc(endsAt)}`} · $${usd.toFixed(2)}${note ? ` · “${note}”` : ""}`);
  } finally { await store.unclaim("grant:" + u.id).catch(() => {}); }
  recheckTopup();
}

module.exports = { creditState, readGrant, giveCredits, checkEnd, utc };
