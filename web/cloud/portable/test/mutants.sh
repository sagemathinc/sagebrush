#!/bin/bash
# Mutation checks for the portable runtime: each mutant weakens one rule in
# actor.ts or runtime.ts, and the scenario named beside it must then FAIL.
# Mutants are applied to a private copy of web/cloud/portable/ (in a temporary
# directory that links the rest of the checkout), never to the checkout itself, so a run
# can't disturb, or be disturbed by, anything else using the checkout.  The
# copy's source is restored (and its mtime renewed) after every mutant.
#   web/cloud/portable/test/mutants.sh <empty run dir>
set -uo pipefail
checkout=$(cd "$(dirname "$0")/../../../.." && pwd)
run=${1:?run dir}
here=$(mktemp -d)
# (the test S3 server lives in the checkout's tools/, which the copy leaves out)
export SAGEBRUSH_TEST_S3_BIN=${SAGEBRUSH_TEST_S3_BIN:-$checkout/tools/seaweedfs-4.53/bin/weed}
# (the copy: web/cloud/portable/ copied whole, its node_modules linked back; everything else in the checkout linked,
#  level by level, so imports out of portable reach the checkout's files unchanged)
link_but() { local d=$1 keep=$2 e; mkdir -p "$here/$d"; for e in "$checkout/$d"/* "$checkout/$d"/.[!.]*; do [ -e "$e" ] && [ "$(basename "$e")" != "$keep" ] && ln -s "$e" "$here/$d/$(basename "$e")"; done; }
link_but . web; link_but web cloud; link_but web/cloud portable
(cd "$checkout/web/cloud" && tar -cf - --exclude=node_modules portable) | tar -xf - -C "$here/web/cloud"
ln -s "$checkout/web/cloud/portable/node_modules" "$here/web/cloud/portable/node_modules"
src=$here/web/cloud/portable/actor.ts
orig=$(mktemp)
cp "$src" "$orig"
restore() { cp "$orig" "$src"; touch "$src"; }
trap 'rm -rf "$here" "$orig"' EXIT
failures=0
mutant() {
  local name=$1 scenarios=$2 from=$3 to=$4
  restore
  python3 - "$src" "$from" "$to" <<'EOF' || { echo "MUTANT $name: pattern not found"; failures=$((failures+1)); return; }
import sys
p, a, b = sys.argv[1:]
s = open(p).read()
if a not in s: sys.exit(1)
open(p, "w").write(s.replace(a, b, 1))
EOF
  rm -rf "$run/$name"
  local test=durability.ts
  case $scenarios in contract:*) test=contract.ts; scenarios=${scenarios#contract:} ;; alarms:*) test=alarms.ts; scenarios=${scenarios#alarms:} ;; e2e) test=sync-e2e.ts; scenarios= ;; disk-gate) test=disk-gate.ts; scenarios= ;; leavers) test=leavers.ts; scenarios= ;; files-limits) test=files-limits.ts; scenarios= ;; daily) test=daily.ts; scenarios= ;; alarm-index) test=alarm-index.ts; scenarios= ;; r2:*) test=r2-contract.ts; scenarios=${scenarios#r2:} ;; esac
  if (cd "$here" && bun web/cloud/portable/test/$test "$run/$name" "$scenarios" >"$run/$name.log" 2>&1); then
    echo "MUTANT $name: SURVIVED ($scenarios passed)"; failures=$((failures+1))
  else
    echo "MUTANT $name: killed ($(grep -m1 -oE '^error: .{0,140}' "$run/$name.log"))"
  fi
  pkill -f -- "[ ]$run/$name" 2>/dev/null
  rm -rf "$run/$name"
}
mkdir -p "$run"
mutant ungated-output phases '    if (this.txn) this.txn.outputs.push(f);
    else f();' '    f();'
mutant synchronous-off held 'db.run("PRAGMA synchronous=FULL");' 'db.run("PRAGMA synchronous=OFF");'
mutant refusal-not-recorded fsync 'renameSync(tmp, marker);' 'void tmp;'
mutant constructor-commits-on-error construct '      if (this.state === "refused") return;
      try {
        if (this.db?.inTransaction) this.db.run("ROLLBACK");' '      if (this.state === "refused") return;
      try {
        if (this.db?.inTransaction) this.db.run("COMMIT");'
mutant begin-error-not-refused begin '      this.refuse(`begin failed: ${(e as Error).message}`);
      throw new ActorRefused(this.name, this.reason);' '      throw new ActorRetry(`begin failed: ${(e as Error).message}`);'
mutant busy-refuses busy 'if (isLockConflict(e)) throw new ActorRetry' 'if (false) throw new ActorRetry'
mutant outbound-any-generation contract:fence '  beforeOutbound(gen: number, what = ""): void {
    if (this.state === "refused") throw new ActorRefused(this.name, this.reason);
    if (gen !== this.generation)' '  beforeOutbound(gen: number, what = ""): void {
    if (this.state === "refused") throw new ActorRefused(this.name, this.reason);
    if (false)'
mutant commit-during-construction contract:barrier 'if (!this.constructing) this.commitNow();' 'this.commitNow();'
mutant shared-barrier-count contract:retired2 '    this.barriers.clear();
    this.constructing = false;' '    this.constructing = false;'
mutant reset-skips-closing-socket contract:close '  closeNow(code: number, reason: string): void {
    this.readyState = 2;' '  closeNow(code: number, reason: string): void {
    if (this.readyState >= 2) return;
    this.readyState = 2;'
# (alarms: their lifecycle in actor.ts, then their index and dispatch in runtime.ts)
mutant alarm-deleted-before-handler alarms:crash '        try {
          await inst?.alarm?.({ retryCount: row.retries, isRetry: row.retries > 0 });' '        this.statement(gen);
        this.database.run("DELETE FROM _cf_portable_alarm WHERE id = 1");
        this.noteAlarm();
        try {
          await inst?.alarm?.({ retryCount: row.retries, isRetry: row.retries > 0 });'
mutant failure-not-rescheduled alarms:failing '          this.database.query("UPDATE _cf_portable_alarm SET at = ?, retries = ? WHERE id = 1 AND at = ? AND retries = ?").run(next, row.retries + 1, row.at, row.retries);' '          void next;'
mutant result-left-waiting contract:awaiting '    this.txn?.awaiting.add(ev);' '    void ev;'
mutant fetch-not-gated contract:outbound '        c.actor.beforeOutbound(c.gen, what);' '        void what;'
mutant widen-not-before-commit alarms:create '        this.opts.onAlarm(alarmAt, "widen");' '        void alarmAt;'
mutant old-alarm-table-lost alarms:renamed '      renameAlarm(db);' ''
restore
src=$here/web/cloud/portable/runtime.ts
cp "$src" "$orig"
mutant index-not-widened alarm-index '  private widenAlarm(cls: string, name: string, at: number | null): void {
    if (at === null) return;' '  private widenAlarm(cls: string, name: string, at: number | null): void {
    return;'
mutant widen-deletes alarm-index '    if (at === null) return;
    this.index.query("INSERT INTO object_alarms (class, name, at) VALUES (?, ?, ?) ON CONFLICT (class, name) DO UPDATE SET at = min(at, excluded.at)")' '    if (at === null) { this.index.query("DELETE FROM object_alarms WHERE class = ? AND name = ?").run(cls, name); return; }
    this.index.query("INSERT INTO object_alarms (class, name, at) VALUES (?, ?, ?) ON CONFLICT (class, name) DO UPDATE SET at = min(at, excluded.at)")'
mutant widen-moves-later alarm-index 'VALUES (?, ?, ?) ON CONFLICT (class, name) DO UPDATE SET at = min(at, excluded.at)' 'VALUES (?, ?, ?) ON CONFLICT (class, name) DO UPDATE SET at = excluded.at'
mutant older-index-not-read alarms:renamed '    this.index.run("INSERT INTO object_alarms (class, name, at) SELECT' '    void ("INSERT INTO object_alarms (class, name, at) SELECT'
mutant older-index-entry-kept alarms:renamed '    this.index.query("DELETE FROM alarms WHERE class = ? AND name = ?").run(cls, name);' ''
mutant no-startup-discovery alarms:overdue '  start(): void {
    this.schedule();' '  start(): void {'
mutant index-error-ends-the-process alarm-index '      this.indexFailed(e);' '      throw e;'
mutant index-error-not-tried-again alarm-index '    this.timer = setTimeout(() => void this.fire(), INDEX_RETRY_MS);' ''
mutant index-tried-again-after-a-disk-error alarm-index 'if (this.closed || gate()?.poisoned) return;' ''
mutant index-error-left-alone-on-a-stopped-site alarm-index 'if (this.closed || gate()?.poisoned) return;' 'if (this.closed) return;
    if (gate()?.poisoned) throw e;'
mutant index-read-again-at-once alarm-index '    this.timer = setTimeout(() => void this.fire(), INDEX_RETRY_MS);' '    this.schedule(INDEX_RETRY_MS);'
mutant stub-not-gated contract:outbound '      caller?.beforeOutbound(what);
      const actor = await this.get(cls, name);' '      const actor = await this.get(cls, name);'
# (the server entry)
restore
src=$here/web/cloud/portable/sync-server.ts
cp "$src" "$orig"
mutant share-before-sync e2e '  const coreRoutes = async (req: Request) => (await sync.handleSync(req, workerEnv as never, ctx as never)) ?? (await share.handleShare(req, workerEnv as never, ctx as never));' '  const coreRoutes = async (req: Request) => (await share.handleShare(req, workerEnv as never, ctx as never)) ?? (await sync.handleSync(req, workerEnv as never, ctx as never));'
# (the R2 adapters)
restore
src=$here/web/cloud/portable/r2-s3.ts
cp "$src" "$orig"
mutant s3-sha-not-checked r2:s3 'if (opts.sha256 !== undefined && opts.sha256.toLowerCase() !== actual) throw new R2ChecksumError(key);' 'void actual;'
mutant s3-cursor-dropped r2:s3 'if (opts.cursor) query["continuation-token"] = opts.cursor;' 'void opts.cursor;'
mutant s3-failed-precondition-is-null r2:s3 '    if (r.status === 412 || r.status === 304) {
      await r.arrayBuffer();
      return this.head(key);' '    if (r.status === 412 || r.status === 304) {
      await r.arrayBuffer();
      return null;'
restore
src=$here/web/cloud/portable/r2-disk.ts
cp "$src" "$orig"
mutant disk-sha-not-checked r2:disk 'if (opts.sha256 !== undefined && opts.sha256.toLowerCase() !== createHash("sha256").update(bytes).digest("hex")) throw new R2ChecksumError(key);' 'void createHash;'
mutant disk-range-ignored r2:disk '      return new PortableR2ObjectBody(this.object(r, rg), file.slice(rg.offset, rg.offset + rg.length).stream());' '      return new PortableR2ObjectBody(this.object(r, rg), file.stream());'
restore
src=$here/web/cloud/portable/disk-compare.ts
cp "$src" "$orig"
mutant disk-not-compared disk-gate ' || Buffer.compare(disk.subarray(0, want), cached.subarray(0, want)) !== 0' ''
mutant fsync-errors-ignored disk-gate 'r.lost.push(`${p}: ${e.message}`);' ''
mutant cached-answer-believed disk-gate 'if (to - from < want && to - from < notZero(disk.subarray(0, want)))' 'if (false)'
mutant moving-file-believed disk-gate 'if (after.size !== before.size || after.ctimeNs !== before.ctimeNs)' 'if (false)'
mutant logs-not-compared disk-gate '(-wal|-journal)?' ''
mutant any-file-system disk-gate 'if (type !== EXT4 && type !== XFS)' 'if (false)'
mutant clock-believed disk-gate '(now - at) / 1000 < up - armed.up - 30' 'false'
mutant folders-forgotten disk-gate 'new Set([...files, ...what.folders])' 'new Set(files)'
mutant no-write-tried disk-gate 'if (!bad) continue;' 'continue;'
mutant probe-not-read-directly disk-gate 'to - from >= PROBE' 'true'
mutant probe-bytes-not-looked-at disk-gate ' || !into.every((x) => x === PROBE_BYTE)' ''
mutant probe-fsync-not-a-loss disk-gate 'e instanceof SyncFailed || (e as { code?: string }).code === "EIO"' 'false'
mutant probe-left-compared disk-gate 'if (!(dirname(f) === b && isProbe(basename(f)))) files.add(f)' 'files.add(f)'
mutant direct-read-error-passed disk-gate '            r.lost.push(`${f}: ${(e as Error).message}`);' ''
mutant written-meanwhile-a-loss disk-gate 'if (now.size !== before.size || now.ctimeNs !== before.ctimeNs)' 'if (false)'
mutant probe-disk-full-a-note disk-gate 'disk: isDiskError(e) }' 'disk: false }'
mutant probe-short-write-a-loss disk-gate 'if (n !== PROBE) throw' 'if (false) throw'
mutant probe-first-folder-decides disk-gate '(bad.disk && !cannot.disk)' 'false'
mutant look-error-passed-over disk-gate '(some && !(seams.there ?? there)(d))' '(some && !(() => { try { return (seams.there ?? there)(d); } catch { return true; } })())'
mutant folder-not-looked-at disk-gate 'const there = (path: string) => statSync(path, { throwIfNoEntry: false }) !== undefined;' 'const there = existsSync;'
mutant probe-beside-an-error disk-gate '{ throwIfNoEntry: !isProbe(n) }' '{ throwIfNoEntry: true }'
mutant probe-removal-hides-a-loss disk-gate 'if (direct && "lost" in direct) {' 'if (false) {'
mutant ext4-without-a-journal disk-gate 'if (type === EXT4 && !(seams.journal ?? ownJournal)(path))' 'if (false)'
restore
src=$here/web/cloud/portable/disk-gate.ts
cp "$src" "$orig"
mutant probe-beside-ends-the-check disk-gate '{ throwIfNoEntry: !isProbe(n) }' '{}'
mutant clock-back-not-seen disk-gate '    this.watchClock();
    if (!this.timer)' '    if (!this.timer)'
mutant clock-back-noted-after-the-write disk-gate '    this.watchClock();
    if (!this.timer)' '    setTimeout(() => this.watchClock());
    if (!this.timer)'
mutant clock-back-seen-only-at-writes disk-gate '      this.watchClock();
    } catch {' '    } catch {'
mutant poisoned-recovered-in-the-same-boot disk-gate 'if (r?.state !== "armed" || !compare)' 'if (!compare)'
mutant lost-write-not-recorded disk-gate 'at: new Date().toISOString(), reason });
      } catch (e) {
        unsaid' 'at: new Date().toISOString(), reason: "", ...{ state: "armed" } });
      } catch (e) {
        unsaid'
mutant no-record-compared disk-gate 'if (r?.state !== "armed" || !compare) return refused();
    const c = compare({ at: r.at, up: r.up });' 'if ((r && r.state !== "armed") || !compare) return refused();
    const c = compare({ at: r?.at ?? "", up: r?.up });'
mutant cannot-tell-served disk-gate 'if (c.cannot !== null)' 'if (false)'
mutant left-alone-ends-a-stopped-site disk-gate 'if (!g.poisoned || !(e instanceof Refused))' 'if (true)'
mutant only-the-gate-s-own-refusal-kept disk-gate 'if (!g.poisoned || !(e instanceof Refused))' 'if (!g.poisoned || !(e instanceof DiskPoisoned))'
mutant refusals-kept-on-a-running-site disk-gate 'if (!g.poisoned || !(e instanceof Refused))' 'if (!(e instanceof Refused))'
mutant any-error-kept-on-a-stopped-site disk-gate 'if (!g.poisoned || !(e instanceof Refused))' 'if (!g.poisoned)'
mutant any-error-kept-on-a-running-site disk-gate 'if (!g.poisoned || !(e instanceof Refused))' 'if (false)'
restore
src=$here/web/cloud/portable/daily.ts
cp "$src" "$orig"
mutant daily-error-left-alone daily 'void tick().catch((e) => {' 'void tick().then(() => {}, (e) => { if (e) throw e;'
restore
src=$here/web/cloud/portable/r2-disk.ts
cp "$src" "$orig"
mutant reader-that-left-is-the-disk-s leavers '        x = await r.read();' '        x = await r.read(); if (x.done) c.close(); else c.enqueue(x.value);'
mutant read-error-passed-over leavers 'e instanceof DiskPoisoned ? e : g.poison(' 'e instanceof DiskPoisoned ? e : new DiskPoisoned('
restore
src=$here/web/cloud/portable/files-listener.ts
cp "$src" "$orig"
mutant stopped-reader-held files-limits 'else if (now - u.since >= stallMs) u.s.destroy();' ''
mutant slow-reader-cut-off files-limits ' ${kernel.get(u.conn)}`' '`'
mutant ports-only files-limits 'if (x) m.set(x[1], x[2]);' 'if (x) for (const k of [x[1], x[1].replace(/(\w+):(\w+)$/, "0200007F:$2")]) m.set(k, (m.get(k) ?? "") + x[2]);'
mutant slow-source-cut-off files-limits 'if (u.s.writableLength > 0) waiting' 'if (true) waiting'
mutant one-address-takes-all files-limits 'if (has >= perAddress) return null;' ''
mutant lost-place-not-counted files-limits 'under.delete(last);' 'under.delete(last); held.delete(last.who);'
mutant no-limit-in-all files-limits 'under.size >= inAll' 'false'
mutant another-address-loses files-limits 'b.length > a.length ? b : a' 'b'
mutant left-reader-keeps-its-place files-limits '[...under].find((u) => u.s.destroyed) ??' ''
mutant ipv6-each-its-own files-limits 'network(who(req, peer))' 'who(req, peer)'
mutant place-never-given-back files-limits '    leave();' ''
echo "mutants surviving: $failures"
exit $failures
