// What the owner can change in admin → My website and admin → Models, with the original values.
const { BASE } = require("../../public/shared/models");
const { httpErr } = require("../lib/http");

const THEMES = ["violet", "blue", "green", "orange", "red", "pink"];
const DEFAULT_SITE = {
  name: "Studio", tagline: "AI Video & Images", theme: "violet",
  headline: "Turn ideas into", headlineColor: "cinematic video",
  intro: "Describe a scene, add reference images, video or audio, and get a finished video with sound.",
  signTitle: "Welcome back", signText: "Sign in to start creating.",
  notice: "", contact: "",
  pausedText: "Generation is paused right now. Please try again later.",
  noCreditsText: "No credits left. Ask your admin to add more.",
  ideas: [
    "Golden hour drone shot over a misty mountain lake, slow push in, birds crossing the frame",
    "A street chef flips noodles in a busy night market, sizzling sounds, handheld close-up",
    "A woman in a red dress walks through a rainy neon street and says: \"I told you I'd come back.\"",
    "Product shot: a glass perfume bottle rotating on black marble, soft studio light, slow motion splash",
  ],
};
// Longest text for each box; "must" = can't be empty
const SITE_RULES = { name: [40, "must"], tagline: [60], headline: [60, "must"], headlineColor: [60], intro: [240], signTitle: [60, "must"], signText: [160], notice: [240], contact: [120], pausedText: [200, "must"], noCreditsText: [200, "must"] };

const DEFAULT_CATALOG = {
  studio: { name: "Studio Video", about: "Best value, with sound", maxSeconds: 30, defaultSeconds: 10, off: [] },
  pro: { name: "HappyWan", about: "Up to real 1080p, with sound", maxSeconds: 45, defaultSeconds: 10, off: [] },
  picture: { name: "Seedream 5.5", about: "Images and image editing", off: [] },
};
// Only the admin sees these.
const REAL_NAMES = { studio: "Muse 2", pro: "HappyWan", picture: "Seedream 5.5" };

const text = (x, max) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function cleanSite(b, cur) {
  const next = { ...cur };
  for (const [k, [max, must]] of Object.entries(SITE_RULES)) {
    if (b?.[k] == null) continue;
    next[k] = text(b[k], max);
    if (must && !next[k]) throw httpErr(400, "Please fill in every box marked with *");
  }
  if (b?.theme != null) { if (!THEMES.includes(b.theme)) throw httpErr(400, "Unknown colour"); next.theme = b.theme; }
  if (Array.isArray(b?.ideas)) next.ideas = b.ideas.map((x) => text(x, 300)).filter(Boolean).slice(0, 4);
  return next;
}
function cleanCatalog(b, cur) {
  const next = structuredClone(cur);
  for (const id of Object.keys(next)) {
    const x = b?.[id], m = next[id], D = BASE[id].duration; if (!x) continue;
    if (x.name != null) m.name = text(x.name, 40);
    if (!m.name) throw httpErr(400, "Give every model a name");
    if (x.about != null) m.about = text(x.about, 80);
    if (Array.isArray(x.off)) {
      m.off = BASE[id].qualities.map((q) => q.id).filter((q) => x.off.includes(q));
      if (m.off.length === BASE[id].qualities.length) throw httpErr(400, `${m.name}: keep at least one quality on, or switch the whole model off`);
    }
    if (!D) continue;
    const max = Number(x.maxSeconds ?? m.maxSeconds), first = Number(x.defaultSeconds ?? m.defaultSeconds);
    if (!Number.isInteger(max) || max <= D.min || max > D.max) throw httpErr(400, `${m.name}: the longest video can be ${D.min + 1} to ${D.max} seconds`);
    if (!Number.isInteger(first) || first < D.min || first > max) throw httpErr(400, `${m.name}: the starting length can be ${D.min} to ${max} seconds`);
    m.maxSeconds = max; m.defaultSeconds = first;
  }
  const names = Object.values(next).map((m) => m.name.toLowerCase());
  if (new Set(names).size !== names.length) throw httpErr(400, "Two models can't have the same name");
  return next;
}
// Saved values on top of the originals, so new boxes always have something in them.
const fullSite = (s) => ({ ...DEFAULT_SITE, ...(s || {}) });
const fullCatalog = (c) => Object.fromEntries(Object.entries(DEFAULT_CATALOG).map(([id, d]) => [id, { ...d, ...(c?.[id] || {}) }]));

module.exports = { DEFAULT_SITE, DEFAULT_CATALOG, REAL_NAMES, cleanSite, cleanCatalog, fullSite, fullCatalog };
