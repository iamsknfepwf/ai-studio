// Small helpers used everywhere.
const crypto = require("crypto");
const { ACTIVE } = require("../config");

const isActive = (v) => ACTIVE.includes(v.status);
const now = () => Date.now();
const uid = (p) => p + "_" + crypto.randomBytes(8).toString("hex");
const OLD_IDS = { happywan: "pro", seedream: "picture" }; // names used before 2026-12-20
const modelOf = (v) => OLD_IDS[v.model] || v.model || "studio"; // none = made before there were several models

module.exports = { isActive, now, uid, modelOf, OLD_IDS };
