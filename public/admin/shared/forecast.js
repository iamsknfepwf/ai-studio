// Top-up forecast, shared by the server (email alert) and the admin page.
// Answers: do the API credits cover every credit customers can still use, when do
// they run out at the current pace, how much to top up, and by when.
(function (root, make) { if (typeof module === "object") module.exports = make(); else root.StudioForecast = make(); })(this, () => {
  const DAY = 86400000;
  const API_PER_CREDIT = 2.85;    // one customer credit covers at most this many API credits (1 = $0.005): $110 / 3,500 credits keeps $60 profit
  const BIGGEST = 1800;           // dearest single video: 45 s of HappyWan 1080p
  const ROUND = 1000;             // suggest whole thousands of credits
  const ACTIVE = ["queued", "waiting", "queuing", "generating"];
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

  function plan(data, t = Date.now()) {
    const balance = Number(data.kie?.balance) || 0, leadDays = data.settings?.leadDays ?? 3;
    const done = data.videos.filter((v) => v.status === "completed" && v.kie?.creditsConsumed > 0 && v.timestamps.completedAt);

    // Pace: last 7 days, or since the first one if the site is newer than that (at least 1 day).
    const days = done.length ? Math.min(7, Math.max(1, (t - Math.min(...done.map((v) => v.timestamps.completedAt))) / DAY)) : 7;
    const recent = done.filter((v) => v.timestamps.completedAt >= t - days * DAY);
    const perDay = sum(recent, (v) => v.kie.creditsConsumed) / days;

    const customers = data.users.filter((u) => u.status === "active" && u.credits && !u.credits.expired)
      .map((u) => ({ id: u.id, left: u.credits.left, needed: u.credits.left * API_PER_CREDIT, endsAt: u.credits.endsAt }));
    // Running ones are already taken off the customer's credits, but BeatAPI hasn't charged us yet.
    const running = sum(data.videos.filter((v) => v.credits && ACTIVE.includes(v.status)), (v) => v.credits * API_PER_CREDIT);
    const needed = sum(customers, (c) => c.needed) + running;
    const missing = Math.max(0, Math.ceil(needed - balance));
    const daysLeft = perDay > 0 ? balance / perDay : null;
    const runOutAt = missing && daysLeft != null ? t + daysLeft * DAY : null;
    const topUpBy = runOutAt ? Math.max(t, runOutAt - leadDays * DAY) : null;
    const status = !missing ? "ok" : balance < Math.min(needed, BIGGEST) || (topUpBy && topUpBy <= t) ? "now" : "soon";
    return { status, balance, perDay, days, sample: recent.length, needed, running, missing, daysLeft, runOutAt, topUpBy, amount: Math.ceil(missing / ROUND) * ROUND, leadDays, customers };
  }
  return { plan, API_PER_CREDIT };
});
