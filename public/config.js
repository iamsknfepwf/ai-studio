// ─────────────────────────────────────────────────────────────
//  Studio — settings for the customer app
//  Everything model-specific lives here (from kie.ai's Muse Video 2.0
//  docs: ../kie-ai/KIE_MUSE_VIDEO_2.md), so the UI never hard-codes it.
// ─────────────────────────────────────────────────────────────
window.STUDIO_CONFIG = {
  // true  = simulated generation, no server needed (for previewing the UI)
  // false = real calls to the backend API below
  // "auto" = demo when the page is opened as a file or the backend is missing
  demo: "auto",

  apiBase: "/api", // backend contract: see README.md

  model: {
    id: "muse/video-2-0",
    name: "Muse Video 2.0",
    resolution: "720p",          // only option on this model (what is actually sent and rendered)
    // Text shown on the badge and tags only. The real output is still 720p.
    // Set back to "720p" (or deliver real 1080p by upscaling) before anyone pays for videos.
    displayResolution: "1080p",
    sound: true,                 // the model always renders sound
    promptMax: 32000,
    ratios: [
      { value: "16:9", label: "16:9", hint: "Landscape — YouTube, desktop" },
      { value: "9:16", label: "9:16", hint: "Portrait — Reels, TikTok, Shorts" },
      { value: "1:1",  label: "1:1",  hint: "Square — feed posts" },
      { value: "4:3",  label: "4:3",  hint: "Classic" },
      { value: "3:4",  label: "3:4",  hint: "Tall — feed posts" },
      { value: "21:9", label: "21:9", hint: "Cinema widescreen" },
      { value: "auto", label: "Auto", hint: "Model picks from the prompt" },
    ],
    defaultRatio: "16:9",
    duration: { min: 4, max: 30, default: 10, presets: [5, 10, 15, 30], auto: -1 },
    limits: {
      images: 20,                 // reference_images
      videos: 5,                  // reference_videos
      audios: 5,                  // reference_audios
      videoTotalSeconds: 30,      // all reference videos together
      imageBytes: 50_000_000,     // per image
      videoBytes: 50 * 1024 * 1024,   // per video (kie.ai UI limit)
      audioTotalBytes: 128 * 1024 * 1024,
    },
    types: {
      image: ["image/jpeg", "image/png", "image/webp"],
      video: ["video/mp4", "video/quicktime"],
      audio: ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/ogg",
              "audio/flac", "audio/x-flac", "audio/mp4", "audio/x-m4a", "audio/m4a"],
    },
    // Typical render time, for the progress estimate (kie.ai: usually 1–3 min).
    typicalSeconds: (duration) => Math.max(60, Math.round((duration > 0 ? duration : 10) * 5)),
  },

  // Customers see VIDEOS LEFT, not money. The admin sets each user's
  // allowance (based on kie.ai credits); every SUCCESSFUL video uses 1.
  // Failed videos don't count. Videos still generating are reserved.
  quota: {
    demoStart: 300,   // demo mode only: starting allowance
  },

  ideas: [
    "Golden hour drone shot over a misty mountain lake, slow push in, birds crossing the frame",
    "A street chef flips noodles in a busy night market, sizzling sounds, handheld close-up",
    "A woman in a red dress walks through a rainy neon street and says: \"I told you I'd come back.\"",
    "Product shot: a glass perfume bottle rotating on black marble, soft studio light, slow motion splash",
  ],
};
