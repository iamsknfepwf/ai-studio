// Shows the right page and refreshes it.
import { applyRates, applyCatalog, $, $$, now, n0, fmtTime, ago, ICONS } from "./core/format.js";
import { state, stats } from "./core/state.js";
import { tipHide, drawCharts } from "./ui/charts.js";
import { getPlan } from "./ui/parts.js";
import { renderPlan } from "./pages/plan.js";
import { renderOverview } from "./pages/overview.js";
import { renderVideos } from "./pages/videos.js";
import { renderUsers } from "./pages/users.js";
import { renderCredits } from "./pages/credits.js";
import { renderActivity } from "./pages/activity.js";
import { renderSite } from "./pages/site.js";
import { renderModels } from "./pages/models.js";
import { renderSettings } from "./pages/settings.js";
import { closeDrawer, drawerFor, showVideo, showUser } from "./ui/drawer.js";

const PAGES = {
  plan: { title: "Top-up planner", sub: () => `Balance checked ${ago(state.data.kie.checkedAt)}`, render: renderPlan },
  overview: { title: "Overview", sub: () => `Updated ${fmtTime(now())}`, render: renderOverview },
  videos: { title: "Generations", sub: () => "Every video and image with exact timings, status and cost", render: renderVideos },
  users: { title: "Users", sub: () => "Customers, their credits and access", render: renderUsers },
  credits: { title: "kie.ai credits", sub: () => `Balance checked ${ago(state.data.kie.checkedAt)}`, render: renderCredits },
  activity: { title: "Activity log", sub: () => "Every admin change, newest first", render: renderActivity },
  settings: { title: "Settings", sub: () => "Generation, package, alerts and security", render: renderSettings },
  site: { title: "Website", sub: () => "Branding, content and interface labels", render: renderSite },
  models: { title: "Models & pricing", sub: () => "Display names, quality labels, pricing and margins", render: renderModels },
};


// ═════════ Router & global handlers ═════════
function setActions() {
  const a = $("#pageActions");
  if (state.page === "videos") a.innerHTML = `<button class="btn sm" id="exportCsv">${ICONS.dl}<span>Export CSV</span></button>`;
  else if (state.page === "users") a.innerHTML = `<button class="btn sm primary" id="addUser">${ICONS.plus}<span>Add user</span></button>`;
  else if (state.page === "credits") a.innerHTML = `<button class="btn sm" id="refreshBal2">${ICONS.refresh}<span>Refresh balance</span></button>`;
  else a.innerHTML = "";
}
function sidebarStatus() {
  const d = state.data, s = stats();
  $("#navActive").textContent = s.inProgress ? s.inProgress : "";
  $("#navCreditAlert").hidden = !(d.kie.balance < d.settings.lowBalanceAlert);
  $("#navPlanAlert").hidden = getPlan(d).status === "ok";
  $("#sideStatus").innerHTML = `<b>kie.ai</b> · ${n0(d.kie.balance)} credits<br>${d.settings.paused ? `<span style="color:var(--warn)">Generation paused</span>` : "Generation on"}`;
}
function rerender() {
  applyRates(state.data.settings.rates); applyCatalog(state.data.settings.catalog);
  $(".brand-name").textContent = state.data.settings.site.name;
  tipHide();
  const p = PAGES[state.page] || PAGES.overview;
  $("#pageTitle").textContent = p.title;
  $("#pageSub").textContent = p.sub();
  $$("#sideNav a").forEach((a) => a.classList.toggle("is-on", a.dataset.page === state.page));
  setActions();
  $("#page").innerHTML = p.render();
  sidebarStatus();
  requestAnimationFrame(drawCharts);
  if (drawerFor) (drawerFor.type === "video" ? showVideo : showUser)(drawerFor.id);
}
function route() {
  const page = (location.hash.match(/^#\/(\w+)/) || [])[1] || "overview";
  state.page = PAGES[page] ? page : "overview";
  closeDrawer();
  $("#side").classList.remove("open");
  rerender();
  window.scrollTo(0, 0);
}
addEventListener("hashchange", route);
addEventListener("scroll", tipHide, { passive: true });
$("#menuBtn").addEventListener("click", () => $("#side").classList.toggle("open"));

export { sidebarStatus, rerender, route };
