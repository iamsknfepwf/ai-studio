// Credits, end to end on the server: memory store, simulated kie.ai. No real credits, no live database.
const { spawn } = require("child_process"), assert = require("assert"), path = require("path");
const D = path.join(__dirname, "..") + path.sep, B = "http://localhost:3181";
const { videoSeconds } = require(D + "src/lib/media"), { buildTask } = require(D + "src/kie"), forecast = require(D + "public/admin/shared/forecast");
const srv = spawn(process.execPath, ["server.js"], { cwd: D, env: { ...process.env, STORE: "memory", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", BEATAPI_API_KEY: "mock", MOCK_MS: "2500", RETRY_DELAY_MS: "500", ADMIN_PASSWORD: "adm", SESSION_SECRET: "s", PORT: "3181" } });
let log = ""; srv.stderr.on("data", (d) => (log += d)); srv.stdout.on("data", (d) => (log += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), jar = {}; let bad = 0;
const ok = (n, c, x = "") => { if (!c) bad++; console.log(c ? "PASS" : "FAIL", n, c ? "" : JSON.stringify(x)); };
const until = async (fn, ms = 60000) => { const e = Date.now() + ms; for (;;) { try { const r = await fn(); if (r) return r; } catch {} if (Date.now() > e) throw new Error("timed out: " + fn); await sleep(150); } };
const req = async (w, m, p, b, type) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": type || "application/json", ...(jar[w] ? { Cookie: jar[w] } : {}) }, body: type ? b : b && JSON.stringify(b) }); const c = r.headers.get("set-cookie"); if (c) jar[w] = c.split(";")[0]; return { s: r.status, d: await r.json().catch(() => ({})) }; };
// tiny MP4 header: movie length + track length
const box = (t, ...c) => { const b = Buffer.concat(c), h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8); h.write(t, 4, "latin1"); return Buffer.concat([h, b]); };
const head = (scale, len) => { const b = Buffer.alloc(100); b.writeUInt32BE(scale, 12); b.writeUInt32BE(len, 16); return b; };
const mp4 = (sec, track = sec) => Buffer.concat([box("ftyp", Buffer.from("isom0000")), box("moov", box("mvhd", head(1000, Math.round(sec * 1000))), box("trak", box("mdia", box("mdhd", head(30000, Math.round(track * 30000))))))]);

(async () => {
  ok("video length read from the file", Math.abs(videoSeconds(mp4(4.2)) - 4.2) < 0.01);
  ok("faked short header is ignored (real track is longer)", videoSeconds(mp4(1, 40)) === 40);
  ok("garbage and fragmented files: length unknown", videoSeconds(Buffer.from("hello world, not a video")) === null && videoSeconds(Buffer.concat([mp4(3), box("moof", Buffer.alloc(8))])) === null);
  { process.env.MEDIA_BASE = "https://media.example.workers.dev"; process.env.MEDIA_KEY = require("crypto").randomBytes(32).toString("base64url");
    const { hide, reveal } = require(D + "src/lib/mediaLinks"), real = "https://files.beatapi.io/outputs/task_abc/0.mp4", h = hide(real), h2 = hide(real, "video-1.mp4");
    ok("hidden file links: no provider in them, same link = same token, they open back to the real one", !/beatapi|task_abc/.test(h) && h === hide(real) && h.startsWith("https://media.example.workers.dev/f/") && reveal(h) === real && reveal(h2) === real, h);
    ok("hidden file links: a changed link is refused, others pass through", reveal(h.replace(/\/f\/(.)/, (m, c) => "/f/" + (c === "A" ? "B" : "A"))) === null && reveal("https://x/y") === "https://x/y");
    delete process.env.MEDIA_BASE; delete process.env.MEDIA_KEY; }
  const hw = buildTask({ model: "pro", quality: "720p", prompt: "@Image1 waves at @Video2", ratio: "auto", duration: 10, images: ["https://x/i"], videos: ["https://x/v"] });
  ok("HappyWan request matches BeatAPI's page", hw.path === "/v1/videos/tasks" && hw.body.model === "happywan" && hw.body.resolution === "720p" && hw.body.aspect_ratio === "adaptive" && hw.body.prompt === "Image 1 waves at Video 2" && hw.body.duration === 10 && hw.body.task_type === "reference" && hw.body.reference_images.length === 1, hw);
  const hw2 = buildTask({ model: "pro", quality: "720p", prompt: "x", ratio: "auto", duration: 5, images: ["https://x/i"] });
  ok("HappyWan: no 'adaptive' without a reference video", !("aspect_ratio" in hw2.body), hw2);
  const sd = buildTask({ model: "picture", quality: "1K", prompt: "a cat", ratio: "1:1" }), se = buildTask({ model: "picture", quality: "1K", prompt: "edit @Image1", ratio: "auto", images: ["https://x/i"] });
  ok("Seedream: one model, images only when editing", sd.path === "/v1/images/tasks" && sd.body.model === "seedream-5.5" && sd.body.resolution === "1K" && !sd.body.images && se.body.images.length === 1 && se.body.prompt === "edit image 1", [sd, se]);
  const mu = buildTask({ prompt: "p", ratio: "16:9", duration: 5, images: [], previousVideo: null });
  assert.deepStrictEqual(mu, { path: "/v1/videos/tasks", body: { model: "muse-video-2", prompt: "p", aspect_ratio: "16:9", duration: 5, resolution: "720p", generate_audio: true } }); ok("Muse request matches BeatAPI's page", true);
  const mx = buildTask({ prompt: "p", ratio: "16:9", duration: 5, previousVideo: "https://x/old" });
  ok("continuing a video = extend with the old video first", mx.body.task_type === "extend" && mx.body.reference_videos[0] === "https://x/old", mx);
  const mm = buildTask({ model: "minimax", quality: "1080p", prompt: "@Image1 runs", ratio: "auto", duration: 20, images: ["https://x/i"] });
  ok("MiniMax H3 request", mm.body.model === "minimax-h3" && mm.body.resolution === "1080p" && mm.body.aspect_ratio === "adaptive" && mm.body.prompt === "Image 1 runs" && mm.body.reference_images.length === 1, mm);
  const gk = buildTask({ model: "grok", quality: "720p", prompt: "p", ratio: "3:2", duration: 8, images: ["https://x/i"] });
  ok("Grok Imagine Video 1.5 request", gk.body.model === "grok-imagine-video-1.5" && gk.body.resolution === "720p" && gk.body.aspect_ratio === "3:2" && gk.body.reference_images.length === 1, gk);
  const gp = buildTask({ model: "canvas", quality: "2K", prompt: "p", ratio: "auto" }), nb = buildTask({ model: "prism", quality: "1K", prompt: "p", ratio: "1:1", images: ["https://x/i"] });
  const f4 = buildTask({ model: "flare", quality: "4K", prompt: "p @Image1", ratio: "auto", images: ["https://x/i"] }), s2 = buildTask({ model: "sunburst", quality: "2K", prompt: "p", ratio: "1:1" }), c4 = buildTask({ model: "canvas", quality: "4K", prompt: "p", ratio: "1:1" });
  ok("GPT Image 2.5 Flare/Sunburst and GPT Image 2 4K requests", f4.path === "/v1/images/tasks" && f4.body.model === "gpt-image-2.5-flare" && f4.body.resolution === "4K" && f4.body.images.length === 1 && f4.body.prompt === "p image 1" && s2.body.model === "gpt-image-2.5-sunburst" && c4.body.resolution === "4K", [f4, s2, c4]);
  const tb = buildTask({ model: "flare", quality: "1K", prompt: "a logo", ratio: "1:1", background: "transparent" }), tn = buildTask({ model: "prism", quality: "1K", prompt: "p", ratio: "1:1", background: "transparent" });
  ok("transparent background: sent for GPT Image, never for models without it", tb.body.background === "transparent" && !("background" in tn.body) && !("background" in gp.body), [tb, tn]);
  ok("GPT Image 2 and Nano Banana Pro requests", gp.body.model === "gpt-image-2" && gp.body.resolution === "2K" && nb.body.model === "nano-banana-pro" && nb.body.images.length === 1 && nb.body.output_format === "png", [gp, nb]);
  const { quote } = require(D + "public/shared/models"), costs = require(D + "src/kie/costs");
  ok("MiniMax: 16-30 s cost double per second, for us and the customer", quote({ model: "minimax", quality: "768p", duration: 15 }).credits === 45 && quote({ model: "minimax", quality: "768p", duration: 16 }).credits === 96 && Math.abs(costs.expected({ model: "minimax", quality: "768p", duration: 16 }) - 192) < 1e-6);
  ok("every price leaves the $60 package profit ($0.01429 a credit at most)", Object.entries(costs.unitCosts).every(([id, r]) => Object.entries(r).every(([q, c]) => c * 0.005 <= 0.01429 * require(D + "public/shared/models").getRates()[id][q] + 1e-9)), costs.unitCosts);

  await until(async () => (await fetch(B + "/api/health")).ok);
  await req("a", "POST", "/api/admin/login", { password: "adm" });
  const mk = async (n, extra = {}) => { const r = await req("a", "POST", "/api/admin/users", { name: n, email: n + "@t.co", password: "secret1", ...extra }); await req(n, "POST", "/api/login", { email: n + "@t.co", password: "secret1" }); return r.d.users.find((u) => u.name === n).id; };
  const c1 = await mk("cred"), c2 = await mk("other"), c3 = await mk("gift", { credits: 50, days: 3, usd: 0 });
  const snap = async () => (await req("a", "GET", "/api/admin/snapshot")).d, me = async (w) => (await req(w, "GET", "/api/me")).d;
  const week = (id, b) => req("a", "POST", `/api/admin/users/${id}/credits`, { credits: 12000, days: 7, usd: 300, ...b });
  ok("starting a week needs the admin", (await req("cred", "POST", `/api/admin/users/${c1}/credits`, { credits: 9, days: 1, usd: 0 })).s === 401);
  ok("bad amounts refused", (await week(c1, { credits: 0 })).s === 400 && (await week(c1, { credits: 1.5 })).s === 400 && (await week(c1, { usd: -1 })).s === 400);
  const w1 = await week(c1);
  let m = await me("cred");
  const endOf = async (id) => (await snap()).users.find((u) => u.id === id).credits;
  { const c = await endOf(c1); ok("week: 12,000 credits, exactly 7 days, 9 models", m.creditsLeft === 12000 && c.endsAt - c.startsAt === 7 * 864e5 && m.models.length === 9, { m, c }); }
  ok("the customer gets no end time at all, only credits and a state", m.creditsState === "active" && !/endsAt|EndAt|startsAt|expire/i.test(JSON.stringify(m)), m);
  ok("double click on Start: one week, one sale", (await week(c1)).s === 409 && (await snap()).sales.filter((x) => x.userId === c1).length === 1);
  { const x = w1.d.sales.find((q) => q.userId === c1); ok("sale recorded at $300", x.usd === 300 && x.credits === 12000); }
  m = await me("gift"); { const c = await endOf(c3); ok("new user can start with credits (50 for 3 days)", m.creditsLeft === 50 && c.endsAt - c.startsAt === 3 * 864e5, { m, c }); }
  m = await me("other"); ok("user without credits: 0, clear refusal", m.creditsLeft === 0 && m.creditsState === "none" && (await req("other", "POST", "/api/videos", { prompt: "hello", duration: 5 })).s === 402, m);

  // how long credits last: any unit, counted from the moment it is saved, or an exact end time
  {
    const give = async (b) => { const n = "t" + Math.random().toString(36).slice(2, 8), id = await mk(n); const r = await req("a", "POST", `/api/admin/users/${id}/credits`, { credits: 100, usd: 0, ...b }); return { s: r.s, d: r.d, c: r.d.users?.find((u) => u.id === id)?.credits, n }; };
    let g = await give({ amount: 24, unit: "hours" });
    ok("ready option: 24 hours = exactly 86,400,000 ms from the moment it was saved", g.s === 200 && g.c.endsAt - g.c.startsAt === 24 * 3600e3 && g.c.length === "24 hours", g.c);
    ok("activity log and sale say \"24 hours\" and the exact end in UTC", g.d.audit[0].detail.includes("100 credits for 24 hours · ends ") && g.d.audit[0].detail.includes(" UTC") && g.d.sales.at(-1).length === "24 hours", g.d.audit[0]);
    g = await give({ amount: 90, unit: "minutes" }); ok("90 minutes", g.s === 200 && g.c.endsAt - g.c.startsAt === 90 * 60e3);
    g = await give({ amount: 2, unit: "weeks" }); ok("2 weeks", g.s === 200 && g.c.endsAt - g.c.startsAt === 14 * 864e5);
    g = await give({ amount: 1, unit: "months" });
    { const s = new Date(g.c.startsAt), e = new Date(g.c.endsAt); ok("1 month = same day and time next month (calendar month)", g.s === 200 && e.getUTCHours() === s.getUTCHours() && e.getUTCMinutes() === s.getUTCMinutes() && e.getUTCSeconds() === s.getUTCSeconds() && (e.getUTCMonth() - s.getUTCMonth() + 12) % 12 === 1, { s, e }); }
    const at = Date.now() + 5 * 3600e3 + 1234; g = await give({ endsAt: at }); ok("exact end time (to the millisecond)", g.s === 200 && g.c.endsAt === at, g.c);
    ok("too short, too long, wrong unit, not a whole number: refused", (await give({ endsAt: Date.now() + 20e3 })).s === 400 && (await give({ amount: 3, unit: "years" })).s === 400 && (await give({ amount: 1.5, unit: "hours" })).s === 400 && (await give({ amount: 800, unit: "days" })).s === 400);
    g = await give({ days: 2 }); ok("old forms with days still work", g.c.endsAt - g.c.startsAt === 2 * 864e5);
  }
  const gen = (w, b) => req(w, "POST", "/api/videos", { prompt: "test prompt [ok]", ...b });
  const done = (id) => until(async () => { const v = (await snap()).videos.find((x) => x.id === id); return ["completed", "failed"].includes(v.status) && v; });
  const jobs = [
    ["Studio 30s = 90", { model: "studio", duration: 30 }, 90, 60],
    ["HappyWan 720p 5s = 50", { model: "pro", quality: "720p", duration: 5 }, 50, 70.6],
    ["HappyWan 720p 45s = 450", { model: "pro", quality: "720p", duration: 45 }, 450, 635.4],
    ["Seedream 1K = 2", { model: "picture", quality: "1K" }, 2, 2.98],
    ["Seedream 1.5K = 2", { model: "picture", quality: "1.5K" }, 2, 2.98],
    ["Seedream 2K = 4", { model: "picture", quality: "2K" }, 4, 5.28],
    ["GPT Image 2 1K = 3", { model: "canvas", quality: "1K" }, 3, 2.6],
    ["GPT Image 2 2K = 5", { model: "canvas", quality: "2K" }, 5, 4],
    ["Nano Banana Pro 1K = 9", { model: "prism", quality: "1K" }, 9, 7.8],
    ["Nano Banana Pro 2K = 9", { model: "prism", quality: "2K" }, 9, 7.8],
  ];
  const started = await Promise.all(jobs.map(([, b, credits]) => gen("cred", { ...b, credits })));
  ok("all ten start", started.every((r) => r.s === 200), started.map((r) => r.d.error));
  m = await me("cred"); ok("credits are reserved at once (624)", m.creditsLeft === 12000 - 624, m.creditsLeft);
  const ends = await Promise.all(started.map((r) => done(r.d.id)));
  jobs.forEach(([n, , credits, api], i) => ok(n, ends[i].status === "completed" && ends[i].credits === credits && Math.abs(ends[i].kie.creditsConsumed - api) < 0.01, ends[i]));
  const nw = [["MiniMax H3 768p 10s = 30", { model: "minimax", quality: "768p", duration: 10 }, 30, 60], ["MiniMax H3 1080p 20s = 160 (double after 15 s)", { model: "minimax", quality: "1080p", duration: 20 }, 160, 376], ["Grok Imagine 1.5 720p 8s = 32", { model: "grok", quality: "720p", duration: 8 }, 32, 80]];
  const st2 = await Promise.all(nw.map(([, b, credits]) => gen("cred", { ...b, credits })));
  const en2 = await Promise.all(st2.map((r) => done(r.d.id)));
  nw.forEach(([n, , credits, api], i) => ok(n, st2[i].s === 200 && en2[i].status === "completed" && en2[i].credits === credits && Math.abs(en2[i].kie.creditsConsumed - api) < 0.01, [st2[i].d, en2[i]]));
  const extra = nw.reduce((t, x) => t + x[2], 0), extraCost = nw.reduce((t, x) => t + x[3], 0);
  let s = await snap(), u = s.users.find((x) => x.id === c1);
  ok("success keeps the charge; real cost tracked", u.credits.left === 11376 - extra && Math.abs(u.credits.cost - 799.44 - extraCost) < 0.01, u.credits);
  ok("all 13 counted as made, even when finishing together", u.videosMade === 13, u.videosMade);
  { const id = ends[3].id, d1 = await req("cred", "DELETE", `/api/videos/${id}`), list = (await req("cred", "GET", "/api/videos")).d.videos;
    ok("customer deletes a finished one: gone from their page, kept in admin", d1.s === 200 && !list.some((x) => x.id === id) && (await snap()).videos.some((x) => x.id === id), [d1, list.length]);
    ok("deleting it again: not found", (await req("cred", "DELETE", `/api/videos/${id}`)).s === 404); }
  { const h = (await req("cred", "GET", "/api/history")).d, raw = JSON.stringify(h).toLowerCase();
    ok("history: every generation incl. deleted, plan numbers, statuses", h.items.length >= 13 && h.items.some((x) => x.id === ends[3].id && x.deleted) && h.plan && h.plan.left === (await me("cred")).creditsLeft && h.items.every((x) => ["queued", "processing", "completed", "failed"].includes(x.status)), h.plan);
    ok("history: no provider, cost or end date in it", !/beatapi|kie|expectedcost|costtime|endsat|expires/.test(raw)); }
  ok("customer sees no provider task id or cost", !/task|kie|expectedCost|periodId/i.test(Object.keys(started[0].d).join()), Object.keys(started[0].d));

  // failures
  const f = await gen("cred", { prompt: "x [fail-always]", model: "pro", quality: "720p", duration: 10 });
  ok("reserved while failing", (await me("cred")).creditsLeft === 11376 - extra - 100);
  const fv = await done(f.d.id); ok("failed 3 times, then refunded once", fv.status === "failed" && fv.attempts.length === 3 && (await me("cred")).creditsLeft === 11376 - extra);
  const r1 = await gen("cred", { prompt: "y [fail-once]", model: "studio", duration: 10 }); await done(r1.d.id);
  ok("failed once, retried, charged once", (await me("cred")).creditsLeft === 11376 - extra - 30);
  const k = { prompt: "same click [ok]", model: "studio", duration: 10, requestKey: "kk" }, [a1, a2] = await Promise.all([gen("cred", k), gen("cred", k)]); const a3 = await gen("cred", k);
  ok("same click three times: one video, one charge", a3.s === 200 && [a1, a2].some((x) => x.s === 200) && (await me("cred")).creditsLeft === 11376 - extra - 60, [a1.s, a2.s, a3.s]);
  await done(a3.d.id);

  // rules
  ok("Auto length refused", (await gen("cred", { model: "studio", duration: -1 })).s === 400);
  ok("480p and 3K refused", (await gen("cred", { model: "pro", quality: "480p", duration: 5 })).s === 400 && (await gen("cred", { model: "picture", quality: "3K" })).s === 400);
  ok("unknown model refused", (await gen("cred", { model: "__proto__" })).s === 400 && (await gen("cred", { model: "muse" })).s === 400);
  ok("price on screen differs: refused, not charged", (await gen("cred", { model: "studio", duration: 10, credits: 5 })).s === 400);
  ok("file links we don't know are refused", (await gen("cred", { model: "picture", quality: "1K", references: { images: ["https://evil.example/a.png"] } })).s === 400);
  const up = async (w, kind, type, buf) => (await req(w, "POST", `/api/uploads?kind=${kind}&name=a`, buf, type)).d;
  const img = []; for (let i = 0; i < 5; i++) img.push((await up("cred", "image", "image/png", Buffer.alloc(50))).url);
  const ed = await gen("cred", { model: "picture", quality: "1K", ratio: "auto", references: { images: img } });
  ok("1K edit + 5 images = 7", ed.s === 200 && ed.d.credits === 7, ed.d);
  ok("someone else's upload is refused", (await week(c2, { credits: 100 })).s === 200 && (await gen("other", { model: "picture", references: { images: [img[0]] } })).s === 400);
  const v42 = await up("cred", "video", "video/mp4", mp4(4.2)); ok("upload reports its measured length", Math.abs(v42.seconds - 4.2) < 0.01);
  const hv = await gen("cred", { model: "pro", quality: "720p", duration: 5, references: { videos: [v42.url] } });
  ok("HappyWan 5s + 4.2s reference = 100", hv.d.credits === 100, hv.d); const hve = await done(hv.d.id); ok("its real cost is covered", hve.kie.creditsConsumed <= 200);
  const junk = await up("cred", "video", "video/mp4", Buffer.alloc(200)), long = await up("cred", "video", "video/mp4", mp4(50));
  ok("unreadable or too long reference refused", (await gen("cred", { model: "pro", duration: 5, references: { videos: [junk.url] } })).s === 400 && (await gen("cred", { model: "pro", duration: 5, references: { videos: [long.url] } })).s === 400);
  const wrong = await gen("cred", { model: "pro", duration: 5, references: { images: [v42.url] } }); ok("a video can't be passed off as a free image", wrong.s === 400);
  await done(ed.d.id);

  // not enough / many at once
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => gen("other", { prompt: `b${i} [ok]`, model: "studio", duration: 10 })));
  const won = burst.filter((x) => x.s === 200).length, left = (await me("other")).creditsLeft;
  ok("8 at once with 100 credits: never overspent", won <= 3 && burst.every((x) => [200, 402].includes(x.s)) && left === 100 - won * 30, { won, left });
  ok("refused ones leave no card behind", (await req("other", "GET", "/api/videos")).d.videos.length === won);
  ok("too expensive: refused", (await gen("other", { model: "pro", quality: "720p", duration: 30 })).s === 402);

  // admin changes
  const before = (await me("cred")).creditsLeft;
  await req("a", "POST", `/api/admin/users/${c1}/credits/adjust`, { amount: 500 }); ok("add 500", (await me("cred")).creditsLeft === before + 500);
  await req("a", "POST", `/api/admin/users/${c1}/credits/adjust`, { mode: "remove", amount: 200 }); ok("remove 200", (await me("cred")).creditsLeft === before + 300);
  ok("can't remove more than is left", (await req("a", "POST", `/api/admin/users/${c1}/credits/adjust`, { mode: "remove", amount: 99999 })).s === 400);
  ok("give back works once", (await req("a", "POST", `/api/admin/videos/${started[1].d.id}/give-back`)).s === 200 && (await req("a", "POST", `/api/admin/videos/${started[1].d.id}/give-back`)).s === 400 && (await me("cred")).creditsLeft === before + 350);

  // renew while one is still running: its refund belongs to the old week
  const late = await gen("cred", { prompt: "late [policy]", model: "studio", duration: 30 });
  await week(c1); await done(late.d.id);
  ok("renewing: fresh 12,000, no rollover, no stray refund", (await me("cred")).creditsLeft === 12000, (await me("cred")).creditsLeft);

  // overcharge switches the model off
  const oc = await gen("cred", { prompt: "z [overcharge]", model: "picture", quality: "1K" }); await done(oc.d.id);
  ok("kie.ai charges too much: model switched off + logged", !(await me("cred")).models.includes("picture") && (await gen("cred", { model: "picture" })).s === 403 && (await snap()).audit.some((x) => x.action === "Model switched off"));
  s = await snap(); await req("a", "PUT", "/api/admin/settings", { ...s.settings, modelsOff: [] }); ok("admin turns it on again", (await me("cred")).models.includes("picture"));
  const legacySave = await req("a", "PUT", "/api/admin/settings", { paused: false, defaultAllowance: 10, lowBalanceAlert: 5000, creditsPerVideo: 180, keepMinutes: 60, autoRetries: 2 });
  ok("other settings keep the package", legacySave.d.settings.packageCredits === 12000 && Array.isArray(legacySave.d.settings.modelsOff));
  ok("package default is no time limit", legacySave.d.settings.packageUnit === "never" && !("packageDays" in legacySave.d.settings), legacySave.d.settings);
  { const r = await req("a", "PUT", "/api/admin/settings", { packageAmount: 3, packageUnit: "days" }); ok("package length can be any amount and unit", r.d.settings.packageAmount === 3 && r.d.settings.packageUnit === "days"); const nv = await req("a", "PUT", "/api/admin/settings", { packageAmount: 24, packageUnit: "never" }); ok("package can be set back to no time limit", nv.d.settings.packageUnit === "never"); }

  // admin: everything else
  const adj = (b) => req("a", "POST", `/api/admin/users/${c1}/credits/adjust`, b), left0 = (await me("cred")).creditsLeft;
  await adj({ mode: "set", amount: 777 }); ok("set exactly 777", (await me("cred")).creditsLeft === 777);
  const far = Date.now() + 20 * 864e5; await adj({ endsAt: far }); m = await me("cred"); ok("move the end date only", (await endOf(c1)).endsAt === far && m.creditsLeft === 777, m);
  ok("past end date and fractions refused", (await adj({ endsAt: Date.now() - 1000 })).s === 400 && (await adj({ amount: 1.5 })).s === 400 && (await adj({ amount: -5 })).s === 400);
  const setRates = async (rates) => req("a", "PUT", "/api/admin/settings", { ...(await snap()).settings, rates });
  ok("admin can price below cost: it's their call, not blocked", (await setRates({ pro: { "720p": 9 } })).s === 200 && (await setRates({ picture: { image: 0 } })).s === 200);
  await setRates({ pro: { "720p": 10 }, picture: { image: 1 } });
  ok("negative or non-whole prices still refused", (await setRates({ studio: { "720p": -1 } })).s === 400 && (await setRates({ studio: { "720p": 2.5 } })).s === 400);
  const pr = await setRates({ studio: { "720p": 5 }, picture: { "1K": 3 } });
  ok("admin changes prices; logged", pr.d.settings.rates.studio["720p"] === 5 && pr.d.audit[0].detail.includes("Studio Video 720p price: 3 → 5"), pr.d.audit?.[0]);
  ok("customer gets the new price", (await me("cred")).rates.studio["720p"] === 5);
  ok("old price on screen: refused, not charged", (await gen("cred", { model: "studio", duration: 10, credits: 30 })).s === 400 && (await me("cred")).creditsLeft === 777);
  const np = await gen("cred", { model: "studio", duration: 10, credits: 50 }); ok("new price is charged (10s = 50)", np.s === 200 && (await me("cred")).creditsLeft === 727); await done(np.d.id);
  await setRates({ studio: { "720p": 3 }, picture: { "1K": 2 } });
  ok("end credits now", (await req("a", "DELETE", `/api/admin/users/${c1}/credits`)).s === 200 && (await me("cred")).creditsLeft === 0 && (await gen("cred", { duration: 5 })).s === 402);
  await adj({ endsAt: far }); ok("extending brings them back", (await me("cred")).creditsLeft === 727);
  ok("removed video-plan calls are gone", (await req("a", "POST", `/api/admin/users/${c1}/allowance`, { amount: 5 })).s === 404 && (await req("a", "POST", `/api/admin/users/${c1}/sales`, {})).s === 404);

  // expiry: move the server's clock past the end by using a forecast-free direct check
  const p = forecast.plan({ settings: {}, kie: { balance: 1080 }, users: [{ id: "g", status: "active", credits: { left: 12000, expired: false } }], videos: [] });
  ok("planner: 12,000 credits need 34,200 API credits → top up now", p.needed === 34200 && p.missing === 33120 && p.status === "now" && p.amount === 34000, p);
  const p2 = forecast.plan({ settings: {}, kie: { balance: 1080 }, users: [{ id: "g", status: "active" }, { id: "x", status: "active", credits: { left: 0, expired: true } }], videos: [] }); ok("planner: nobody has credits = nothing needed", p2.needed === 0 && p2.status === "ok");
  console.log(bad ? bad + " FAILED" : "all credit tests passed"); srv.kill(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("TEST ERROR", e.stack, "\n", log.slice(-1500)); srv.kill(); process.exit(1); });
