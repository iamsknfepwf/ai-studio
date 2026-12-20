// Puts the website together: pages first, then the API.
const express = require("express");
const { PUBLIC } = require("./config");
const { homePage } = require("./services/page");

const home = (status) => (req, res, next) => homePage().then((html) => res.status(status).set("Cache-Control", "no-cache").type("html").send(html)).catch(next);

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(express.json({ limit: "200kb" }));
app.use((req, res, next) => { res.set("X-Content-Type-Options", "nosniff"); res.set("Referrer-Policy", "same-origin"); next(); });
app.get(["/", "/index.html"], home(200));
app.use(express.static(PUBLIC, {
  index: "index.html",
  setHeaders: (res, file) => { if (/\.(html|js|css)$/.test(file)) res.set("Cache-Control", "no-cache"); },
}));

app.use("/api", require("./routes/health"));
app.use("/api", require("./routes/account"));
app.use("/api", require("./routes/uploads"));
app.use("/api", require("./routes/videos"));
app.use("/api/admin", require("./routes/admin"));

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
app.get("/admin", (req, res) => res.redirect("/admin/"));
app.use(home(404));

module.exports = app;
