// Credits in a real browser: customer page + admin. Memory store, simulated kie.ai.
const { spawn } = require("child_process"), path = require("path"), fs = require("fs");
const D = path.join(__dirname, "..") + path.sep, B = "http://localhost:3183", OUT = path.join(require("os").tmpdir(), "studio-tests");
fs.mkdirSync(OUT, { recursive: true });
const srv = spawn(process.execPath, ["server.js"], { cwd: D, env: { ...process.env, STORE: "memory", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", BEATAPI_API_KEY: "mock", MOCK_MS: "2500", MOCK_CREDIT: "30000", RETRY_DELAY_MS: "300", ADMIN_PASSWORD: "adm", SESSION_SECRET: "s", PORT: "3183" } });
let log = ""; srv.stderr.on("data", (d) => (log += d));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--remote-debugging-port=9383", `--user-data-dir=${path.join(OUT, "cp3-" + Date.now())}`, "--window-size=1440,900", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), jar = {}; let bad = 0;
const ok = (n, c, x = "") => { if (!c) bad++; console.log(c ? "PASS" : "FAIL", n, c ? "" : JSON.stringify(x)); };
const until = async (fn, ms = 40000) => { const e = Date.now() + ms; for (;;) { try { const r = await fn(); if (r) return r; } catch {} if (Date.now() > e) throw new Error("timed out: " + fn); await sleep(120); } };
const req = async (w, m, p, b) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": "application/json", ...(jar[w] ? { Cookie: jar[w] } : {}) }, body: b && JSON.stringify(b) }); const c = r.headers.get("set-cookie"); if (c) jar[w] = c.split(";")[0]; return { s: r.status, d: await r.json().catch(() => ({})) }; };
const stop = (c) => { srv.kill(); chrome.kill(); process.exit(c); };
(async () => {
  await until(async () => (await fetch(B + "/api/health")).ok);
  await req("a", "POST", "/api/admin/login", { password: "adm" });
  for (const n of ["Credit Customer", "New Customer"]) await req("a", "POST", "/api/admin/users", { name: n, email: n[0].toLowerCase() + "@t.co", password: "secret1" });
  const id = (await req("a", "GET", "/api/admin/snapshot")).d.users.find((u) => u.email === "c@t.co").id;
  const tab = await until(async () => (await (await fetch("http://127.0.0.1:9383/json")).json()).find((t) => t.type === "page"));
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  let n = 0; const w = {}, errs = []; ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (w[m.id]) w[m.id](m); if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.exception?.description); });
  const send = (method, params = {}) => new Promise((r) => { w[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (x) => { const r = (await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result?.value; };
  const shot = async (f) => { await sleep(350); fs.writeFileSync(path.join(OUT, f), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64")); };
  const size = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const txt = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ""`);
  const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const type = (sel, v) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await send("Runtime.enable"); await send("Page.enable"); await size(1440, 900);

  // admin starts the week
  await send("Page.navigate", { url: B + "/admin/#/users" }); await until(() => ev(`!document.getElementById('auth').hidden`));
  await ev(`document.getElementById('authPass').value='adm';document.querySelector('.auth-btn').click()`);
  await until(() => ev(`!!document.querySelector('tr[data-user="${id}"]')`)); await click(`tr[data-user="${id}"]`); ok("no 'videos left' anywhere for users", !/videos? (left|plan|to start)/i.test(await txt("body"))); await click(`#drawerBody [data-week]`);
  const prev = await txt("#wkPreview"); ok("admin preview: $171 cost, at least $129 profit", /171\.00/.test(prev) && /129\.00/.test(prev), prev); await shot("cr-admin-week.png");
  ok("ready buttons for how long, No time limit is the default and already picked", /24 hours/.test(await txt("#wkPresets")) && await ev("document.querySelector('#wkPresets [data-dur=\"1|never\"]').classList.contains('is-on')") && /^No time limit/.test(await txt("#wkEnds")), await txt("#wkEnds"));
  await click('#wkPresets [data-dur="24|hours"]');
  ok("preview shows the exact end in the admin's own time zone", /Ends .+ · in (24h 0m|23h 59m) · counted from the moment you press the button/.test(await txt("#wkEnds")), await txt("#wkEnds"));
  await click('#wkPresets [data-dur="7|days"]'); ok("clicking a ready button changes it (7 days)", /in (7d 0h|6d 23h)/.test(await txt("#wkEnds")) && (await ev("document.getElementById('wkUnit').value")) === "days", await txt("#wkEnds"));
  await click('#wkPresets [data-dur="24|hours"]');
  await click("#dialogForm [type=submit]"); await until(async () => /12,000/.test(await txt("#drawerBody"))); ok("week started from the admin page", true);
  { const c = (await req("a", "GET", "/api/admin/snapshot")).d.users.find((u) => u.id === id).credits; ok("saved as exactly 24 hours from the moment Start was pressed", c.endsAt - c.startsAt === 24 * 3600e3 && c.length === "24 hours", c); }
  ok("admin sees a ticking countdown for this customer", /23h 59m left/.test(await txt("#drawerBody")), await txt("#drawerBody"));

  // customer
  const login = async (e) => { await send("Page.navigate", { url: B + "/" }); await until(() => ev(`!document.getElementById('auth').hidden`)); await ev(`document.getElementById('authEmail').value='${e}';document.getElementById('authPass').value='secret1';document.querySelector('.auth-btn').click()`); };
  await login("c@t.co"); await until(async () => (await txt("#balanceValue")) === "12,000 credits"); ok("customer sees 12,000 credits", true);
  ok("price shown before generating: 10s = 30", (await txt("#estimate")) === "Costs 30 credits", await txt("#estimate"));
  ok("no Auto length", !/Auto length/.test(await ev("document.body.innerHTML")));
  await click("#modelBtn"); const pop = await txt("#modelPop"); ok("3 models with prices, no provider names, no 480p/3K", /Studio Video/.test(pop) && /HappyWan/.test(pop) && /Seedream 5\.5/.test(pop) && /10 \/ sec/.test(pop) && !/muse|kie|480|3K/i.test(pop), pop); await shot("cr-models.png");
  await click(`[data-pick="picture"] .model-text`); ok("clicking anywhere on a model row picks it (not only the small quality button)", /^Seedream 5\.5/.test(await txt("#modelLabel")) && await ev("document.getElementById('modelPop').hidden"), await txt("#modelLabel"));
  ok("no Muse or kie.ai in the files customers load", !/muse|kie\.ai|redpanda|happywan|seedream/i.test(((await Promise.all(["/", ...fs.readdirSync(D + "public", { recursive: true }).map((x) => "/" + x.replace(/\\/g, "/")).filter((x) => /\.(js|css|html)$/.test(x) && !x.startsWith("/admin/"))].map(async (p) => (await fetch(B + p)).text()))).join("").replace(/window\.STUDIO_START = .*/g, ""))));
  await click(`[data-model="pro"][data-q="720p"]`); ok("HappyWan 720p 10s = 100", (await txt("#estimate")) === "Costs 100 credits", await txt("#estimate"));
  ok("length goes up to 45s", await ev(`document.getElementById('durRange').max === '45'`));
  const gen = async (p) => { const c = await ev(`document.querySelectorAll('.card').length`); await type("#prompt", p); await click("#generateBtn"); await until(() => ev(`document.querySelectorAll('.card').length > ${c}`)); };
  await gen("A red tram climbs a steep street at golden hour [ok]"); await until(async () => (await txt("#balanceValue")) === "11,900 credits"); ok("credits go down to 11,900 when it starts", true);
  await click(`[data-model="picture"][data-q="2K"]`); ok("Seedream 2K = 4, no length or sound shown", (await txt("#estimate")) === "Costs 4 credits" && await ev(`document.getElementById('durGroup').hidden && document.getElementById('soundBadge').hidden`));
  await ev(`(() => { const d = new DataTransfer(); for (let i = 0; i < 2; i++) d.items.add(new File([new Uint8Array(60)], i + '.png', { type: 'image/png' })); const i = document.getElementById('fileInput'); i.files = d.files; i.dispatchEvent(new Event('change')); })()`);
  await until(() => ev(`document.querySelectorAll('.ref').length === 2 && !document.querySelector('.ref-progress')`)); ok("2 uploaded images: 4 + 2 = 6", (await txt("#estimate")) === "Costs 6 credits", await txt("#estimate"));
  await gen("Make the dress blue [ok]"); await until(async () => (await txt("#balanceValue")) === "11,894 credits"); ok("image edit charged 6", true);
  await until(() => ev(`!!document.querySelector('.card img[data-result]') && !!document.querySelector('.card video')`)); ok("image and video both appear when ready", true);
  await gen("This one fails [policy]"); await until(() => ev(`[...document.querySelectorAll('.card')].some((c) => /credits were returned/.test(c.textContent))`)); await until(async () => (await txt("#balanceValue")) === "11,894 credits"); ok("failed one: credits come back on screen", true);
  await sleep(700); await shot("cr-gallery.png");
  await click("#historyBtn"); await sleep(900); await shot("cr-history.png");
  ok("credit history opens with statuses and credits", /Credit history/.test(await txt(".hist-panel")) && /Credits left/.test(await txt(".hist-panel")) && /Completed|Failed/.test(await txt("#histList")), await txt(".hist-panel"));
  await click(".hist-x"); await sleep(300);
  await ev(`document.querySelector('.card img[data-result]').closest('.card').click()`); const mod = await txt(".modal-side"); ok("details: image, model, 6 credits", /Download image/.test(mod) && /Seedream 5\.5 · 2K/.test(mod) && /6/.test(mod) && !/Continue/.test(mod), mod); await shot("cr-image.png"); await click("[data-close]");
  await click(`[data-model="pro"][data-q="720p"]`); await ev(`(() => { const r = document.getElementById('durRange'); r.value = 45; r.dispatchEvent(new Event('input')); })()`); ok("45s of 720p = 450", (await txt("#estimate")) === "Costs 450 credits");
  await send("Page.reload"); await until(async () => (await txt("#estimate")) === "Costs 450 credits"); ok("choices survive a reload", (await txt("#modelLabel")) === "HappyWan · 720p");
  await req("a", "POST", `/api/admin/users/${id}/credits/adjust`, { mode: "remove", amount: 11794 }); await send("Page.reload"); await until(async () => (await txt("#balanceValue")) === "100 credits");
  await type("#prompt", "too expensive"); await click("#generateBtn"); await until(async () => /Not enough credits/.test(await txt("#toasts"))); ok("not enough credits: clear message, nothing sent", true);
  await size(390, 844, true); await click("#modelBtn"); await shot("cr-phone.png"); ok("phone: fits, price visible", await ev(`document.documentElement.scrollWidth <= innerWidth && getComputedStyle(document.getElementById('estimate')).display !== 'none' && (() => { const r = document.getElementById('modelPop').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`)); await size(1440, 900);

  // someone without credits yet
  await ev(`fetch('/api/logout', { method: 'POST' })`); await login("n@t.co"); await until(async () => (await txt("#estimate")).includes("No credits yet")); ok("no credits yet: says so, and still shows what it would cost", (await txt("#balanceValue")) === "0 credits" && /No credits yet/.test(await txt("#estimate")) && /Costs/.test(await txt("#estimate")), await txt("#estimate")); await shot("fc-none.png");
  for (const w of [1440, 1336, 1100, 900]) { await size(w, 900); await click(`[data-model="pro"][data-q="720p"]`); await sleep(150);
    ok(`${w}px: Generate stays beside the options, not pushed below`, await ev(`(() => { const g = document.getElementById("generateBtn").getBoundingClientRect(), m = document.getElementById("modelBtn").getBoundingClientRect(); return g.top < m.bottom && g.right <= innerWidth; })()`)); }
  await size(390, 844, true); await sleep(150); await shot("fc-none-phone.png");
  ok("phone: price stays visible next to Generate, nothing overflows", await ev(`document.documentElement.scrollWidth <= innerWidth && getComputedStyle(document.getElementById("estimate")).display !== "none" && (() => { const e = document.getElementById("estimate").getBoundingClientRect(), g = document.getElementById("generateBtn").getBoundingClientRect(); return Math.abs(e.top + e.height / 2 - (g.top + g.height / 2)) < 12 && e.right <= g.left; })()`));
  await size(1440, 900);

  // admin again
  await req("a", "POST", `/api/admin/users/${id}/credits/adjust`, { amount: 11794 });
  await size(1440, 1200); await send("Page.navigate", { url: B + "/admin/#/users" }); await until(() => ev(`!!document.querySelector('tr[data-user="${id}"]')`)); await shot("cr-admin-users.png");
  await click(`tr[data-user="${id}"]`); const dr = await txt("#drawerBody"); ok("admin: paid, cost and profit for the week", /Profit so far/.test(dr) && /Change credits/.test(dr) && /300\.00/.test(dr) && /at least/.test(dr), dr); await shot("cr-admin-user.png");
  await click('#drawerBody [data-adjust]'); await click('#adMode [data-v="set"]'); await type('#adAmt', '5000'); await shot("fc-adjust.png"); ok("change credits: preview", /11,894.*5,000/s.test(await txt('#adPreview')), await txt('#adPreview')); await click('#dialogForm [type=submit]'); await until(async () => (await req("a", "GET", "/api/admin/snapshot")).d.users.find((u) => u.id === id).credits.left === 5000); ok("set exactly 5,000 from the page", true);
  await ev("document.querySelector('#drawer [data-close]').click()"); await click("#addUser"); await until(() => ev("!!document.getElementById('nuCredits')")); await type("#nuName", "Third"); await type("#nuEmail", "third@t.co"); await type("#nuCredits", "250"); await shot("fc-adduser.png"); await click('#dialogForm [type=submit]'); await until(async () => (await req("a", "GET", "/api/admin/snapshot")).d.users.find((u) => u.email === "third@t.co")?.credits?.left === 250); ok("add a user with credits from the page", true);
  for (const p of ["overview", "videos", "plan", "credits", "activity", "settings"]) { await ev(`location.hash='#/${p}'`); await until(() => ev(`document.querySelector('#sideNav a.is-on')?.dataset.page === '${p}'`)); if (["plan", "settings", "overview"].includes(p)) await shot(`cr-admin-${p}.png`); ok("admin page opens: " + p, (await txt("#page")).length > 50 && !/undefined|NaN/.test(await txt("#page")), (await txt("#page")).match(/.{30}(undefined|NaN).{20}/s)?.[0]); }
  await ev(`location.hash='#/models'`); await until(() => ev(`!!document.querySelector('[data-model-on="pro"]')`)); await ev(`document.querySelector('[data-model-on="pro"]').checked = false; document.querySelector('[data-rate="studio|720p"]').value = 4; document.getElementById('saveModels').click()`); await until(async () => (await req("a", "GET", "/api/admin/snapshot")).d.settings.modelsOff.includes("pro")); ok("admin switches a model off and changes a price", (await req("a", "GET", "/api/admin/snapshot")).d.settings.rates.studio["720p"] === 4);
  await ev("document.querySelector('[data-rate=\"pro|720p\"]').value = 1; document.getElementById('saveModels').click()"); await until(async () => /Changes published/.test(await txt("#toasts"))); ok("admin can set a price below cost — it's their business decision, not blocked", (await req("a", "GET", "/api/admin/snapshot")).d.settings.rates.pro["720p"] === 1);
  await ev("document.querySelector('[data-rate=\"pro|720p\"]').value = 10; document.getElementById('saveModels').click()"); await until(async () => (await req("a", "GET", "/api/admin/snapshot")).d.settings.rates.pro["720p"] === 10);
  await send("Page.navigate", { url: B + "/" }); await until(async () => /Costs|No credits/.test(await txt("#estimate"))); await click("#modelBtn"); const mp = await txt("#modelPop"); ok("customer page shows the new price, HappyWan gone", /4 \/ sec/.test(mp) && !/HappyWan/.test(mp), mp);
  // the admin computer clock is 101 s fast (like the real PC this was found on): times must still be right
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "(() => { const real = Date.now.bind(Date); Date.now = () => real() + 101000; })()" });
  await send("Page.navigate", { url: B + "/admin/#/users" }); await until(() => ev(`!!document.querySelector('tr[data-user="${id}"]')`));
  await click("#addUser"); await until(() => ev("!!document.getElementById('nuEnds')")); await click('#nuPresets [data-dur="24|hours"]');
  ok("admin is told the computer clock is wrong, and times use the server's clock", /clock is 1m 4\ds fast/.test(await txt("#nuEnds")) && /in (24h 0m|23h 59m)/.test(await txt("#nuEnds")), await txt("#nuEnds"));
  await ev("document.querySelector('#dialog [data-close]').click()");
  await click(`tr[data-user="${id}"]`); await click("#drawerBody [data-adjust]"); await click('#adLim [data-v="start"]'); await click('#adPresets [data-dur="24|hours"]');
  const clicked = Date.now(); await click("#dialogForm [type=submit]");
  await until(async () => { const c = (await req("a", "GET", "/api/admin/snapshot")).d.users.find((u) => u.id === id).credits; return Math.abs(c.endsAt - (clicked + 864e5)) < 3000; }, 10000);
  ok('"24 hours from now" is 24 hours of real time, not shifted by the wrong computer clock', true);
  // no time limit → one click starts 24 hours from that moment
  ok("remove the time limit", (await req("a", "POST", `/api/admin/users/${id}/credits/adjust`, { noLimit: true })).s === 200);
  await send("Page.reload"); await until(() => ev(`!!document.querySelector('tr[data-user="${id}"]')`));
  ok("users list says no time limit", /no time limit/.test(await txt(`tr[data-user="${id}"]`)), await txt(`tr[data-user="${id}"]`));
  await click(`tr[data-user="${id}"]`); await until(() => ev("!!document.querySelector('#drawerBody [data-limit]')"));
  ok("drawer offers Start 24 hours now, and shows No time limit", /No time limit/.test(await txt("#drawerBody")) && /Start 24 hours now/.test(await txt("#drawerBody")));
  const c24 = Date.now(); await click("#drawerBody [data-limit]");
  await until(async () => { const c = (await req("a", "GET", "/api/admin/snapshot")).d.users.find((u) => u.id === id).credits; return c.endsAt != null && Math.abs(c.endsAt - (c24 + 864e5)) < 3000; }, 10000);
  ok("one click: 24 hours start from that moment", true);
  await until(() => ev("!!document.querySelector('#drawerBody [data-nolimit]')")); ok("then it offers Remove time limit", true);
  ok("no page errors", !errs.length, errs);
  console.log(bad ? bad + " FAILED" : "all browser tests passed"); stop(bad ? 1 : 0);
})().catch((e) => { console.error("TEST ERROR", e.message, "\n", log.slice(-1000)); stop(1); });
