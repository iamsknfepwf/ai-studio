# Studio

Customers create AI videos and images and pay with credits. The owner controls everything in `/admin/`.
Node + Express, plain HTML/CSS/JS, no build step. Storage: Upstash Redis.

- Start: `npm install`, then `npm start`
- Test: `npm test` (memory store and simulated kie.ai: no real credits, no live data; two tests need Google Chrome)
- Try it locally: `STORE=memory KIE_API_KEY=mock ADMIN_PASSWORD=test npm start`. Never test with the live Upstash keys.

## Where things are
```
server.js              starts the site
src/
  app.js               puts pages and API together
  config.js            fixed values and default settings
  routes/              one file per group of API calls
    health, account, uploads, videos
    admin/             users, credits, videos, settings (admin only)
  services/            the rules
    credits.js         credits left, giving credits
    tracker.js         follows running videos, safe retries, refunds
    settings, users, audit, balance, topup, overview, views, downloads
  kie/                 everything about kie.ai: client, tasks, mock, costs (what we pay)
  storage/             database: redis (Upstash), memory (tests), index (all saved data)
  middleware/auth.js   who may use what
  lib/                 small helpers: http, security, retry, media, util
public/                the only folder visitors can load
  shared/models.js     models, limits and customer prices (used by page AND server)
  js/core, js/features customer page
  css/
  admin/               admin panel: js/pages, js/ui, js/core, css/, shared/forecast.js
tests/                 server, expiry, recovery (retries), browser, controls (admin)
```

| To change | Open |
|---|---|
| Branding, texts, button labels, announcement, contact | Admin → Website (no code) |
| Model names, quality labels, descriptions, prices, durations, on/off | Admin → Models & pricing (no code) |
| Package, pause, alerts, admin password, kie.ai key | Admin → Settings (no code) |
| What can be changed there, and the original texts | `src/services/catalog.js` |
| What kie.ai charges us | `src/kie/costs.js` |
| A model's limits, or a new model | `public/shared/models.js`, `src/kie/tasks.js`, `src/kie/costs.js` |
| How credits work | `src/services/credits.js`, `src/routes/videos.js` |
| Look of the customer page | `public/css/`, `public/js/features/` |
| An admin page | `public/admin/js/pages/` |

## Names and secrets
- Model ids are neutral: `studio` = Muse 2, `pro` = HappyWan, `picture` = Seedream 5.5, `canvas` = GPT Image 2, `prism` = Nano Banana Pro. Real names exist only on the server and in admin. Old records with `happywan` / `seedream` are read as `pro` / `picture`.
- `src/services/page.js` puts the owner's name, colour and texts into the customer page before it is sent.
- Admin password: the one set in admin replaces `ADMIN_PASSWORD`. Forgotten? Put a new value in `ADMIN_PASSWORD` on Render, and that one works again.
- kie.ai key: the one saved in admin replaces `KIE_API_KEY`. It is stored locked with `SESSION_SECRET` (`muse:kieKey`); if that secret changes, the Render key is used again.
- Every saved admin change is signalled to open customer pages at once (`src/services/live.js`); a once-a-minute check is the fallback.
- Removed customers can't sign in and leave the lists, but their sales and generations stay in the totals.

