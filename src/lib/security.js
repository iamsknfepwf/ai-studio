// Signed login tokens, password hashing and safe comparing.
const crypto = require("crypto");
const { DAY } = require("../config");
const { now } = require("./util");

const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"); // random = logins reset on restart
if (!process.env.SESSION_SECRET) console.warn("⚠ SESSION_SECRET not set — everyone is logged out on each restart");
const b64u = (s) => Buffer.from(s).toString("base64url");
const sign = (s) => crypto.createHmac("sha256", SECRET).update(s).digest("base64url");
function makeToken(payload, days) {
  const body = b64u(JSON.stringify({ ...payload, exp: now() + days * DAY }));
  return body + "." + sign(body);
}
function readToken(tok) {
  if (!tok || !tok.includes(".")) return null;
  const [body, sig] = tok.split(".");
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp > now() ? p : null; } catch { return null; }
}
const hashPassword = (pw, salt = crypto.randomBytes(16).toString("hex")) =>
  salt + ":" + crypto.scryptSync(String(pw), salt, 32).toString("hex");
function checkPassword(pw, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, h] = stored.split(":");
  const test = crypto.scryptSync(String(pw), salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(test), Buffer.from(h));
}
function sameText(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// Locks a secret before it goes into the database; only this server's SESSION_SECRET opens it.
const boxKey = crypto.createHash("sha256").update("box:" + SECRET).digest();
function seal(plain) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", boxKey, iv);
  const data = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64url");
}
function unseal(sealed) {
  try {
    const b = Buffer.from(sealed, "base64url"), d = crypto.createDecipheriv("aes-256-gcm", boxKey, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch { return null; }
}

module.exports = { sign, seal, unseal, makeToken, readToken, hashPassword, checkPassword, sameText };
