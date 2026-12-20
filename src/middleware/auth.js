// Who may use what: customers and the admin.
const store = require("../storage");
const { cookie } = require("../lib/http");
const { readToken } = require("../lib/security");
const { adminVersion } = require("../services/access");

async function requireUser(req, res, next) {
  const p = readToken(cookie(req, "studio_user"));
  if (!p || p.r !== "user") return res.status(401).json({ error: "Please sign in" });
  const u = await store.getUser(p.u).catch(() => null);
  if (!u || u.status === "removed") return res.status(401).json({ error: "Please sign in" });
  if (u.sessionVersion && p.v !== u.sessionVersion) return res.status(401).json({ error: "Please sign in again" });
  req.user = u; next();
}
async function requireAdmin(req, res, next) {
  const p = readToken(cookie(req, "studio_admin"));
  if (!p || p.r !== "admin" || !process.env.ADMIN_PASSWORD) return res.status(401).json({ error: "Admin sign-in required" });
  let version;
  try { version = await adminVersion(); } catch (e) { console.error("[admin]", e.message); return res.status(500).json({ error: "Server error" }); }
  if ((p.v || 0) !== version) return res.status(401).json({ error: "Please sign in again" });
  next();
}

module.exports = { requireUser, requireAdmin };
