// The owner's name, colour and texts on the page (admin → Website).
import { $, $$, esc } from "./format.js";

let site = window.STUDIO_START.site, shown = "";
function contactHTML(text) {
  const link = /^https:\/\/\S+$/i.test(text) ? text : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? "mailto:" + text : null;
  return `Need help? ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text)}`;
}
function applySite(next = site) {
  if (JSON.stringify(next) === shown) return;
  site = next; shown = JSON.stringify(next);
  document.documentElement.dataset.theme = site.theme;
  document.title = [site.name, site.tagline].filter(Boolean).join(" · ");
  $(".brand-name").textContent = site.name;
  $("#siteHeadline").textContent = site.headline; $("#siteHeadlineColor").textContent = site.headlineColor;
  $("#siteIntro").textContent = site.intro;
  $("#siteSignTitle").textContent = site.signTitle; $("#siteSignText").textContent = site.signText;
  $("#siteSound").textContent = site.soundLabel; $("#siteReference").textContent = site.referenceLabel; $("#siteSignButton").textContent = site.signButton;
  if ($("#siteGenerate")) $("#siteGenerate").textContent = site.generateLabel; // not there while something is starting
  $("#notice").textContent = site.notice; $("#notice").hidden = !site.notice;
  $$("[data-contact]").forEach((el) => { el.hidden = !site.contact; el.innerHTML = site.contact ? contactHTML(site.contact) : ""; });
  $("#ideas").innerHTML = site.ideas.map((t, i) => `<button class="idea" data-idea="${i}"><small>Try</small>${esc(t)}</button>`).join("");
}

export { site, applySite };
