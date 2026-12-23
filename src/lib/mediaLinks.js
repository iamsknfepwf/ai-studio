// File links customers see. With MEDIA_BASE and MEDIA_KEY set (Render), every result and reference
// link is turned into a link to our Cloudflare Worker that carries the real link encrypted, so
// browsers (and developer tools) never see the provider's address. Without them, links stay as they are.
const crypto = require("crypto");

const base = () => (process.env.MEDIA_BASE || "").trim().replace(/\/+$/, "");
const key = () => { const k = (process.env.MEDIA_KEY || "").trim(); return k ? Buffer.from(k, "base64url") : null; };
const on = () => !!(base() && key()?.length === 32);

// The same link always gives the same token (the IV comes from the content), so browsers can cache it.
function hide(url, download = null) {
  if (!url || !on() || url.startsWith(base() + "/")) return url;
  const k = key(), plain = Buffer.from(JSON.stringify(download ? { u: url, d: download } : { u: url }));
  const iv = crypto.createHmac("sha256", k).update(plain).digest().subarray(0, 12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const token = Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]).toString("base64url");
  const ext = (url.match(/\.(mp4|mov|png|jpe?g|webp|mp3|wav|m4a|aac)(?:\?|$)/i) || [])[1];
  return `${base()}/f/${token}/${download || (ext ? "file." + ext.toLowerCase() : "file")}`;
}
// Our Worker link back to the real one (null if it isn't one of ours or was changed).
function reveal(url) {
  if (typeof url !== "string" || !on() || !url.startsWith(base() + "/f/")) return url;
  try {
    const raw = Buffer.from(url.slice(base().length + 3).split("/")[0], "base64url");
    const d = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(raw.length - 16));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString()).u;
  } catch { return null; }
}

module.exports = { hide, reveal, mediaOn: on };
