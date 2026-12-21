// Sign in, live refresh and start.
import { C, D, serverNow, $, esc, ICONS } from "./core/format.js";
import { state } from "./core/state.js";
import { sidebarStatus, rerender, route } from "./router.js";
import "./actions.js";

// ═════════ Init ═════════
async function start() {
  try { state.data = await state.api.load(); }
  catch (err) {
    if (err.status === 401) { $("#auth").hidden = false; setTimeout(() => $("#authPass").focus(), 50); return false; }
    console.error(err); $("#page").innerHTML = `<div class="alert bad">${ICONS.warn}<div><b>Couldn't load admin data.</b> ${esc(err.message)}</div></div>`; return false;
  }
  $("#auth").hidden = true;
  route();
  return true;
}
$("#authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#authErr").textContent = "";
  const r = await fetch(`${C.apiBase}/admin/login`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#authPass").value }) }).catch(() => null);
  if (!r || !r.ok) { const d = r ? await r.json().catch(() => ({})) : {}; $("#authErr").textContent = d.error || "Couldn't sign in"; return; }
  $("#authPass").value = "";
  if (await start()) startLive();
});
$("#adminSignOut").addEventListener("click", async () => {
  await fetch(`${C.apiBase}/admin/logout`, { method: "POST", credentials: "include" }).catch(() => {});
  location.reload();
});
// Countdowns (admin only): every element with data-left="<end time>" ticks each second
setInterval(() => { for (const el of document.querySelectorAll("[data-left]")) el.textContent = D.timeLeft(Number(el.dataset.left) - serverNow()) + (Number(el.dataset.left) > serverNow() ? " left" : ""); }, 1000);
let live = false;
function startLive() {
  if (live) return; live = true;
  // Live: refresh every 15 seconds
  setInterval(async () => {
    if (!$("#dialog").hidden || !state.data) return;
    try { state.data = await state.api.load(); if (["overview", "videos", "plan"].includes(state.page) && !document.activeElement?.matches("input,select")) rerender(); else sidebarStatus(); } catch {}
  }, 15000);
}
async function init() {
  $("#adminSignOut").hidden = false;
  if (await start()) startLive();
}
init();
