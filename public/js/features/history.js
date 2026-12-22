// Credit history: every generation, what it took and what came back, in plain words. "Copy all" gives the same as text.
import { MODELS, $, esc, fmtN, fmtDur, toast } from "../core/format.js";
import { state } from "../core/state.js";
import { site } from "../core/site.js";

const ICO = {
  video: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="m16 10 5-3v10l-5-3z"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
const STATUS = { queued: "Queued", processing: "Processing", completed: "Completed", failed: "Failed" };
let data = null, filter = "all", timer = null;

const panel = document.createElement("div");
panel.className = "hist";
panel.hidden = true;
panel.innerHTML = `<div class="hist-backdrop" data-close></div>
  <aside class="hist-panel" role="dialog" aria-modal="true" aria-labelledby="histTitle">
    <header class="hist-head">
      <div><h2 id="histTitle">Credit history</h2><p>Every charge and refund, newest first</p></div>
      <button class="hist-copy" type="button" data-copy-all>${ICO.copy}<span>Copy all</span></button>
      <button class="hist-x" type="button" data-close aria-label="Close">${ICO.close}</button>
    </header>
    <div class="hist-sum" id="histSum"></div>
    <div class="hist-filters" id="histFilters"></div>
    <div class="hist-list" id="histList"><div class="hist-empty">Loading…</div></div>
  </aside>`;
document.body.appendChild(panel);

const nameOf = (x) => MODELS[x.model]?.name || "Generation";
const qualityOf = (x) => MODELS[x.model]?.qualities.find((q) => q.id === x.quality)?.label || x.quality || "";
const what = (x) => [x.kind === "image" ? "Image" : "Video", nameOf(x), qualityOf(x), x.duration ? `${x.duration}s` : "", x.transparent ? "transparent background" : ""].filter(Boolean).join(" · ");
const time = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const dateTime = (ms) => new Date(ms).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
function dayOf(ms) {
  const d = new Date(ms), t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  return diff === 0 ? "Today" : diff === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}
// The credits line, the status line and the time line of one entry, in plain words.
function explain(x) {
  const n = fmtN(x.credits);
  if (x.status === "completed") return { amount: `−${n}`, cls: "minus", note: `${n} credits used`, wait: x.at.done ? `Requested ${time(x.at.requested)} · ready ${time(x.at.done)} · took ${fmtDur(x.at.done - x.at.requested)}` : "" };
  if (x.status === "failed") return { amount: "0", cls: "zero", note: x.credits ? `Couldn't be made. ${n} credits returned to you` : "Couldn't be made. Nothing was charged", wait: `Requested ${time(x.at.requested)}${x.at.done ? ` · stopped ${time(x.at.done)}` : ""}${x.tries > 1 ? ` · tried ${x.tries} times` : ""}` };
  const typical = x.typicalSeconds ? `usually ready in about ${Math.max(1, Math.round(x.typicalSeconds / 60))} min` : "";
  return { amount: `${n}`, cls: "hold", note: `${n} credits on hold until it's ready (returned if it fails)`, wait: `Requested ${time(x.at.requested)} · waiting ${fmtDur(Date.now() - x.at.requested)}${typical ? ` · ${typical}` : ""}${x.tries > 1 ? ` · try ${x.tries}` : ""}` };
}
const matches = (x) => filter === "all" || (filter === "used" && x.status === "completed") || (filter === "returned" && x.status === "failed") || (filter === "active" && ["queued", "processing"].includes(x.status));

function render() {
  if (!data) return;
  const items = data.items, returned = items.filter((x) => x.status === "failed").reduce((s, x) => s + x.credits, 0);
  const onHold = items.filter((x) => ["queued", "processing"].includes(x.status)).reduce((s, x) => s + x.credits, 0);
  const left = data.plan ? data.plan.left : 0;
  $("#histSum").innerHTML = [
    ["Credits left", fmtN(left), "big"],
    ["Used", fmtN(data.plan ? Math.max(0, data.plan.used - onHold) : items.filter((x) => x.status === "completed").reduce((s, x) => s + x.credits, 0)), ""],
    ["On hold", fmtN(onHold), ""],
    ["Returned", fmtN(returned), "ok"],
  ].map(([l, v, c]) => `<div class="hist-tile ${c}"><span>${l}</span><b>${v}</b></div>`).join("");
  const count = (f) => items.filter((x) => { const k = filter; filter = f; const r = matches(x); filter = k; return r; }).length;
  $("#histFilters").innerHTML = [["all", "All"], ["used", "Used"], ["returned", "Returned"], ["active", "In progress"]]
    .map(([k, l]) => `<button type="button" data-f="${k}" class="${filter === k ? "is-on" : ""}">${l}<span>${count(k)}</span></button>`).join("");
  const shown = items.filter(matches);
  if (!shown.length) { $("#histList").innerHTML = `<div class="hist-empty">${items.length ? "Nothing here yet." : "No generations yet. Everything you make, and every credit it takes or gives back, will show here."}</div>`; return; }
  let day = "", html = "";
  for (const x of shown) {
    const d = dayOf(x.at.requested), e = explain(x);
    if (d !== day) { day = d; html += `<div class="hist-day">${esc(d)}</div>`; }
    html += `<div class="hist-row s-${x.status}">
      <span class="hist-ico">${ICO[x.kind] || ICO.video}</span>
      <div class="hist-main">
        <div class="hist-top"><b>${esc(what(x))}</b><span class="hist-amt ${e.cls}">${e.amount}</span></div>
        <div class="hist-mid"><span class="hist-pill p-${x.status}"><i></i>${STATUS[x.status] || x.status}</span><span>${esc(e.note)}</span></div>
        ${x.prompt ? `<div class="hist-prompt">“${esc(x.prompt.length > 140 ? x.prompt.slice(0, 140) + "…" : x.prompt)}”</div>` : ""}
        <div class="hist-time">${esc(e.wait)}${x.deleted ? ` · <em>deleted from your page</em>` : ""}</div>
      </div>
    </div>`;
  }
  $("#histList").innerHTML = html;
}
function asText() {
  const items = data?.items || [], left = data?.plan ? data.plan.left : 0;
  const returned = items.filter((x) => x.status === "failed").reduce((s, x) => s + x.credits, 0);
  const lines = [`${site.name || "Studio"} · credit history (copied ${dateTime(Date.now())})`, `Credits left: ${fmtN(left)} · Returned: ${fmtN(returned)}`, ""];
  for (const x of items) {
    const e = explain(x);
    lines.push(`${dateTime(x.at.requested)} | ${what(x)} | ${STATUS[x.status] || x.status} | ${e.amount === "0" ? "0" : e.cls === "hold" ? `${e.amount} on hold` : `${e.amount} credits`} | ${e.note} | ${e.wait}${x.deleted ? " | deleted from page" : ""}${x.prompt ? ` | "${x.prompt.replace(/\s+/g, " ").slice(0, 200)}"` : ""}`);
  }
  return lines.join("\n");
}
async function load() {
  try { data = await state.api.history(); render(); }
  catch { if (!data) $("#histList").innerHTML = `<div class="hist-empty">Couldn't load your history. Please try again.</div>`; }
  clearTimeout(timer);
  // while something is running, keep the list (statuses and waiting times) up to date
  if (!panel.hidden && data?.items.some((x) => ["queued", "processing"].includes(x.status))) timer = setTimeout(load, 5000);
}
function open() { panel.hidden = false; document.body.classList.add("hist-open"); requestAnimationFrame(() => panel.classList.add("is-open")); load(); }
function close() { panel.classList.remove("is-open"); document.body.classList.remove("hist-open"); clearTimeout(timer); setTimeout(() => { panel.hidden = true; }, 220); }

$("#historyBtn").addEventListener("click", open);
panel.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) return close();
  const f = e.target.closest("[data-f]"); if (f) { filter = f.dataset.f; render(); return; }
  if (e.target.closest("[data-copy-all]")) {
    const text = asText();
    (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast("History copied", "ok")).catch(() => {
      const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand("copy"); toast("History copied", "ok"); } catch { toast("Couldn't copy", "err"); } t.remove();
    });
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) close(); });

export { open as openHistory };
