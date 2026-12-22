// Fixed values and the default settings. Passwords and keys are NOT here: they come from env vars.
const path = require("path");

const PORT = process.env.PORT || 3000;
const DAY = 86400000;
const ACTIVE = ["queued", "waiting", "queuing", "generating"];
const PUBLIC = path.join(__dirname, "..", "public");

const DEFAULT_SETTINGS = {
  paused: false, lowBalanceAlert: 5000,
  leadDays: 3,     // ask for a top-up this many days before credits run out
  autoRetries: 2,  // how often a failed, uncharged video is started again by itself
  keepMinutes: 60, // how long a finished video stays playable/downloadable for the user
  packageCredits: 12000, packageAmount: 24, packageUnit: "never", packageUsd: 300, // pre-filled when giving credits
  rates: {},       // prices changed in admin (empty = the defaults in public/models.js)
  defaultModel: "studio", // picked for new customers
  modelsOff: [],   // models customers can't use right now (also switched off by itself if a price jumps)
};
const UPLOAD = {
  image: { types: ["image/jpeg", "image/png", "image/webp"], max: 50_000_000 },
  video: { types: ["video/mp4", "video/quicktime"], max: 50 * 1024 * 1024 },
  // BeatAPI takes WAV, MP3, AAC and M4A, up to 50 MB
  audio: { types: ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/aac", "audio/mp4", "audio/x-m4a", "audio/m4a"], max: 50_000_000 },
};

// Customers' credit history starts here: the switch to BeatAPI (live 2026-12-22 17:05 UTC).
// Older entries (the kie.ai time) stay in admin only.
const HISTORY_FROM = Date.UTC(2026, 11, 22, 17, 5);

module.exports = { PORT, DAY, ACTIVE, PUBLIC, DEFAULT_SETTINGS, UPLOAD, HISTORY_FROM };
