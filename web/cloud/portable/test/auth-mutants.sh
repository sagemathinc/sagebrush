#!/bin/bash
# Mutation checks for built-in sign-in (web/cloud/portable/auth/): each mutant weakens one rule, and the test named beside it
# must then FAIL.  Applied to a private copy of web/cloud/portable/ (never the checkout itself).
#   web/cloud/portable/test/auth-mutants.sh <empty run dir>
set -uo pipefail
checkout=$(cd "$(dirname "$0")/../../../.." && pwd)
run=${1:?run dir}
mkdir -p "$run"
here=$(mktemp -d)
trap 'rm -rf "$here"' EXIT
# (the copy: web/cloud/portable/ copied whole, its node_modules linked back; everything else in the checkout linked,
#  level by level, so imports out of portable reach the checkout's files unchanged)
link_but() { local d=$1 keep=$2 e; mkdir -p "$here/$d"; for e in "$checkout/$d"/* "$checkout/$d"/.[!.]*; do [ -e "$e" ] && [ "$(basename "$e")" != "$keep" ] && ln -s "$e" "$here/$d/$(basename "$e")"; done; }
link_but . web; link_but web cloud; link_but web/cloud portable
(cd "$checkout/web/cloud" && tar -cf - --exclude=node_modules portable) | tar -xf - -C "$here/web/cloud"
ln -s "$checkout/web/cloud/portable/node_modules" "$here/web/cloud/portable/node_modules"
(cd "$checkout" && git ls-files -z | head -c0; true)
failures=0
mutant() {
  local name=$1 test=$2 file=$3 from=$4 to=$5
  rm -rf "$here/web/cloud/portable/auth" && cp -a "$checkout/web/cloud/portable/auth" "$here/web/cloud/portable/auth"
  cp "$checkout/web/cloud/portable/sync-server.ts" "$here/web/cloud/portable/sync-server.ts"
  python3 - "$here/$file" "$from" "$to" <<'EOF' || { echo "MUTANT $name: pattern not found"; failures=$((failures+1)); return; }
import sys
p, a, b = sys.argv[1:]
s = open(p).read()
# (several replacements at once: from and to split on |||, pairwise)
for x, y in zip(a.split("|||"), b.split("|||")):
    if x not in s: sys.exit(1)
    s = s.replace(x, y, 1)
open(p, "w").write(s)
EOF
  rm -rf "$run/$name.dir"
  # (each run bounded: a mutant that makes a test hang counts as killed only through a failure, never a kill by hand)
  if (cd "$here" && timeout 900 bun "web/cloud/portable/test/$test" "$run/$name.dir" >"$run/$name.log" 2>&1); then
    echo "MUTANT $name: SURVIVED ($test passed)"; failures=$((failures+1))
  else
    echo "MUTANT $name: killed ($(grep -c '^FAIL' "$run/$name.log") failing checks in $test)"
  fi
}
mutant pending-fence auth-e2e.ts web/cloud/portable/auth/http.ts 'if (pending && !(p === "/auth/change-password" || p === "/auth/logout")) {' 'if (false) {'
mutant pending-generation auth-machine.ts web/cloud/portable/auth/store.ts 'AND p.credential_generation = x.credential_generation ' ''
mutant forced-change-live-session auth-machine.ts web/cloud/portable/auth/store.ts '      if (db.query("SELECT 1 FROM sessions WHERE account_id = ? AND expires > ?").get(account, t)) throw new Error("live sessions");' ''
# (forced-change-once: equivalent while the stale check runs first: a consumed pending row's account no longer must
# change and its generation moved, so the second commit fails before the consume; kept as a layer, not a test target)
: mutant forced-change-once auth-machine.ts web/cloud/portable/auth/store.ts '.run(pendingHash, account, generation, t).changes !== 1) throw new Error("consumed");' '.run(pendingHash, account, generation, t).changes < 0) throw new Error("consumed");'
mutant last-admin auth-machine.ts web/cloud/portable/auth/machine.ts '      if (others === 0) throw new OpRefused("the last active admin can'"'"'t be disabled or demoted");' ''
mutant actor-check auth-machine.ts web/cloud/portable/auth/machine.ts '  if (!authorized(db, a, target)) throw new OpRefused("not allowed");' ''
mutant admin-password-rule auth-machine.ts web/cloud/portable/auth/machine.ts '  if (a.password !== true) throw new OpRefused(CONFIRM);' ''
mutant admin-password-wrong auth-machine.ts web/cloud/portable/auth/http.ts '      if (!ok) throw new OpRefused(fail(db, me.email_canon, addr)' '      if (!ok) fail(db, me.email_canon, addr); else if (!me) throw new OpRefused(true'
mutant admin-password-limit auth-machine.ts web/cloud/portable/auth/http.ts ' || blocked(db, me.email_canon, addr)) throw new OpRefused("Nothing was changed. Too many' ') throw new OpRefused("Nothing was changed. Too many'
mutant own-password-limit auth-machine.ts web/cloud/portable/auth/http.ts ' || blocked(db, x.email_canon, addr)) return PASSWORD' ') return PASSWORD'
mutant admin-own-reset auth-machine.ts web/cloud/portable/auth/machine.ts '  if (op === "reset" && a.account === target) throw new OpRefused(OWN_RESET);' ''
# (change-in-progress: three independent layers refuse a change while another is in progress: this early check, the
# compare-and-set on pending_op IS NULL, and the status check (a locked account's status is no change's expected
# status); removing any one or two survives; kept as layers, not a test target)
mutant lock-mirror auth-machine.ts web/cloud/portable/auth/machine.ts '    mirror(db, account, "locked");' ''
mutant revoke-before-delete auth-machine.ts web/cloud/portable/auth/machine.ts '    await revoke(account, s.h, s.exp * 1000);' '    void revoke;'
mutant reconcile-enables auth-machine.ts web/cloud/portable/auth/machine.ts '      } else if (r.status === "active" && r.disabled !== null) drift.push(r.email_canon);' '      } else if (r.status === "active" && r.disabled !== null) mirror(db, r.account_id, "active");'
mutant session-cap auth-machine.ts web/cloud/portable/auth/store.ts '    if (n >= SESSIONS_MAX) throw new Error("cap");' ''
mutant session-confirmed auth-machine.ts web/cloud/portable/auth/store.ts 'SESSION_ABS_S, SESSION_IDLE_S, Date.now());' 'SESSION_ABS_S, SESSION_IDLE_S, null);'
mutant success-clears-address auth-machine.ts web/cloud/portable/auth/limits.ts '  db.query("DELETE FROM selfhost_failures WHERE k = ?").run(keyEmail(email));' '  db.query("DELETE FROM selfhost_failures").run();'
mutant limits-in-memory auth-machine.ts web/cloud/portable/auth/limits.ts 'return locked(keyAddr(addr)) || locked(GLOBAL) || (email !== null && locked(keyEmail(email)));' 'return false;'
mutant cross-site auth-e2e.ts web/cloud/portable/auth/http.ts '  if (m === "POST" && !sameOrigin) return new Response("cross-site request", { status: 403 });' ''
mutant normal-session-before-pending auth-e2e.ts web/cloud/portable/auth/http.ts '      if (liveSession(db, jar.get(SESSION))) return page("Sign out first",' '      if (false) return page("Sign out first",'
mutant unknown-route auth-e2e.ts web/cloud/portable/auth/http.ts '  return new Response("not found", { status: 404 });
}

/** The admin' '  return null;
}

/** The admin'
mutant otp-expiry auth-e2e.ts web/cloud/portable/auth/http.ts '!(x.must_change && (x.otp_expires ?? 0) <= nowS())' 'true'
# (canon-unicode: equivalent: the local-part and label patterns are ASCII-only themselves; the explicit check is a layer)
: mutant canon-unicode auth-units.ts web/cloud/portable/auth/email.ts 'if (s.length === 0 || s.length > 254 || !/^[\x21-\x7e]+$/.test(s)) return null;' 'if (s.length === 0 || s.length > 254) return null;'
mutant dummy-verifier auth-units.ts web/cloud/portable/auth/password.ts '  const target = usable ? v! : DUMMY;' '  if (!usable) return false;
  const target = v!;'
# (round 2: issuance after verification, one live-session test, idle touches, pending bounds, the one gate, bodies,
# the proxy's address, both cookies at sign-out, a reset left at startup, reset/relink of a disabled account)
mutant login-cas auth-machine.ts web/cloud/portable/auth/store.ts '      if (!stillAsVerified(db, v, false, nowS())) return;' ''
mutant pending-cas auth-machine.ts web/cloud/portable/auth/store.ts '    if (!stillAsVerified(db, v, true, t)) return;' ''
mutant login-generation auth-machine.ts web/cloud/portable/auth/store.ts 'x.credential_generation !== v.credential_generation || ' ''
mutant live-generation auth-machine.ts web/cloud/portable/auth/store.ts ' AND s.generation = a.generation${CORE_LOCAL}`;' '${CORE_LOCAL}`;'
mutant live-core-row auth-machine.ts web/cloud/portable/auth/store.ts ' AND s.generation = a.generation${CORE_LOCAL}`;' ' AND s.generation = a.generation AND s.kind = '"'"'local'"'"' AND a.disabled IS NULL`;'
mutant create-recheck auth-machine.ts web/cloud/portable/auth/http.ts '      mayChange(db, actor, "");' ''
mutant touch-idle auth-machine.ts web/cloud/portable/auth/store.ts '  if (r.last_used <= t - touchEvery(r.idle_s))' '  if (false)'
mutant pending-bound auth-machine.ts web/cloud/portable/auth/store.ts 'mine >= PENDING_PER_ACCOUNT || ' ''
mutant pending-reclaim auth-machine.ts web/cloud/portable/auth/store.ts '    db.query("DELETE FROM selfhost_pending WHERE expires <= ?").run(t);' ''
mutant one-gate auth-machine.ts web/cloud/portable/auth/password.ts '  gate.run(() => new Promise<Buffer>(' '  (async (f: () => Promise<Buffer>) => f())(() => new Promise<Buffer>('
mutant disabled-reset auth-machine.ts web/cloud/portable/auth/machine.ts '    if (x.status === "disabled") throw|||    if (x.status !== "active") throw' '    if (x.status === "disabled" && op === "disable") throw|||    if (x.status === "locked") throw'
mutant resume-reset auth-machine.ts web/cloud/portable/auth/machine.ts '.op === "reset") {
      left.push' '.op === "never") {
      left.push'
mutant body-bound auth-units.ts web/cloud/portable/auth/body.ts '      if (n > max) {' '      if (false) {'
mutant proxy-last-entry auth-e2e.ts web/cloud/portable/sync-server.ts '.split(",").at(-1)?.trim()' '.split(",")[0]?.trim()'
mutant logout-both auth-e2e.ts web/cloud/portable/auth/http.ts '      headers.append("set-cookie", cookie(PENDING, "", 0, true));' ''
# (round 2b: the admin page counts as activity only once admitted: an active admin's session and, for a change, the
# site's own origin)
mutant admin-touch-admitted auth-machine.ts web/cloud/portable/auth/http.ts '  const who = liveSession(db, token);' '  const who = touchSession(db, token);'
# (core's fence on forced changes: livePending's, and the commit's own after scrypt; each alone is a mutant)
mutant pending-core-fence auth-machine.ts web/cloud/portable/auth/store.ts '    AND a.disabled IS NULL AND a.deleting IS NULL`).get(h, nowS())' '`).get(h, nowS())'
mutant commit-core-fence auth-machine.ts web/cloud/portable/auth/store.ts '      if (!db.query("SELECT 1 FROM accounts WHERE account_id = ? AND disabled IS NULL AND deleting IS NULL").get(account)) throw new Error("fenced");' ''
# (the pages' Referrer-Policy: "no-referrer" makes a real browser send Origin: null on its own form POSTs; caught only in
# a browser, auth-browser.ts: CHROME names the browser, chromium by default)
mutant referrer-no-referrer auth-browser.ts web/cloud/portable/auth/http.ts '"cache-control": "no-store", "referrer-policy": "same-origin", "content-security-policy"' '"cache-control": "no-store", "referrer-policy": "no-referrer", "content-security-policy"'
echo "$failures mutant(s) survived"
exit $failures
