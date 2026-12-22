// Page: Top-up planner.
import { DAY, API_PER_CREDIT, esc, now, n0, money, fmtDT, fmtDate, fmtTime, startOfDay, ICONS } from "../core/format.js";
import { state, stats, removedName } from "../core/state.js";
import { lineChart, chartPanel, charts } from "../ui/charts.js";
import { userCell, tile, getPlan, usdFor, planText } from "../ui/parts.js";

// ═════════ Pages ═════════
function renderPlan() {
  const d = state.data, p = getPlan(d), [cls, head, why] = planText(p);
  charts.length = 0;
  const chart = p.perDay > 0 && p.missing;
  if (chart) {
    const len = Math.min(60, Math.max(7, Math.ceil(p.daysLeft) + 3)), t0 = startOfDay(now());
    const rows = () => Array.from({ length: len }, (_, i) => ({ day: t0 + i * DAY, left: Math.max(0, p.balance - p.perDay * i) }));
    charts.push({ id: "chPlan", draw: (el) => lineChart(el, rows(), "left", "var(--c-credit)", "Estimated credits left"), rows, cols: [{ key: "left", label: "Estimated credits left" }] });
  }
  const sales = [...(d.sales || [])].sort((a, b) => b.at - a.at);
  const byId = (id) => d.users.find((u) => u.id === id) || { id, name: removedName(id), email: "" };
  const rows = [...p.customers].sort((a, b) => b.needed - a.needed);
  return `
    <section class="panel hero-tile">
      <div class="alert ${cls}">${cls === "ok" ? ICONS.ok : ICONS.warn}<div><b style="font-size:16px">${esc(head)}</b><br>${esc(why)}</div></div>
      <div class="d-actions" style="margin-top:14px">
        ${p.missing ? `<a class="btn primary" href="https://beatapi.io/dashboard/billing" target="_blank" rel="noopener">Top up on BeatAPI</a>` : ""}
        <button class="btn" id="addTopup">I topped up: record it</button>
        <button class="btn" id="refreshBal">${ICONS.refresh}Refresh balance</button>
      </div>
    </section>
    <div class="grid g-4">
      ${tile("BeatAPI balance", `${n0(p.balance)}<small>credits</small>`, `worth ${usdFor(p.balance)}`)}
      ${tile("Needed for what you sold", `${n0(p.needed)}<small>credits</small>`, p.needed ? "at most, if customers use every credit" : "no customer has credits")}
      ${tile("Missing", p.missing ? `${n0(p.missing)}<small>credits</small>` : "0", p.missing ? `≈ ${usdFor(p.missing)} to cover everything sold` : "fully covered")}
      ${tile("Used per day", p.perDay ? `${n0(p.perDay)}<small>credits</small>` : "—", p.perDay ? `${n0(p.sample)} made in the last ${p.days < 1.5 ? "day" : Math.round(p.days) + " days"}${p.sample < 10 ? ", rough estimate" : ""}` : "nothing made in the last 7 days")}
    </div>
    ${chart ? chartPanel("chPlan", "When credits run out", `Estimate: ${n0(p.perDay)} credits a day, without a top-up`) : ""}
    <section class="panel">
      <div class="panel-head"><div><h3>Customers with credits</h3><p>1 customer credit needs at most ${API_PER_CREDIT} API credits</p></div></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Customer</th><th class="num">Credits left</th><th class="num">API credits needed</th><th class="num">Ends</th></tr></thead>
      <tbody>${rows.length ? rows.map((u) => `<tr class="clickable" data-user="${esc(u.id)}"><td>${userCell(byId(u.id))}</td><td class="num">${n0(u.left)}</td><td class="num">${n0(u.needed)}</td><td class="num">${u.endsAt == null ? "No time limit" : esc(fmtDT(u.endsAt, false))}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="4">No customer has credits. Give some under Users.</td></tr>`}</tbody></table></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>Sales</h3><p>${n0(sales.length)} sale${sales.length === 1 ? "" : "s"}, ${money(sales.reduce((s, x) => s + x.usd, 0))} in total. Profit is before payment fees.</p></div></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Customer</th><th>Sold</th><th class="num">Paid</th><th class="num">Est. credit cost</th><th class="num">Est. profit</th><th>Note</th></tr></thead>
      <tbody>${sales.length ? sales.map((x) => { const most = x.type === "credits", cost = (most ? x.credits * API_PER_CREDIT : x.videos * x.seconds * 6) * stats().costPerCredit; return `<tr><td class="when">${esc(fmtDate(x.at))}<small>${esc(fmtTime(x.at))}</small></td><td>${esc(byId(x.userId).name)}</td><td>${most ? `${n0(x.credits)} credits, ${esc(x.length || `${x.days} days`)}` : `${n0(x.videos)} videos of ${x.seconds}s`}</td><td class="num">${money(x.usd)}</td><td class="num">${most ? "max " : ""}${money(cost)}</td><td class="num">${most ? "min " : ""}${money(x.usd - cost)}</td><td class="dim">${esc(x.note || "")}</td></tr>`; }).join("") : `<tr class="empty-row"><td colspan="7">No sales recorded yet.</td></tr>`}</tbody></table></div>
    </section>`;
}

export { renderPlan };
