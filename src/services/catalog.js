// What the owner can change in admin → Website and admin → Models & pricing, with the original values.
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
  generateLabel: "Generate", referenceLabel: "Reference", soundLabel: "Sound", signButton: "Sign in",
  modelsNote: "Prices in credits. Failed generations are free.",
  promptVideo: "Describe your video: scene, action, camera, dialogue… Type @ to use a reference",
  promptImage: "Describe your image, or add one and say what to change…",
  ideas: [
    "Golden hour drone shot over a misty mountain lake, slow push in, birds crossing the frame",
    "A street chef flips noodles in a busy night market, sizzling sounds, handheld close-up",
    "A woman in a red dress walks through a rainy neon street and says: \"I told you I'd come back.\"",
    "Product shot: a glass perfume bottle rotating on black marble, soft studio light, slow motion splash",
  ],
};
// Longest text for each box. Not a business rule — just high enough that an accidental giant
// paste can't bloat the database or break the page; every box is otherwise free text.
const MAXLEN = 2000;
const SITE_RULES = { name: [MAXLEN], tagline: [MAXLEN], headline: [MAXLEN], headlineColor: [MAXLEN], intro: [MAXLEN], signTitle: [MAXLEN], signText: [MAXLEN], notice: [MAXLEN], contact: [MAXLEN], pausedText: [MAXLEN], noCreditsText: [MAXLEN],
  generateLabel: [MAXLEN], referenceLabel: [MAXLEN], soundLabel: [MAXLEN], signButton: [MAXLEN], modelsNote: [MAXLEN], promptVideo: [MAXLEN], promptImage: [MAXLEN] };

const DEFAULT_CATALOG = {
  studio: { name: "Studio Video", about: "Best value, with sound", maxSeconds: 30, defaultSeconds: 10, off: [], labels: {} },
  pro: { name: "HappyWan", about: "With sound", maxSeconds: 45, defaultSeconds: 10, off: [], labels: {} },
  picture: { name: "Seedream 5.5", about: "Images and image editing", off: [], labels: {} },
  canvas: { name: "GPT Image 2", about: "Images and image editing", off: [], labels: {} },
  flare: { name: "GPT Image 2.5 Flare", about: "Images and image editing, up to 4K", off: [], labels: {} },
  sunburst: { name: "GPT Image 2.5 Sunburst", about: "Images and image editing, up to 4K", off: [], labels: {} },
  prism: { name: "Nano Banana Pro", about: "Images with reference photos", off: [], labels: {} },
  minimax: { name: "MiniMax H3", about: "Videos over 15 seconds cost double per second", maxSeconds: 30, defaultSeconds: 10, off: [], labels: {} },
  grok: { name: "Grok Imagine Video 1.5", about: "Up to 15 seconds", maxSeconds: 15, defaultSeconds: 8, off: [], labels: {} },
};
// Only the admin sees these.
const REAL_NAMES = { studio: "Muse 2", pro: "HappyWan", picture: "Seedream 5.5", canvas: "GPT Image 2", prism: "Nano Banana Pro", flare: "GPT Image 2.5 Flare", sunburst: "GPT Image 2.5 Sunburst", minimax: "MiniMax H3", grok: "Grok Imagine Video 1.5" };

// Every piece of text below is entirely the owner's choice, including a model's name,
// description and quality labels — nothing here checks the wording against reality.
// What IS enforced is physical: a duration range outside what the real pipeline (BeatAPI)
// can generate would simply fail every time, so that range alone is kept to what works.
const text = (x, max) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function cleanSite(b, cur) {
  const next = { ...cur };
  for (const [k, [max]] of Object.entries(SITE_RULES)) {
    if (b?.[k] == null) continue;
    next[k] = text(b[k], max);
  }
  if (b?.theme != null) { if (!THEMES.includes(b.theme)) throw httpErr(400, "Unknown colour"); next.theme = b.theme; }
  if (Array.isArray(b?.ideas)) next.ideas = b.ideas.map((x) => text(x, 300)).slice(0, 4);
  return next;
}
function cleanCatalog(b, cur) {
  const next = structuredClone(cur);
  for (const id of Object.keys(next)) {
    const x = b?.[id], m = next[id], D = BASE[id].duration; if (!x) continue;
    if (x.name != null) m.name = text(x.name, MAXLEN);
    if (x.about != null) m.about = text(x.about, MAXLEN);
    const all = BASE[id].qualities.map((q) => q.id);
    if (x.labels) m.labels = Object.fromEntries(all.map((q) => [q, text(x.labels[q] ?? m.labels?.[q], MAXLEN)]).filter(([q, l]) => l && l !== q));
    if (Array.isArray(x.off)) m.off = BASE[id].qualities.map((q) => q.id).filter((q) => x.off.includes(q));
    if (!D) continue;
    // These two numbers pick which real request goes to BeatAPI, so they're kept inside what
    // that model can actually render (its min/max seconds) — the only non-cosmetic limit here.
    const max = Number(x.maxSeconds ?? m.maxSeconds), first = Number(x.defaultSeconds ?? m.defaultSeconds);
    if (!Number.isInteger(max) || max <= D.min || max > D.max) throw httpErr(400, `${m.name || id}: the AI can generate ${D.min + 1} to ${D.max} seconds on this model, so max duration must be in that range`);
    if (!Number.isInteger(first) || first < D.min || first > max) throw httpErr(400, `${m.name || id}: default duration must be ${D.min} to ${max} seconds (the AI's own range for this model)`);
    m.maxSeconds = max; m.defaultSeconds = first;
  }
  return next;
}
// Saved values on top of the originals, so new boxes always have something in them.
const fullSite = (s) => ({ ...DEFAULT_SITE, ...(s || {}) });
const fullCatalog = (c) => Object.fromEntries(Object.entries(DEFAULT_CATALOG).map(([id, d]) => [id, { ...d, ...(c?.[id] || {}) }]));

module.exports = { DEFAULT_SITE, DEFAULT_CATALOG, REAL_NAMES, cleanSite, cleanCatalog, fullSite, fullCatalog };
