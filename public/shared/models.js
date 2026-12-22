// ─────────────────────────────────────────────────────────────
//  Models customers can pick, and what each one costs in OUR credits.
//  Shared by the server (which charges) and the page (which shows the price),
//  so both always agree. What we pay is kept on the server only.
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
      id: "studio", name: "Video", kind: "video", about: "",
      qualities: [{ id: "720p", rate: 3 }],            // credits per second
      defaultQuality: "720p",
      promptMin: 1, promptMax: 5000,
      ratios: ratios("16:9", "9:16", "1:1", "4:3", "3:4", "21:9"), defaultRatio: "16:9",
      duration: { min: 4, max: 30, default: 10, presets: [5, 10, 15, 30], auto: -1 },
      limits: { images: 20, videos: 5, audios: 5, total: 20, videoTotalSeconds: 30, audioTotalSeconds: null, imageBytes: 50_000_000, videoBytes: 50 * MB, audioBytes: 50_000_000, audioTotalBytes: 128 * MB },
      types: { image: IMAGE, video: VIDEO, audio: [...WAV_MP3, "audio/aac", "audio/mp4", "audio/x-m4a", "audio/m4a"] },
      perImage: 0, billInputVideo: false, canContinue: true,
    },
    pro: {
      id: "pro", name: "Pro video", kind: "video", about: "",
      qualities: [{ id: "720p", rate: 10 }],
      defaultQuality: "720p",
      promptMin: 1, promptMax: 20000,
      ratios: ratios("16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "auto"), defaultRatio: "16:9",
      duration: { min: 4, max: 45, default: 10, presets: [5, 10, 15, 30, 45], auto: -1 },
      limits: { images: 20, videos: 10, audios: 10, videoTotalSeconds: 45, audioTotalSeconds: 45, clipMinSeconds: 2, imageBytes: 30_000_000, videoBytes: 50 * MB, audioBytes: 15_000_000, audioTotalBytes: 128 * MB },
      types: { image: IMAGE, video: VIDEO, audio: WAV_MP3 },
      perImage: 0, billInputVideo: true, canContinue: false,
    },
    minimax: {
      id: "minimax", name: "MiniMax video", kind: "video", about: "",
      // 16-30 second videos cost twice as much per second (longFrom/longTimes)
      qualities: [{ id: "768p", rate: 3 }, { id: "1080p", rate: 4 }],
      defaultQuality: "768p",
      promptMin: 1, promptMax: 5000,
      ratios: ratios("16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "auto"), defaultRatio: "16:9",
      duration: { min: 4, max: 30, default: 10, presets: [5, 10, 15, 30], auto: -1, longFrom: 16, longTimes: 2 },
      limits: { images: 9, videos: 3, audios: 3, videoTotalSeconds: 30, audioTotalSeconds: null, imageBytes: 30_000_000, videoBytes: 50 * MB, audioBytes: 15_000_000, audioTotalBytes: 45_000_000 },
      types: { image: IMAGE, video: VIDEO, audio: WAV_MP3 },
      perImage: 0, billInputVideo: true, canContinue: false,
    },
    grok: {
      id: "grok", name: "Grok video", kind: "video", about: "",
      qualities: [{ id: "720p", rate: 4 }, { id: "1080p", rate: 8 }],
      defaultQuality: "720p",
      promptMin: 1, promptMax: 4096,
      ratios: ratios("16:9", "9:16", "1:1", "3:2", "2:3", "auto"), defaultRatio: "16:9",
      duration: { min: 1, max: 15, default: 8, presets: [5, 8, 10, 15], auto: -1 },
      limits: { images: 7, videos: 0, audios: 0, imageBytes: 30_000_000, videoBytes: 0, audioBytes: 0, audioTotalBytes: 0 },
      types: { image: IMAGE, video: [], audio: [] },
      perImage: 0, billInputVideo: false, canContinue: false,
    },
    picture: {
      id: "picture", name: "Image", kind: "image", about: "",
      qualities: [{ id: "1K", rate: 2 }, { id: "1.5K", rate: 2 }, { id: "2K", rate: 4 }],   // credits per image
      defaultQuality: "1K",
      promptMin: 5, promptMax: 5000,
      // "auto" only works when editing an uploaded image
      ratios: ratios("1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "auto"), defaultRatio: "1:1", autoNeedsImage: true,
      duration: null,
      limits: { images: 10, videos: 0, audios: 0, imageBytes: 10_000_000, videoBytes: 0, audioBytes: 0, audioTotalBytes: 0 },
      types: { image: IMAGE, video: [], audio: [] },
      perImage: 1, hasImagePrice: true, billInputVideo: false, canContinue: false,
    },
    canvas: {
      id: "canvas", name: "Image Pro", kind: "image", about: "",
      qualities: [{ id: "1K", rate: 3 }, { id: "2K", rate: 5 }, { id: "4K", rate: 8 }],   // credits per image
      defaultQuality: "1K",
      promptMin: 1, promptMax: 5000,
      ratios: ratios("1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "auto"), defaultRatio: "auto",
      duration: null,
      transparent: true, // can make a transparent background (BeatAPI: background "transparent")
      limits: { images: 16, videos: 0, audios: 0, imageBytes: 30_000_000, videoBytes: 0, audioBytes: 0, audioTotalBytes: 0 },
      types: { image: IMAGE, video: [], audio: [] },
      perImage: 0, billInputVideo: false, canContinue: false,
    },
    flare: {
      id: "flare", name: "Image Flare", kind: "image", about: "",
      qualities: [{ id: "1K", rate: 3 }, { id: "2K", rate: 5 }, { id: "4K", rate: 8 }],   // credits per image
      defaultQuality: "1K",
      promptMin: 1, promptMax: 5000,
      ratios: ratios("1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "auto"), defaultRatio: "auto",
      duration: null,
      transparent: true, // can make a transparent background (BeatAPI: background "transparent")
      limits: { images: 16, videos: 0, audios: 0, imageBytes: 30_000_000, videoBytes: 0, audioBytes: 0, audioTotalBytes: 0 },
      types: { image: IMAGE, video: [], audio: [] },
      perImage: 0, billInputVideo: false, canContinue: false,
    },
    sunburst: {
      id: "sunburst", name: "Image Sunburst", kind: "image", about: "",
      qualities: [{ id: "1K", rate: 3 }, { id: "2K", rate: 5 }, { id: "4K", rate: 8 }],   // credits per image
      defaultQuality: "1K",
      promptMin: 1, promptMax: 5000,
      ratios: ratios("1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "auto"), defaultRatio: "auto",
      duration: null,
      transparent: true, // can make a transparent background (BeatAPI: background "transparent")
      limits: { images: 16, videos: 0, audios: 0, imageBytes: 30_000_000, videoBytes: 0, audioBytes: 0, audioTotalBytes: 0 },
      types: { image: IMAGE, video: [], audio: [] },
      perImage: 0, billInputVideo: false, canContinue: false,
    },
    prism: {
      id: "prism", name: "Visual AI", kind: "image", about: "",
      qualities: [{ id: "1K", rate: 9 }, { id: "2K", rate: 9 }],   // credits per image
      defaultQuality: "1K",
      promptMin: 1, promptMax: 5000,
      ratios: ratios("1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "auto"), defaultRatio: "1:1",
      duration: null,
      limits: { images: 14, videos: 0, audios: 0, imageBytes: 30_000_000, videoBytes: 0, audioBytes: 0, audioTotalBytes: 0 },
      types: { image: IMAGE, video: [], audio: [] },
      perImage: 0, billInputVideo: false, canContinue: false,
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
    const times = m.duration.longFrom && seconds >= m.duration.longFrom ? m.duration.longTimes : 1; // longer videos cost more per second
    return { credits: (seconds + inputSeconds) * q.rate * times, seconds, inputSeconds };
  }
  // Prices as the admin edits them: { studio: {"720p": 3}, …, picture: {"1K": 2, "2K": 4, image: 1} }
  const getRates = () => Object.fromEntries(Object.values(MODELS).map((m) => [m.id, { ...Object.fromEntries(m.qualities.map((q) => [q.id, q.rate])), ...(m.hasImagePrice ? { image: m.perImage } : {}) }]));
  const DEFAULT_RATES = getRates();
  function applyRates(rates) {
    for (const m of Object.values(MODELS)) {
      const r = { ...DEFAULT_RATES[m.id], ...(rates?.[m.id] || {}) };
      m.qualities.forEach((q) => { q.rate = r[q.id]; });
      if (m.hasImagePrice) m.perImage = r.image;
    }
  }
  // Names, descriptions, lengths and qualities as the admin set them: { studio: { name, about, maxSeconds, defaultSeconds, off: ["720p"], labels: { "720p": "Best" } }, … }
  const BASE = structuredClone(MODELS);
  function applyCatalog(catalog) {
    for (const m of Object.values(MODELS)) {
      const b = BASE[m.id], o = catalog?.[m.id] || {};
      m.name = o.name || b.name; m.about = o.about ?? b.about;
      m.qualities.forEach((q) => { q.off = !!o.off?.includes(q.id); q.label = o.labels?.[q.id] || q.id; });
      const on = m.qualities.filter((q) => !q.off);
      m.defaultQuality = on.some((q) => q.id === b.defaultQuality) ? b.defaultQuality : (on[0] || m.qualities[0]).id;
      if (!m.duration) continue;
      const max = Math.min(b.duration.max, Math.max(b.duration.min + 1, o.maxSeconds || b.duration.max));
      m.duration.max = max;
      m.duration.default = Math.min(max, Math.max(b.duration.min, o.defaultSeconds || b.duration.default));
      m.duration.presets = [...new Set([...b.duration.presets.filter((s) => s <= max), max])];
    }
  }
  return { MODELS, BASE, quote, typicalSeconds, getRates, applyRates, applyCatalog };
});
