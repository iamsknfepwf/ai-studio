// ─────────────────────────────────────────────────────────────
//  How long customer credits last. Shared by the server (which decides) and the
//  admin panel (which previews). All times are milliseconds since 1970 in UTC,
//  so they mean the same moment in every country and time zone.
//  Customers never get these numbers: their page only ever sees the credits.
// ─────────────────────────────────────────────────────────────
(function (root, make) { if (typeof module === "object") module.exports = make(); else root.StudioDuration = make(); })(this, () => {
  const UNITS = { minutes: 60e3, hours: 3600e3, days: 864e5, weeks: 6048e5, months: null };
  const NAMES = { minutes: ["minute", "minutes"], hours: ["hour", "hours"], days: ["day", "days"], weeks: ["week", "weeks"], months: ["month", "months"] };
  // Ready buttons in the admin panel
  const PRESETS = [[1, "hours"], [6, "hours"], [12, "hours"], [24, "hours"], [3, "days"], [7, "days"], [30, "days"], [1, "months"]];
  // "never": no time limit. Credits stay until they are used or the admin starts a limit.
  const NEVER = "never";
  // endsAt null = no time limit, so never ended
  const isEnded = (endsAt, t) => endsAt != null && t >= endsAt;
  const MIN_MS = 60e3, MAX_MS = 731 * 864e5; // at least 1 minute, at most 2 years

  // start + amount × unit. A month is a calendar month at the same time of day
  // (31 Jan + 1 month = 28/29 Feb, never 3 Mar).
  function addDuration(start, amount, unit) {
    if (unit !== "months") return start + amount * UNITS[unit];
    const d = new Date(start), day = d.getUTCDate();
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + amount);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    return d.getTime();
  }
  const describe = (amount, unit) => `${amount} ${NAMES[unit][amount === 1 ? 0 : 1]}`;
  // "3d 2h", "24h 0m", "23h 41m", "4m 09s", "12s" (admin only; hours up to 48 h, days after)
  function timeLeft(ms) {
    if (ms <= 0) return "ended";
    const s = Math.floor(ms / 1000), hours = Math.floor(s / 3600), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return hours >= 48 ? `${d}d ${h}h` : hours ? `${hours}h ${m}m` : m ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
  }
  return { UNITS, NAMES, PRESETS, NEVER, isEnded, MIN_MS, MAX_MS, addDuration, describe, timeLeft };
});
