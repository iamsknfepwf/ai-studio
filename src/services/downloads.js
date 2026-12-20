// If kie.ai can't make a download link right now, the normal video link still works.
const kie = require("../kie");

async function downloadLink(v) {
  try { return await kie.downloadUrl(v.videoUrl); }
  catch (e) { console.error("[download-url]", e.message); return v.videoUrl; }
}

module.exports = { downloadLink };
