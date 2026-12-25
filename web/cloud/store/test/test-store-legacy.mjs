// ci: web-sync.13 order=59 runner=bun
// sb-store's legacy prefix (lock/vols/<id>/, CoCalc's earlier "locked" layout): read-only for
// every token; prune deletes there only as under vols/. And "cleanup" (the hub's, for a deleted volume): any key, both
// prefixes, no writes.
//   bun web/cloud/store/test/test-store-legacy.mjs
const { decideWrite, decideDelete, isLegacyPrefix } = await import("../policy.ts");
let failures = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) failures++; };
ok(isLegacyPrefix("lock/vols/v1/") && !isLegacyPrefix("vols/v1/"), "lock/vols/<id>/ is the legacy prefix; vols/<id>/ isn't");
for (const m of ["ro", "rw", "prune"]) ok(!decideWrite(m, "repo/data/ab", { ifNoneMatch: true }, true).ok && !decideWrite(m, "HEAD", { ifMatch: "x" }, true).ok, `${m}: no write under the legacy prefix (create or CAS)`);
ok(!decideDelete("rw", "repo/data/ab", true).ok && !decideDelete("ro", "x", true).ok, "rw and ro: no delete under the legacy prefix");
ok(decideDelete("prune", "repo/data/ab", true).ok && !decideDelete("prune", "HEAD", true).ok, "prune under the legacy prefix: repo data only, as under vols/");
ok(["HEAD", "TRASH", "bases/c.json", "manifest", "forgotten.json", "init.lock", "prune.lock", "repo/config", "repo/data/ab"].every((k) => decideDelete("cleanup", k, false).ok && decideDelete("cleanup", k, true).ok), "cleanup: deletes any key under both prefixes (a deleted volume)");
ok(!decideWrite("cleanup", "x", { ifNoneMatch: true }, false).ok && !decideWrite("cleanup", "HEAD", { ifMatch: "e" }, false).ok, "cleanup: writes nothing");
ok(!decideDelete("prune", "HEAD", false).ok && decideDelete("prune", "repo/data/ab", false).ok, "…while under vols/<id>/ prune still deletes only repo/{data,index,snapshots}/ and prune.lock");
ok(decideWrite("rw", "HEAD", { ifMatch: "x" }, false).ok, "vols/<id>/ unchanged: rw may CAS HEAD");
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
