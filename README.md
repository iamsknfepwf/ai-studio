# Studio: customer app (Muse Video 2.0)

The new front end for the paid video service: customers create videos with **kie.ai Muse Video 2.0**. Started 2026-12-19.

- Plain HTML, CSS and JS, with no build step.
- API notes: [`../kie-ai/KIE_MUSE_VIDEO_2.md`](../kie-ai/KIE_MUSE_VIDEO_2.md).
- The old Artlist site (`../index.html`, `../video.js`) is separate and untouched.

## Files
| File | What it is |
|---|---|
| `index.html` | Page structure: top bar (filters, search, balance), gallery, floating composer, video details window |
| `styles.css` | All styling (dark theme, Geist font, responsive down to phones, honours reduced motion) |
| `config.js` | **All model rules**: ratios, 4–30 s plus Auto, limits (20 images / 5 videos ≤ 30 s / 5 audio), file types, the displayed resolution label, and the demo video allowance |
| `app.js` | The app: gallery with live progress, @mentions, references, generate, details timeline, continue-a-video, demo mode |

## Try it now (demo mode)
Open `index.html` in a browser by double-clicking it.
- With no backend, it runs in **demo mode**: generation is simulated with kie.ai's real states (waiting → queuing → generating → success/fail), and about 1 in 8 videos fails on purpose so the failure screen can be seen.
- The demo allowance starts at **300 videos** and is stored in the browser.
- `config.js` → `demo: true | false | "auto"`. "auto" = demo when opened as a file or when `/api/me` doesn't answer.

## What the customer can do
- Write a prompt (up to 32,000 characters). **Type `@`** to pick a reference; tags are colour-coded, and unknown tags (e.g. `@Image5` with 2 images) are flagged red and block generation.
- Add references by button, **drag & drop anywhere**, or paste: up to **20 images**, **5 videos (30 s total, checked in the browser)** and **5 audio files**. Each gets a clickable `@Image1` / `@Video1` / `@Audio1` tag.
  - Removing one renumbers the tags in the prompt.
  - With references but no tags, the app warns and offers "Add tags for me".
- Aspect ratio (16:9, 9:16, 1:1, 4:3, 3:4, 21:9, Auto), duration (4–30 s slider + presets, or Auto length); 720p + sound is shown as fixed.
- See **videos left** (e.g. "300 videos") instead of money. The admin sets each user's allowance from the admin panel, based on kie.ai credits.
  - Every **successful** video uses 1 (300 → 299).
  - **Failed videos don't count.**
  - Videos still generating are reserved, so you can't start more than you have left.
  - At 0, Generate is blocked ("No videos left — ask your admin to add more").
- Gallery:
  - live % progress and stage
  - hover to play
  - filter by All / In progress / Completed / Failed, plus search
  - landscape videos span two columns
- Details window:
  - player, prompt, settings, references
  - **timeline with exact date-time to the second**: Requested → Accepted → Generating → Ready / Failed, with the time between steps
  - total time, render time, real length, size, videos used (1, 0 if failed, or "1 reserved"), video ID
- Actions: **Download MP4**, **Continue this video** (sends it as `previous_video`), **Reuse prompt & settings**, **Try again**.

## Backend contract (to build next)
`config.apiBase` = `/api`. All requests carry the customer's session cookie. The browser **never** talks to kie.ai: the server holds the kie.ai key, charges the customer, and records everything.

