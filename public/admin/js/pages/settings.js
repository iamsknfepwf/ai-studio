// Page: Settings. Generation, package, alerts, password and key.
import { esc } from "../core/format.js";
import { state } from "../core/state.js";
import { charts } from "../ui/charts.js";

function renderSettings() {
  charts.length = 0;
  const st = state.data.settings;
  return `
    <section class="panel">
      <div class="panel-head"><div><h3>Generation</h3><p>Controls for everyone using the studio</p></div></div>
      <div class="setting"><div class="setting-text"><b>Pause all generation</b><small>Users can still view and download, but can't start new videos. Use during maintenance or if credits run out.</small></div>
        <label class="toggle"><input type="checkbox" id="setPaused" ${st.paused ? "checked" : ""}><span class="switch"></span></label></div>
      <div class="setting"><div class="setting-text"><b>Automatic retries</b><small>If kie.ai fails a video without charging (e.g. a timeout), start it again up to this many times (0–5). Never used when credits were charged or the prompt was rejected.</small></div><input class="field" id="setRetries" type="number" min="0" max="5" value="${st.autoRetries ?? 2}"></div>
      <div class="setting"><div class="setting-text"><b>Keep finished videos for (minutes)</b><small>Users can play and download a video for this long after it's ready; then it shows as expired. You can still open it here for up to 14 days (kie.ai keeps files that long).</small></div><input class="field" id="setKeep" type="number" min="5" max="20160" value="${st.keepMinutes ?? 60}"></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>Your package</h3><p>Pre-filled when you give or renew credits. You can change it for each customer.</p></div></div>
      <div class="setting"><div class="setting-text"><b>Credits</b></div><input class="field" id="setPkgCredits" type="number" min="1" value="${st.packageCredits}"></div>
      <div class="setting"><div class="setting-text"><b>Valid for (days)</b></div><input class="field" id="setPkgDays" type="number" min="1" max="365" value="${st.packageDays}"></div>
      <div class="setting"><div class="setting-text"><b>Price (USD)</b></div><input class="field" id="setPkgUsd" type="number" min="0" step="0.01" value="${st.packageUsd}"></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h3>kie.ai credits</h3><p>Used for estimates and alerts</p></div></div>
      <div class="setting"><div class="setting-text"><b>Low-balance alert</b><small>Warn on the dashboard when the kie.ai balance drops below this many credits.</small></div><input class="field" id="setLow" type="number" min="0" step="100" value="${st.lowBalanceAlert}"></div>
      <div class="setting"><div class="setting-text"><b>Ask for a top-up this early (days)</b><small>How many days before credits run out you want to be warned.</small></div><input class="field" id="setLead" type="number" min="0" max="30" value="${st.leadDays ?? 3}"></div>
    </section>
    <div class="save-bar"><button class="btn primary" id="saveSettings">Save settings</button></div>
    <section class="panel">
      <div class="panel-head"><div><h3>Password and key</h3><p>Each has its own button and is saved at once</p></div></div>
      <div class="setting"><div class="setting-text"><b>Admin password</b><small>Every other browser is signed out when you change it.</small></div><button class="btn" id="changeAdminPw">Change password</button></div>
      <div class="setting"><div class="setting-text"><b>kie.ai key</b><small>${{ configured: "Connected", mock: "Test mode", missing: "Missing" }[state.data.server?.kie] || "Unknown"}${state.data.server?.kieKeyEnd ? `, ends with ${esc(state.data.server.kieKeyEnd)}` : ""}. Customers never see it.</small></div><button class="btn" id="changeKieKey">Change key</button></div>
    </section>`;
}

export { renderSettings };
