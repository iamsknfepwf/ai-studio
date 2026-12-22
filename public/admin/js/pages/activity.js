// Page: Activity log.
import { esc, n0, fmtDate, fmtTime } from "../core/format.js";
import { state } from "../core/state.js";
import { charts } from "../ui/charts.js";

function renderActivity() {
  charts.length = 0;
  const types = [["all", "All"], ["allowance", "Customer credits"], ["users", "Users"], ["videos", "Generations"], ["credits", "BeatAPI"], ["settings", "Settings"]];
  const list = state.data.audit.filter((a) => state.af.type === "all" || a.type === state.af.type);
  return `
    <div class="toolbar"><div class="seg" data-seg="atype">${types.map(([k, l]) => `<button data-v="${k}" class="${state.af.type === k ? "is-on" : ""}">${l}</button>`).join("")}</div><span class="grow"></span><span class="result-count">${n0(list.length)} entries</span></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>When</th><th>Action</th><th>For</th><th>Details</th><th>By</th></tr></thead>
    <tbody>${list.length ? list.map((a) => `<tr><td class="when">${esc(fmtDate(a.at))}<small>${esc(fmtTime(a.at))}</small></td><td>${esc(a.action)}</td><td>${esc(a.target)}</td><td class="dim">${esc(a.detail)}</td><td class="dim">${esc(a.by || "Admin")}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="5">Nothing here yet.</td></tr>`}</tbody></table></div>`;
}

export { renderActivity };
