// Admin: give credits back, download a result.
const router = require("express").Router();
const store = require("../../storage");
const { wrap, httpErr } = require("../../lib/http");
const { now } = require("../../lib/util");
const { audit } = require("../../services/audit");
const { downloadLink } = require("../../services/downloads");
const { snapshot } = require("../../services/overview");

router.post("/videos/:id/give-back", wrap(async (req, res) => {
  const v = await store.getVideo(req.params.id); if (!v) throw httpErr(404, "Unknown video");
  if (v.givenBack || v.status !== "completed") throw httpErr(400, "Only a completed video can be given back once");
  const u = await store.getUser(v.userId); if (!u) throw httpErr(404, "Unknown user");
  if (!v.credits) throw httpErr(400, "This one wasn't paid with credits");
  const p = await store.getPeriod(u.id);
  if (p?.id !== v.periodId || (p.endsAt != null && now() >= p.endsAt)) throw httpErr(400, "Those credits have ended, so they can't be given back");
  await store.releaseCredits(v.periodId, v.id);
  v.givenBack = true; await store.saveVideo(v);
  await audit("videos", "Credits given back", u.name, `${v.id} · ${v.credits} credits`);
  res.json(await snapshot());
}));
router.get("/videos/:id/download", wrap(async (req, res) => {
  const v = await store.getVideo(req.params.id);
  if (!v || !v.videoUrl) throw httpErr(404, "No file");
  res.redirect(await downloadLink(v));
}));

module.exports = router;
