// Customer accounts.
const store = require("../storage");

const publicUser = (u) => { if (!u) return u; const { passwordHash, videosLeft, planSeconds, ...rest } = u; return rest; };

// Changes a user one at a time: two videos finishing together must both be counted.
const userQueue = new Map();
function changeUser(id, fn) {
  const run = (userQueue.get(id) || Promise.resolve()).catch(() => {}).then(async () => {
    const u = await store.getUser(id); // read fresh
    if (!u) return null;
    const result = await fn(u);
    await store.saveUser(u);
    return result ?? u;
  });
  userQueue.set(id, run);
  run.catch(() => {}).finally(() => { if (userQueue.get(id) === run) userQueue.delete(id); });
  return run;
}

module.exports = { publicUser, changeUser };
