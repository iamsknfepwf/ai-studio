// The customer's credits and the price of what is selected.
import { quote, now } from "./format.js";
import { M, state } from "./state.js";

// ───────── credits ─────────
// The server takes credits off when something starts and returns them if it fails.
const creditsEnded = () => !!state.me?.creditsEndAt && (state.me.creditsExpired || now() >= state.me.creditsEndAt);
const creditsLeft = () => (!state.me || creditsEnded() ? 0 : state.me.creditsLeft);
function price() {
  const secs = state.refs.video.map((r) => r.seconds ?? r.duration ?? 0);
  return quote({ model: M.id, quality: state.quality, duration: state.duration, images: state.refs.image.length, videoSeconds: secs });
}

export { creditsEnded, creditsLeft, price };
