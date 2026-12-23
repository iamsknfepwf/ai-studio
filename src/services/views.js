// What a customer may see of a video or image (no provider names, no costs).
const { MODELS } = require("../../public/shared/models");
const { isActive, now, modelOf } = require("../lib/util");
const { hide } = require("../lib/mediaLinks");
const hideAll = (r) => r && Object.fromEntries(Object.entries(r).map(([k, list]) => [k, Array.isArray(list) ? list.map((u) => hide(u)) : list]));

function userView(v, s) {
  const keep = (s.keepMinutes || 60) * 60000;
  const expiresAt = v.status === "completed" && v.timestamps.completedAt ? v.timestamps.completedAt + keep : null;
  const expired = !!(expiresAt && now() > expiresAt);
  return {
    id: v.id, status: v.status, prompt: v.prompt, ratio: v.ratio, duration: v.duration,
    model: modelOf(v), kind: MODELS[modelOf(v)].kind, quality: v.quality || "720p", credits: v.credits ?? null,
    actualDuration: v.actualDuration, width: v.width, height: v.height,
    attempt: isActive(v) ? (v.attempts || []).length + 1 : (v.attempts || []).length || 1, maxAttempts: 1 + s.autoRetries,
    references: hideAll(v.references), previousVideoId: v.previousVideoId,
    typicalSeconds: v.typicalSeconds, timestamps: v.timestamps,
    videoUrl: expired ? null : hide(v.videoUrl), expired, expiresAt,
    error: v.status === "failed" ? `The ${MODELS[modelOf(v)].kind} couldn't be made.` : null,
  };
}

module.exports = { userView };
