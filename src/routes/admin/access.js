// Admin: change the admin password and the kie.ai key.
const router = require("express").Router();
const { wrap, setCookie, rateLimit } = require("../../lib/http");
const { makeToken } = require("../../lib/security");
const { audit } = require("../../services/audit");
const { adminVersion, changeAdminPassword } = require("../../services/access");
const { changeKieKey } = require("../../services/kieKey");
const { refreshBalance } = require("../../services/balance");
const { recheckTopup } = require("../../services/topup");
const { snapshot } = require("../../services/overview");

router.post("/password", wrap(async (req, res) => {
  rateLimit("admin-change:" + (req.ip || ""), 8);
  await changeAdminPassword(String(req.body?.current || ""), String(req.body?.next || ""));
  setCookie(res, req, "studio_admin", makeToken({ r: "admin", v: await adminVersion() }, 7), 7); // this browser stays signed in
  await audit("settings", "Admin password changed", "Admin", "Every other browser was signed out");
  res.json(await snapshot());
}));
router.post("/kie-key", wrap(async (req, res) => {
  const balance = await changeKieKey(String(req.body?.key || "").trim());
  await audit("settings", "kie.ai key changed", "kie.ai", `Balance on the new key: ${Number(balance).toLocaleString("en-US")} credits`);
  await refreshBalance().catch(() => {}); recheckTopup();
  res.json(await snapshot());
}));

module.exports = router;
