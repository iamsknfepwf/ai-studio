// Page: Models & pricing.
import { MODELS, BASE, $, $$, esc, money } from "../core/format.js";
import { state, stats } from "../core/state.js";
import { charts } from "../ui/charts.js";

// Cost, revenue and margin of one unit (a second or an image). Revenue uses the package price per credit.
function marginCells(id, key, price) {
  const st = state.data.settings, cost = state.data.unitCosts[id][key] * stats().costPerCredit, revenue = price * (st.packageUsd / st.packageCredits), m = revenue > 0 ? (revenue - cost) / revenue : null;
  return `<td class="num">${money(cost)}</td><td class="num">${money(revenue)}</td><td class="num ${m == null || m < 0 ? "neg" : "pos"}">${m == null ? "—" : Math.round(m * 100) + "%"}</td>`;
}
const toggle = (attr, on, label) => `<label class="toggle"><input type="checkbox" ${attr} ${on ? "checked" : ""} aria-label="${esc(label)}"><span class="switch"></span></label>`;

function modelsForm(catalog) {
  const st = state.data.settings, off = st.modelsOff || [];
  return `${Object.values(MODELS).map((m) => {
    const c = catalog[m.id], D = BASE[m.id].duration;
    return `<section class="panel" data-model-card="${m.id}">
      <div class="model-head"><h3>${esc(c.name)}</h3><span class="tag">${esc(state.data.realNames[m.id])}</span>
        <label class="toggle"><span>Enabled</span><input type="checkbox" data-model-on="${m.id}" ${off.includes(m.id) ? "" : "checked"}><span class="switch"></span></label></div>
      <div class="form-grid ${D ? "g4" : ""}">
        <div class="form-row"><label>Display name</label><input class="field" data-cat="name" maxlength="2000" value="${esc(c.name)}"></div>
        <div class="form-row"><label>Description</label><input class="field" data-cat="about" maxlength="2000" value="${esc(c.about)}"></div>
        ${D ? `<div class="form-row"><label>Max duration (s)</label><input class="field" type="number" step="1" min="${D.min + 1}" max="${D.max}" data-cat="maxSeconds" value="${c.maxSeconds}"><small>BeatAPI's real range for this model: ${D.min + 1}–${D.max}s</small></div>
        <div class="form-row"><label>Default duration (s)</label><input class="field" type="number" step="1" min="${D.min}" max="${D.max}" data-cat="defaultSeconds" value="${c.defaultSeconds}"></div>` : ""}
      </div>
      <div class="table-wrap rates"><table class="tbl"><thead><tr><th>Output</th><th>Label</th><th class="num">Price (credits / ${m.kind === "image" ? "image" : "s"})</th><th class="num">Cost</th><th class="num">Revenue</th><th class="num">Margin</th><th>Enabled</th></tr></thead><tbody>
        ${Object.entries(st.rates[m.id]).map(([k, r]) => { const extra = k === "image"; return `<tr><td class="mono">${extra ? "Reference image" : esc(k)}</td>
          <td>${extra ? `<span class="dim">added per upload</span>` : `<input class="field" data-label="${esc(k)}" maxlength="2000" placeholder="${esc(k)}" value="${esc(c.labels?.[k] || k)}" aria-label="Label for ${esc(k)}">`}</td>
          <td class="num"><input class="field" type="number" step="1" min="0" max="1000000" data-rate="${m.id}|${esc(k)}" value="${r}" aria-label="Price for ${esc(k)}"></td>
          ${marginCells(m.id, k, r)}<td>${extra || m.qualities.length < 2 ? "" : toggle(`data-quality-on="${esc(k)}"`, !c.off.includes(k), k)}</td></tr>`; }).join("")}
      </tbody></table></div>
    </section>`;
  }).join("")}
    <section class="panel"><div class="setting"><div class="setting-text"><b>Default model</b><small>Preselected for new customers</small></div>
      <select class="select" id="setDefaultModel" aria-label="Default model">${Object.values(MODELS).map((m) => `<option value="${m.id}" ${st.defaultModel === m.id ? "selected" : ""}>${esc(catalog[m.id].name)}</option>`).join("")}</select></div></section>
    <div class="save-bar"><span class="unsaved">Unsaved changes</span><button class="btn ghost" id="modelsOriginal">Reset to defaults</button><button class="btn primary" id="saveModels">Save changes</button></div>`;
}
function renderModels() { charts.length = 0; return modelsForm(state.data.settings.catalog); }

// While typing a price: new revenue and margin in that row
function updateMargin(input) {
  const [id, key] = input.dataset.rate.split("|"), row = input.closest("tr"), box = document.createElement("tbody");
  box.innerHTML = `<tr>${marginCells(id, key, Number(input.value) || 0)}</tr>`;
  [...box.querySelectorAll("td")].forEach((td, i) => row.children[3 + i].replaceWith(td));
}
function readModels() {
  const catalog = {}, rates = {};
  for (const card of $$("[data-model-card]")) {
    const c = (catalog[card.dataset.modelCard] = { labels: {} });
    $$("[data-cat]", card).forEach((x) => { c[x.dataset.cat] = x.type === "number" ? Number(x.value) : x.value.trim(); });
    $$("[data-label]", card).forEach((x) => { c.labels[x.dataset.label] = x.value.trim(); });
    c.off = $$("[data-quality-on]", card).filter((x) => !x.checked).map((x) => x.dataset.qualityOn);
  }
  $$("[data-rate]").forEach((x) => { const [m, k] = x.dataset.rate.split("|"); (rates[m] ||= {})[k] = Number(x.value); });
  return { catalog, rates, modelsOff: $$("[data-model-on]").filter((x) => !x.checked).map((x) => x.dataset.modelOn), defaultModel: $("#setDefaultModel").value };
}

export { modelsForm, renderModels, readModels, updateMargin };
