// Runs every test: memory store and simulated kie.ai, so no real credits and no live data.
// Usage: npm test   (the two browser tests need Google Chrome)
const { spawn } = require("child_process"), path = require("path"), fs = require("fs");
const files = fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.js"));
Promise.all(files.map((f) => new Promise((done) => {
  let out = ""; const p = spawn(process.execPath, [path.join(__dirname, f)]);
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  p.on("close", (code) => { const pass = (out.match(/^PASS/gm) || []).length, fail = out.split("\n").filter((l) => /^FAIL|TEST ERROR/.test(l)); console.log(`${code ? "FAILED" : "ok    "} ${f}: ${pass} passed, ${fail.length} failed`); if (code) console.log(fail.join("\n") || out.slice(-1500)); done(code); });
}))).then((codes) => process.exit(codes.some(Boolean) ? 1 : 0));
