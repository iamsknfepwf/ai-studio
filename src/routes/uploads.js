// Reference files from customers.
const router = require("express").Router();
const crypto = require("crypto");
const store = require("../storage");
const kie = require("../kie");
const { UPLOAD } = require("../config");
const { wrap, httpErr } = require("../lib/http");
const { videoSeconds } = require("../lib/media");
const { requireUser } = require("../middleware/auth");
const { hide } = require("../lib/mediaLinks");

// Reference upload: raw body, Content-Type = file type, ?kind=image|video|audio&name=…
router.post("/uploads", requireUser, wrap(async (req, res) => {
  const kind = UPLOAD[req.query.kind] ? req.query.kind : null;
  const mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!kind || !UPLOAD[kind].types.includes(mime)) throw httpErr(415, "Unsupported file type");
  const chunks = []; let size = 0;
  await new Promise((resolve, reject) => {
    req.on("data", (c) => { size += c.length; if (size > UPLOAD[kind].max) { reject(httpErr(413, "File is too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", resolve); req.on("error", reject);
  });
  const ext = (String(req.query.name || "").match(/\.[a-z0-9]{2,5}$/i) || [""])[0].toLowerCase();
  const fileName = crypto.randomBytes(12).toString("hex") + ext; // unique, so nothing gets overwritten
  const file = Buffer.concat(chunks), seconds = kind === "video" ? videoSeconds(file) : null;
  const url = await kie.upload(file, mime, fileName);
  await store.saveUpload(url, { userId: req.user.id, kind, size, mime, seconds });
  res.json({ url: hide(url), kind, seconds }); // the page gets our hidden link, never the provider's
}));

module.exports = router;
