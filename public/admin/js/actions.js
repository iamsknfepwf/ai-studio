// What happens when something on the page is clicked or typed.
import { $, $$, n0, toast } from "./core/format.js";
import { state } from "./core/state.js";
import { updateVideoTable, exportCsv } from "./pages/videos.js";
import { filteredUsers, usersTable } from "./pages/users.js";
import { closeDrawer, showVideo, showUser } from "./ui/drawer.js";
import { siteForm, readSite, updatePreview } from "./pages/site.js";
import { modelsForm, readModels, updateMargin } from "./pages/models.js";
import { closeDialog, quickLimit, weekDialog, adjustDialog, addUserDialog, passwordDialog, editUserDialog, adminPasswordDialog, kieKeyDialog, topupDialog } from "./ui/dialogs.js";
import { rerender } from "./router.js";

async function save(changes, done) {
  try { state.data = await state.api.saveSettings(changes); } catch (err) { return toast(err.message, "err"); }
  toast(done, "ok"); rerender();
}
// "Unsaved changes" next to the Save button
const dirty = () => $(".save-bar")?.classList.add("is-dirty");
document.addEventListener("input", (e) => {
  if (e.target.closest("#page .panel")) dirty();
  if (e.target.matches("[data-rate]")) updateMargin(e.target);
  if (e.target.matches("[data-site]")) updatePreview();
  if (e.target.id === "vSearch") { state.vf.q = e.target.value; updateVideoTable(); }
  if (e.target.id === "uSearch") { state.uf.q = e.target.value; $("#uTable").innerHTML = usersTable(filteredUsers()); }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "vStatus") { state.vf.status = e.target.value; updateVideoTable(); }
  if (e.target.id === "vUser") { state.vf.user = e.target.value; updateVideoTable(); }
});
document.addEventListener("click", async (e) => {
  const seg = e.target.closest("[data-seg] button");
  if (seg) {
    const which = seg.parentElement.dataset.seg, v = seg.dataset.v;
    if (which === "vrange") { state.vf.range = v; $$("button", seg.parentElement).forEach((b) => b.classList.toggle("is-on", b === seg)); updateVideoTable(); }
    if (which === "ustatus") { state.uf.status = v; $$("button", seg.parentElement).forEach((b) => b.classList.toggle("is-on", b === seg)); $("#uTable").innerHTML = usersTable(filteredUsers()); }
    if (which === "atype") { state.af.type = v; rerender(); }
    return;
  }
  const wk = e.target.closest("[data-week]"); if (wk) { e.stopPropagation(); return weekDialog(wk.dataset.week); }
  const adj = e.target.closest("[data-adjust]"); if (adj) { e.stopPropagation(); return adjustDialog(adj.dataset.adjust); }
  const lm = e.target.closest("[data-limit]");
  if (lm) return quickLimit(lm.dataset.limit, { limit: { amount: 24, unit: "hours" } }, "24 hours started now");
  const nl = e.target.closest("[data-nolimit]");
  if (nl) { if (!confirm("Remove the time limit? The credits will stay until they are used.")) return; return quickLimit(nl.dataset.nolimit, { noLimit: true }, "Time limit removed"); }
  const ec = e.target.closest("[data-endcredits]");
  if (ec) {
    const u = state.data.users.find((x) => x.id === ec.dataset.endcredits);
    if (!confirm(`End ${u.name}'s credits now? They can't use the ${n0(u.credits.left)} they have left.`)) return;
    try { state.data = await state.api.endCredits(u.id); } catch (err) { return toast(err.message, "err"); }
    toast("Credits ended", "ok"); return rerender();
  }
  const sw = e.target.closest("#siteTheme [data-theme]");
  if (sw) { $$("#siteTheme button").forEach((b) => { b.classList.toggle("is-on", b === sw); b.setAttribute("aria-pressed", b === sw); }); dirty(); return updatePreview(); }
  const eu = e.target.closest("[data-edit-user]"); if (eu) return editUserDialog(eu.dataset.editUser);
  const rm = e.target.closest("[data-remove-user]");
  if (rm) {
    const u = state.data.users.find((x) => x.id === rm.dataset.removeUser);
    if (!confirm(`Remove ${u.name}? They can't sign in any more${u.credits && !u.credits.expired ? ` and lose their ${n0(u.credits.left)} credits` : ""}. This can't be undone.`)) return;
    try { state.data = await state.api.removeUser(u.id); } catch (err) { return toast(err.message, "err"); }
    closeDrawer(); toast(`${u.name} removed`, "ok"); return rerender();
  }
  const pw = e.target.closest("[data-password]"); if (pw) return passwordDialog(pw.dataset.password);
  const blk = e.target.closest("[data-block]");
  if (blk) {
    const u = state.data.users.find((x) => x.id === blk.dataset.block);
    const next = u.status === "blocked" ? "active" : "blocked";
    if (next === "blocked" && !confirm(`Block ${u.name}? They won't be able to create anything.`)) return;
    state.data = await state.api.setUserStatus(u.id, next);
    toast(next === "blocked" ? `${u.name} blocked` : `${u.name} unblocked`, "ok"); return rerender();
  }
  const gb = e.target.closest("[data-giveback]");
  if (gb) {
    const gv = state.data.videos.find((x) => x.id === gb.dataset.giveback), what = `${n0(gv?.credits)} credits`;
    if (!confirm(`Give this user ${what} back? (e.g. the result was unusable)`)) return;
    try { state.data = await state.api.giveBack(gb.dataset.giveback, ""); } catch (err) { return toast(err.message, "err"); }
    toast(`${what} given back`, "ok"); return rerender();
  }
  const cp = e.target.closest("[data-copy]"); if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); return toast("Copied"); }
  const ou = e.target.closest("[data-open-user]"); if (ou) return showUser(ou.dataset.openUser);
  const uv = e.target.closest("[data-user-videos]");
  if (uv) { state.vf = { range: "all", status: "all", user: uv.dataset.userVideos, q: "" }; location.hash = "#/videos"; return; }
  const vrow = e.target.closest("tr[data-video]"); if (vrow) return showVideo(vrow.dataset.video);
  const urow = e.target.closest("tr[data-user]"); if (urow) return showUser(urow.dataset.user);
  const id = e.target.closest("button")?.id;
  if (id === "addUser") addUserDialog();
  if (id === "addTopup") topupDialog();
  if (id === "changeAdminPw") adminPasswordDialog();
  if (id === "changeKieKey") kieKeyDialog();
  if (id === "siteOriginal") { $("#page").innerHTML = siteForm(state.data.defaults.site); dirty(); toast("Defaults loaded. Save to apply"); }
  if (id === "modelsOriginal") { $("#page").innerHTML = modelsForm(state.data.defaults.catalog); dirty(); toast("Defaults loaded. Save to apply"); }
  if (id === "saveSite") save({ site: readSite() }, "Changes published");
  if (id === "saveModels") save(readModels(), "Changes published");
  if (id === "refreshBal" || id === "refreshBal2") { state.data = await state.api.refreshBalance(); toast("Balance refreshed from BeatAPI", "ok"); rerender(); }
  if (id === "exportCsv") exportCsv();
  if (id === "saveSettings") {
    const s = { leadDays: Math.max(0, parseInt($("#setLead").value, 10) || 0), paused: $("#setPaused").checked, lowBalanceAlert: Math.max(0, parseInt($("#setLow").value, 10) || 0), keepMinutes: Math.max(5, parseInt($("#setKeep").value, 10) || 60), autoRetries: Math.min(5, Math.max(0, parseInt($("#setRetries").value, 10) || 0)) };
    Object.assign(s, { packageCredits: parseInt($("#setPkgCredits").value, 10), packageAmount: parseInt($("#setPkgAmount").value, 10), packageUnit: $("#setPkgUnit").value, packageUsd: parseFloat($("#setPkgUsd").value) || 0 });
    save(s, "Settings saved");
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDialog(); closeDrawer(); } });
