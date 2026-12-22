// The provider's result link is the download link (BeatAPI keeps it at least 72 hours).
const kie = require("../kie");

async function downloadLink(v) {
  try { return await kie.downloadUrl(v.videoUrl); }
  catch (e) { console.error("[download-url]", e.message); return v.videoUrl; }
}

module.exports = { downloadLink };
