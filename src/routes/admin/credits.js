// Customer credits: full control from the admin panel.
const router = require("express").Router();
const store = require("../../storage");
const { DAY } = require("../../config");
const { wrap, httpErr } = require("../../lib/http");
const { now, uid } = require("../../lib/util");
const { audit } = require("../../services/audit");
const { refreshBalance } = require("../../services/balance");
const { readGrant, giveCredits } = require("../../services/credits");
const { recheckTopup } = require("../../services/topup");
const { snapshot } = require("../../services/overview");

router.post("/users/:id/credits", wrap(async (req, res) => {
  const u = await store.getUser(req.params.id); if (!u) throw httpErr(404, "Unknown user");
  await giveCredits(u, readGrant(req.body));
  res.json(await snapshot());
}));
// Change the running credits: add / remove / set exactly, and/or move the end date.
router.post("/users/:id/credits/adjust", wrap(async (req, res) => {
  const u = await store.getUser(req.params.id); if (!u) throw httpErr(404, "Unknown user");
  const period = await store.getPeriod(u.id); if (!period) throw httpErr(400, "Give this user credits first");
  const b = req.body || {}, note = String(b.note || "").trim().slice(0, 140), tail = note ? ` · “${note}”` : "";
  const mode = ["add", "remove", "set"].includes(b.mode) ? b.mode : "add";
  const amount = b.amount == null || b.amount === "" ? null : Number(b.amount), endsAt = b.endsAt == null ? null : Number(b.endsAt);
  if (amount != null && !(Number.isInteger(amount) && amount >= 0 && amount <= 1e6)) throw httpErr(400, "Enter a whole number of credits");
  if (endsAt != null && !(endsAt > now() && endsAt < now() + 366 * DAY)) throw httpErr(400, "The end date must be in the future, at most a year away");
  const ends = endsAt ?? period.endsAt;
  if (amount != null && now() >= ends) throw httpErr(400, "These credits have ended. Renew them or choose a new end date");
  const { used } = (await store.usage([period.id]))[0], left = Math.max(0, period.credits - used);
  const change = amount == null ? 0 : mode === "set" ? amount - left : mode === "add" ? amount : -amount;
  if (left + change < 0) throw httpErr(400, `Only ${left} credits are left`);
  if (ends !== period.endsAt) {
    await store.savePeriod(u.id, { ...period, endsAt: ends });
    await audit("allowance", "End date changed", u.name, `${new Date(period.endsAt).toISOString().slice(0, 16).replace("T", " ")} → ${new Date(ends).toISOString().slice(0, 16).replace("T", " ")} UTC${tail}`);
  }
  if (change) {
    await store.holdCredits(period.id, uid("adj"), -change);
    await audit("allowance", mode === "set" ? "Credits set" : change > 0 ? "Credits added" : "Credits removed", u.name, `${left} → ${left + change} credits${tail}`);
  }
  recheckTopup();
  res.json(await snapshot());
}));
// Stop a customer's credits right now (running generations still finish)
router.delete("/users/:id/credits", wrap(async (req, res) => {
  const u = await store.getUser(req.params.id); if (!u) throw httpErr(404, "Unknown user");
  const p = await store.getPeriod(u.id); if (!p || now() >= p.endsAt) throw httpErr(400, "This user has no running credits");
  await store.savePeriod(u.id, { ...p, endsAt: now() });
  await audit("allowance", "Credits ended", u.name, "Ended by admin");
  recheckTopup();
  res.json(await snapshot());
}));

// Our own kie.ai credits
router.post("/credits/topups", wrap(async (req, res) => {
  const credits = Math.max(1, parseInt(req.body?.credits, 10) || 0);
  const usd = Math.max(0, Number(req.body?.usd) || 0);
  const note = String(req.body?.note || "").trim().slice(0, 140);
  await store.addTopup({ id: uid("t"), at: now(), credits, usd, note });
  await audit("credits", "Top-up recorded", "kie.ai", `${credits.toLocaleString()} credits · $${usd.toFixed(2)}${note ? ` · “${note}”` : ""}`);
  await refreshBalance().catch(() => {});
  res.json(await snapshot());
}));
router.post("/credits/refresh", wrap(async (req, res) => {
  await refreshBalance();
  res.json(await snapshot());
}));

module.exports = router;
