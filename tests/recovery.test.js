// Whole server (memory store, mock kie.ai): automatic retries, allowance, idempotency, browser recovery.
const { spawn } = require("child_process"); const path = require("path"), fs = require("fs");
const D = path.join(__dirname, "..") + path.sep, OUT = path.join(require("os").tmpdir(), "studio-tests"), B = "http://localhost:3177";
fs.mkdirSync(OUT, { recursive: true });
const srv = spawn(process.execPath, ["server.js"], { cwd: D, env: { ...process.env, STORE: "memory", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", BEATAPI_API_KEY: "mock", MOCK_MS: "4000", RETRY_DELAY_MS: "1000", ADMIN_PASSWORD: "adm", SESSION_SECRET: "s", PORT: "3177" } });
let log = ""; srv.stderr.on("data", (d) => (log += d)); srv.stdout.on("data", (d) => (log += d));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--remote-debugging-port=9377", `--user-data-dir=${path.join(OUT, "cpf-" + Date.now())}`, "--window-size=1440,900", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 60000) { const end = Date.now() + ms; for (;;) { try { const r = await fn(); if (r) return r; } catch {} if (Date.now() > end) throw new Error("timed out waiting: " + fn); await sleep(200); } }
const jar = {}; let bad = 0;
const ok = (n, c, x = "") => { if (!c) bad++; console.log(c ? "PASS" : "FAIL", n, x); };
async function req(who, m, p, b) { const r = await fetch(B + p, { method: m, headers: { ...(jar[who] ? { Cookie: jar[who] } : {}), "Content-Type": "application/json" }, body: b && JSON.stringify(b) }); const c = r.headers.get("set-cookie"); if (c) jar[who] = c.split(";")[0]; return { s: r.status, d: await r.json().catch(() => ({})) }; }
const stop = (c) => { srv.kill(); chrome.kill(); process.exit(c); };
(async () => {
  await until(async () => (await fetch(B + "/api/health")).ok);
  await req("a", "POST", "/api/admin/login", { password: "adm" });
  const mk = async (email) => { const r = await req("a", "POST", "/api/admin/users", { name: email, email, password: "secret1", credits: 100, days: 7, usd: 0 }); return r.d.users.find((u) => u.email === email).id; };
  const uidA = await mk("a@t.co"); await mk("b@t.co");
  await req("u", "POST", "/api/login", { email: "a@t.co", password: "secret1" });
  const gen = (prompt, requestKey) => req("u", "POST", "/api/videos", { prompt, duration: 4, requestKey });
  const once = await gen("one [fail-once]", "k1"), again = await gen("one [fail-once]", "k1");
  ok("same click sent twice gives one video", once.d.id === again.d.id);
  const always = await gen("two [fail-always]", "k2"), pol = await gen("three [policy]", "k3");
  const row = async (id) => (await req("a", "GET", "/api/admin/snapshot")).d.videos.find((v) => v.id === id);
  const end = (id) => until(async () => { const v = await row(id); return ["completed", "failed"].includes(v.status) && v; }, 120000);
  const [v1, v2, v3] = await Promise.all([end(once.d.id), end(always.d.id), end(pol.d.id)]);
  ok("failed once -> retried by itself -> completed", v1.status === "completed" && v1.attempts.length === 2, v1.attempts.map((a) => a.result).join(","));
  ok("keeps failing -> stops after 3 attempts", v2.status === "failed" && v2.attempts.length === 3);
  ok("rejected prompt -> not retried", v3.status === "failed" && v3.attempts.length === 1);
  const me = (await req("u", "GET", "/api/me")).d; ok("only the 1 success charged (100 -> 88)", me.creditsLeft === 88, me.creditsLeft);
  const snap = (await req("a", "GET", "/api/admin/snapshot")).d;
  const set = await req("a", "PUT", "/api/admin/settings", { ...snap.settings, autoRetries: 0 });
  ok("retries setting saves 0", set.d.settings.autoRetries === 0);
  await req("a", "PUT", "/api/admin/settings", { ...snap.settings, autoRetries: 2 });

  // browser: network failures injected into fetch
  const tab = await until(async () => (await (await fetch("http://127.0.0.1:9377/json")).json()).find((t) => t.type === "page"));
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  let n = 0; const w = {}, errs = []; ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (w[m.id]) w[m.id](m); if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.exception?.description); });
  const send = (method, params = {}) => new Promise((r) => { w[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (x) => (await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true })).result?.result?.value;
  const shot = async (f) => fs.writeFileSync(path.join(OUT, f), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  await send("Runtime.enable"); await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch; let h = 2; window.__drop = 0; window.fetch = async (u, o) => { if (String(u).endsWith('/videos') && !o?.method && h-- > 0) throw new TypeError('Failed to fetch'); const r = await f(u, o); if (o?.method === 'POST' && String(u).endsWith('/videos') && window.__drop-- > 0) throw new TypeError('Failed to fetch'); return r; }; })()` });
  await send("Page.navigate", { url: B + "/" });
  await until(() => ev(`!document.getElementById('auth').hidden`));
  ok("server slow to wake: page retries", true);
  await ev(`document.getElementById('authEmail').value='b@t.co';document.getElementById('authPass').value='secret1';document.querySelector('.auth-btn').click()`);
  await until(() => ev(`document.getElementById('balanceValue').textContent === '100 credits'`));
  await ev(`window.__drop = 1; const t=document.getElementById('prompt'); t.value='browser [fail-once]'; t.dispatchEvent(new Event('input')); document.getElementById('generateBtn').click()`);
  await until(() => ev(`document.querySelectorAll('.card').length > 0`));
  ok("lost reply on Generate: resent, still one video", (await req("a", "GET", "/api/admin/snapshot")).d.videos.filter((v) => v.prompt.startsWith("browser")).length === 1);
  await until(() => ev(`/Trying again \\(2 of 3\\)/.test(document.querySelector('.card').textContent)`)); ok("card says Trying again (2 of 3)", true); await shot("retry-card.png");
  await until(() => ev(`document.getElementById('balanceValue').textContent === '70 credits'`)); ok("then completes and charges once", true);
  // upload: server unreachable -> tile offers retry -> works
  await ev(`(() => { const S = XMLHttpRequest.prototype.send; window.__x = 3; XMLHttpRequest.prototype.send = function (b) { if (window.__x-- > 0) return setTimeout(() => this.onerror(), 10); return S.call(this, b); }; const d = new DataTransfer(); d.items.add(new File([new Uint8Array(50)], 'a.png', { type: 'image/png' })); const i = document.getElementById('fileInput'); i.files = d.files; i.dispatchEvent(new Event('change')); })()`);
  await until(() => ev(`!!document.querySelector('[data-retry]')`)); await shot("retry-upload.png");
  await ev(`document.querySelector('[data-retry]').click()`);
  await until(() => ev(`!document.querySelector('.ref-progress')`)); ok("failed upload: tap to retry works", true);
  // admin
  await send("Page.navigate", { url: B + "/admin/" }); await until(() => ev(`!document.getElementById('auth').hidden`));
  await ev(`document.getElementById('authPass').value='adm';document.querySelector('.auth-btn').click()`);
  await until(() => ev(`!!document.querySelector('tr[data-video="${once.d.id}"]')`)); await ev(`document.querySelector('tr[data-video="${once.d.id}"]').click()`);
  ok("admin shows both attempts", await ev(`/Attempts/i.test(document.getElementById('drawerBody').innerText) && /generate task timeout/.test(document.getElementById('drawerBody').innerText)`)); await shot("retry-admin.png");
  await ev(`location.hash='#/settings'`); await until(() => ev(`document.getElementById('setRetries')?.value === '2'`)); ok("admin retries setting shown", true);
  ok("no page errors", !errs.length, errs.join("|"));
  console.log(bad ? bad + " FAILED" : "all flow tests passed"); stop(bad ? 1 : 0);
})().catch((e) => { console.error("TEST ERROR", e.message, "\n", log.slice(-1500)); stop(1); });