## Admin → Models & pricing has no business-rule validation on purpose
Every piece of text (display name, description, quality label) is the owner's wording with no
fact-check against the real output; prices accept any whole number ≥ 0, including below cost
(the admin page still shows cost/revenue/margin per row so a loss is visible, never hidden, but
saving it is never blocked). `src/services/catalog.js` only enforces what is physically true of
the pipeline itself: a model's max/default duration must stay inside the seconds kie.ai can
actually render for it (outside that range the request would just fail), and a quality's internal
id (`720p`, `1080p`, `1K`, `2K` — which real kie.ai call gets made) can't be renamed, only its
on-screen label. If you ever want the honesty check back (blocking a label that claims a size the
model doesn't make), it used to live in `catalog.js` as `checkSizes`/`sizesIn` — removed 2026-12-20
at the owner's explicit request for full control.

## Rules that must stay
- The browser never talks to kie.ai. Customers never see provider names, task IDs or our costs, so keep them out of everything in `public/` except `public/admin/`.
- The CSS files load in a fixed order; keep it.
- Run one server only.

## Credits
| Model | Customer pays | kie.ai charges |
|---|---|---|
| Studio Video 720p | 3 / second | 6 / second |
| HappyWan 720p | 10 per second | 20 per second |
| Seedream 5.5 1K / 1.5K / 2K | 2 / 2 / 4 per image, +1 per uploaded image | 3.6 / 3.6 / 6.3, +1.44 |
| GPT Image 2 1K / 2K | 3 / 5 per image | 6 / 10 (verified live against kie.ai 2026-12-21) |
| Nano Banana Pro 1K / 2K | 9 / 9 per image | 18 / 18 (verified live against kie.ai 2026-12-21) |

(Default prices only — the admin can set any of these to anything, any time, in Models & pricing.)

- Left = granted − sum of `muse:ledger:<periodId>` (one named row per generation). Starting adds the row, failing for good removes it, success leaves it. Repeating either changes nothing, so nothing is charged or refunded twice.
- The length must be chosen first, so the price is always known.
- HappyWan also bills uploaded reference videos. `src/lib/media.js` measures them on the server; each is rounded up to a whole second.
- When credits end nothing new can start; running ones finish. Renewing starts fresh, nothing rolls over.
- How long credits last (`public/shared/duration.js`): any amount of minutes, hours, days, weeks or calendar months, or an exact end time; between 1 minute and 2 years. Counted from the moment the server saves it. All times are UTC milliseconds, so they mean the same moment in every country; the admin panel shows them in the admin's own time zone. **Default: no time limit**: credits never end by time. The admin starts a limit for a customer when wanted ("Start 24 hours now" in the user drawer, or "Change credits" → Start from now / Exact end), counted from that moment by the server clock; "No time limit" removes it again. Package default is set in Settings.
- Customers never see an end time or a timer: `/api/me` sends only `creditsLeft` and `creditsState` (`none` / `active` / `ended`). At the end, `src/services/expiry.js` signals open pages so the balance drops to 0 at that moment, without a reload. The server's clock is what counts.
- `muse:cost:<periodId>` holds what kie.ai really charged. If one generation costs more than its credits cover, that model switches itself off until the owner turns it on in Settings.

## Top-up planner
`public/admin/shared/forecast.js` does the maths for the admin page and the email alert.
- **Needed** = credits customers have left × 2, plus running generations. **Pace** = kie.ai credits per day over the last 7 days.
- **Status:** `ok` = the balance covers everything; `now` = it can't cover the next big video or the top-up date has come; otherwise `soon`.
- `GET /api/health/topup` says `"credits":"topup"` when the status is `now`; UptimeRobot then emails the owner.
- The tracker looks every 5 s while something is running, otherwise once a minute (Upstash free limit: 500,000 requests a month).

## Retry rules
**Never repeat anything that could charge twice or add something twice.** Helper: `src/lib/retry.js`.

| Where | Repeated automatically | Not repeated |
|---|---|---|
| Starting a video (spends credits) | kie.ai refused (429, 455), or the request never left our server | Timeout, dropped connection, 500: the task may exist. Marked failed with "check kie.ai logs" |
| Video failed on kie.ai | If **0 credits were charged** and the error is temporary: up to `autoRetries` times (default 2), 20 s then 40 s apart | Credits charged, prompt rejected, user blocked, no result after 2 h. Paused: waits |
| Status, balance, download link, uploads | Network errors, 408, 429, 455, 5xx | 401, 402, 422 |
| Upstash | Network errors, 429, 5xx | Adding to lists (activity log, top-ups), unless surely not sent |
| Customer page | Loading, sign-in, uploads, Generate (`requestKey`: same click = same video) | Clear answers (wrong password, not enough credits, paused) |
| Admin page | Loading data | Changes: click again yourself |

- `store.claim()` lets only one server submit each attempt and count each finished video, even while two servers overlap in a deploy.
- A video whose start was interrupted by a restart is released as failed after 5 minutes.
- Mock prompts for tests: `[ok]`, `[fail-once]`, `[fail-always]`, `[policy]`, `[overcharge]`.
