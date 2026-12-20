// Tells every open customer page that something changed in admin, so it updates at once.
// Only a signal, no data: each page then asks for its own details. Costs no database requests.
const pages = new Set();

function addPage(req, res) {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  res.write(": hello\n\n");
  pages.add(res);
  req.on("close", () => pages.delete(res));
}
const tellPages = () => { for (const res of pages) res.write("data: changed\n\n"); };
setInterval(() => { for (const res of pages) res.write(": still here\n\n"); }, 25000).unref(); // keeps the line open

module.exports = { addPage, tellPages };
