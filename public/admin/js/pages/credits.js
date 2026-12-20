// Page: kie.ai credits.
import { DAY, esc, now, n0, money, fmtDT, fmtDate, fmtTime, ICONS } from "../core/format.js";
import { state, stats, creditsPerDay } from "../core/state.js";
import { lineChart, chartPanel, charts } from "../ui/charts.js";
import { userCell, tile } from "../ui/parts.js";

function renderCredits() {
  const d = state.data, s = stats();
  const diff = d.kie.balance - s.expectedBalance;
  charts.length = 0;
  charts.push({ id: "chCredits30", draw: (el) => lineChart(el, creditsPerDay(30), "credits", "var(--c-credit)", "kie.ai credits used"), rows: () => creditsPerDay(30), cols: [{ key: "credits", label: "Credits used" }] });
  const byUser = d.users.map((u) => {
    const list = d.videos.filter((v) => v.userId === u.id && v.timestamps.requestedAt >= now() - 30 * DAY);
    const c = list.reduce((t, v) => t + (v.kie?.creditsConsumed || 0), 0);
    return { u, c, n: list.filter((v) => v.status === "completed").length };
  }).filter((x) => x.c > 0).sort((a, b) => b.c - a.c);
  return `
    ${d.kie.balance < d.settings.lowBalanceAlert ? `<div class="alert bad">${ICONS.warn}<div><b>Low balance.</b> Top up on kie.ai, then record the top-up here so costs stay accurate.</div></div>` : ""}
    <div class="grid g-4">
      <div class="tile hero-tile">
        <div class="tile-label">kie.ai balance</div>
        <div class="tile-value">${n0(d.kie.balance)}<small>credits</small></div>
        <div class="tile-foot">worth ${money(d.kie.balance * s.costPerCredit)}</div>
      </div>
      ${tile("Used today", n0(s.creditsToday), `${money(s.creditsToday * s.costPerCredit)}`)}
      ${tile("Used, 7 days", n0(s.credits7), `${n0(s.perDay7)} per day · ${money(s.credits7 * s.costPerCredit)}`)}
      ${tile("Runway", s.daysLeft == null ? "—" : `${Math.floor(s.daysLeft)}<small>days</small>`, "at the last 7 days' pace")}
    </div>
    <div class="grid g-21">
      ${chartPanel("chCredits30", "Credits used per day", "Last 30 days, by completion date")}
      <section class="panel">
        <div class="panel-head"><div><h3>Reconciliation</h3><p>Do our records match kie.ai?</p></div></div>
        <dl class="kv">
          <dt>Credits bought (top-ups)</dt><dd>${n0(s.totalTopupCredits)}</dd>
          <dt>Used by tracked videos</dt><dd>− ${n0(s.allUsed)}</dd>
          <dt>Expected balance</dt><dd>${n0(s.expectedBalance)}</dd>
          <dt>kie.ai reports</dt><dd>${n0(d.kie.balance)}</dd>
          <dt>Difference</dt><dd style="color:${diff === 0 ? "#53c556" : "var(--warn)"}">${diff > 0 ? "+" : ""}${n0(diff)}</dd>
        </dl>
        <div style="margin-top:14px">${diff === 0
          ? `<div class="alert ok">${ICONS.ok}<div><b>Matches.</b> Every credit kie.ai charged is linked to a tracked video.</div></div>`
          : `<div class="alert warn">${ICONS.warn}<div><b>Doesn't match by ${n0(Math.abs(diff))} credits.</b> ${diff < 0 ? "kie.ai charged more than our videos account for: check for untracked usage of the API key or missing top-ups." : "A top-up may not be recorded here yet."}</div></div>`}</div>
        <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn sm" id="refreshBal">${ICONS.refresh}Refresh from kie.ai</button>
          <span class="tile-foot" style="align-self:center">Checked ${esc(fmtDT(d.kie.checkedAt))}</span>
        </div>
      </section>
    </div>
    <div class="grid g-2">
      <section class="panel">
        <div class="panel-head"><div><h3>Top-ups</h3><p>Credits you bought on kie.ai, and what you paid</p></div><span class="spacer"></span><button class="btn sm primary" id="addTopup">${ICONS.plus}Record top-up</button></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th class="num">Credits</th><th class="num">Paid</th><th class="num">Per credit</th><th>Note</th></tr></thead>
        <tbody>${[...d.topups].sort((a, b) => b.at - a.at).map((t) => `<tr><td class="when">${esc(fmtDate(t.at))}<small>${esc(fmtTime(t.at))}</small></td><td class="num">${n0(t.credits)}</td><td class="num">${money(t.usd)}</td><td class="num">${money(t.usd / t.credits)}</td><td class="dim">${esc(t.note || "")}</td></tr>`).join("")}</tbody></table></div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h3>Usage by user</h3><p>Last 30 days</p></div></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>User</th><th class="num">Made</th><th class="num">kie.ai credits</th><th class="num">Cost</th></tr></thead>
        <tbody>${byUser.length ? byUser.map((x) => `<tr class="clickable" data-user="${esc(x.u.id)}"><td>${userCell(x.u)}</td><td class="num">${n0(x.n)}</td><td class="num">${n0(x.c)}</td><td class="num">${money(x.c * s.costPerCredit)}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="4">No usage yet.</td></tr>`}</tbody></table></div>
      </section>
    </div>`;
}

export { renderCredits };
