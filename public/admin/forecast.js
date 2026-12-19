// Top-up forecast, shared by the server (email alert) and the admin page.
// Answers: do the kie.ai credits cover every video already sold, when do they
// run out at the current pace, how much to top up, and by when.
(function (root, make) { if (typeof module === "object") module.exports = make(); else root.StudioForecast = make(); })(this, () => {
  const DAY = 86400000;
  const CREDITS_PER_SECOND = 6;   // kie.ai Muse Video 2.0
  const ROUND = 1000;             // suggest whole thousands of credits
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

  function plan(data, t = Date.now()) {
    const st = data.settings || {}, balance = Number(data.kie?.balance) || 0;
    const leadDays = st.leadDays ?? 3, coverDays = st.coverDays ?? 30;
    const done = data.videos.filter((v) => v.status === "completed" && v.kie?.creditsConsumed > 0 && v.timestamps.completedAt);

    // Pace: last 7 days, or since the first video if the site is newer than that (at least 1 day).
    const days = done.length ? Math.min(7, Math.max(1, (t - Math.min(...done.map((v) => v.timestamps.completedAt))) / DAY)) : 7;
    const recent = done.filter((v) => v.timestamps.completedAt >= t - days * DAY);
    const perDay = sum(recent, (v) => v.kie.creditsConsumed) / days;

    const users = data.users.filter((u) => u.status === "active").map((u) => {
      const mine = done.filter((v) => v.userId === u.id).sort((a, b) => b.timestamps.completedAt - a.timestamps.completedAt).slice(0, 50);
      const measured = mine.length >= 5; // enough videos to trust what they really make
      const perVideo = measured ? sum(mine, (v) => v.kie.creditsConsumed) / mine.length
        : u.planSeconds ? u.planSeconds * CREDITS_PER_SECOND : st.creditsPerVideo || 180;
      const videosPerDay = recent.filter((v) => v.userId === u.id).length / days;
      const left = u.videosLeft || 0;
      return { id: u.id, left, perVideo, seconds: perVideo / CREDITS_PER_SECOND, measured, needed: left * perVideo, videosPerDay, daysToFinish: left && videosPerDay ? left / videosPerDay : null };
    });

    const needed = sum(users, (u) => u.needed), videosLeft = sum(users, (u) => u.left);
    const missing = Math.max(0, Math.ceil(needed - balance));
    const nextVideo = Math.max(0, ...users.filter((u) => u.left).map((u) => u.perVideo));
    const daysLeft = perDay > 0 ? balance / perDay : null;
    const runOutAt = missing && daysLeft != null ? t + daysLeft * DAY : null;
    const topUpBy = runOutAt ? Math.max(t, runOutAt - leadDays * DAY) : null;

    // Enough for the coming period (at least 10 videos), but never more than what's been sold.
    const target = perDay > 0 ? Math.min(needed, Math.max(perDay * (coverDays + leadDays), 10 * (videosLeft ? needed / videosLeft : 0))) : needed;
    const up = (n) => Math.ceil(n / ROUND) * ROUND;
    const amount = missing ? Math.max(ROUND, up(target - balance)) : 0;

    let status = "ok";
    if (missing) {
      if (balance < nextVideo || (topUpBy && topUpBy <= t)) status = "now";
      else if (!topUpBy || topUpBy - t <= 7 * DAY) status = "soon";
    }
    return { status, balance, perDay, days, sample: recent.length, needed, videosLeft, missing, daysLeft, runOutAt, topUpBy, amount, amountAll: missing ? up(missing) : 0, leadDays, coverDays, users };
  }
  return { plan, CREDITS_PER_SECOND };
});
