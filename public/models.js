// ─────────────────────────────────────────────────────────────
//  Models customers can pick, and what each one costs in OUR credits.
//  Shared by the server (which charges) and the page (which shows the price),
//  so both always agree. What we pay is server-only: see ../costs.js.
// ─────────────────────────────────────────────────────────────
(function (root, make) { if (typeof module === "object") module.exports = make(); else root.StudioModels = make(); })(this, () => {
  const IMAGE = ["image/jpeg", "image/png", "image/webp"];
  const VIDEO = ["video/mp4", "video/quicktime"];
  const WAV_MP3 = ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3"];
  const MB = 1024 * 1024;
  const R = {
    "16:9": "Landscape — YouTube, desktop", "9:16": "Portrait — Reels, TikTok, Shorts", "1:1": "Square — feed posts",
    "4:3": "Classic", "3:4": "Tall — feed posts", "3:2": "Photo, landscape", "2:3": "Photo, portrait",
    "21:9": "Cinema widescreen", auto: "Chosen for you",
  };
  const ratios = (...list) => list.map((value) => ({ value, label: value === "auto" ? "Auto" : value, hint: R[value] }));

  const MODELS = {
    studio: {
      id: "studio", name: "Studio Video", kind: "video", about: "Best value, with sound",
      qualities: [{ id: "720p", rate: 3 }],            // credits per second
      defaultQuality: "720p",
      promptMin: 1, promptMax: 32000,
      ratios: ratios("16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "auto"), defaultRatio: "16:9",
      duration: { min: 4, max: 30, default: 10, presets: [5, 10, 15, 30], auto: -1 },
      limits: { images: 20, videos: 5, audios: 5, videoTotalSeconds: 30, audioTotalSeconds: null, imageBytes: 50_000_000, videoBytes: 50 * MB, audioBytes: 128 * MB, audioTotalBytes: 128 * MB },
      types: { image: IMAGE, video: VIDEO, audio: [...WAV_MP3, "audio/ogg", "audio/flac", "audio/x-flac", "audio/mp4", "audio/x-m4a", "audio/m4a"] },
      perImage: 0, billInputVideo: false, canContinue: true,
    },
    happywan: {
      id: "happywan", name: "HappyWan", kind: "video", about: "Up to real 1080p, with sound",
      qualities: [{ id: "720p", rate: 10 }, { id: "1080p", rate: 20 }],
      defaultQuality: "720p",
      promptMin: 1, promptMax: 20000,
      ratios: ratios("16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "auto"), defaultRatio: "16:9",
      duration: { min: 2, max: 45, default: 10, presets: [5, 10, 15, 30, 45], auto: -1 },
      limits: { images: 20, videos: 10, audios: 10, videoTotalSeconds: 45, audioTotalSeconds: 45, clipMinSeconds: 2, imageBytes: 30_000_000, videoBytes: 50 * MB, audioBytes: 15_000_000, audioTotalBytes: 128 * MB },
      types: { image: IMAGE, video: VIDEO, audio: WAV_MP3 },
      perImage: 0, billInputVideo: true, canContinue: false,
    },
    seedream: {
      id: "seedream", name: "Seedream 5.5", kind: "image", about: "Images and image editing",
      qualities: [{ id: "1K", rate: 2 }, { id: "2K", rate: 4 }],   // credits per image
      defaultQuality: "1K",
      promptMin: 5, promptMax: 5000,
      // "auto" only works when editing an uploaded image
      ratios: ratios("1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "auto"), defaultRatio: "1:1", autoNeedsImage: true,
      duration: null,
      limits: { images: 10, videos: 0, audios: 0, imageBytes: 10_000_000, videoBytes: 0, audioBytes: 0, audioTotalBytes: 0 },
      types: { image: IMAGE, video: [], audio: [] },
      perImage: 1, hasImagePrice: true, billInputVideo: false, canContinue: false,
    },
  };

  const typicalSeconds = (model, duration) => MODELS[model]?.kind === "image" ? 40 : Math.max(60, Math.round((duration > 0 ? duration : 10) * 5));

  // The price of one generation. videoSeconds = length of each uploaded reference video;
  // part seconds count as a whole second.
  function quote({ model, quality, duration = 0, images = 0, videoSeconds = [] }) {
    const m = MODELS[model], q = m?.qualities.find((x) => x.id === quality);
    if (!q) throw new Error("Unknown model or quality");
    if (m.kind === "image") return { credits: q.rate + images * m.perImage, seconds: 0, inputSeconds: 0 };
    if (!(duration > 0)) throw new Error("Choose a length");
    const inputSeconds = m.billInputVideo ? videoSeconds.reduce((s, x) => s + Math.ceil(x), 0) : 0;
    const seconds = Math.ceil(duration);
    return { credits: (seconds + inputSeconds) * q.rate, seconds, inputSeconds };
  }
  // Prices as the admin edits them: { studio: {"720p": 3}, …, seedream: {"1K": 2, "2K": 4, image: 1} }
  const getRates = () => Object.fromEntries(Object.values(MODELS).map((m) => [m.id, { ...Object.fromEntries(m.qualities.map((q) => [q.id, q.rate])), ...(m.hasImagePrice ? { image: m.perImage } : {}) }]));
  const DEFAULT_RATES = getRates();
  function applyRates(rates) {
    for (const m of Object.values(MODELS)) {
      const r = { ...DEFAULT_RATES[m.id], ...(rates?.[m.id] || {}) };
      m.qualities.forEach((q) => { q.rate = r[q.id]; });
      if (m.hasImagePrice) m.perImage = r.image;
    }
  }
  return { MODELS, quote, typicalSeconds, getRates, applyRates };
});
