// Expiry: runs the real server in this process with a clock we can move.
Object.assign(process.env, { STORE: "memory", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", BEATAPI_API_KEY: "mock", MOCK_MS: "1500", ADMIN_PASSWORD: "adm", SESSION_SECRET: "s", PORT: "3182" });
const real = Date.now; let shift = 0; Date.now = () => real() + shift;
const path = require("path"), D = path.join(__dirname, "..") + path.sep; process.chdir(D); const store = require(D + "src/storage"), kie = require(D + "src/kie"); require(D + "server.js");
const B = "http://localhost:3182", jar = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0;
const ok = (n, c, x = "") => { if (!c) bad++; console.log(c ? "PASS" : "FAIL", n, c ? "" : JSON.stringify(x)); };
const req = async (w, m, p, b) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": "application/json", ...(jar[w] ? { Cookie: jar[w] } : {}) }, body: b && JSON.stringify(b) }); const c = r.headers.get("set-cookie"); if (c) jar[w] = c.split(";")[0]; return { s: r.status, d: await r.json().catch(() => ({})) }; };
(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(B + "/api/health")).ok) break; } catch {} await sleep(100); }
  await req("a", "POST", "/api/admin/login", { password: "adm" });
  {
    const crypto = require("crypto"), salt = "ab", t = Date.now();
    await store.setJSON("settings", { paused: false, defaultAllowance: 10, lowBalanceAlert: 5000, creditsPerVideo: 180, coverDays: 30, leadDays: 3, autoRetries: 2, keepMinutes: 60 });
    await store.saveUser({ id: "u_old", name: "Old", email: "old@t.co", passwordHash: salt + ":" + crypto.scryptSync("secret1", salt, 32).toString("hex"), videosLeft: 5, videosMade: 1, status: "active", createdAt: t, sessionVersion: 1, planSeconds: 30 });
    await store.addSale({ id: "s1", at: t, userId: "u_old", videos: 5, seconds: 30, usd: 10 });
    const base = { userId: "u_old", prompt: "old one [ok]", ratio: "16:9", duration: 4, references: { images: [], videos: [], audios: [] }, refs: {}, attempts: [], typicalSeconds: 60 };
    await store.saveVideo({ ...base, id: "vid_done", status: "completed", videoUrl: "https://x/v.mp4", usedVideo: true, kie: { creditsConsumed: 24 }, timestamps: { requestedAt: t - 1000, completedAt: t } }, { isNew: true });
    await store.saveVideo({ ...base, id: "vid_run", status: "generating", taskId: await kie.createTask({ ...base }), videoUrl: null, kie: {}, attemptAt: t, timestamps: { requestedAt: t, submittedAt: t, startedAt: t } }, { isNew: true });
    ok("old account signs in", (await req("o", "POST", "/api/login", { email: "old@t.co", password: "secret1" })).s === 200);
    const m = (await req("o", "GET", "/api/me")).d; ok("old account: 0 credits until admin gives some", m.creditsLeft === 0 && m.models.length === 7 && !("videosLeft" in m), m);
    let vs; for (let i = 0; i < 300; i++) { vs = (await req("o", "GET", "/api/videos")).d.videos; if (vs.every((v) => v.status === "completed")) break; await sleep(250); }
    ok("old finished and old running videos both fine", vs.length === 2 && vs.every((v) => v.status === "completed" && v.model === "studio" && v.credits === null), vs);
    const s = (await req("a", "GET", "/api/admin/snapshot")).d; ok("admin loads old data", s.users[0].credits === null && s.sales.length === 1 && s.settings.packageCredits === 12000);
    ok("old video can't be given back as credits", (await req("a", "POST", "/api/admin/videos/vid_done/give-back")).s === 400);
    ok("give the old account credits", (await req("a", "POST", "/api/admin/users/u_old/credits", { credits: 100, days: 7, usd: 0 })).s === 200 && (await req("o", "GET", "/api/me")).d.creditsLeft === 100);
  }
  const id = (await req("a", "POST", "/api/admin/users", { name: "G", email: "g@t.co", password: "secret1", })).d.users.find((u) => u.email === "g@t.co").id;
  await req("u", "POST", "/api/login", { email: "g@t.co", password: "secret1" });
  await req("a", "POST", `/api/admin/users/${id}/credits`, { credits: 12000, days: 1, usd: 300 });
  const g = (prompt) => req("u", "POST", "/api/videos", { prompt, model: "studio", duration: 10 });
  shift = 86400000 - 1500; // just before the end
  const last = await g("last one [ok]"); ok("just before the end: starts", last.s === 200, last);
  await sleep(1600);
  const me = (await req("u", "GET", "/api/me")).d; ok("after 24:00: credits are gone", me.creditsState === "ended" && me.creditsLeft === 0, me);
  const no = await g("too late [ok]"); ok("after the end: refused, without saying when they ended", no.s === 402 && no.d.error === "No credits left", no);
  for (let i = 0; i < 60; i++) { const v = (await req("u", "GET", "/api/videos")).d.videos[0]; if (v.status === "completed") break; await sleep(250); }
  const v = (await req("u", "GET", "/api/videos")).d.videos; ok("the one already running still finishes", v.length === 1 && v[0].status === "completed", v);
  ok("no give-back after the week", (await req("a", "POST", `/api/admin/videos/${v[0].id}/give-back`)).s === 400);
  await req("a", "POST", `/api/admin/users/${id}/credits`, { credits: 12000, days: 7, usd: 300 });
  ok("renewed: exactly 12,000", (await req("u", "GET", "/api/me")).d.creditsLeft === 12000);
  // 24 hours to the millisecond: 1 ms before the end they are there, at the end they are gone
  {
    const id2 = (await req("a", "POST", "/api/admin/users", { name: "H", email: "h@t.co", password: "secret1" })).d.users.find((u) => u.email === "h@t.co").id;
    await req("h", "POST", "/api/login", { email: "h@t.co", password: "secret1" });
    const r = await req("a", "POST", `/api/admin/users/${id2}/credits`, { credits: 500, amount: 24, unit: "hours", usd: 0 });
    const c = r.d.users.find((u) => u.id === id2).credits, realNow = () => Date.now() - shift; // Date.now() itself is the moved clock
    shift = c.endsAt - realNow() - 300; ok("24 hours later minus 0.3 s: still 500", (await req("h", "GET", "/api/me")).d.creditsLeft === 500);
    shift = c.endsAt - realNow(); ok("exactly 24 hours later: 0, nothing can start", (await req("h", "GET", "/api/me")).d.creditsLeft === 0 && (await req("h", "POST", "/api/videos", { prompt: "x [ok]", model: "studio", duration: 4 })).s === 402);
  }
  // Default: no time limit. The limit only starts when the admin starts it, counted from that moment.
  {
    const id3 = (await req("a", "POST", "/api/admin/users", { name: "N", email: "n@t.co", password: "secret1" })).d.users.find((u) => u.email === "n@t.co").id;
    await req("n", "POST", "/api/login", { email: "n@t.co", password: "secret1" });
    const r = await req("a", "POST", `/api/admin/users/${id3}/credits`, { credits: 700, usd: 0 }); // nothing about time sent = the default
    const c = r.d.users.find((u) => u.id === id3).credits;
    ok("given with no time sent: no time limit", r.s === 200 && c.endsAt === null && c.length === "no time limit" && !c.expired, c);
    shift += 400 * 864e5; // more than a year later (sign in again: sessions themselves expire)
    await req("a", "POST", "/api/admin/login", { password: "adm" }); await req("n", "POST", "/api/login", { email: "n@t.co", password: "secret1" });
    const m = (await req("n", "GET", "/api/me")).d; ok("400 days later: still all 700, no time anywhere", m.creditsLeft === 700 && m.creditsState === "active" && !/endsAt|startsAt/.test(JSON.stringify(m)), m);
    ok("and they can still generate", (await req("n", "POST", "/api/videos", { prompt: "still fine [ok]", model: "studio", duration: 4 })).s === 200);
    const start = Date.now(), s1 = await req("a", "POST", `/api/admin/users/${id3}/credits/adjust`, { limit: { amount: 24, unit: "hours" } }), after = Date.now();
    const c2 = s1.d.users.find((u) => u.id === id3).credits;
    ok("admin starts 24 hours: counted from that moment", s1.s === 200 && c2.endsAt - start >= 864e5 && c2.endsAt - after <= 864e5 && c2.left === 688, { c2, start, after });
    ok("the change is in the activity log", s1.d.audit.some((a) => a.action === "Time limit started" && /24 hours from now/.test(a.detail)), s1.d.audit[0]);
    shift += c2.endsAt - Date.now() - 300; ok("24 hours after starting minus 0.3 s: still there", (await req("n", "GET", "/api/me")).d.creditsLeft === 688);
    shift += 300; ok("exactly 24 hours after starting: 0", (await req("n", "GET", "/api/me")).d.creditsLeft === 0 && (await req("n", "GET", "/api/me")).d.creditsState === "ended");
    const s2 = await req("a", "POST", `/api/admin/users/${id3}/credits/adjust`, { noLimit: true });
    ok("admin removes the time limit: the 688 are back and stay", s2.s === 200 && s2.d.users.find((u) => u.id === id3).credits.endsAt === null && (await req("n", "GET", "/api/me")).d.creditsLeft === 688);
    ok("End credits now still works with no time limit", (await req("a", "DELETE", `/api/admin/users/${id3}/credits`)).s === 200 && (await req("n", "GET", "/api/me")).d.creditsLeft === 0);
    ok("a limit of 0 or a wrong unit is refused", (await req("a", "POST", `/api/admin/users/${id3}/credits/adjust`, { limit: { amount: 0, unit: "hours" } })).s === 400 && (await req("a", "POST", `/api/admin/users/${id3}/credits/adjust`, { limit: { amount: 2, unit: "years" } })).s === 400);
  }
  console.log(bad ? bad + " FAILED" : "all expiry tests passed"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("TEST ERROR", e); process.exit(1); });
