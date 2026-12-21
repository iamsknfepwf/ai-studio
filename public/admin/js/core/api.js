// Every request to the admin API.
import { C, setServerClock } from "./format.js";

// ═════════ Data layer ═════════
// Endpoints: ../README.md (Admin API).
// Reading is safe to repeat after connection problems or while the server restarts.
async function getRetry(path, tries = 4) {
  for (let n = 1; ; n++) {
    let status = 0;
    try {
      const r = await fetch(C.apiBase + path, { credentials: "include" });
      if (r.ok) return await r.json();
      status = r.status;
    } catch {}
    if (n >= tries || (status && status < 500)) throw Object.assign(new Error(status ? `HTTP ${status}` : "Can't reach the server"), { status });
    await new Promise((res) => setTimeout(res, 1000 * 2 ** (n - 1)));
  }
}
const httpApi = {
  async load() {
    const t0 = Date.now(), d = await getRetry("/admin/snapshot");
    setServerClock(d.serverNow - (t0 + Date.now()) / 2);
    return d;
  },
  // Changes (add credits, top-ups…) are NOT repeated automatically: they could apply twice.
  setPassword(id, password) { return this.call("POST", `/users/${id}/password`, { password }); },
  async call(method, path, body) {
    const r = await fetch(`${C.apiBase}/admin${path}`, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  },
  addUser(u) { return this.call("POST", "/users", u); },
  editUser(id, u) { return this.call("PATCH", `/users/${id}`, u); },
  removeUser(id) { return this.call("DELETE", `/users/${id}`); },
  changePassword(current, next) { return this.call("POST", "/password", { current, next }); },
  changeKieKey(key) { return this.call("POST", "/kie-key", { key }); },
  setUserStatus(id, status) { return this.call("PATCH", `/users/${id}`, { status }); },
  giveBack(videoId, note) { return this.call("POST", `/videos/${videoId}/give-back`, { note }); },
  startCredits(id, p) { return this.call("POST", `/users/${id}/credits`, p); },
  adjustCredits(id, change) { return this.call("POST", `/users/${id}/credits/adjust`, change); },
  endCredits(id) { return this.call("DELETE", `/users/${id}/credits`); },
  recordTopup(t) { return this.call("POST", "/credits/topups", t); },
  saveSettings(s) { return this.call("PUT", "/settings", s); },
  refreshBalance() { return this.call("POST", "/credits/refresh"); },
};

export { httpApi };
