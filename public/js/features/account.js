// Sign in, sign out and the credits shown at the top.
import { C, applyRates, applyCatalog, $, fmtDateTime, fmtN, fmtCredits } from "../core/format.js";
import { creditsEnded, creditsLeft } from "../core/credits.js";
import { applySite } from "../core/site.js";
import { sendJSON } from "../core/api.js";
import { M, state, els } from "../core/state.js";
import { setModel } from "./options.js";
import { updateEstimate } from "./generate.js";
import { loadAll } from "../main.js";

// ═════════ Account ═════════
async function refreshMe() {
  try {
    state.me = await state.api.me();
    applyPlan();
    $("#avatarInitial").textContent = (state.me.name || "U").trim().charAt(0).toUpperCase();
    $("#accName").textContent = state.me.name || "";
    $("#accEmail").textContent = state.me.email || "";
  } catch (err) {
    els.balance.textContent = "—";
    if (err.status === 401) showAuth();
  }
  updateEstimate();
}

function applyPlan() {
  const me = state.me;
  els.balance.textContent = fmtCredits(creditsLeft());
  const until = !me.creditsEndAt ? "No credits yet" : `${creditsEnded() ? "Credits ended on" : "Valid until"} ${fmtDateTime(me.creditsEndAt)}`;
  $("#balance").title = `${fmtN(creditsLeft())} credits left. ${until}`;
  $("#accPlan").textContent = until;
  applyRates(me.rates); applyCatalog(me.catalog); applySite(me.site);
  // Redraw the controls only if the models or prices changed
  const models = me.models || ["studio"], key = models.join() + JSON.stringify([me.rates, me.catalog, me.site]);
  if (key === state.planKey) return;
  state.planKey = key;
  const [id, q] = state.savedModel || [M.id, state.quality]; state.savedModel = null;
  setModel(models.includes(id) ? id : models[0] || "studio", q);
}

// Sign in / out (real mode)
function showAuth() {
  $("#auth").hidden = false;
  setTimeout(() => $("#authEmail").focus(), 50);
}
$("#authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#authErr").textContent = "";
  const btn = $(".auth-btn"); btn.disabled = true;
  try {
    await sendJSON("POST", "/login", { email: $("#authEmail").value, password: $("#authPass").value });
    $("#auth").hidden = true; $("#authPass").value = "";
    await loadAll();
  } catch (err) {
    $("#authErr").textContent = err.status === 401 ? "Wrong email or password" : err.message || "Couldn't sign in";
  } finally { btn.disabled = false; }
});
$("#avatar").addEventListener("click", (e) => {
  e.stopPropagation();
  $("#accountMenu").hidden = !$("#accountMenu").hidden;
});
document.addEventListener("click", (e) => { if (!e.target.closest("#accountMenu")) $("#accountMenu").hidden = true; });
$("#signOut").addEventListener("click", async () => {
  await fetch(`${C.apiBase}/logout`, { method: "POST", credentials: "include" }).catch(() => {});
  location.reload();
});

export { refreshMe, showAuth };
