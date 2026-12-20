// Page: Overview.
import { n0, money, compact, fmtDur } from "../core/format.js";
import { state, stats, videosPerDay, creditsPerDay } from "../core/state.js";
import { stackedColumns, lineChart, chartPanel, charts } from "../ui/charts.js";
import { tile, alertsHTML } from "../ui/parts.js";
import { videoTable } from "./videos.js";

function renderOverview() {
  const d = state.data, s = stats();
  const delta = s.today.ok - s.yesterday.ok;
  const recent = d.videos.slice(0, 8);
  charts.length = 0;
  charts.push(
    { id: "chVideos", draw: (el) => stackedColumns(el, videosPerDay(14), [{ key: "completed", label: "Completed", color: "var(--c-done)" }, { key: "failed", label: "Failed", color: "var(--c-fail)" }]), rows: () => videosPerDay(14), cols: [{ key: "completed", label: "Completed" }, { key: "failed", label: "Failed" }] },
    { id: "chCredits", draw: (el) => lineChart(el, creditsPerDay(14), "credits", "var(--c-credit)", "kie.ai credits used"), rows: () => creditsPerDay(14), cols: [{ key: "credits", label: "Credits used" }] },
  );
  const balPct = Math.min(100, (d.kie.balance / Math.max(1, s.totalTopupCredits)) * 100);
  return `
    ${alertsHTML(s)}
    <div class="grid g-4">
      <div class="tile hero-tile">
        <div class="tile-label">kie.ai balance</div>
        <div class="tile-value">${compact(d.kie.balance)}<small>credits</small></div>
        <div class="meter ${d.kie.balance < d.settings.lowBalanceAlert ? "bad" : ""}"><span style="width:${balPct}%"></span></div>
        <div class="tile-foot">worth ${money(d.kie.balance * s.costPerCredit)} · ${s.daysLeft != null ? `~${Math.floor(s.daysLeft)} days at current pace` : "no recent usage"}</div>
      </div>
      ${tile("Made today", `${n0(s.today.ok)}<small>completed</small>`, `<span class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "+" : ""}${delta}</span> vs yesterday · ${s.today.failed} failed · ${s.inProgress} in progress`)}
      ${tile("Success rate", s.successRate == null ? "—" : `${(s.successRate * 100).toFixed(1)}%`, `last 30 days · ${n0(s.m30.ok)} of ${n0(s.m30.ok + s.m30.failed)} finished`)}
      ${tile("Avg. waiting time", s.avgTotal7 == null ? "—" : fmtDur(s.avgTotal7), "request → ready, last 7 days")}
    </div>
    <div class="grid g-21">
      ${chartPanel("chVideos", "Made per day", "Last 14 days, by request date", [{ label: "Completed", color: "var(--c-done)" }, { label: "Failed", color: "var(--c-fail)" }])}
      <section class="panel">
        <div class="panel-head"><div><h3>Customer credits vs balance</h3><p>Can kie.ai cover what customers can still use?</p></div></div>
        <dl class="kv" style="margin-bottom:14px">
          <dt>Customer credits left</dt><dd>${n0(s.customerCredits)}</dd>
          <dt>kie.ai credits needed for them</dt><dd>${n0(s.allocatedCredits)}</dd>
          <dt>kie.ai balance</dt><dd>${n0(d.kie.balance)}</dd>
          <dt>Spare after that</dt><dd style="color:${d.kie.balance - s.allocatedCredits < 0 ? "var(--danger)" : "#53c556"}">${n0(d.kie.balance - s.allocatedCredits)}</dd>
        </dl>
        <div class="meter ${s.allocatedCredits > d.kie.balance ? "bad" : ""}"><span style="width:${Math.min(100, (s.allocatedCredits / Math.max(1, d.kie.balance)) * 100)}%"></span></div>
        <div class="tile-foot" style="margin-top:8px">${Math.round((s.allocatedCredits / Math.max(1, d.kie.balance)) * 100)}% of the balance is promised to customers</div>
        <div style="margin-top:16px"><a class="btn sm" href="#/users">Manage credits</a></div>
      </section>
    </div>
    <div class="grid g-21">
      ${chartPanel("chCredits", "kie.ai credits used per day", "Last 14 days, by completion date")}
      <section class="panel">
        <div class="panel-head"><div><h3>Costs</h3><p>From your recorded kie.ai top-ups</p></div></div>
        <dl class="kv">
          <dt>Credits used today</dt><dd>${n0(s.creditsToday)}</dd>
          <dt>Credits used, 30 days</dt><dd>${n0(s.credits30)}</dd>
          <dt>Cost per credit</dt><dd>${money(s.costPerCredit)}</dd>
          <dt>Avg. kie.ai credits each</dt><dd>${n0(s.avgCredits)}</dd>
          <dt>Avg. cost each</dt><dd>${money(s.avgCostPerVideo)}</dd>
          <dt>Spent, 30 days</dt><dd>${money(s.credits30 * s.costPerCredit)}</dd>
        </dl>
      </section>
    </div>
    <section class="panel">
      <div class="panel-head"><div><h3>Latest</h3><p>Click a row for the full timeline</p></div><span class="spacer"></span><a class="link-btn" href="#/videos">See all →</a></div>
      ${videoTable(recent, true)}
    </section>`;
}

export { renderOverview };
