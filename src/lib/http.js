// Errors with a status, route wrapper, cookies and the login rate limit.
const { now } = require("./util");

const httpErr = (status, message) => Object.assign(new Error(message), { status });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => {
  if (!err.status || err.status >= 500) console.error("[api]", req.method, req.path, err.message);
  res.status(err.status && err.status < 600 ? err.status : 500).json({ error: err.status && err.status < 500 ? err.message : "Server error" });
});

function cookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
function setCookie(res, req, name, value, days) {
  const secure = req.secure ? "; Secure" : "";
  res.append("Set-Cookie", `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.round(days * 86400)}${secure}`);
}

// simple in-memory rate limit for logins
const attempts = new Map();
function rateLimit(key, max = 10, windowMs = 10 * 60000) {
  const t = now(), list = (attempts.get(key) || []).filter((x) => t - x < windowMs);
  list.push(t); attempts.set(key, list);
  if (list.length > max) throw httpErr(429, "Too many attempts — try again in a few minutes");
}

module.exports = { httpErr, wrap, cookie, setCookie, rateLimit };
