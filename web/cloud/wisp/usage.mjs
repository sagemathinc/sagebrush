// The bytes relayed today (UTC), per account and in all: what the relay's daily limits read.
//
//   read(account)    {account, all}: bytes so far today
//   add(account, n)  n more
//   save()           keep the counts now, where they are kept at all
//
// server.mjs knows only these three.  memory() forgets at a restart; file() keeps the counts in one small JSON file, so a
// restart gives nobody a fresh allowance.  Both count one instance: two relays count apart.
import { readFileSync, renameSync, writeFileSync } from "node:fs";

export const utcDay = () => new Date().toISOString().slice(0, 10);

export function memory(day = utcDay, start = null) {
  let now = day(), all = 0;
  let bytes = new Map();
  if (start?.day === now) { bytes = new Map(Object.entries(start.bytes)); for (const n of bytes.values()) all += n; }
  const roll = () => { const d = day(); if (d !== now) { now = d; bytes.clear(); all = 0; } };
  return {
    read(account) { roll(); return { account: bytes.get(account) ?? 0, all }; },
    add(account, n) { roll(); bytes.set(account, (bytes.get(account) ?? 0) + n); all += n; },
    save() {},
    dump() { roll(); return { day: now, bytes: Object.fromEntries(bytes) }; },
  };
}

// (written every `everyMs` when something changed, and by save(): a crash forgets at most that much.  A file that can't be
//  read as counts stops the start: going on without it would lift the limits silently)
export function file(path, { day = utcDay, everyMs = 10_000, failed = () => {} } = {}) {
  let start;
  try { start = JSON.parse(readFileSync(path, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw new Error(`the usage file can't be read: ${e.message}`); }
  const good = start === undefined || (/^\d{4}-\d\d-\d\d$/.test(start?.day) && start.bytes && typeof start.bytes === "object" && !Array.isArray(start.bytes) && Object.values(start.bytes).every((n) => Number.isSafeInteger(n) && n >= 0));
  if (!good) throw new Error("the usage file doesn't hold the relay's counts");
  const m = memory(day, start);
  let changed = false;
  const save = () => {
    if (!changed) return;
    try { writeFileSync(path + ".new", JSON.stringify(m.dump()), { mode: 0o600 }); renameSync(path + ".new", path); changed = false; }
    catch (e) { failed(e.code ?? "error"); }
  };
  setInterval(save, everyMs).unref();
  return { read: m.read, add(account, n) { m.add(account, n); changed = true; }, save };
}
