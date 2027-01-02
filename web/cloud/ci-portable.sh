#!/usr/bin/env bash
# The portable server's suites and built-in sign-in's (web/cloud/portable/test/), as the cloud repository's portable job
# ran them; run from the repository root after the site build and `npm ci` in web/site and web/cloud/portable
# (web-sync's hosted-portable shard). Each check runs even when one before it failed; the script still fails at the end,
# naming every failed check.
#   bash web/cloud/ci-portable.sh <out-dir>
set -uo pipefail
out=${1:?usage: ci-portable.sh <out-dir>}
P=web/cloud/portable/test
failed=""
check() { local c=0; "$@" || c=$?; if [ "$c" != 0 ]; then failed="$failed; $* (exit $c)"; echo "::error::failed (exit $c): $*"; fi; }
# (first the server the S3 suites start: SeaweedFS 4.53, its archive and binary checked against pinned SHA-256s)
check $P/fetch-test-s3.sh
check bun $P/contract.ts "$out/contract"
check bun $P/durability.ts "$out/durability"
check bun $P/disk-gate.ts "$out/disk-gate"
check bun $P/leavers.ts "$out/leavers"
check bun $P/files-limits.ts
check bun $P/sync-e2e.ts "$out/sync-e2e"
check bun $P/sync-off.ts "$out/sync-off"
check bun $P/alarms.ts "$out/alarms"
check bun $P/alarm-index.ts "$out/alarm-index"
check bun $P/r2-contract.ts "$out/r2-contract"
# (the sizes of the S3 adapter against an endpoint that compresses: identity on every request, no length or an encoded one is an error)
check bun $P/r2-s3-length.ts
# (the program that keeps the second copy, over that adapter: also a store that never answers)
check bun $P/second-copy.ts "$out/second-copy"
# (the Worker that writes a put-away folder down for it, by its entrypoint)
check bun $P/records-writer.ts
check bun $P/sharing.ts "$out/sharing"
check bun $P/migrate.ts "$out/migrate"
# (the name that key chains are signed for: a site set to another one doesn't start)
check bun $P/chain-site.ts "$out/chain-site"
# (My files beside a site with a sign-in of its own: the copy before the steps, and what it answers)
check bun $P/my-files.ts "$out/my-files"
check bun $P/auth-units.ts
check bun $P/auth-signup.ts "$out/auth-signup"
check bun $P/auth-machine.ts "$out/auth-machine"
check bun $P/auth-e2e.ts "$out/auth-e2e"
check bun $P/auth-cli.ts "$out/auth-cli"
check bun $P/account-delete.ts "$out/account-delete"
# (sign-in in a real browser: its own forms, its own Origin and cookies)
check env CHROME=google-chrome bun $P/auth-browser.ts "$out/auth-browser"
# (the whole site on the portable server: ASSETS against the Miniflare asset worker, the site and files listeners, the
# isolation of the files origin in a real browser, the claim of the daily jobs, the read-only engines bucket; the SIZE
# packet against a real extracted download, and the controls of the compare job)
check bun $P/assets-differential.ts "$out/assets-differential"
check bun $P/site-e2e.ts "$out/site-e2e"
check env CHROME=google-chrome bun $P/site-browser.ts "$out/site-browser"
# (the site's own relay: the hosted relay's suite on the portable server's objects, then the whole server with it on)
check bun $P/relay-suite.ts "$out/relay-suite"
check bun $P/relay.ts "$out/relay"
# (the same site behind a front with a sign-in of its own: the paths of RUNBOOK.md's list, and a real host through them)
check bun $P/relay-front.ts "$out/relay-front"
# (the place for people's hosts' folders, with a host that saves there)
check bun $P/host-drives.ts "$out/host-drives"
check bun $P/drive-feed.ts "$out/drive-feed"
check bun $P/daily.ts "$out/daily"
check bun $P/store-age.ts "$out/store-age"
check bun $P/r2-readonly.ts "$out/r2-readonly"
check bun $P/size-packet.ts "$out/size-packet"
check bash $P/compare-controls.sh
# (backup and restore: the tar stream, the pinned age library against the vectors of the age project, and the whole
# round trip with its refusals, tampering, crash points and S3 on loopback)
check bun $P/backup-tar.ts "$out/backup-tar"
check bun $P/backup-vectors.ts
check bun $P/earlier-names.ts "$out/earlier-names"
check bun $P/backup-e2e.ts "$out/backup-e2e"
if [ -n "$failed" ]; then echo "FAILED:$failed"; exit 1; fi
echo "all portable checks passed"
