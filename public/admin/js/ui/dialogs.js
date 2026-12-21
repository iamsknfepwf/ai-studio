// Pop-up forms: give credits, change credits, add user, password, top-up.
import { D, fmtWhen, serverNow, clockSkewMs, API_PER_CREDIT, hasCredits, $, $$, esc, n0, money, fmtDT, toast } from "../core/format.js";
import { state, stats } from "../core/state.js";
import { rerender } from "../router.js";

// ═════════ Dialogs ═════════
function openDialog(html, onSubmit) {
  const form = $("#dialogForm");
  form.innerHTML = html;
  $("#dialog").hidden = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector("[type=submit]"); if (btn) btn.disabled = true;
    try { await onSubmit(new FormData(form)); closeDialog(); }
    catch (err) { toast(err.message || "Couldn't save", "err"); if (btn) btn.disabled = false; }
  };
  setTimeout(() => form.querySelector("input:not([type=hidden]), select")?.focus(), 30);
}
function closeDialog() { $("#dialog").hidden = true; $("#dialogForm").innerHTML = ""; clearInterval(tick); }
let tick = null;
$("#dialog").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeDialog(); });

// "How long": ready buttons, amount + unit, or an exact end in the admin's own time zone.
// The preview shows when they end if you press the button now; the server counts from the moment it saves.
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
// Shown only when this computer's clock is more than 5 s off; all times here already use the server's clock.
const clockNote = () => Math.abs(clockSkewMs()) > 5000 ? `<br><small style="color:var(--warn)">Your computer's clock is ${D.timeLeft(Math.abs(clockSkewMs()))} ${clockSkewMs() < 0 ? "fast" : "slow"}. Times here use the server's correct clock.</small>` : "";
function durationFields(p, amount, unit) {
  return `<div class="form-row"><label for="${p}Amount">Credits last for</label>
      <div class="quick" id="${p}Presets">${D.PRESETS.map(([a, u]) => `<button type="button" data-dur="${a}|${u}">${D.describe(a, u)}</button>`).join("")}</div>
      <div class="dur-row"><input class="field" id="${p}Amount" name="amount" type="number" min="1" step="1" value="${amount}"><select class="select" id="${p}Unit" name="unit" aria-label="Unit">${Object.keys(D.UNITS).map((k) => `<option value="${k}" ${k === unit ? "selected" : ""}>${k}</option>`).join("")}</select></div>
      <details class="exact" id="${p}Exact"><summary>Or choose an exact end date and time</summary><input class="field" id="${p}End" name="endsAt" type="datetime-local" step="1"><small>Your time zone: ${esc(zone())}</small></details></div>
    <div class="preview-line" id="${p}Ends"></div>`;
}
function wireDuration(p) {
  const amt = $("#" + p + "Amount"), unit = $("#" + p + "Unit"), end = $("#" + p + "End");
  const ends = () => end.value ? new Date(end.value).getTime() : D.addDuration(serverNow(), Math.max(1, parseInt(amt.value, 10) || 1), unit.value);
  const show = () => {
    const e = ends(), ms = e - serverNow(), bad = !(ms >= D.MIN_MS && ms <= D.MAX_MS);
    $$(`#${p}Presets button`).forEach((b) => b.classList.toggle("is-on", !end.value && b.dataset.dur === `${amt.value}|${unit.value}`));
    $("#" + p + "Ends").innerHTML = bad ? `<b style="color:var(--danger)">Must end between 1 minute and 2 years from now</b>` : `Ends <b>${esc(fmtWhen(e))}</b> · in ${esc(D.timeLeft(ms))} · counted from the moment you press the button` + clockNote();
  };
  $("#" + p + "Presets").addEventListener("click", (e) => { const b = e.target.closest("[data-dur]"); if (!b) return; const [a, u] = b.dataset.dur.split("|"); amt.value = a; unit.value = u; end.value = ""; $("#" + p + "Exact").open = false; show(); });
  [amt, unit, end].forEach((x) => x.addEventListener("input", show)); unit.addEventListener("change", show);
  clearInterval(tick); tick = setInterval(show, 1000); show();
}
// What the server gets: an exact end if one was chosen, else amount + unit
const readDuration = (fd) => fd.get("endsAt") ? { endsAt: new Date(fd.get("endsAt")).getTime() } : { amount: Number(fd.get("amount")), unit: String(fd.get("unit")) };

function weekDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u) return;
  const st = state.data.settings, s = stats();
  openDialog(`
    <h3>${u.credits ? "Renew" : "Give"} credits: ${esc(u.name)}</h3>
    <p>${hasCredits(u) && u.credits.left ? `<b>The ${n0(u.credits.left)} credits they have left will be lost</b>: this starts fresh now. To keep them, use "Change credits" instead.` : "They start now."}</p>
    <div class="form-row"><label for="wkCredits">Credits</label><input class="field" id="wkCredits" name="credits" type="number" min="1" max="1000000" step="1" required value="${st.packageCredits}"></div>
    ${durationFields("wk", st.packageAmount, st.packageUnit)}
    <div class="form-row"><label for="wkUsd">Amount paid (USD)</label><input class="field" id="wkUsd" name="usd" type="number" min="0" step="0.01" required value="${st.packageUsd}"></div>
    <div class="preview-line" id="wkPreview"></div>
    <div class="form-row"><label for="wkNote">Note (optional)</label><input class="field" id="wkNote" name="note" maxlength="140"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Start now</button></div>`,
    async (fd) => {
      state.data = await state.api.startCredits(uid, { credits: Number(fd.get("credits")), ...readDuration(fd), usd: parseFloat(fd.get("usd")), note: String(fd.get("note") || "").trim() });
      toast(`${u.name} has ${n0(fd.get("credits"))} credits`, "ok"); rerender();
    });
  const upd = () => {
    const c = parseInt($("#wkCredits").value, 10) || 0, paid = parseFloat($("#wkUsd").value) || 0, cost = c * API_PER_CREDIT * s.costPerCredit;
    $("#wkPreview").innerHTML = `Costs you at most <b>${money(cost)}</b> (${n0(c * API_PER_CREDIT)} kie.ai credits) · profit at least <b${paid < cost ? ' style="color:var(--danger)"' : ""}>${money(paid - cost)}</b>`;
  };
  ["wkCredits", "wkUsd"].forEach((id) => $("#" + id).addEventListener("input", upd)); upd();
  wireDuration("wk");
}
const forInput = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 19);
function adjustDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u?.credits) return;
  const c = u.credits, real = Math.max(0, c.credits - c.used), end0 = forInput(c.endsAt);
  openDialog(`
    <h3>Change credits: ${esc(u.name)}</h3><p>${n0(real)} left, ${c.expired ? "ended" : "valid until"} ${esc(fmtDT(c.endsAt, false))}.</p>
    <div class="seg" id="adMode"><button type="button" data-v="add" class="is-on">Add</button><button type="button" data-v="remove">Remove</button><button type="button" data-v="set">Set exactly</button></div>
    <input type="hidden" name="mode" value="add">
    <div class="form-row"><label for="adAmt">Credits</label><input class="field" id="adAmt" name="amount" type="number" step="1" min="0" max="1000000" placeholder="leave empty to change only the date">
      <div class="quick">${[100, 500, 1000, 5000, 12000].map((n) => `<button type="button" data-q="${n}">${n0(n)}</button>`).join("")}</div></div>
    <div class="preview-line" id="adPreview"></div>
    <div class="form-row"><label for="adEnd">Ends (your time zone: ${esc(zone())})</label><input class="field" id="adEnd" name="end" type="datetime-local" step="1" required value="${end0}">
      <div class="quick" id="adEndQuick"><button type="button" data-from="end" data-add="3600000">+1 hour</button><button type="button" data-from="end" data-add="86400000">+24 hours</button><button type="button" data-from="now" data-add="86400000">24 hours from now</button><button type="button" data-from="now" data-add="60000">End in 1 minute</button></div><small id="adEndLeft"></small></div>
    <div class="form-row"><label for="adNote">Note (optional)</label><input class="field" id="adNote" name="note" maxlength="140"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>`,
    async (fd) => {
      const change = { mode: fd.get("mode"), amount: fd.get("amount") === "" ? null : Number(fd.get("amount")), note: String(fd.get("note") || "").trim() };
      if (fd.get("end") !== end0) change.endsAt = new Date(fd.get("end")).getTime();
      if (change.amount == null && !change.endsAt) throw new Error("Nothing changed yet");
      state.data = await state.api.adjustCredits(uid, change);
      toast(`${u.name} now has ${n0(state.data.users.find((x) => x.id === uid).credits.left)} credits`, "ok"); rerender();
    });
  const form = $("#dialogForm"), amt = $("#adAmt"), mode = form.querySelector("[name=mode]");
  const upd = () => {
    const a = Math.max(0, parseInt(amt.value, 10) || 0), m = mode.value, after = amt.value === "" ? real : m === "set" ? a : m === "add" ? real + a : real - a;
    $("#adPreview").innerHTML = `<b>${n0(real)}</b> → <b${after < 0 ? ' style="color:var(--danger)"' : ""}>${n0(after)}</b> credits`;
  };
  $("#adMode").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (!b) return; $$("#adMode button").forEach((x) => x.classList.toggle("is-on", x === b)); mode.value = b.dataset.v; upd(); });
  form.querySelector(".quick").addEventListener("click", (e) => { const q = e.target.closest("[data-q]"); if (q) { amt.value = q.dataset.q; upd(); } });
  amt.addEventListener("input", upd); upd();
  const endIn = $("#adEnd"), left = () => { const e = new Date(endIn.value).getTime(); $("#adEndLeft").textContent = Number.isFinite(e) ? (e > serverNow() ? `Ends ${fmtWhen(e)} · in ${D.timeLeft(e - serverNow())}` : "That moment has already passed") : ""; };
  $("#adEndQuick").addEventListener("click", (e) => { const b = e.target.closest("[data-add]"); if (!b) return; const base = b.dataset.from === "now" ? serverNow() : Math.max(serverNow(), new Date(endIn.value).getTime() || c.endsAt); endIn.value = forInput(base + Number(b.dataset.add)); left(); });
  endIn.addEventListener("input", left); clearInterval(tick); tick = setInterval(left, 1000); left();
}
function addUserDialog() {
  openDialog(`
    <h3>Add user</h3><p>You can give credits now or later.</p>
    <div class="form-row"><label for="nuName">Name</label><input class="field" id="nuName" name="name" required maxlength="80"></div>
    <div class="form-row"><label for="nuEmail">Email</label><input class="field" id="nuEmail" name="email" type="email" required maxlength="120"></div>
    <div class="form-row"><label for="nuPass">Password</label><input class="field" id="nuPass" name="password" type="text" minlength="6" required value="${esc(randomPassword())}"><small>They sign in with their email and this password. Send it to them.</small></div>
    <div class="form-row"><label for="nuCredits">Credits (0 = none yet)</label><input class="field" id="nuCredits" name="credits" type="number" min="0" max="1000000" step="1" value="0" required><small>Your package: ${n0(state.data.settings.packageCredits)}</small></div>
    ${durationFields("nu", state.data.settings.packageAmount, state.data.settings.packageUnit)}
    <div class="form-row"><label for="nuUsd">Amount paid (USD)</label><input class="field" id="nuUsd" name="usd" type="number" min="0" step="0.01" value="0" required></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Add user</button></div>`,
    async (fd) => {
      state.data = await state.api.addUser({ name: String(fd.get("name")).trim(), email: String(fd.get("email")).trim(), password: String(fd.get("password")), credits: Number(fd.get("credits")), ...readDuration(fd), usd: parseFloat(fd.get("usd")) });
      toast("User added", "ok"); rerender();
    });
  wireDuration("nu");
}
function randomPassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const a = new Uint32Array(10); crypto.getRandomValues(a);
  return [...a].map((n) => chars[n % chars.length]).join("");
}
function passwordDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u) return;
  openDialog(`
    <h3>New password for ${esc(u.name)}</h3><p>They'll be signed out everywhere and must use the new password.</p>
    <div class="form-row"><label for="pwNew">New password</label><input class="field" id="pwNew" name="password" type="text" minlength="6" required value="${esc(randomPassword())}"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save password</button></div>`,
    async (fd) => { state.data = await state.api.setPassword(uid, String(fd.get("password"))); toast("Password changed", "ok"); rerender(); });
}
function editUserDialog(uid) {
  const u = state.data.users.find((x) => x.id === uid); if (!u) return;
  openDialog(`
    <h3>Edit ${esc(u.name)}</h3><p>Their credits and videos stay the same. If you change the email, they sign in with the new one.</p>
    <div class="form-row"><label for="euName">Name</label><input class="field" id="euName" name="name" required maxlength="80" value="${esc(u.name)}"></div>
    <div class="form-row"><label for="euEmail">Email</label><input class="field" id="euEmail" name="email" type="email" required maxlength="120" value="${esc(u.email)}"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>`,
    async (fd) => { state.data = await state.api.editUser(uid, { name: String(fd.get("name")).trim(), email: String(fd.get("email")).trim() }); toast("Saved", "ok"); rerender(); });
}
function adminPasswordDialog() {
  openDialog(`
    <h3>Change the admin password</h3><p>Write the new one down before you save.</p>
    <div class="form-row"><label for="apOld">Password now</label><input class="field" id="apOld" name="current" type="password" autocomplete="current-password" required></div>
    <div class="form-row"><label for="apNew">New password</label><input class="field" id="apNew" name="next" type="text" autocomplete="off" minlength="10" required><small>At least 10 characters</small></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Change password</button></div>`,
    async (fd) => { state.data = await state.api.changePassword(String(fd.get("current")), String(fd.get("next"))); toast("Admin password changed", "ok"); rerender(); });
}
function kieKeyDialog() {
  openDialog(`
    <h3>Change the kie.ai key</h3><p>We check the key with kie.ai first. If it doesn't work, nothing changes.</p>
    <div class="form-row"><label for="kkNew">New key</label><input class="field" id="kkNew" name="key" type="password" autocomplete="off" required></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Check and save</button></div>`,
    async (fd) => { state.data = await state.api.changeKieKey(String(fd.get("key")).trim()); toast("New key is working", "ok"); rerender(); });
}
function topupDialog() {
  openDialog(`
    <h3>Record a kie.ai top-up</h3><p>After buying credits on kie.ai, record it here so your costs stay accurate.</p>
    <div class="form-row"><label for="tuCredits">Credits bought</label><input class="field" id="tuCredits" name="credits" type="number" min="1" step="1" required placeholder="e.g. 20000"></div>
    <div class="form-row"><label for="tuUsd">Amount paid (USD)</label><input class="field" id="tuUsd" name="usd" type="number" min="0" step="0.01" required placeholder="e.g. 100"><small id="tuRate"></small></div>
    <div class="form-row"><label for="tuNote">Note (optional)</label><input class="field" id="tuNote" name="note" maxlength="140" placeholder="e.g. Invoice #1234"></div>
    <div class="form-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Record top-up</button></div>`,
    async (fd) => {
      state.data = await state.api.recordTopup({ credits: parseInt(fd.get("credits"), 10), usd: parseFloat(fd.get("usd")), note: String(fd.get("note") || "").trim() });
      toast("Top-up recorded", "ok"); rerender();
    });
  const upd = () => { const c = parseFloat($("#tuCredits").value), u = parseFloat($("#tuUsd").value); $("#tuRate").textContent = c > 0 && u >= 0 ? `${money(u / c)} per credit` : ""; };
  $("#tuCredits").addEventListener("input", upd); $("#tuUsd").addEventListener("input", upd);
}

export { closeDialog, weekDialog, adjustDialog, addUserDialog, passwordDialog, editUserDialog, adminPasswordDialog, kieKeyDialog, topupDialog };
