// The admin password. The first one comes from Render (ADMIN_PASSWORD); one set in the admin panel replaces it.
// Forgotten it? Put a NEW value in ADMIN_PASSWORD on Render: that always wins again.
const store = require("../storage");
const { now, uid } = require("../lib/util");
const { httpErr } = require("../lib/http");
const { sign, sameText, hashPassword, checkPassword } = require("../lib/security");

const fromRender = () => process.env.ADMIN_PASSWORD || "";
const renderMark = () => sign("admin-password:" + fromRender());
let cache = null;
async function current() {
  if (!cache || now() - cache.at > 10000) cache = { at: now(), value: await store.getJSON("adminLogin") };
  return cache.value?.render === renderMark() ? cache.value : null;
}
const adminVersion = async () => (await current())?.version || 0; // changes with the password, so old sign-ins stop working
async function checkAdminPassword(pw) {
  const own = await current();
  return own ? checkPassword(pw, own.hash) : sameText(pw, fromRender());
}
async function changeAdminPassword(old, next) {
  if (!(await checkAdminPassword(old))) throw httpErr(400, "The current password is wrong");
  if (next.length < 10) throw httpErr(400, "The new password needs at least 10 characters");
  const value = { hash: hashPassword(next), version: uid("v"), render: renderMark() };
  await store.setJSON("adminLogin", value); cache = { at: now(), value };
}

module.exports = { adminVersion, checkAdminPassword, changeAdminPassword };
