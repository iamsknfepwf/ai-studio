// What BeatAPI charges us, in API credits (1 = $0.005, the old kie.ai credit, so old records still add up).
// Prices from BeatAPI's own model pages, checked 2026-12-22. Server only: never sent to customers.
// If a price changes on BeatAPI, change it here.
const { MODELS } = require("../../public/shared/models");

// One customer credit may cover at most this many API credits. The $110 package of 3,500 credits
// must leave at least $60 profit: $50 / 3,500 = $0.01429 = 2.857 API credits; 2.85 stays just under.
const API_PER_CREDIT = 2.85;
const usd = (x) => Math.round((x / 0.005) * 10000) / 10000; // dollars → API credits
// studio = Muse 2, pro = HappyWan, minimax = MiniMax H3, grok = Grok Imagine Video 1.5,
// picture = Seedream 5.5, canvas = GPT Image 2, prism = Nano Banana Pro
const RATES = {
  studio: { "720p": usd(0.01) },                                        // per second
  pro: { "720p": usd(0.0706) },                                         // per second, uploaded reference videos included
  minimax: { "768p": usd(0.03), "1080p": usd(0.047) }, // per second (x2 for 16-30 s), reference videos included
  grok: { "720p": usd(0.05), "1080p": usd(0.09) },  // per second
  picture: { "1K": usd(0.0149), "1.5K": usd(0.0149), "2K": usd(0.0264) },  // per image
  canvas: { "1K": usd(0.013), "2K": usd(0.02), "4K": usd(0.03) },       // per image
  flare: { "1K": usd(0.013), "2K": usd(0.018), "4K": usd(0.03) },       // per image, GPT Image 2.5 Flare
  sunburst: { "1K": usd(0.013), "2K": usd(0.018), "4K": usd(0.03) },    // per image, GPT Image 2.5 Sunburst
  prism: { "1K": usd(0.039), "2K": usd(0.039) },                        // per image
};
const PER_IMAGE = { picture: usd(0.0057) };   // per uploaded image

function expected({ model, quality, duration = 0, images = 0, inputSeconds = 0 }) {
  const rate = RATES[model][quality], m = MODELS[model];
  if (m.kind === "image") return rate + images * (PER_IMAGE[model] || 0);
  const long = m.duration?.longFrom && duration >= m.duration.longFrom ? m.duration.longTimes : 1;
  return rate * long * (duration + inputSeconds);
}

// Lowest whole-credit price that still covers our cost, in the same shape as the prices in admin.
const minRates = Object.fromEntries(Object.values(MODELS).map((m) => [m.id, {
  ...Object.fromEntries(m.qualities.map((q) => [q.id, Math.ceil(RATES[m.id][q.id] / API_PER_CREDIT)])),
  ...(m.hasImagePrice ? { image: Math.ceil(PER_IMAGE[m.id] / API_PER_CREDIT) } : {}),
}]));
// The same shape with the exact cost, for the margins in admin.
const unitCosts = Object.fromEntries(Object.keys(RATES).map((id) => [id, { ...RATES[id], ...(PER_IMAGE[id] ? { image: PER_IMAGE[id] } : {}) }]));
module.exports = { API_PER_CREDIT, expected, minRates, unitCosts };
