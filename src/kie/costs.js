// What kie.ai charges us, in kie.ai credits (prices checked 2026-12-20). Server only:
// never sent to customers. If a price changes on kie.ai, change it here.
const { MODELS } = require("../../public/shared/models");

const API_PER_CREDIT = 2; // one customer credit may cover at most this many kie.ai credits
// studio = Muse 2, pro = HappyWan, picture = Seedream 5.5, canvas = GPT Image 2, prism = Nano Banana Pro
const RATES = {
  studio: { "720p": 6 },                      // per second
  pro: { "1080p": 40 },      // per second, uploaded reference videos included
  picture: { "1K": 3.6, "1.5K": 3.6, "2K": 6.3 },  // per image (3K excluded at the owner's request)
  canvas: { "1K": 6, "2K": 10 },              // per image (kie.ai official rate, checked 2026-12-21)
  prism: { "1K": 18, "2K": 18 },              // per image (kie.ai official rate, checked 2026-12-21)
};
const PER_IMAGE = { picture: 1.44 };         // per uploaded image

function expected({ model, quality, duration = 0, images = 0, inputSeconds = 0 }) {
  const rate = RATES[model][quality];
  return MODELS[model].kind === "image" ? rate + images * (PER_IMAGE[model] || 0) : rate * (duration + inputSeconds);
}

// Lowest whole-credit price that still covers our cost, in the same shape as the prices in admin.
const minRates = Object.fromEntries(Object.values(MODELS).map((m) => [m.id, {
  ...Object.fromEntries(m.qualities.map((q) => [q.id, Math.ceil(RATES[m.id][q.id] / API_PER_CREDIT)])),
  ...(m.hasImagePrice ? { image: Math.ceil(PER_IMAGE[m.id] / API_PER_CREDIT) } : {}),
}]));
// The same shape with the exact cost, for the margins in admin.
const unitCosts = Object.fromEntries(Object.keys(RATES).map((id) => [id, { ...RATES[id], ...(PER_IMAGE[id] ? { image: PER_IMAGE[id] } : {}) }]));
module.exports = { API_PER_CREDIT, expected, minRates, unitCosts };
