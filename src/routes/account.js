// Customer sign in, sign out and "who am I".
const router = require("express").Router();
const store = require("../storage");
const { wrap, httpErr, setCookie, rateLimit } = require("../lib/http");
const { makeToken, checkPassword } = require("../lib/security");
const { requireUser } = require("../middleware/auth");
const { settings } = require("../services/settings");
const { addPage } = require("../services/live");
const { creditState } = require("../services/credits");
const { MODELS, getRates } = require("../../public/shared/models");

router.post("/login", wrap(async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase(), pw = String(req.body?.password || "");
  rateLimit("login:" + (req.ip || "") + ":" + email);
  const u = (await store.allUsers()).find((x) => x.email.toLowerCase() === email);
  if (!u || !checkPassword(pw, u.passwordHash)) throw httpErr(401, "Wrong email or password");
  if (u.status === "blocked") throw httpErr(403, "This account is blocked");
  setCookie(res, req, "studio_user", makeToken({ r: "user", u: u.id, v: u.sessionVersion || 0 }, 30), 30);
  res.json({ ok: true });
}));
router.post("/logout", (req, res) => { setCookie(res, req, "studio_user", "", 0); res.json({ ok: true }); });

router.get("/me", requireUser, wrap(async (req, res) => {
  const [s, c] = await Promise.all([settings(), creditState(req.user.id)]);
  res.json({
    name: req.user.name, email: req.user.email, paused: s.paused, keepMinutes: s.keepMinutes,
    creditsLeft: c?.left || 0, creditsState: !c ? "none" : c.expired ? "ended" : "active", // no end time: customers don't see one
    models: Object.keys(MODELS).filter((m) => !s.modelsOff.includes(m)), rates: getRates(),
    catalog: s.catalog, defaultModel: s.defaultModel, site: s.site,
  });
}));

// Stays open; says "changed" the moment the admin saves something.
router.get("/live", requireUser, (req, res) => addPage(req, res));

module.exports = router;
