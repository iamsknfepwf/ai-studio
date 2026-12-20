// Activity log shown in the admin panel.
const store = require("../storage");
const { now, uid } = require("../lib/util");

async function audit(type, action, target, detail, by = "Admin") {
  await store.addAudit({ id: uid("a"), at: now(), type, action, target, detail, by });
}

module.exports = { audit };
