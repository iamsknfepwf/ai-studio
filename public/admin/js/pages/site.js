// Page: My website. Name, colour and every text customers see.
import { $, $$, esc } from "../core/format.js";
import { state } from "../core/state.js";
import { charts } from "../ui/charts.js";

const THEMES = [["violet", "Purple"], ["blue", "Blue"], ["green", "Green"], ["orange", "Orange"], ["red", "Red"], ["pink", "Pink"]];
const IDEAS = [0, 1, 2, 3];
const row = (s, key, label, help, { max = 60, must = false, long = false, wide = false } = {}) => `<div class="form-row ${wide || long ? "wide" : ""}"><label for="st_${key}">${label}${must ? ` <span class="must">*</span>` : ""}</label>
  ${long ? `<textarea class="field" id="st_${key}" data-site="${key}" maxlength="${max}" rows="2">${esc(s[key])}</textarea>` : `<input class="field" id="st_${key}" data-site="${key}" maxlength="${max}" value="${esc(s[key])}">`}${help ? `<small>${help}</small>` : ""}</div>`;
const panel = (title, text, inner) => `<section class="panel"><div class="panel-head"><div><h3>${title}</h3><p>${text}</p></div></div>${inner}</section>`;

function previewHTML(s) {
  return `<div class="site-preview" data-theme="${esc(s.theme)}"><div class="bar"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 4.5v15l14-7.5z" fill="currentColor"/></svg></span>${esc(s.name)}</div>
    ${s.notice ? `<div class="notice">${esc(s.notice)}</div>` : ""}
    <div class="mid"><h2>${esc(s.headline)} <span class="grad">${esc(s.headlineColor)}</span></h2><p>${esc(s.intro)}</p><span class="pill">Generate</span></div></div>`;
}
// s = what to fill in (the saved texts, or the originals after "Put the original texts back")
function siteForm(s) {
  return `
    ${panel("How it looks", "This changes while you type. Customers see it only after you press Save.", `<div id="sitePreview">${previewHTML(s)}</div>`)}
    ${panel("Name and colour", "Your brand, shown at the top of the site and in the browser tab.", `<div class="form-grid">
      ${row(s, "name", "Website name", "", { max: 40, must: true })}${row(s, "tagline", "Words after the name in the browser tab", "")}
      <div class="form-row wide"><label>Colour</label><div class="swatches" id="siteTheme">${THEMES.map(([id, l]) => `<button type="button" class="swatch ${s.theme === id ? "is-on" : ""}" data-theme="${id}" aria-pressed="${s.theme === id}"><i></i>${l}</button>`).join("")}</div></div></div>`)}
    ${panel("Message to everyone", "A bar at the top of the site, for example for news or an offer. Empty = no bar.", `<div class="form-grid">${row(s, "notice", "Message", "", { max: 240, wide: true })}${row(s, "contact", "Your contact", "Shown as “Need help?”. An email or a full link (https://…) can be clicked. Empty = not shown.", { max: 120, wide: true })}</div>`)}
    ${panel("First page", "What a customer sees before making anything.", `<div class="form-grid">${row(s, "headline", "Big title", "", { must: true })}${row(s, "headlineColor", "Big title, coloured words", "")}${row(s, "intro", "Text under the title", "", { max: 240, long: true })}
      ${IDEAS.map((i) => `<div class="form-row"><label for="st_idea${i}">Example idea ${i + 1}</label><textarea class="field" id="st_idea${i}" data-idea-box maxlength="300" rows="2">${esc(s.ideas[i] || "")}</textarea></div>`).join("")}</div>`)}
    ${panel("Sign-in page and messages", "", `<div class="form-grid">${row(s, "signTitle", "Sign-in title", "", { must: true })}${row(s, "signText", "Sign-in text", "", { max: 160 })}${row(s, "noCreditsText", "When someone has no credits left", "", { max: 200, must: true, long: true })}${row(s, "pausedText", "When you have paused generation", "", { max: 200, must: true, long: true })}</div>`)}
    <div class="save-bar"><button class="btn ghost" id="siteOriginal">Put the original texts back</button><button class="btn primary" id="saveSite">Save</button></div>`;
}
function renderSite() { charts.length = 0; return siteForm(state.data.settings.site); }

// What is in the boxes right now
function readSite() {
  return { ...Object.fromEntries($$("[data-site]").map((x) => [x.dataset.site, x.value.trim()])), theme: $("#siteTheme .is-on").dataset.theme, ideas: $$("[data-idea-box]").map((x) => x.value.trim()).filter(Boolean) };
}
function updatePreview() { $("#sitePreview").innerHTML = previewHTML(readSite()); }

export { siteForm, renderSite, readSite, updatePreview };
