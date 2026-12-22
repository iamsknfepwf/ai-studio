// Health checks for UptimeRobot.
const router = require("express").Router();
const store = require("../storage");
const kie = require("../kie");
const { wrap } = require("../lib/http");
const { topupStatus } = require("../services/topup");

router.get("/health", wrap(async (req, res) => {
  let db = "ok";
  try { await store.ping(); } catch { db = "error"; }
  res.json({ ok: true, db, store: store.kind, api: kie.configured() ? (kie.isMock() ? "mock" : "configured") : "missing", time: new Date().toISOString() });
}));

// For a second UptimeRobot monitor: it emails the owner when this says "topup".
// Shows no numbers, and is remembered for a minute so it can't be used to flood the database.
router.get("/health/topup", wrap(async (req, res) => res.json({ credits: await topupStatus() })));

module.exports = router;
