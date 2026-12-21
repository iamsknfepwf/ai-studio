// Page: Users.
import { D, fmtWhen, serverNow, hasCredits, esc, n0, fmtDT, ago, ICONS } from "../core/format.js";
import { state, stats, userStats } from "../core/state.js";
import { charts } from "../ui/charts.js";
import { userCell, tile } from "../ui/parts.js";

function filteredUsers() {
  const q = state.uf.q.trim().toLowerCase();
  return state.data.users.filter((u) => (state.uf.status === "all" || u.status === state.uf.status) && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));
}
function usersTable(list) {
  if (!list.length) return `<div class="table-wrap"><table class="tbl"><tbody><tr class="empty-row"><td>No users match.</td></tr></tbody></table></div>`;
  return `<div class="table-wrap"><table class="tbl"><thead><tr><th>User</th><th class="num">Credits left</th><th class="num">Made</th><th class="num">Failed</th><th class="num">In progress</th><th class="num">kie.ai credits</th><th>Last used</th><th>Status</th><th></th></tr></thead>
    <tbody>${list.map((u) => {
      const us = userStats(u.id);
      return `<tr class="clickable" data-user="${esc(u.id)}">
        <td>${userCell(u)}</td>
        <td class="num"><span class="big-num">${n0(u.credits?.left)}</span><br><small class="dim">${u.credits ? (u.credits.endsAt == null ? "no time limit" : u.credits.expired ? `ended ${esc(fmtWhen(u.credits.endsAt))}` : `<span data-left="${u.credits.endsAt}">${esc(D.timeLeft(u.credits.endsAt - serverNow()))} left</span>`) : "no credits yet"}</small></td>
        <td class="num">${n0(us.ok)}</td>
        <td class="num">${us.failed ? n0(us.failed) : `<span class="dim">0</span>`}</td>
        <td class="num">${us.active ? n0(us.active) : `<span class="dim">0</span>`}</td>
        <td class="num">${n0(us.credits)}</td>
        <td class="dim" title="${esc(fmtDT(us.lastAt))}">${esc(ago(us.lastAt))}</td>
        <td>${u.status === "blocked" ? `<span class="st blocked"><i></i>Blocked</span>` : `<span class="st completed"><i></i>Active</span>`}</td>
        <td><div class="row-actions">${hasCredits(u) ? `<button class="btn sm" data-adjust="${esc(u.id)}">Change credits</button>` : `<button class="btn sm primary" data-week="${esc(u.id)}">${u.credits ? "Renew" : "Give credits"}</button>`}</div></td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}
function renderUsers() {
  charts.length = 0;
  const s = stats(), d = state.data;
  return `
    <div class="grid g-4">
      ${tile("Users", n0(d.users.length), `${n0(d.users.filter((u) => u.status === "active").length)} active · ${n0(d.users.filter((u) => u.status === "blocked").length)} blocked`)}
      ${tile("Customer credits left", n0(s.customerCredits), `${n0(d.users.filter(hasCredits).length)} customer${d.users.filter(hasCredits).length === 1 ? "" : "s"} with credits`)}
      ${tile("kie.ai balance", `${n0(d.kie.balance)}<small>credits</small>`, d.kie.balance >= s.allocatedCredits ? `<span class="up">covers everything sold</span>` : `<span class="down">${n0(s.allocatedCredits - d.kie.balance)} short for everything sold</span>`)}
      ${tile("Made, 30 days", n0(s.m30.ok), `${n0(s.m30.failed)} failed (credits returned)`)}
    </div>
    <div class="toolbar">
      <label class="search-field">${ICONS.search}<input class="field" id="uSearch" placeholder="Search name or email" value="${esc(state.uf.q)}"></label>
      <div class="seg" data-seg="ustatus">${[["all", "All"], ["active", "Active"], ["blocked", "Blocked"]].map(([k, l]) => `<button data-v="${k}" class="${state.uf.status === k ? "is-on" : ""}">${l}</button>`).join("")}</div>
    </div>
    <div id="uTable">${usersTable(filteredUsers())}</div>`;
}

export { filteredUsers, usersTable, renderUsers };
