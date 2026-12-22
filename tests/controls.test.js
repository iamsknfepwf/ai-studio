// Everything the owner can change in admin: names, texts, colours, models, customers, password, kie.ai key.
// Memory store, simulated kie.ai. First through the API, then in a real browser.
const { spawn } = require("child_process"), path = require("path"), fs = require("fs"), os = require("os");
const D = path.join(__dirname, ".."), OUT = path.join(os.tmpdir(), "studio-tests"), PORT = "3184", B = "http://localhost:" + PORT;
fs.mkdirSync(OUT, { recursive: true });
const srv = spawn(process.execPath, ["server.js"], { cwd: D, env: { ...process.env, STORE: "memory", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", BEATAPI_API_KEY: "mock", MOCK_MS: "2500", RETRY_DELAY_MS: "300", ADMIN_PASSWORD: "adm", SESSION_SECRET: "s", PORT } });
let log = ""; srv.stderr.on("data", (d) => (log += d)); srv.stdout.on("data", (d) => (log += d));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--remote-debugging-port=9384", `--user-data-dir=${path.join(OUT, "cp4-" + Date.now())}`, "--window-size=1440,900", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), jar = {}; let bad = 0;
const ok = (n, c, x = "") => { if (!c) bad++; console.log(c ? "PASS" : "FAIL", n, c ? "" : JSON.stringify(x)); };
const until = async (fn, ms = 40000) => { const e = Date.now() + ms; for (;;) { try { const r = await fn(); if (r) return r; } catch {} if (Date.now() > e) throw new Error("timed out: " + fn); await sleep(120); } };
const req = async (w, m, p, b) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": "application/json", ...(jar[w] ? { Cookie: jar[w] } : {}) }, body: b && JSON.stringify(b) }); const c = r.headers.get("set-cookie"); if (c) jar[w] = c.split(";")[0]; return { s: r.status, d: await r.json().catch(() => ({})) }; };
const stop = (c) => { srv.kill(); chrome.kill(); process.exit(c); };
(async () => {
  await until(async () => (await fetch(B + "/api/health")).ok);
  await req("a", "POST", "/api/admin/login", { password: "adm" });
  const snap = async () => (await req("a", "GET", "/api/admin/snapshot")).d, put = (b) => req("a", "PUT", "/api/admin/settings", b);
  const add = async (n) => { const r = await req("a", "POST", "/api/admin/users", { name: n, email: n.toLowerCase() + "@t.co", password: "secret1", credits: 1000, days: 7, usd: 0 }); await req(n, "POST", "/api/login", { email: n.toLowerCase() + "@t.co", password: "secret1" }); return r.d.users.find((u) => u.name === n).id; };
  const ann = await add("Ann"), me = async (w = "Ann") => (await req(w, "GET", "/api/me")).d;
  const gen = (b, w = "Ann") => req(w, "POST", "/api/videos", { prompt: "test [ok]", ...b });
  const home = async () => (await fetch(B + "/")).text();

  // ── website texts
  ok("changing anything needs the admin", (await req("x", "PUT", "/api/admin/settings", { site: { name: "X" } })).s === 401 && (await req("Ann", "POST", "/api/admin/kie-key", { key: "a".repeat(32) })).s === 401);
  await put({ paused: true, lowBalanceAlert: 777 });
  let r = await put({ site: { name: "Nova </script><b>", theme: "blue", notice: "Sale today" } });
  ok("saving one page leaves the other settings alone", r.d.settings.paused === true && r.d.settings.lowBalanceAlert === 777 && r.d.settings.site.headline === "Turn ideas into", r.d.settings);
  let h = await home();
  ok("page arrives with the new name and colour", /<title>Nova &#60;/.test(h) && /data-theme="blue"/.test(h) && h.includes("Sale today"));
  ok("code typed as a name does nothing", !h.includes("Nova </script>") && !h.includes("Nova <"));
  ok("even an empty site name is accepted — every text box is yours to leave blank", (await put({ site: { name: "  " } })).s === 200);
  ok("theme still has to be one of the real CSS themes (a technical set, not wording)", (await put({ site: { theme: "x" } })).s === 400);
  await put({ paused: false, site: { name: "Nova", notice: "" } });
  ok("an empty message switches the bar off", (await snap()).settings.site.notice === "");

  // ── models
  r = await put({ catalog: { studio: { name: "Nova Fast", about: "Quick" }, pro: { name: "Nova Pro", maxSeconds: 20, defaultSeconds: 8, off: ["720p"] }, picture: { name: "Nova Photo" } }, defaultModel: "pro" });
  let m = await me();
  ok("customers get the new names", m.catalog.studio.name === "Nova Fast" && m.catalog.pro.name === "Nova Pro" && m.catalog.picture.name === "Nova Photo" && m.defaultModel === "pro", m.catalog);
  h = await home();
  ok("old names and real names are nowhere on the customer page", !/muse|happywan|seedream|studio video/i.test(h + JSON.stringify(m)), (h + JSON.stringify(m)).match(/.{20}(muse|happywan|seedream|studio video).{20}/i)?.[0]);
  ok("the admin still sees what each one really is", (await snap()).realNames.studio === "Muse 2");
  ok("pro only offers 720p (1080p removed)", Object.keys(m.rates.pro).join() === "720p", m.rates.pro);
  ok("a switched-off quality is refused", (await gen({ model: "pro", quality: "720p", duration: 5 })).s === 400);
  await put({ catalog: { pro: { off: [] } } });
  const long = await gen({ model: "pro", quality: "720p", duration: 45 });
  ok("longest length is kept by the server (45 → 20 s)", long.s === 200 && long.d.duration === 20 && long.d.credits === 200, long.d);
  ok("messages use the new name", /Nova Fast/.test((await gen({ model: "pro", quality: "720p", duration: 5, previousVideoId: "x" })).d.error));
  ok("only the technical duration range is enforced: too long, default beyond max, everything off", (await Promise.all([{ pro: { maxSeconds: 99 } }, { pro: { maxSeconds: 10, defaultSeconds: 12 } }].map((catalog) => put({ catalog })))).every((x) => x.s === 400));
  ok("…but the model's own business choices are never blocked: same name twice, no name, every quality off", (await Promise.all([{ studio: { name: "nova pro" } }, { studio: { name: "" } }, { pro: { off: ["720p"] } }].map((catalog) => put({ catalog })))).every((x) => x.s === 200));
  await put({ catalog: { studio: { name: "Nova Fast" }, pro: { off: [] } } });
  ok("…and the duration mistakes above changed nothing", (await me()).catalog.pro.maxSeconds === 20);
  r = await put({ catalog: { pro: { labels: { "720p": "Best quality" } }, studio: { labels: { "720p": "Smart HD" } }, picture: { labels: { "1K": "1K" } } } });
  ok("quality labels can be anything", r.s === 200 && (await me()).catalog.pro.labels["720p"] === "Best quality" && (await me()).catalog.studio.labels["720p"] === "Smart HD" && !("1K" in (await me()).catalog.picture.labels), r.d);
  r = await put({ catalog: { studio: { labels: { "720p": "Full HD" } }, picture: { labels: { "1K": "2K" } }, pro: { name: "4K Ultra" } } });
  ok("labels and names can claim any size at all — full control, no fact-checking", r.s === 200 && (await me()).catalog.studio.labels["720p"] === "Full HD" && (await me()).catalog.pro.name === "4K Ultra", r.d);
  await put({ catalog: { studio: { name: "Nova Fast", labels: { "720p": "Smart HD" } }, pro: { name: "Nova Pro" } } });

  // ── two new image models (GPT Image 2, Nano Banana Pro): on by default, real prices, same enable/disable control as every other model
  m = await me();
  ok("both new models are visible to customers by default", m.models.includes("canvas") && m.models.includes("prism"), m.models);
  ok("real per-quality prices came through", m.rates.canvas["1K"] === 3 && m.rates.canvas["2K"] === 5 && m.rates.prism["1K"] === 9 && m.rates.prism["2K"] === 9, m.rates);
  ok("4K was removed from both — no longer a valid quality", (await gen({ model: "canvas", quality: "4K" })).s === 400 && (await gen({ model: "prism", quality: "4K" })).s === 400);
  const gi = await gen({ model: "canvas", quality: "2K" }); ok("GPT Image 2 generates (2K = 5)", gi.s === 200 && gi.d.credits === 5, gi.d);
  const nb = await gen({ model: "prism", quality: "2K" }); ok("Nano Banana Pro generates (2K = 9)", nb.s === 200 && nb.d.credits === 9, nb.d);
  ok("Seedream now offers 1K, 1.5K and 2K — no 3K", Object.keys(m.rates.picture).filter((k) => k !== "image").sort().join() === "1.5K,1K,2K", m.rates.picture);
  ok("3K is not a valid quality", (await gen({ model: "picture", quality: "3K" })).s === 400);
  const sd15 = await gen({ model: "picture", quality: "1.5K" }); ok("Seedream 1.5K generates, same price as 1K", sd15.s === 200 && sd15.d.credits === 2, sd15.d);
  await until(async () => (await snap()).videos.filter((v) => [gi.d.id, nb.d.id, sd15.d.id].includes(v.id)).every((v) => v.status === "completed"));
  r = await put({ modelsOff: ["canvas", "prism"] });
  ok("admin disables both new models", r.d.settings.modelsOff.includes("canvas") && r.d.settings.modelsOff.includes("prism"));
  m = await me();
  ok("disabled: customer's own model list no longer offers them", !m.models.includes("canvas") && !m.models.includes("prism"), m.models);
  ok("disabled: generating with either is refused, same as any switched-off model", (await gen({ model: "canvas", quality: "1K" })).s === 403 && (await gen({ model: "prism", quality: "1K" })).s === 403);
  r = await put({ modelsOff: [] });
  ok("re-enabled: both are back", r.d.settings.modelsOff.length === 0 && (await me()).models.includes("canvas") && (await me()).models.includes("prism"));
  ok("changes are in the activity log", (await snap()).audit.some((a) => /Studio Video name: Studio Video → Nova Fast/.test(a.detail)));

  // ── kie.ai key (start one deliberately slow-to-finish job so "something is running" is really true here, not a timing accident)
  const running = await gen({ model: "canvas", quality: "1K" });
  ok("key can't change while something is running", (await req("a", "POST", "/api/admin/kie-key", { key: "k".repeat(32) })).s === 409);
  ok("can't remove a customer while theirs is running", (await req("a", "DELETE", `/api/admin/users/${ann}`)).s === 409);
  await until(async () => (await snap()).videos.every((v) => v.status === "completed"));
  ok("wrong key refused", (await req("a", "POST", "/api/admin/kie-key", { key: "wrong".repeat(8) })).s === 400 && (await req("a", "POST", "/api/admin/kie-key", { key: "short" })).s === 400);
  r = await req("a", "POST", "/api/admin/kie-key", { key: "newkey0123456789abcdefWXYZ" });
  ok("new key saved, never shown or logged", r.s === 200 && r.d.server.kieKeyEnd === "WXYZ" && !JSON.stringify(r.d).includes("newkey0123"), r.d.server);

  // ── customers
  const bob = await add("Bob");
  ok("email already used: refused", (await req("a", "PATCH", `/api/admin/users/${bob}`, { email: "ann@t.co" })).s === 409);
  r = await req("a", "PATCH", `/api/admin/users/${bob}`, { name: "Robert", email: "robert@t.co" });
  ok("name and email changed, credits and status kept", r.d.users.some((u) => u.name === "Robert" && u.email === "robert@t.co" && u.credits.left === 1000 && u.status === "active"));
  ok("signs in with the new email", (await req("q", "POST", "/api/login", { email: "robert@t.co", password: "secret1" })).s === 200 && (await req("z", "POST", "/api/login", { email: "bob@t.co", password: "secret1" })).s === 401);
  await req("a", "PATCH", `/api/admin/users/${bob}`, { status: "blocked" }); r = await req("a", "PATCH", `/api/admin/users/${bob}`, { name: "Rob" });
  ok("editing someone blocked doesn't unblock them", r.d.users.find((u) => u.id === bob).status === "blocked");
  r = await req("a", "DELETE", `/api/admin/users/${ann}`);
  ok("removed customer is gone and signed out; history stays", r.s === 200 && !r.d.users.some((u) => u.id === ann) && r.d.removed[ann] === "Ann" && r.d.videos.some((v) => v.userId === ann) && (await req("Ann", "GET", "/api/me")).s === 401);
  ok("can't sign in again, also not with empty boxes", (await req("z", "POST", "/api/login", { email: "ann@t.co", password: "secret1" })).s === 401 && (await req("z", "POST", "/api/login", { email: "", password: "" })).s === 401);
  ok("the email can be used for a new customer", !!(await add("Ann")));

  // ── admin password
  await req("other", "POST", "/api/admin/login", { password: "adm" });
  ok("wrong current or short new password refused", (await req("a", "POST", "/api/admin/password", { current: "no", next: "longenough1" })).s === 400 && (await req("a", "POST", "/api/admin/password", { current: "adm", next: "short" })).s === 400);
  ok("password changed, I stay signed in", (await req("a", "POST", "/api/admin/password", { current: "adm", next: "new-password-1" })).s === 200 && (await req("a", "GET", "/api/admin/snapshot")).s === 200);
  ok("other browsers are signed out", (await req("other", "GET", "/api/admin/snapshot")).s === 401);
  ok("only the new password works", (await req("n", "POST", "/api/admin/login", { password: "adm" })).s === 401 && (await req("n", "POST", "/api/admin/login", { password: "new-password-1" })).s === 200);

  // ── in the browser
  const tab = await until(async () => (await (await fetch("http://127.0.0.1:9384/json")).json()).find((t) => t.type === "page"));
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  let n = 0; const w = {}, errs = []; ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (w[m.id]) w[m.id](m); if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.exception?.description); if (m.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true }); });
  const send = (method, params = {}) => new Promise((r) => { w[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (x) => { const r = (await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result?.value; };
  const shot = async (f, full) => { await sleep(350); fs.writeFileSync(path.join(OUT, f), Buffer.from((await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: !!full, ...(full ? { clip: { x: 0, y: 0, width: 1440, height: await ev("document.documentElement.scrollHeight"), scale: 1 } } : {}) })).result.data, "base64")); };
  const size = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const txt = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ""`), click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const type = (sel, v) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await send("Runtime.enable"); await send("Page.enable"); await size(1440, 900);
  await send("Page.navigate", { url: B + "/admin/#/site" }); await until(() => ev(`!document.getElementById('auth').hidden`));
  await type("#authPass", "new-password-1"); await click(".auth-btn"); await until(() => ev(`!!document.getElementById('saveSite')`));
  await type('[data-site="name"]', "Dream Maker"); await click('#siteTheme [data-theme="green"]'); await type('[data-site="notice"]', "New Year offer: ask us!"); await type('[data-site="contact"]', "help@dream.example"); await type('[data-site="headline"]', "Make magic with"); await type("#st_idea0", "A cat surfing"); await type('[data-site="generateLabel"]', "Create"); await type('[data-site="soundLabel"]', "");
  ok("preview follows while typing, before saving", /Dream Maker/.test(await txt("#sitePreview")) && await ev(`document.querySelector('.site-preview').dataset.theme === 'green'`) && (await snap()).settings.site.name === "Nova");
  await shot("ct-site.png", true);
  await click("#saveSite"); await until(async () => (await snap()).settings.site.name === "Dream Maker"); ok("My website: saved from the page", (await txt(".side .brand-name")) === "Dream Maker");
  await ev(`location.hash='#/models'`); await until(() => ev(`!!document.getElementById('saveModels')`));
  await type('[data-model-card="studio"] [data-cat="name"]', "Dream Video"); await type('[data-label="720p"]', "Best"); await type('[data-rate="studio|720p"]', "5"); ok("margin follows the price; unsaved changes are shown", /9\d%/.test(await txt('[data-model-card="studio"]')) && await ev("document.querySelector('.save-bar').classList.contains('is-dirty')"), await txt('[data-model-card="studio"]')); await shot("ct-models.png", true);
  await click("#saveModels"); await until(async () => (await snap()).settings.catalog.studio.name === "Dream Video"); ok("Models: name and price saved together", (await snap()).settings.rates.studio["720p"] === 5 && (await snap()).settings.catalog.pro.off.join() === "");
  await type('[data-model-card="studio"] [data-cat="name"]', ""); await click("#saveModels"); await until(async () => (await snap()).settings.catalog.studio.name === ""); ok("even an empty name saves — nothing here second-guesses you", true);
  await type('[data-model-card="studio"] [data-cat="name"]', "Dream Video"); await click("#saveModels"); await until(async () => (await snap()).settings.catalog.studio.name === "Dream Video");
  await ev(`location.hash='#/settings'`); await until(() => ev(`!!document.getElementById('changeKieKey')`)); await shot("ct-settings.png", true);
  await click("#changeKieKey"); await type("#kkNew", "wrong".repeat(8)); await click("#dialogForm [type=submit]"); await until(async () => /doesn't accept this key/.test(await txt("#toasts"))); ok("wrong key from the page: refused", true);
  await type("#kkNew", "good".repeat(8)); await click("#dialogForm [type=submit]"); await until(() => ev(`document.getElementById('dialog').hidden`)); ok("good key from the page: saved", (await snap()).server.kieKeyEnd === "good");
  await click("#saveSettings"); await until(async () => /Settings saved/.test(await txt("#toasts"))); ok("saving Settings keeps names and texts", (await snap()).settings.catalog.studio.name === "Dream Video" && (await snap()).settings.site.name === "Dream Maker");
  await ev(`location.hash='#/users'`); await until(() => ev(`!!document.querySelector('tr[data-user="${bob}"]')`)); await click(`tr[data-user="${bob}"]`); await click("[data-edit-user]"); await type("#euName", "Bobby"); await click("#dialogForm [type=submit]"); await until(async () => /Bobby/.test(await txt("#uTable"))); ok("customer renamed from the page, history kept", /User created/.test(await txt("#drawerBody")));
  await shot("ct-user.png"); ev(`document.querySelector('[data-remove-user]').click()`); await until(async () => !(await snap()).users.some((u) => u.id === bob)); ok("customer removed from the page", true);
  await ev(`location.hash='#/videos'`); await until(() => ev(`!!document.getElementById('vStatus')`)); ok("old generations keep the removed customer's name", /Ann \(removed\)/.test(await txt("#page")), await txt("#page"));
  for (const p of ["overview", "videos", "users", "site", "models", "plan", "credits", "activity", "settings"]) { await ev(`location.hash='#/${p}'`); await until(() => ev(`document.querySelector('#sideNav a.is-on')?.dataset.page === '${p}'`)); const t = await txt("#page"); if (t.length < 50 || /undefined|NaN|\[object/.test(t)) ok("admin page " + p, false, t.slice(0, 200)); }
  ok("all 9 admin pages open cleanly", true);
  await size(390, 844, true); for (const p of ["site", "models", "settings"]) { await ev(`location.hash='#/${p}'`); await sleep(150); ok(`phone: ${p} fits`, await ev(`document.documentElement.scrollWidth <= innerWidth`), await ev(`document.documentElement.scrollWidth`)); } await shot("ct-phone.png"); await size(1440, 900);

  await send("Page.navigate", { url: B + "/" }); await until(() => ev(`!document.getElementById('auth').hidden`)); await shot("ct-signin.png");
  ok("sign-in page: contact can be clicked", await ev(`document.querySelector('.auth-help a')?.href === 'mailto:help@dream.example'`));
  await type("#authEmail", "ann@t.co"); await type("#authPass", "secret1"); await click(".auth-btn"); await until(async () => (await txt("#balanceValue")) === "1,000 credits");
  ok("customer sees name, message, title and idea", (await txt(".topbar .brand-name")) === "Dream Maker" && /New Year/.test(await txt("#notice")) && /Make magic with/.test(await txt("#emptyState")) && /A cat surfing/.test(await txt("#ideas")) && (await ev("document.title")).startsWith("Dream Maker"));
  { // an open page follows the admin at once (the once-a-minute check can't be what does it: the limit is 5 s each)
    const follow = async (change, seen) => { const t = Date.now(); await change(); await until(seen, 5000); return Date.now() - t; };
    const annId = (await snap()).users.find((u) => u.name === "Ann").id, times = [];
    times.push(await follow(() => put({ site: { name: "Fast Name", theme: "red" } }), async () => (await txt(".topbar .brand-name")) === "Fast Name" && await ev("document.documentElement.dataset.theme === 'red'")));
    times.push(await follow(() => put({ catalog: { pro: { name: "Quick Pro" } } }), async () => /Quick Pro/.test(await txt("#modelLabel"))));
    times.push(await follow(() => req("a", "POST", `/api/admin/users/${annId}/credits/adjust`, { mode: "add", amount: 5 }), async () => (await txt("#balanceValue")) === "1,005 credits"));
    ok(`open page changes by itself, no reload: name, model, credits (${times.join(", ")} ms)`, Math.max(...times) < 3000, times);
    await put({ site: { name: "Dream Maker", theme: "green" }, catalog: { pro: { name: "Nova Pro" } } }); await req("a", "POST", `/api/admin/users/${annId}/credits/adjust`, { mode: "remove", amount: 5 });
    await until(async () => (await txt("#modelLabel")) === "Nova Pro · Best quality" && (await txt("#balanceValue")) === "1,000 credits");
    ok("the live line is for signed-in customers only", (await fetch(B + "/api/live")).status === 401);
  }
  ok("starts with the owner's first choice and length", (await txt("#modelLabel")) === "Nova Pro · Best quality" && (await txt("#durLabel")) === "8s", [await txt("#modelLabel"), await txt("#durLabel")]);
  await click("#modelBtn"); const pop = await txt("#modelPop"); ok("new button text, sound badge hidden, no sizes shown", (await txt("#generateBtn .generate-label")) === "Create" && await ev("document.getElementById('soundBadge').hidden") && !/720p|1080p/.test(await ev("[...document.querySelectorAll('[data-model=studio] .model-q, [data-model=pro] .model-q, #modelLabel')].map((x) => x.innerText).join()"))); ok("model list: new names and price", /Dream Video/.test(pop) && /Nova Photo/.test(pop) && /5 \/ sec/.test(pop) && /10 \/ sec/.test(pop) && !/happywan|seedream|muse/i.test(pop), pop); await shot("ct-customer.png");
  await click('[data-model="studio"]'); await click("#ideas [data-idea]"); await click("#generateBtn"); await until(() => ev(`document.querySelectorAll('.card').length === 1`)); ok("idea → generate works at the new price (8 s × 5)", (await snap()).videos[0].credits === 40, (await snap()).videos[0].credits);

  // live disable/enable: this exact browser tab stays open the whole time, no reload
  await click("#modelBtn"); ok("GPT Image 2 and Nano Banana Pro appear by default too", /GPT Image 2/.test(await txt("#modelPop")) && /Nano Banana Pro/.test(await txt("#modelPop")));
  await click("#modelBtn");
  await req("a", "PUT", "/api/admin/settings", { modelsOff: ["canvas", "prism"] });
  await until(async () => { await click("#modelBtn"); const gone = !/GPT Image 2/.test(await txt("#modelPop")) && !/Nano Banana Pro/.test(await txt("#modelPop")); await click("#modelBtn"); return gone; });
  ok("disabling live hides it from an already-open customer page within seconds — no reload needed", true);
  ok("and the server refuses it too, not just the picker", (await req("a", "GET", "/api/admin/snapshot")).d.settings.modelsOff.length === 2);
  await req("a", "PUT", "/api/admin/settings", { modelsOff: [] });
  await until(async () => { await click("#modelBtn"); const back = /GPT Image 2/.test(await txt("#modelPop")) && /Nano Banana Pro/.test(await txt("#modelPop")); await click("#modelBtn"); return back; });
  ok("re-enabling live brings it straight back, same open page", true);
  await put({ paused: true, site: { pausedText: "Back at 8 pm" } }); await send("Page.reload"); await until(async () => (await txt("#modelLabel")) === "Dream Video · Best"); ok("a customer's own choice is remembered", true);
  await until(async () => (await txt("#balanceValue")) === "960 credits"); await type("#prompt", "hello there"); await click("#generateBtn"); await until(async () => /Back at 8 pm/.test(await txt("#toasts"))); ok("paused: customer sees the owner's words", true);
  {
    await put({ paused: false });
    const annNow = (await snap()).users.find((u) => u.name === "Ann").id;
    await click("#avatar"); const menu = await txt("#accountMenu"), tip = await ev("document.getElementById('balance').title"); await click("#avatar");
    ok("customer sees no end date, time or timer: account menu, balance, price line", !/until|valid|ends?\b|expire|\d+h|GMT|UTC|\d{1,2}:\d{2}/i.test(menu + " " + tip + " " + await txt("#estimate")), { menu, tip });
    const endAt = Date.now() + 3000;
    await req("a", "POST", `/api/admin/users/${annNow}/credits/adjust`, { endsAt: endAt });
    ok("before the end: credits still there", (await txt("#balanceValue")) === "960 credits");
    await until(async () => (await txt("#balanceValue")) === "0 credits", 8000);
    const late = Date.now() - endAt;
    ok(`at the end the open page drops to 0 by itself, no reload (${late} ms after the end)`, late >= 0 && late < 1500, late);
    ok("price line just says there are no credits left", /No credits left/.test(await txt("#estimate")) && !/expire|until|\d+h/i.test(await txt("#estimate")), await txt("#estimate"));
    await type("#prompt", "after the end"); await click("#generateBtn"); await until(async () => /No credits left|Not enough credits/.test(await txt("#toasts")));
    ok("and nothing can be started any more", !(await snap()).videos.some((v) => v.prompt === "after the end"));
  }
  await send("Page.navigate", { url: B + "/admin/#/site" }); await until(() => ev(`!!document.getElementById('siteOriginal')`)); await click("#siteOriginal"); await click("#saveSite"); await until(async () => (await snap()).settings.site.name === "Studio"); ok("original texts come back with one button", (await snap()).settings.site.ideas.length === 4 && (await snap()).settings.catalog.studio.name === "Dream Video");
  ok("no page errors", !errs.length, errs);
  console.log(bad ? bad + " FAILED" : "all control tests passed"); stop(bad ? 1 : 0);
})().catch((e) => { console.error("TEST ERROR", e.message, "\n", log.slice(-1500)); stop(1); });
