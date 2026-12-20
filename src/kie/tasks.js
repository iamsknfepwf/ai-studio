// Turns our settings into what each kie.ai model expects.
function buildTask({ model = "studio", quality, prompt, ratio, duration, images = [], videos = [], audios = [], previousVideo = null }) {
  if (model === "pro") {
    // HappyWan names references "Image1", not "@Image1"
    const input = { prompt: prompt.replace(/@(Image|Video|Audio)(\d+)/g, "$1$2"), resolution: quality.toUpperCase(), aspect_ratio: ratio === "auto" ? "adaptive" : ratio, duration, audio: true, output_format: "mp4", nsfw_checker: false };
    if (images.length) input.reference_image_urls = images;
    if (videos.length) input.reference_video_urls = videos;
    if (audios.length) input.reference_audio_urls = audios;
    if (images.length || videos.length || audios.length) input.reference_task_type = "reference"; // never "edit": its length (and price) can't be set
    return { model: "happywan/video", input };
  }
  if (model === "picture") {
    const input = { prompt: prompt.replace(/@Image(\d+)/g, "image $1"), aspect_ratio: ratio, size: quality, output_format: "png", background: "auto", nsfw_checker: false };
    if (images.length) input.image_urls = images;
    return { model: images.length ? "seedream/5-5-image-to-image" : "seedream/5-5-text-to-image", input };
  }
  const input = { prompt, ratio, duration, resolution: "720p", nsfw_checker: false };
  if (images.length) input.reference_images = images;
  if (videos.length) input.reference_videos = videos;
  if (audios.length) input.reference_audios = audios;
  if (previousVideo) input.previous_video = previousVideo;
  return { model: "muse/video-2-0", input };
}

module.exports = { buildTask };
