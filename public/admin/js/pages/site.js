// Page: My website. Name, colour and every text customers see.
import { $, $$, esc } from "../core/format.js";
import { state } from "../core/state.js";
import { charts } from "../ui/charts.js";

const THEMES = [["violet", "Purple"], ["blue", "Blue"], ["green", "Green"], ["orange", "Orange"], ["red", "Red"], ["pink", "Pink"]];
const IDEAS = [0, 1, 2, 3];
const row = (s, key, label, help, { max = 60, long = false, wide = false } = {}) => `<div class="form-row ${wide || long ? "wide" : ""}"><label for="st_${key}">${label}</label>
  ${long ? `<textarea class="field" id="st_${key}" data-site="${key}" maxlength="${max}" rows="2">${esc(s[key])}</textarea>` : `<input class="field" id="st_${key}" data-site="${key}" maxlength="${max}" value="${esc(s[key])}">`}${help ? `<small>${help}</small>` : ""}</div>`;
const panel = (title, text, inner) => `<section class="panel"><div class="panel-head"><div><h3>${title}</h3><p>${text}</p></div></div>${inner}</section>`;

function previewHTML(s) {
  return `<div class="site-preview" data-theme="${esc(s.theme)}"><div class="bar"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 4.5v15l14-7.5z" fill="currentColor"/></svg></span>${esc(s.name)}</div>
    ${s.notice ? `<div class="notice">${esc(s.notice)}</div>` : ""}
    <div class="mid"><h2>${esc(s.headline)} <span class="grad">${esc(s.headlineColor)}</span></h2><p>${esc(s.intro)}</p><span class="pill">${esc(s.generateLabel)}</span></div></div>`;
}
// s = what to fill in (the saved texts, or the originals after "Put the original texts back")
function siteForm(s) {
  return `
    ${panel("Preview", "", `<div id="sitePreview">${previewHTML(s)}</div>`)}
    ${panel("Branding", "", `<div class="form-grid">
      ${row(s, "name", "Site name", "", { max: 40 })}${row(s, "tagline", "Tagline (browser tab)", "")}
      <div class="form-row wide"><label>Theme</label><div class="swatches" id="siteTheme">${THEMES.map(([id, l]) => `<button type="button" class="swatch ${s.theme === id ? "is-on" : ""}" data-theme="${id}" aria-pressed="${s.theme === id}"><i></i>${l}</button>`).join("")}</div></div></div>`)}
    ${panel("Announcement and support", "Leave empty to hide", `<div class="form-grid">${row(s, "notice", "Announcement bar", "", { max: 240, wide: true })}${row(s, "contact", "Support contact", "Email, https:// link or text", { max: 120, wide: true })}</div>`)}
    ${panel("Landing section", "Shown while the gallery is empty", `<div class="form-grid">${row(s, "headline", "Headline", "")}${row(s, "headlineColor", "Headline, highlighted part", "")}${row(s, "intro", "Subheading", "", { max: 240, long: true })}
      ${IDEAS.map((i) => `<div class="form-row"><label for="st_idea${i}">Prompt example ${i + 1}</label><textarea class="field" id="st_idea${i}" data-idea-box maxlength="300" rows="2">${esc(s.ideas[i] || "")}</textarea></div>`).join("")}</div>`)}
    ${panel("Interface labels", "", `<div class="form-grid">${row(s, "generateLabel", "Generate button", "", { max: 24 })}${row(s, "referenceLabel", "Reference button", "", { max: 24 })}${row(s, "soundLabel", "Sound badge", "Empty = hidden", { max: 24 })}${row(s, "signButton", "Sign-in button", "", { max: 24 })}${row(s, "promptVideo", "Video prompt placeholder", "", { max: 200, wide: true })}${row(s, "promptImage", "Image prompt placeholder", "", { max: 200, wide: true })}${row(s, "modelsNote", "Note under the model list", "", { max: 120, wide: true })}</div>`)}
    ${panel("Sign-in and system messages", "", `<div class="form-grid">${row(s, "signTitle", "Sign-in title", "")}${row(s, "signText", "Sign-in text", "", { max: 160 })}${row(s, "noCreditsText", "Out of credits", "", { max: 200, long: true })}${row(s, "pausedText", "Generation paused", "", { max: 200, long: true })}</div>`)}
    <div class="save-bar"><span class="unsaved">Unsaved changes</span><button class="btn ghost" id="siteOriginal">Reset to defaults</button><button class="btn primary" id="saveSite">Save changes</button></div>`;
}
function renderSite() { charts.length = 0; return siteForm(state.data.settings.site); }

// What is in the boxes right now
function readSite() {
  return { ...Object.fromEntries($$("[data-site]").map((x) => [x.dataset.site, x.value.trim()])), theme: $("#siteTheme .is-on").dataset.theme, ideas: $$("[data-idea-box]").map((x) => x.value.trim()).filter(Boolean) };
}
function updatePreview() { $("#sitePreview").innerHTML = previewHTML(readSite()); }

export { siteForm, renderSite, readSite, updatePreview };
