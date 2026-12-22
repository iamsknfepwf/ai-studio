// Turns our settings into what each BeatAPI model expects → { path, body }.
// Field names and limits come from BeatAPI's own model pages (capabilities/inspect, checked 2026-12-22).
const VIDEO = "/v1/videos/tasks", IMAGE = "/v1/images/tasks";
// "@Image1" as typed on the site → "Image 1", the way HappyWan, MiniMax and Grok name references
const spaced = (p) => p.replace(/@(Image|Video|Audio)(\d+)/g, "$1 $2");
const plain = (p) => p.replace(/@Image(\d+)/g, "image $1");
function refs(body, { images = [], videos = [], audios = [] }) {
  if (images.length) body.reference_images = images;
  if (videos.length) body.reference_videos = videos;
  if (audios.length) body.reference_audios = audios;
  return images.length + videos.length + audios.length;
}

function buildTask({ model = "studio", quality, prompt, ratio, duration, images = [], videos = [], audios = [], previousVideo = null, background = null }) {
  if (model === "pro") { // HappyWan
    const body = { model: "happywan", prompt: spaced(prompt), resolution: quality, duration, generate_audio: true };
    // "adaptive" follows a reference video and only works with one
    if (ratio !== "auto") body.aspect_ratio = ratio; else if (videos.length) body.aspect_ratio = "adaptive";
    if (refs(body, { images, videos, audios })) body.task_type = "reference"; // never "edit": its length (and price) can't be set
    return { path: VIDEO, body };
  }
  if (model === "minimax") { // MiniMax H3
    const body = { model: "minimax-h3", prompt: spaced(prompt), resolution: quality, duration };
    const n = refs(body, { images, videos, audios });
    if (ratio !== "auto") body.aspect_ratio = ratio; else if (n) body.aspect_ratio = "adaptive";
    return { path: VIDEO, body };
  }
  if (model === "grok") { // Grok Imagine Video 1.5
    const body = { model: "grok-imagine-video-1.5", prompt: spaced(prompt), resolution: quality, duration, aspect_ratio: ratio };
    if (images.length) body.reference_images = images;
    return { path: VIDEO, body };
  }
  if (model === "picture") { // Seedream 5.5
    const body = { model: "seedream-5.5", prompt: plain(prompt), aspect_ratio: ratio, resolution: quality };
    if (images.length) body.images = images;
    return { path: IMAGE, body };
  }
  if (model === "canvas") { // GPT Image 2
    const body = { model: "gpt-image-2", prompt: plain(prompt), aspect_ratio: ratio, resolution: quality };
    if (images.length) body.images = images;
    if (background === "transparent") body.background = "transparent";
    return { path: IMAGE, body };
  }
  if (model === "flare" || model === "sunburst") { // GPT Image 2.5 Flare / Sunburst
    const body = { model: "gpt-image-2.5-" + model, prompt: plain(prompt), aspect_ratio: ratio, resolution: quality };
    if (images.length) body.images = images;
    if (background === "transparent") body.background = "transparent";
    return { path: IMAGE, body };
  }
  if (model === "prism") { // Nano Banana Pro
    const body = { model: "nano-banana-pro", prompt: plain(prompt), aspect_ratio: ratio, resolution: quality, output_format: "png" };
    if (images.length) body.images = images;
    return { path: IMAGE, body };
  }
  // studio = Muse Video 2 (720p is its only size)
  const body = { model: "muse-video-2", prompt, aspect_ratio: ratio, duration, resolution: "720p", generate_audio: true };
  refs(body, { images, videos, audios });
  if (previousVideo) { // continue a video: the old one goes first, and the new part is added on
    body.reference_videos = [previousVideo, ...videos];
    body.task_type = "extend";
  }
  return { path: VIDEO, body };
}

module.exports = { buildTask };
