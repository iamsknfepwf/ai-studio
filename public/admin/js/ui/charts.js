// Charts and their tables.
import { $, $$, esc, n0, compact, fmtDate } from "../core/format.js";
import { state } from "../core/state.js";

// ═════════ Charts (SVG, hover tooltip, table view) ═════════
function niceMax(v) {
  if (v <= 0) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= v);
  return m * p;
}
function topRounded(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function tipShow(html, e) {
  const tip = $("#chartTip");
  tip.innerHTML = html; tip.hidden = false;
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY - h - pad;
  if (x + w > innerWidth - 8) x = e.clientX - w - pad;
  if (y < 8) y = e.clientY + pad;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
const tipHide = () => { $("#chartTip").hidden = true; };

function axisLabels(rows, plotW, left) {
  const every = rows.length > 20 ? 5 : rows.length > 10 ? 2 : 1;
  const band = plotW / rows.length;
  return rows.map((r, i) => (i % every === 0 || i === rows.length - 1) && !(i !== rows.length - 1 && rows.length - 1 - i < every)
    ? `<text class="tick" x="${left + band * i + band / 2}" text-anchor="middle" y="0">${esc(fmtDate(r.day))}</text>` : "").join("");
}

function stackedColumns(el, rows, keys) {
  const W = Math.max(280, el.clientWidth), H = 220, L = 34, R = 6, T = 10, B = 24;
  const pw = W - L - R, ph = H - T - B;
  const max = niceMax(Math.max(1, ...rows.map((r) => keys.reduce((s, k) => s + r[k.key], 0))));
  const y = (v) => T + ph - (v / max) * ph;
  const band = pw / rows.length, bw = Math.min(24, band * 0.62);
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max].map((v) => Math.round(v));
  let g = ticks.map((v) => `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 3.5}" text-anchor="end">${compact(v)}</text>`).join("");
  let bars = "", hits = "";
  rows.forEach((r, i) => {
    const x = L + band * i + (band - bw) / 2;
    let base = 0;
    const segs = keys.map((k) => ({ k, v: r[k.key] })).filter((s) => s.v > 0);
    segs.forEach((s, si) => {
      const y0 = y(base), y1 = y(base + s.v);
      const gap = si > 0 ? 2 : 0;
      const top = si === segs.length - 1;
      const h = Math.max(1, y0 - y1 - gap);
      bars += top ? `<path d="${topRounded(x, y1, bw, h, 4)}" fill="${s.k.color}"/>` : `<rect x="${x}" y="${y1}" width="${bw}" height="${h}" fill="${s.k.color}"/>`;
      base += s.v;
    });
    hits += `<rect class="hit" data-i="${i}" x="${L + band * i}" y="${T}" width="${band}" height="${ph}"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(keys.map((k) => k.label).join(" and "))} per day">
    ${g}<line class="baseline" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>
    <rect class="hover-band" id="hb" x="0" y="${T}" width="${band}" height="${ph}" opacity="0"/>
    ${bars}<g transform="translate(0 ${H - 6})">${axisLabels(rows, pw, L)}</g>${hits}</svg>`;
  const hb = $("#hb", el);
  $$(".hit", el).forEach((h) => {
    h.addEventListener("mousemove", (e) => {
      const r = rows[+h.dataset.i];
      hb.setAttribute("x", h.getAttribute("x")); hb.setAttribute("opacity", "1");
      const total = keys.reduce((s, k) => s + r[k.key], 0);
      tipShow(`<b>${esc(new Date(r.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</b>` +
        keys.map((k) => `<div class="row"><span><i style="background:${k.color}"></i>${esc(k.label)}</span><em>${n0(r[k.key])}</em></div>`).join("") +
        `<div class="row" style="margin-top:4px;border-top:1px solid var(--line);padding-top:4px"><span>Total</span><em>${n0(total)}</em></div>`, e);
    });
    h.addEventListener("mouseleave", () => { hb.setAttribute("opacity", "0"); tipHide(); });
  });
}

function lineChart(el, rows, key, color, label, fmt = n0) {
  const W = Math.max(280, el.clientWidth), H = 200, L = 44, R = 12, T = 12, B = 24;
  const pw = W - L - R, ph = H - T - B;
  const max = niceMax(Math.max(1, ...rows.map((r) => r[key])));
  const band = pw / rows.length;
  const x = (i) => L + band * i + band / 2;
  const y = (v) => T + ph - (v / max) * ph;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const pts = rows.map((r, i) => [x(i), y(r[key])]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const area = `${line}L${pts[pts.length - 1][0]},${T + ph}L${pts[0][0]},${T + ph}Z`;
  const last = pts[pts.length - 1];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(label)} per day">
    ${ticks.map((v) => `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 3.5}" text-anchor="end">${compact(v)}</text>`).join("")}
    <line class="baseline" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>
    <path d="${area}" fill="${color}" opacity=".1"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <line class="crosshair" id="ch" x1="0" x2="0" y1="${T}" y2="${T + ph}" opacity="0"/>
    <circle id="cd" r="4" fill="${color}" stroke="var(--surface)" stroke-width="2" opacity="0"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${color}" stroke="var(--surface)" stroke-width="2"/>
    <g transform="translate(0 ${H - 6})">${axisLabels(rows, pw, L)}</g>
    <rect class="hit" id="lh" x="${L}" y="${T}" width="${pw}" height="${ph}"/></svg>`;
  const ch = $("#ch", el), cd = $("#cd", el), svg = $("svg", el);
  $("#lh", el).addEventListener("mousemove", (e) => {
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(rows.length - 1, Math.floor((sx - L) / band)));
    ch.setAttribute("x1", x(i)); ch.setAttribute("x2", x(i)); ch.setAttribute("opacity", "1");
    cd.setAttribute("cx", x(i)); cd.setAttribute("cy", y(rows[i][key])); cd.setAttribute("opacity", "1");
    tipShow(`<b>${esc(new Date(rows[i].day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</b><div class="row"><span><i style="background:${color}"></i>${esc(label)}</span><em>${fmt(rows[i][key])}</em></div>`, e);
  });
  $("#lh", el).addEventListener("mouseleave", () => { ch.setAttribute("opacity", "0"); cd.setAttribute("opacity", "0"); tipHide(); });
}

function chartTable(rows, cols) {
  return `<div class="table-wrap" style="margin-top:12px;max-height:260px"><table class="tbl"><thead><tr><th>Day</th>${cols.map((c) => `<th class="num">${esc(c.label)}</th>`).join("")}</tr></thead>
    <tbody>${[...rows].reverse().map((r) => `<tr><td>${esc(new Date(r.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</td>${cols.map((c) => `<td class="num">${(c.fmt || n0)(r[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function chartPanel(id, title, sub, legend) {
  return `<section class="panel">
    <div class="panel-head"><div><h3>${esc(title)}</h3><p>${esc(sub)}</p></div><span class="spacer"></span>
      <button class="link-btn" data-table-toggle="${id}">${state.chartTables[id] ? "Show chart" : "View as table"}</button></div>
    ${legend ? `<div class="legend" style="margin-bottom:10px">${legend.map((l) => `<span><i style="background:${l.color}"></i>${esc(l.label)}</span>`).join("")}</div>` : ""}
    <div class="chart" id="${id}"></div></section>`;
}
const charts = [];
function drawCharts() {
  for (const c of charts) {
    const el = document.getElementById(c.id); if (!el) continue;
    if (state.chartTables[c.id]) el.innerHTML = chartTable(c.rows(), c.cols);
    else c.draw(el);
  }
}
let resizeT;
addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(drawCharts, 150); });
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-table-toggle]"); if (!t) return;
  const id = t.dataset.tableToggle;
  state.chartTables[id] = !state.chartTables[id];
  t.textContent = state.chartTables[id] ? "Show chart" : "View as table";
  drawCharts();
});

export { tipHide, stackedColumns, lineChart, chartPanel, charts, drawCharts };