| Call | Request | Response |
|---|---|---|
| `GET /api/me` | | `{ name, videosLeft }`. The server takes 1 off `videosLeft` only when a video **succeeds**; it must refuse `POST /api/videos` (HTTP 402) when `videosLeft − videos in progress ≤ 0`. |
| `GET /api/videos` | | `{ videos: [Video…] }` (the customer's own, newest first) |
| `POST /api/uploads` | multipart: `file`, `kind` (image\|video\|audio) | `{ url }` — the server uploads to kie.ai's File Upload API and returns its `downloadUrl` (valid 24 h) |
| `POST /api/videos` | `{ prompt, ratio, duration (4–30 or -1), references: { images:[url], videos:[url], audios:[url] }, previousVideoId }` | `Video` (status `queued` or `waiting`) |
| `GET /api/videos/:id/stream` | | SSE; each event is a full or partial `Video` |
| `GET /api/videos/:id/download` | | redirect to the MP4 (from our R2 copy, or kie.ai's `download-url`) |

**Video object** (the front end reads these fields):
```js
{
  id, taskId,                       // our id + kie.ai taskId
  status: "queued" | "waiting" | "queuing" | "generating" | "completed" | "failed",
  prompt, ratio, duration,          // as requested (-1 = auto)
  actualDuration, width, height,    // from kie.ai's result
  resolution: "720p", sound: true,
  references: { images: [url], videos: [url], audios: [url] },
  previousVideoId,
  usedVideo,                        // true = succeeded and used 1 video; false = failed, not counted
  typicalSeconds,                   // for the progress estimate
  videoUrl,                         // playable MP4 (our R2 copy once saved)
  error,                            // friendly text when failed
  timestamps: { requestedAt, submittedAt, startedAt, completedAt, failedAt }  // Unix ms
}
```

**Server mapping to kie.ai:**
- `POST /api/v1/jobs/createTask` with `model: "muse/video-2-0"` and `input: { prompt, ratio, duration, resolution: "720p", nsfw_checker: false, reference_images, reference_videos, reference_audios, previous_video }`.
- Poll `GET /api/v1/jobs/recordInfo` and map its fields:
  - `state` waiting / queuing / generating / success / fail → `status`
  - `resultJson.resultUrls[0]` → `videoUrl`
  - `creditsConsumed`, `costTime`, `failMsg` → stored for the admin side

## Admin panel: `admin/index.html`
Open `admin/index.html` (demo data works without a server). Pages:

| Page | What you can do |
|---|---|
| **Overview** | Alerts (low kie.ai balance, over-allocation, generation paused, < 7 days of credits); kie.ai balance (≈ videos it covers, days left at current pace); videos today vs yesterday; 30-day success rate; average time to video; **videos per day** (completed vs failed); **credits per day**; allowances vs balance; costs; latest videos |
| **Videos** | Every video: filter by Today / 7 / 30 days / all, status, user, search (prompt, user, video or task ID); exact request time, wait, render and total time, kie.ai credits. **Export CSV** with all timestamps (ISO), durations, credits, cost and fail reasons. Click a row → full timeline (requested → sent to kie.ai → started → completed/failed), kie.ai state, task ID, credits, cost, fail code/message, request settings, and **"Give 1 video back to user"** |
| **Users** | Each user's videos left, made, failed, in progress, credits used, last video, status. **Set videos** (add / remove / set exactly, with a note, live preview and a warning if it exceeds what the kie.ai balance covers), quick +10/+50/+100, **block / unblock**, add user. Click → user details with recent videos and allowance history |
| **kie.ai credits** | Balance, used today / 7 days, runway in days, credits per day (30 days), **reconciliation** (credits bought − credits used by tracked videos = expected balance vs what kie.ai reports, with the difference flagged), top-ups (record each purchase: credits + USD paid → cost per credit), usage and cost per user |
| **Activity log** | Every admin change with exact time (allowances, users, give-backs, top-ups, settings), filterable |
| **Settings** | Pause all generation, default videos for new users, low-balance alert, credits-per-video estimate (180 for 30 s), kie.ai key status |

Charts are plain SVG with a hover tooltip and a "View as table" toggle. Colours: completed = blue `#338ced`, failed = orange `#e76624`, credits = violet `#9887ef`; they pass the colour-blind check on the `#121216` surface (red/green didn't).

**Demo link:** admin and studio share the browser's storage, so in demo mode:
- changing **Demo user**'s videos in the admin changes the studio's counter, even live in another tab
- videos made in the studio appear in the admin
- **Pause generation** and **Block** really stop the studio from generating

### Admin API (for the real backend; admin-only, behind its own login)
| Call | Body | Notes |
|---|---|---|
| `GET /api/admin/snapshot` | | `{ users, videos, topups, audit, kie: { balance, checkedAt }, settings }`. Paginate or limit videos server-side as the data grows. |
| `POST /api/admin/users` | `{ name, email, videos }` | create a user |
| `PATCH /api/admin/users/:id` | `{ status: "active" \| "blocked" }` | |
| `POST /api/admin/users/:id/allowance` | `{ mode: "add" \| "remove" \| "set", amount, note }` | writes an audit entry |
| `POST /api/admin/videos/:id/give-back` | `{ note }` | +1 video for that user, audit entry |
| `POST /api/admin/credits/topups` | `{ credits, usd, note }` | |
| `POST /api/admin/credits/refresh` | | server calls kie.ai `GET /api/v1/chat/credit` and stores the balance |
| `PUT /api/admin/settings` | `{ paused, defaultAllowance, lowBalanceAlert, creditsPerVideo }` | `paused` must make `POST /api/videos` refuse with 503 |

Each video row the server stores: `taskId`; all five timestamps; kie.ai `state`, `creditsConsumed`, `costTime`, `failCode`, `failMsg`; the request (ratio, duration, references); `actualDuration`, `width`, `height`; and whether it counted against the allowance.

## Top-up planner (`#/plan`)
`public/admin/forecast.js` does the maths for both the admin page and the server's email check.
- **Needed** = videos left × seconds × 6, per active customer. Seconds = their real average after 5 videos, before that the length in their last sale, otherwise the "Credits per video" setting (180 = 30 s).
- **Pace** = kie.ai credits used per day over the last 7 days (or since the first video). Runs out = balance ÷ pace.
- **Top up by** = that date minus `leadDays` (default 3). **Amount** = enough for `coverDays` + `leadDays` (default 30 + 3) or 10 videos, whichever is more, but never more than what's been sold; rounded up to 1,000.
- **Status:** `now` = can't make the next full-length video, or the top-up date has come; `soon` = within 7 days, or short of credits with no recent usage; else `ok`.
- **Record sale:** `POST /api/admin/users/:id/sales {videos, seconds, usd, note}` adds the videos and stores the sale (`muse:sales`). The seconds are only for the estimate; they don't limit the customer.
- **Email:** `GET /api/health/topup` (public, no numbers) says `"credits":"topup"` when the status is `now`. A UptimeRobot keyword monitor emails the owner.
- The tracker looks for running videos every 5 s while there are any, otherwise once a minute (Upstash free limit: 500,000 requests a month).

## Retry rules
Main rule: **never repeat anything that could charge twice or add something twice.** Helper: `retry.js` (growing waits).

| Where | Repeated automatically | Not repeated |
|---|---|---|
| Starting a video (`createTask`, spends credits) | kie.ai refused (429 busy, 455 maintenance), or the request never left our server | Timeout, dropped connection, 500: the task may exist. Marked failed with "check kie.ai logs" |
| Video failed on kie.ai | If kie.ai reports **0 credits charged** and the error is temporary (e.g. "generate task timeout"): up to `autoRetries` times (admin setting, default 2, 0 = off), 20 s then 40 s apart | Credits charged, prompt rejected (policy, invalid…), user blocked, no result after 2 h. Paused: waits until resumed |
| kie.ai status, balance, download link, uploads | Network errors, 408, 429, 455, 5xx | 401, 402, 422 |
| Download link still failing | Falls back to the normal video URL | |
| Upstash | Network errors, 429, 5xx | Appends (activity log, top-ups), unless surely not sent |
| Studio page | Loading, sign-in, uploads, Generate (`requestKey` = same click returns the same video), live updates reopen; running videos re-read every 20 s, when back online and when the tab is opened | Clear answers (wrong password, no videos left, paused) |
| Admin page | Loading data | Changes (add videos, top-ups): click again yourself |

- `store.claim()` lets only one server submit each attempt and count each finished video, even while two servers overlap in a deploy.
- A video whose start was interrupted by a restart is released as failed after 5 minutes.
- Each attempt is stored in `video.attempts` (task ID, times, credits, error) and shown in the admin video details.
- Mock tests: `KIE_API_KEY=mock STORE=memory MOCK_MS=4000 RETRY_DELAY_MS=1000`, with `[fail-once]`, `[fail-always]`, `[policy]` or `[ok]` in the prompt.

## Still to decide or build
- User accounts and login. Allowances: the admin panel sets "videos left" per user; the rule is 1 successful video = 1, failed = 0.
- Backend + database with full tracking for the **admin panel**: per video, per customer, kie.ai credits used vs. charged, profit, kie.ai balance, reconciliation.
- Copying finished videos to Cloudflare R2 (kie.ai deletes them after 14 days).
- Brand name and logo (currently "Studio" placeholder), domain, VPS.

## Weekly credits (several models)

Everything is paid with customer credits (there is no "videos left" plan any more). Credits are given in
Admin → Users: amount, days valid and what was paid. "Change credits" adds, removes, sets an exact number or
moves the end date. Prices per model, on/off switches and the package defaults are in Admin → Settings.
A price can't go below our kie.ai cost. Sections above that mention videos left, allowances, video sales,
Auto length or demo mode describe the older version.

| Model | Customer pays | kie.ai charges |
|---|---|---|
| Studio Video 720p (`muse/video-2-0`) | 3 / second | 6 / second |
| HappyWan 720p / 1080p (`happywan/video`) | 10 / 20 per second | 20 / 40 per second |
| Seedream 5.5 1K / 2K | 2 / 4 per image, +1 per uploaded image | 3.6 / 6.3, +1.44 |

Customer prices: `public/models.js` (shared by page and server). Our costs: `costs.js` (server only). The server won't start if a price covers more than 2 kie.ai credits per customer credit.

Rules
- Credits left = granted − sum of `muse:ledger:<periodId>` (one named row per generation). Starting adds the row; failing for good removes it; success leaves it. Repeating either changes nothing, so nothing is charged or refunded twice.
- Auto length is off with credits: the price must be known first.
- HappyWan also bills uploaded reference videos. `media.js` measures their length on the server; each is rounded up to a whole second.
- After 7 days nothing new can start; running ones finish. Renewing starts fresh, nothing rolls over.
- `muse:cost:<periodId>` holds what kie.ai really charged. If one generation costs more than its credits cover, that model switches itself off (Settings turns it on again).
