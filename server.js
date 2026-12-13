require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));
// No static folder: only index.html is served, so project files
// (context.md, video-jobs.json, .env, …) are never reachable from the web.

// ── HappyWan video generation (Artlist MCP) — see video.js ──
app.use("/api/video", require("./video").router);

// ── Health ─────────────────────────────────────────────────
app.get("/api/health", (req, res) => res.json({ local: "ok" }));

// ── Serve the page for every other route ───────────────────
// no-cache: browsers check for a new version every time, so updates show at once.
app.get("*", (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.sendFile(path.join(__dirname, "index.html"));
});

app.listen(PORT, () => {
  console.log(`AI Studio running at http://localhost:${PORT}`);
  if (!process.env.UPSTASH_REDIS_REST_URL)
    console.warn("⚠  UPSTASH_REDIS_REST_URL not set — using local files (wiped on Render restarts)");
  if (!process.env.STUDIO_PASSWORD)
    console.warn("⚠  STUDIO_PASSWORD not set — anyone with the link can start videos");
});
