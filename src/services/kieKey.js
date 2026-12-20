// The kie.ai key. The first one comes from Render (KIE_API_KEY); one saved in the admin panel replaces it.
const store = require("../storage");
const kie = require("../kie");
const { httpErr } = require("../lib/http");
const { seal, unseal } = require("../lib/security");

let loaded = false;
async function loadKieKey() {
  if (loaded) return;
  const saved = await store.getJSON("kieKey"), key = saved && unseal(saved.sealed);
  if (saved && !key) console.warn("⚠ the saved kie.ai key can't be opened (SESSION_SECRET changed?); using the one from Render");
  kie.setKey(key || null); loaded = true;
}
async function changeKieKey(key) {
  if (!/^[\w-]{16,120}$/.test(key)) throw httpErr(400, "That doesn't look like a kie.ai key. Copy the whole key and try again");
  // A running task can only be followed with the key that started it.
  if ((await store.activeIds()).length) throw httpErr(409, "Something is being generated right now. Pause generation, wait until it's finished, then change the key");
  let balance;
  try { balance = await kie.testKey(key); }
  catch (e) { throw httpErr(400, [401, 403].includes(Number(e.code)) ? "kie.ai doesn't accept this key" : "Couldn't check this key with kie.ai. Nothing was changed; try again"); }
  await store.setJSON("kieKey", { sealed: seal(key) });
  kie.setKey(key); loaded = true;
  return balance;
}

module.exports = { loadKieKey, changeKieKey };
