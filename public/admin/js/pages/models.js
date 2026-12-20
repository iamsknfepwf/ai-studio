// Page: Models & prices. Names, prices, lengths and on/off.
import { MODELS, BASE, API_PER_CREDIT, $$, esc } from "../core/format.js";
import { state } from "../core/state.js";
import { charts } from "../ui/charts.js";

function modelsForm(catalog) {
  const st = state.data.settings, off = st.modelsOff || [];
  return `
    <div class="alert warn"><div><b>The names are yours to choose.</b> Use your own brand name, like “My Video Pro”. Don't use the name of another company's model: customers would be paying for something they don't get. The sizes (720p, 1080p, 1K, 2K) always show what's really made.</div></div>
    ${Object.values(MODELS).map((m) => {
      const c = catalog[m.id], D = BASE[m.id].duration, per = m.kind === "image" ? "image" : "second";
      return `<section class="panel" data-model-card="${m.id}">
        <div class="model-head"><div><h3>${esc(c.name)}</h3><p>Really is: ${esc(state.data.realNames[m.id])} (only you see this)</p></div>
          <label class="toggle"><span>Customers can use it</span><input type="checkbox" data-model-on="${m.id}" ${off.includes(m.id) ? "" : "checked"}><span class="switch"></span></label></div>
        <div class="form-grid">
          <div class="form-row"><label>Name customers see <span class="must">*</span></label><input class="field" data-cat="name" maxlength="40" value="${esc(c.name)}"></div>
          <div class="form-row"><label>Short description</label><input class="field" data-cat="about" maxlength="80" value="${esc(c.about)}"></div>
          <div class="form-row wide"><label>Price in customer credits, per ${per}</label><div class="price-row">
            ${Object.entries(st.rates[m.id]).map(([k, r]) => { const min = state.data.minRates[m.id][k], extra = k === "image"; return `<div class="price-box"><span>${extra ? "Each uploaded image" : esc(k)}${extra || m.qualities.length < 2 ? "" : `<label class="toggle" title="On / off"><input type="checkbox" data-quality-on="${esc(k)}" ${c.off.includes(k) ? "" : "checked"}><span class="switch"></span></label>`}</span>
              <input class="field" type="number" step="1" min="${min}" max="10000" data-rate="${m.id}|${esc(k)}" value="${r}" aria-label="Price ${esc(k)}"><small>At least ${min}, so you don't lose money</small></div>`; }).join("")}</div></div>
          ${D ? `<div class="form-row"><label>Longest video (seconds)</label><input class="field" type="number" step="1" min="${D.min + 1}" max="${D.max}" data-cat="maxSeconds" value="${c.maxSeconds}"><small>${D.min + 1} to ${D.max}</small></div>
          <div class="form-row"><label>Starting length for new customers (seconds)</label><input class="field" type="number" step="1" min="${D.min}" max="${D.max}" data-cat="defaultSeconds" value="${c.defaultSeconds}"></div>` : ""}
        </div>
      </section>`;
    }).join("")}
    <section class="panel"><div class="setting"><div class="setting-text"><b>First choice for new customers</b><small>The model that's picked when someone opens the site for the first time.</small></div>
      <select class="select" id="setDefaultModel" aria-label="First choice for new customers">${Object.values(MODELS).map((m) => `<option value="${m.id}" ${st.defaultModel === m.id ? "selected" : ""}>${esc(catalog[m.id].name)}</option>`).join("")}</select></div>
      <div class="setting"><div class="setting-text"><small>New prices count for new generations only. 1 customer credit covers at most ${API_PER_CREDIT} kie.ai credits; if kie.ai ever charges more than that, the model switches itself off and the Overview tells you.</small></div></div></section>
    <div class="save-bar"><button class="btn ghost" id="modelsOriginal">Put the original names back</button><button class="btn primary" id="saveModels">Save</button></div>`;
}
function renderModels() { charts.length = 0; return modelsForm(state.data.settings.catalog); }

function readModels() {
  const catalog = {}, rates = {};
  for (const card of $$("[data-model-card]")) {
    const c = (catalog[card.dataset.modelCard] = {});
    $$("[data-cat]", card).forEach((x) => { c[x.dataset.cat] = x.type === "number" ? Number(x.value) : x.value.trim(); });
    c.off = $$("[data-quality-on]", card).filter((x) => !x.checked).map((x) => x.dataset.qualityOn);
  }
  $$("[data-rate]").forEach((x) => { const [m, k] = x.dataset.rate.split("|"); (rates[m] ||= {})[k] = Number(x.value); });
  return { catalog, rates, modelsOff: $$("[data-model-on]").filter((x) => !x.checked).map((x) => x.dataset.modelOn), defaultModel: document.getElementById("setDefaultModel").value };
}

export { modelsForm, renderModels, readModels };
