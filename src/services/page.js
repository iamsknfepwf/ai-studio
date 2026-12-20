// The customer page, with the owner's name, colour and texts already in it (so nothing flickers).
const fs = require("fs"), path = require("path");
const { PUBLIC } = require("../config");
const { settings } = require("./settings");
const { DEFAULT_SITE, DEFAULT_CATALOG } = require("./catalog");

const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
async function homePage() {
  const s = await settings().catch(() => ({ site: DEFAULT_SITE, catalog: DEFAULT_CATALOG, defaultModel: "studio" })), { site } = s;
  const data = JSON.stringify({ site, catalog: s.catalog, defaultModel: s.defaultModel }).replace(/</g, "\\u003c");
  return html
    .replace('<html lang="en">', () => `<html lang="en" data-theme="${esc(site.theme)}">`)
    .replace(/<title>.*?<\/title>/, () => `<title>${esc([site.name, site.tagline].filter(Boolean).join(" · "))}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, (_, a) => a + esc(site.intro))
    .replace(/(<span class="brand-name">)[^<]*/, (_, a) => a + esc(site.name))
    .replace('<script src="js/config.js">', () => `<script>window.STUDIO_START = ${data};</script>\n<script src="js/config.js">`);
}

module.exports = { homePage };
