// Admin: add, block and change customers.
const router = require("express").Router();
const store = require("../../storage");
const { wrap, httpErr } = require("../../lib/http");
const { hashPassword } = require("../../lib/security");
const { now, uid, isActive } = require("../../lib/util");
const { audit } = require("../../services/audit");
const { changeUser } = require("../../services/users");
const { readGrant, giveCredits } = require("../../services/credits");
const { recheckTopup } = require("../../services/topup");
const { snapshot } = require("../../services/overview");

router.post("/users", wrap(async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 80);
  const email = String(req.body?.email || "").trim().toLowerCase().slice(0, 120);
  const password = String(req.body?.password || "");
  const grant = Number(req.body?.credits) ? readGrant(req.body) : null;
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw httpErr(400, "Name and a valid email are required");
  if (password.length < 6) throw httpErr(400, "Password must be at least 6 characters");
  if ((await store.allUsers()).some((u) => u.email === email)) throw httpErr(409, "A user with this email already exists");
  const u = { id: uid("u"), name, email, passwordHash: hashPassword(password), videosMade: 0, status: "active", createdAt: now(), sessionVersion: 1 };
  await store.saveUser(u);
  await audit("users", "User created", name, email);
  if (grant) await giveCredits(u, grant);
  res.json(await snapshot());
}));
router.patch("/users/:id", wrap(async (req, res) => {
  const b = req.body || {}, status = ["active", "blocked"].includes(b.status) ? b.status : null;
  const name = b.name == null ? null : String(b.name).trim().slice(0, 80), email = b.email == null ? null : String(b.email).trim().toLowerCase().slice(0, 120);
  if (name === "" || (email != null && !/^\S+@\S+\.\S+$/.test(email))) throw httpErr(400, "Name and a valid email are required");
  if (email && (await store.allUsers()).some((x) => x.email === email && x.id !== req.params.id)) throw httpErr(409, "Another user already has this email");
  const changes = [];
  const u = await changeUser(req.params.id, (x) => {
    if (x.status === "removed") throw httpErr(404, "Unknown user");
    if (name && name !== x.name) { changes.push(`Name: ${x.name} → ${name}`); x.oldNames = [...(x.oldNames || []), x.name].slice(-10); x.name = name; }
    if (email && email !== x.email) { changes.push(`Email: ${x.email} → ${email}`); x.email = email; }
    if (status) x.status = status;
    if (status === "blocked") x.sessionVersion = (x.sessionVersion || 0) + 1; // signs them out
  });
  if (!u) throw httpErr(404, "Unknown user");
  if (changes.length) await audit("users", "User changed", u.name, changes.join(" · "));
  if (status) await audit("users", status === "blocked" ? "User blocked" : "User unblocked", u.name, `Status: ${status}`);
  res.json(await snapshot());
}));
// Removes a customer: they can't sign in and leave every list. Their sales and generations stay in your totals.
router.delete("/users/:id", wrap(async (req, res) => {
  const id = req.params.id;
  if ((await store.userVideos(id, 200)).some(isActive)) throw httpErr(409, "Something of theirs is still being generated. Try again when it's finished");
  let email = "";
  const u = await changeUser(id, (x) => {
    if (x.status === "removed") throw httpErr(404, "Unknown user");
    email = x.email; x.status = "removed"; x.email = ""; x.passwordHash = null; x.sessionVersion = (x.sessionVersion || 0) + 1;
  });
  if (!u) throw httpErr(404, "Unknown user");
  const p = await store.getPeriod(id);
  if (p && (p.endsAt == null || p.endsAt > now())) await store.savePeriod(id, { ...p, endsAt: now() });
  recheckTopup();
  await audit("users", "User removed", u.name, email);
  res.json(await snapshot());
}));
router.post("/users/:id/password", wrap(async (req, res) => {
  const pw = String(req.body?.password || "");
  if (pw.length < 6) throw httpErr(400, "Password must be at least 6 characters");
  const u = await changeUser(req.params.id, (x) => { x.passwordHash = hashPassword(pw); x.sessionVersion = (x.sessionVersion || 0) + 1; });
  if (!u) throw httpErr(404, "Unknown user");
  await audit("users", "Password changed", u.name, "Signed out of all devices");
  res.json(await snapshot());
}));

module.exports = router;
