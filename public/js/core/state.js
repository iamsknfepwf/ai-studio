// What the page knows right now, and the page elements it uses.
import { MODELS, $ } from "./format.js";
import { httpApi } from "./api.js";

let M = MODELS.studio; // the model picked right now
const pickModel = (id) => { M = MODELS[id] || MODELS.studio; };


// ───────── state ─────────
const state = {
  api: httpApi,
  videos: [],
  filter: "all",
  search: "",
  quality: M.defaultQuality,
  planKey: null,
  picked: false,     // the customer chose a model themselves
  hadChoices: false, // they were here before
  ratio: M.defaultRatio,
  duration: M.duration.default,
  refs: { image: [], video: [], audio: [] },
  continueFrom: null,
  me: null,
  generating: false,
  skipMentionCheck: false,
};
const subs = new Map(); // video id -> unsubscribe

// ───────── elements ─────────
const els = {
  gallery: $("#gallery"), empty: $("#emptyState"), noResults: $("#noResults"), ideas: $("#ideas"),
  prompt: $("#prompt"), hl: $("#promptHl"), menu: $("#mentionMenu"),
  refs: $("#refs"), fileInput: $("#fileInput"), composer: $("#composer"),
  bgBtn: $("#bgBtn"), modelBtn: $("#modelBtn"), modelPop: $("#modelPop"), modelLabel: $("#modelLabel"),
  ratioBtn: $("#ratioBtn"), ratioPop: $("#ratioPop"), ratioIcon: $("#ratioIcon"), ratioLabel: $("#ratioLabel"),
  durBtn: $("#durBtn"), durPop: $("#durPop"), durLabel: $("#durLabel"), durValue: $("#durValue"),
  durRange: $("#durRange"), durPresets: $("#durPresets"),
  estimate: $("#estimate"), generate: $("#generateBtn"), hint: $("#composerHint"),
  continueBar: $("#continueBar"), continueThumb: $("#continueThumb"),
  modal: $("#modal"), balance: $("#balanceValue"), search: $("#search"),
};

export { pickModel, M, state, subs, els };
