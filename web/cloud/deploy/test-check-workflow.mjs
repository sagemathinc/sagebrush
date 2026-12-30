// ci: web-sync.11 order=40
// check-workflow.mjs on the real workflow (clean), and on one-line mutations of it, each of which it must refuse for
// its own reason.
//   node --test web/cloud/deploy/test-check-workflow.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, checkTick, checkTokenScript, checkKeysScript, runnerPolicy, RUNNER_ALLOWED, TICK_DISPATCH } from "./check-workflow.mjs";
import { devVersion } from "./dev-version.mjs";
import { enabledFrom } from "../auto-dev/flag.mjs";

const real = readFileSync(new URL("../../../.github/workflows/cloud-dev.yml", import.meta.url), "utf8");
const tick = readFileSync(new URL("../../../.github/workflows/cloud-dev-tick.yml", import.meta.url), "utf8");
// (the switch at this commit: the schedule (cloud-dev-tick.yml's) is on exactly when it is)
const ENABLED = enabledFrom(readFileSync(new URL("./auto-dev.config.json", import.meta.url), "utf8"));
const SCHED_ON = '  schedule:\n    - cron: "*/15 * * * *"', SCHED_OFF = '  # schedule:\n  #   - cron: "*/15 * * * *"';
const once = (a, b) => {
  assert.equal(real.split(a).length, 2, `the mutation's anchor isn't in the workflow exactly once: ${a}`);
  return real.replace(a, b);
};
const refuses = (text, re) => {
  const p = check(text);
  assert.ok(p.some((x) => re.test(x)), `expected ${re}, got ${JSON.stringify(p)}`);
};

test("the real workflow is clean", () => {
  assert.deepEqual(check(real, { enabled: ENABLED }), []);
  assert.deepEqual(checkTick(tick, { enabled: ENABLED }), []);
  assert.ok(tick.includes(ENABLED ? SCHED_ON : SCHED_OFF), "the tick's schedule matches the switch");
  assert.ok(!/^ {2}schedule:/m.test(real), "cloud-dev.yml has no schedule of its own");
});
test("an action by tag, a checkout keeping credentials, a cache: refused", () => {
  refuses(real.replace("actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4", "actions/setup-node@v4"), /isn't pinned/);
  refuses(real.replace(/(  build:[\s\S]*?          fetch-depth: 0\n)          persist-credentials: false\n/, "$1"), /job build: 1 checkouts, 0 with persist-credentials/);
  refuses(real.replace(/(  build:[\s\S]*?)          fetch-depth: 0\n/, "$1"), /job build checks out without fetch-depth: 0/);
  for (const j of ["build", "dev-probe"]) refuses(inJob(real, j, (t) => { assert.equal(t.split('          bun-version: "1.4.4"\n').length, 2, j); return t.replace('          bun-version: "1.4.4"\n', '          bun-version: "1.4.4"\n          cache: true\n'); }), /a cache/);
});
test("a secret in another job, in a job's env, or in a script: refused", () => {
  refuses(once("          ACK_VERSION: ${{ inputs.ack_version }}\n        run: |\n          CHECKOUT_HEAD=", "          ACK_VERSION: ${{ inputs.ack_version }}\n          X: ${{ secrets.BUMP_APP_KEY }}\n        run: |\n          CHECKOUT_HEAD="), /secret BUMP_APP_KEY in job plan/);
  refuses(once("    timeout-minutes: 40\n    environment: dev\n", "    timeout-minutes: 40\n    environment: dev\n    env:\n      T: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n"), /isn't a step's env entry/);
  refuses(once("          umask 077\n          S=$(mktemp", "          umask 077\n          echo ${{ secrets.SESSION_KEY }}\n          S=$(mktemp"), /secret inside a run: script/);
});
test("an environment on another job, the schedule on, no permissions, an untrusted trigger: refused", () => {
  refuses(once("  build:\n    needs: plan\n", "  build:\n    needs: plan\n    environment: dev\n"), /job build's environment is dev/);
  // (one source of truth: the tick's schedule on exactly when web/cloud/deploy/auto-dev.config.json is)
  const on = tick.includes(SCHED_ON) ? tick : tick.replace(SCHED_OFF, SCHED_ON), off = tick.includes(SCHED_OFF) ? tick : tick.replace(SCHED_ON, SCHED_OFF);
  assert.ok(on !== off);
  assert.deepEqual(checkTick(on, { enabled: true }), []);
  assert.ok(checkTick(off, { enabled: false }).every((x) => !/schedule|switch/.test(x)));
  assert.ok(checkTick(on, { enabled: false }).some((x) => /the schedule is on, but the switch is off/.test(x)));
  assert.ok(checkTick(off, { enabled: true }).some((x) => /the switch is on .*, but the schedule is off/.test(x)));
  for (const e of ["true", 1, undefined]) assert.ok(checkTick(on, { enabled: e }).length, String(e));
  assert.deepEqual(checkTick(null, { enabled: false }), []);
  assert.ok(checkTick(null, { enabled: true }).some((x) => /no cloud-dev-tick\.yml/.test(x)));
  // (a schedule back in cloud-dev.yml itself: refused, whatever the switch says)
  for (const e of [true, false]) assert.ok(check(real.replace("\npermissions: {}\n", `\n${SCHED_ON}\n\npermissions: {}\n`), { enabled: e }).some((x) => /cloud-dev\.yml has a schedule/.test(x)), String(e));
  refuses(once("permissions: {}\n\nconcurrency", "permissions: write-all\n\nconcurrency"), /permissions aren't \{\}/);
  refuses(once("  workflow_dispatch:\n", "  pull_request_target:\n  workflow_dispatch:\n"), /pull_request_target/);
  refuses(once("  cancel-in-progress: false\n", "  cancel-in-progress: true\n"), /concurrency/);
});
test("the tick (cloud-dev-tick.yml, #5685): one job, actions: write only, no action or secret, exactly one dispatch of cloud-dev.yml on master as a tick", () => {
  const t1 = (a, b) => {
    assert.equal(tick.split(a).length, 2, `the mutation's anchor isn't in the tick exactly once: ${a}`);
    return tick.replace(a, b);
  };
  const tickRefuses = (text, re) => {
    const p = checkTick(text, { enabled: ENABLED });
    assert.ok(p.some((x) => re.test(x)), `expected ${re}, got ${JSON.stringify(p)}`);
  };
  assert.ok(tick.includes(TICK_DISPATCH));
  tickRefuses(t1("      actions: write\n", "      actions: write\n      contents: write\n"), /permissions aren't exactly actions: write/);
  tickRefuses(t1("      actions: write\n", "      contents: read\n"), /permissions aren't exactly actions: write/);
  tickRefuses(t1("permissions: {}\n", "permissions: write-all\n"), /the workflow's permissions aren't \{\}/);
  tickRefuses(t1("on:\n", "on:\n  workflow_dispatch:\n"), /a trigger besides the schedule/);
  tickRefuses(t1("on:\n", "on:\n  push:\n"), /a trigger besides the schedule/);
  tickRefuses(t1("    runs-on: ubuntu-24.04\n", "    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-24.04' }}\n"), /fixed GitHub-hosted image/);
  tickRefuses(t1("    steps:\n", "    steps:\n      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0\n"), /an action/);
  tickRefuses(t1("          GH_TOKEN: ${{ github.token }}\n", "          GH_TOKEN: ${{ secrets.SB_PINS_APP_KEY }}\n"), /a secret/);
  tickRefuses(t1("    timeout-minutes: 5\n", "    timeout-minutes: 5\n    environment: dev\n"), /an environment/);
  tickRefuses(t1("-f mode=deploy -f tick=true", "-f mode=deploy -f tick=true -f resume=true"), /the dispatch isn't exactly once/);
  tickRefuses(t1("--ref master", "--ref ${{ github.event.ref }}"), /the dispatch isn't exactly once|an event or input expression/);
  tickRefuses(t1("cloud-dev.yml --repo", "cloud-prod.yml --repo"), /the dispatch isn't exactly once/);
  tickRefuses(t1(`          ${TICK_DISPATCH}\n`, `          ${TICK_DISPATCH}\n          ${TICK_DISPATCH}\n`), /the dispatch isn't exactly once/);
  // (nothing after the dispatch: a line appended to its script stays in the block scalar and sets the step's status,
  // with or without a final newline, after a blank or whitespace line, or as a step of its own (#5843))
  assert.ok(tick.endsWith(`          ${TICK_DISPATCH}\n`), "the dispatch is the tick's last line");
  for (const tail of ["          false", "          false\n", "  \n          false\n", "\n          false\n", "          exit 1\n", "      - run: false\n", "        continue-on-error: true\n"]) tickRefuses(tick + tail, /something after the dispatch/);
  // (U+00A0 is no blank to the shell: a line of it, or led by it before a #, is a command (exit 127), and after the
  // dispatch an argument of it; an expression in a comment is substituted before the shell runs, and a value with a
  // newline ends the comment's line)
  for (const tail of ["           \n", "          # x\n"]) tickRefuses(tick + tail, /something after the dispatch/);
  tickRefuses(t1(`          ${TICK_DISPATCH}\n`, `          ${TICK_DISPATCH} \n`), /the dispatch isn't exactly once/);
  tickRefuses(tick + `          # debug \${{ toJSON(fromJSON('{"example":true}')) }}\n`, /an expression in a run: script/);
  tickRefuses(t1("          set -euo pipefail\n", "          set -euo pipefail # ${{ toJSON(github) }}\n"), /an expression in a run: script/);
  // (still clean: a YAML comment outside the script, expression and all (the parser drops it, Actions never sees it),
  // and CRLF line breaks after or on the dispatch's line (YAML's line break, not content); a U+00A0 line before CRLF
  // is still a command)
  for (const tail of ["# The branch context expression is ${{ github.ref }}.\n", "\r\n", "  \r\n"]) assert.deepEqual(checkTick(tick + tail, { enabled: ENABLED }), [], JSON.stringify(tail));
  assert.deepEqual(checkTick(t1(`          ${TICK_DISPATCH}\n`, `          ${TICK_DISPATCH}\r\n`), { enabled: ENABLED }), []);
  tickRefuses(tick + "          \u00a0\r\n", /something after the dispatch/);
  for (const tail of ["\n", "  \n", "\t\n", "\n          # a comment\n"]) assert.deepEqual(checkTick(tick + tail, { enabled: ENABLED }), [], JSON.stringify(tail));
  tickRefuses(t1(`          ${TICK_DISPATCH}\n`, `          ${TICK_DISPATCH}\n          gh run cancel 1\n`), /a gh call besides/);
  tickRefuses(t1(`          ${TICK_DISPATCH}\n`, `          ${TICK_DISPATCH}\n          gh api -X POST repos/x/dispatches\n`), /a gh call besides/);
  tickRefuses(t1("for s in queued in_progress waiting requested pending; do", "for s in in_progress; do"), /doesn't read cloud-dev\.yml's runs in every active status/);
  tickRefuses(tick.replace(/ +c=\$\(gh api [^\n]*\n/, "              c=0\n"), /doesn't read cloud-dev\.yml's runs in every active status/);
  tickRefuses(t1("jobs:\n  tick:\n", "jobs:\n  other:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: true\n  tick:\n"), /its jobs aren't exactly tick/);
  // (cloud-dev.yml: the input tick only as plan's EVENT)
  refuses(once("          EVENT: ${{ inputs.tick && 'schedule' || github.event_name }}\n", "          EVENT: ${{ github.event_name }}\n"), /the input tick isn't used exactly once/);
  refuses(once("          MODE: ${{ inputs.mode }}\n", "          MODE: ${{ inputs.mode }}\n          TICK: ${{ inputs.tick }}\n"), /the input tick isn't used exactly once/);
});

test("the tick's step, run against a fake gh: it counts every active status, yields to any active run, asks again right before it dispatches (the narrow check's items 1 and 2)", () => {
  const m = /      - name: a cycle, unless one is queued or running\n[\s\S]*?        run: \|\n((?: {10}.*\n|\n)+)/.exec(tick);
  assert.ok(m, "the tick's script");
  const script = m[1].split("\n").map((l) => l.slice(10)).join("\n");
  // (each case: the counts gh answers per status, by read (1st, 2nd), and whether the tick dispatches)
  const zero = { queued: 0, in_progress: 0, waiting: 0, requested: 0, pending: 0 };
  for (const [what, reads, want] of [
    ["idle", [zero, zero], { dispatch: true, reads: 10 }],
    // (the narrow check's item 2: an active run that a page of 50 completed runs would have hidden)
    ["one in_progress past any page", [{ ...zero, in_progress: 1 }], { dispatch: false, reads: 5 }],
    ["a queued person's dispatch", [{ ...zero, queued: 1 }], { dispatch: false, reads: 5 }],
    ...["waiting", "requested", "pending"].map((st) => [`one ${st}`, [{ ...zero, [st]: 1 }], { dispatch: false, reads: 5 }]),
    // (item 1: a run queued between the two reads: the second read sees it, no dispatch)
    ["queued between the reads", [zero, { ...zero, queued: 1 }], { dispatch: false, reads: 10 }],
  ]) {
    const d = mkdtempSync(join(tmpdir(), "cloud-dev-tick-"));
    try {
      mkdirSync(join(d, "bin"));
      writeFileSync(join(d, "reads.json"), JSON.stringify(reads));
      // (a fake gh: api answers the status's count for the current read (5 statuses per read); workflow run is recorded)
      writeFileSync(join(d, "bin/gh"), `#!/usr/bin/env node
const fs = require("fs"); const a = process.argv.slice(2); const log = ${JSON.stringify(join(d, "calls"))};
fs.appendFileSync(log, JSON.stringify(a) + "\\n");
if (a[0] === "api") {
  const n = fs.readFileSync(log, "utf8").trim().split("\\n").filter((l) => JSON.parse(l)[0] === "api").length - 1;
  const reads = JSON.parse(fs.readFileSync(${JSON.stringify(join(d, "reads.json"))}, "utf8"));
  const st = /[?&]status=([a-z_]+)&/.exec(a[1])[1];
  console.log(String((reads[Math.floor(n / 5)] ?? reads.at(-1))[st]));
}
`, { mode: 0o755 });
      const r = spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { PATH: `${join(d, "bin")}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r" } });
      assert.equal(r.status, 0, `${what}: ${r.stdout}${r.stderr}`);
      const calls = readFileSync(join(d, "calls"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
      const api = calls.filter((c) => c[0] === "api"), runs = calls.filter((c) => c[0] === "workflow");
      assert.equal(api.length, want.reads, `${what}: reads`);
      for (const c of api) assert.match(c[1], /^repos\/o\/r\/actions\/workflows\/cloud-dev\.yml\/runs\?status=(queued|in_progress|waiting|requested|pending)&per_page=1$/, what);
      assert.deepEqual(new Set(api.slice(0, 5).map((c) => /status=([a-z_]+)/.exec(c[1])[1])), new Set(Object.keys(zero)), `${what}: every active status`);
      assert.deepEqual(runs, want.dispatch ? [["workflow", "run", "cloud-dev.yml", "--repo", "o/r", "--ref", "master", "-f", "mode=deploy", "-f", "tick=true"]] : [], `${what}: dispatch`);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  }
  // (a count that isn't a number: the tick fails, it never dispatches on it)
  const d = mkdtempSync(join(tmpdir(), "cloud-dev-tick-"));
  try {
    mkdirSync(join(d, "bin"));
    writeFileSync(join(d, "bin/gh"), `#!/bin/bash\necho "$*" >> "${join(d, "calls")}"\n[ "$1" = api ] && echo null\nexit 0\n`, { mode: 0o755 });
    const r = spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { PATH: `${join(d, "bin")}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r" } });
    assert.notEqual(r.status, 0);
    assert.ok(!readFileSync(join(d, "calls"), "utf8").includes("workflow run"), "no dispatch on an unreadable count");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("deploy's npm ci with install scripts, an input inside a script: refused", () => {
  const t = real.split("  deploy:\n")[1];
  assert.ok(t.includes("npm ci --ignore-scripts"));
  refuses(real.replace(/(  deploy:\n[\s\S]*?)npm ci --ignore-scripts/, "$1npm ci"), /without --ignore-scripts/);
  refuses(once('        run: node web/cloud/auto-dev/outputs.mjs "$RUNNER_TEMP/decision.json" >> "$GITHUB_OUTPUT"', '        run: echo ${{ inputs.mode }} && node web/cloud/auto-dev/outputs.mjs "$RUNNER_TEMP/decision.json" >> "$GITHUB_OUTPUT"'), /input expression inside a run/);
});

test("a job checking out this repository without contents: read (G-R3-1): refused", () => {
  refuses(real.replace(/(  build:[\s\S]*?    permissions:\n)      contents: read\n/, "$1      actions: read\n"), /job build checks out this repository/);
  refuses(real.replace(/(  record-stop:[\s\S]*?    permissions:\n)      contents: read\n/, "$1"), /job record-stop checks out this repository/);
});
test("a deploy-mode test that doesn't take a schedule event (G-R3-2): refused", () => {
  refuses(once("    if: (github.event_name == 'schedule' || inputs.mode == 'deploy') && needs.plan.outputs.deploy_action == 'stop'", "    if: inputs.mode == 'deploy' && needs.plan.outputs.deploy_action == 'stop'"), /don't also take a schedule event/);
});

test("deploy's npm ci without --ignore-scripts, as a one-line run: too", () => {
  refuses(once("        run: |\n          echo npm-ci > \"$RUNNER_TEMP/step\"\n          cd web/cloud/site && npm ci --ignore-scripts\n", "        run: cd web/cloud/site && npm ci\n"), /without --ignore-scripts/);
});

test("r3: an R2 credential or the engine publisher anywhere: refused; the engine-present check and the prior state before cf deploy; the recovery on failure or cancel", () => {
  refuses(once("          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n          SYNC_URL_KEY: ${{ secrets.SYNC_URL_KEY }}\n        run: node web/cloud/deploy/token-check.mjs", "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n          R2_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}\n        run: node web/cloud/deploy/token-check.mjs"), /R2 credential or the engine publisher|secret R2_SECRET_ACCESS_KEY/);
  refuses(once("          echo npm-ci > \"$RUNNER_TEMP/step\"\n", "          node web/cloud/deploy/publish-engine.mjs x\n          echo npm-ci > \"$RUNNER_TEMP/step\"\n"), /engine publisher/);
  const PRESENT = '          node web/cloud/deploy/engine-check.mjs https://dev.sagebrush.space "$RUNNER_TEMP/release/engine/$E/manifest.json" --present\n';
  refuses(once(PRESENT, ""), /--present|engine-present/);
  refuses(once('          node web/cloud/deploy/dev-state.mjs prior "$RUNNER_TEMP/plan/decision.json" "$RUNNER_TEMP/prior.json"\n', ""), /prior/);
  refuses(once("        if: failure() || cancelled()\n", "        if: failure()\n"), /recovery step doesn't run on failure\(\) \|\| cancelled\(\)/);
  refuses(once('            node web/cloud/deploy/dev-state.mjs recover "$RUNNER_TEMP/prior.json" "$RUNNER_TEMP/after.json" "$OUT" || true\n', ""), /no recovery/);
  // (SEC's H1, H2: the write-ahead attempt before cf deploy; cf deploy with this run's own message, exactly)
  refuses(once('          node web/cloud/deploy/attempt.mjs start "$RUNNER_TEMP/plan/decision.json" "$RUNNER_TEMP/prior.json" "$RUNNER_TEMP/attempt.json"\n', ""), /no write-ahead attempt record/);
  // (the site's cf deploy: the keys Worker's, in keys-dev, carries the message too)
  refuses(once('--secrets-file "$S/dev-secrets.json" --message "$AUTO_DEV_MESSAGE")', '--secrets-file "$S/dev-secrets.json")'), /doesn't carry this run's message/);
  // (the deploy job's: keys-dev has its own)
  const site = real.replace(/(\n  deploy:\n[\s\S]*?\n      AUTO_DEV_MESSAGE: )auto-dev run \$\{\{ github\.run_id \}\} attempt \$\{\{ github\.run_attempt \}\}\n/, "$1auto-dev run 1 attempt 1\n");
  assert.notEqual(site, real);
  refuses(site, /isn't exactly this run's/);
  // (a failed record after a good deploy is never rolled back: r3 §6)
  assert.match(real, /if \[ "\$STEP" = record-success \]; then\n[^\n]*\n {12}printf '%s\\n' '\{"outcome":"unknown","deployed":"true","halt":true,/);
});

test("the release upload without hidden files: refused", () => {
  refuses(real.replace(/\n {10}include-hidden-files: true\n/, "\n"), /keep hidden files/);
});

test("token-check: exactly its one command; another command, a block, a secret elsewhere: refused", () => {
  refuses(once("        run: node web/cloud/deploy/token-check.mjs\n", "        run: node web/cloud/deploy/token-check.mjs && curl -X POST https://example.com\n"), /job token-check runs/);
  refuses(once("        run: node web/cloud/deploy/token-check.mjs\n", "        run: |\n          node web/cloud/deploy/token-check.mjs\n"), /job token-check/);
  refuses(once("          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n          SYNC_URL_KEY: ${{ secrets.SYNC_URL_KEY }}\n        run: node web/cloud/deploy/token-check.mjs", "          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n          UNREVIEWED_SECRET: ${{ secrets.UNREVIEWED_SECRET }}\n        run: node web/cloud/deploy/token-check.mjs"), /secret UNREVIEWED_SECRET in job token-check/);
  refuses(real.replace(/(\n  token-check:\n[\s\S]*?)    environment: dev\n/, "$1"), /job token-check's environment is undefined/);
});
test("token-check.mjs reads only: GET; a write verb, an S3 client or an R2 credential: refused", () => {
  const src = readFileSync(new URL("./token-check.mjs", import.meta.url), "utf8");
  assert.deepEqual(checkTokenScript(src), []);
  assert.ok(checkTokenScript(src.replace('method: "GET"', 'method: "POST"')).length);
  // (a method that isn't GET, though not a write verb: only the GET-only rule catches it)
  assert.match(checkTokenScript(src.replace('method: "GET"', 'method: "OPTIONS"')).join(), /not GET only/);
  assert.match(checkTokenScript(src + '\nimport { makeS3 } from "./s3.mjs";\n').join(), /S3 client or an R2 credential/);
  assert.match(checkTokenScript(src + "\nconst k = process.env.R2_ACCESS_KEY_ID;\n").join(), /S3 client or an R2 credential/);
  assert.ok(checkTokenScript(src + '\nfetch(u, { method: "DELETE" });\n').length);
});

test("plan in token-check mode (N-TC-1): refused", () => {
  refuses(once("    if: inputs.mode != 'token-check' && inputs.mode != 'dev-probe'\n", ""), /job plan runs in token-check or dev-probe mode/);
  refuses(once("    if: inputs.mode != 'token-check' && inputs.mode != 'dev-probe'\n", "    if: inputs.mode != 'token-check'\n"), /job plan runs in token-check or dev-probe mode/);
});
test("the trial of deleting an account: both jobs exactly their text; no secret on its machine once a browser ran; it always signs out, and is always asked after", () => {
  const at = (job, as) => [(a, b) => inJob(real, job, (t) => { assert.equal(t.split(a).length, 2, a); return t.replace(a, b); }), new RegExp(`job ${job} isn't exactly ${as}`)];
  const [trial, RE] = at("delete-trial", "DELETE_TRIAL_JOB"), [after, RE2] = at("delete-trial-refused", "DELETE_TRIAL_REFUSED_JOB"), LATE = /job delete-trial has a secret in or after the step that runs a browser/;
  const TOKEN = "          DEV_AUTH_TOKEN: ${{ secrets.DEV_AUTH_TOKEN }}\n", CLOSE = "      - name: signed out\n        if: always()\n", RUN = '        run: SESSIONS="$RUNNER_TEMP/trial-sessions" node web/cloud/sync/dev-delete-trial.mjs\n';
  for (const bad of [trial("          CHROME: google-chrome\n", "          CHROME: google-chrome\n" + TOKEN), trial(CLOSE, CLOSE + "        env:\n" + TOKEN), trial(CLOSE, "      - name: again\n        env:\n" + TOKEN + "        run: node web/cloud/sync/dev-trial-session.mjs refused\n" + CLOSE)]) { refuses(bad, RE); refuses(bad, LATE); }
  // (the same for the host relay's check)
  refuses(inJob(real, "dev-probe", (t) => t.replace("        if: always() && inputs.probe == 'host-relay'\n", (x) => x + "        env:\n" + TOKEN)), /job dev-probe has a secret in or after the step that runs a browser/);
  refuses(trial(CLOSE, "      - name: signed out\n"), RE);
  refuses(trial(RUN, RUN + "      - run: env\n"), RE);
  refuses(trial("      closed: ${{ steps.trial.outputs.closed }}\n", "      closed: ${{ steps.trial.outputs.closed }}\n      site: ${{ steps.trial.outputs.site }}\n"), RE);
  refuses(trial("    environment: dev\n", ""), /job delete-trial's environment is undefined/);
  refuses(trial(" && inputs.probe == 'delete-trial'", ""), RE);
  refuses(after("    if: always() && ", "    if: "), RE2);
  refuses(after("    needs: delete-trial\n", ""), RE2);
  refuses(after("mjs refused\n", 'mjs refused "$RUNNER_TEMP/trial-sessions"\n'), RE2);
  refuses(after("      contents: read\n", "      contents: write\n"), RE2);
  refuses(after(TOKEN, TOKEN + "          SMOKE_SITE: ${{ needs.delete-trial.outputs.site }}\n"), RE2);
  refuses(after("    environment: dev\n", ""), /job delete-trial-refused's environment is undefined/);
  for (const [job, re] of [["delete-trial", RE], ["delete-trial-refused", RE2]]) refuses(real.replace(jobOf(real, job), "\n"), re);
  // (all it runs is owned: what a step without a secret starts too, with node or bun, and what that imports)
  assert.ok(secretClosure(trial("node web/cloud/sync/dev-delete-trial.mjs", "bun web/cloud/sync/my-files-rig.mjs"), readRepo, ownedBy(CODEOWNERS)).includes("job delete-trial runs web/cloud/sync/my-files-rig.mjs with its secrets, and CODEOWNERS doesn't list it"));
  for (const f of ["dev-trial-session", "dev-delete-trial", "delete-trial", "trial-browser"]) assert.deepEqual(secretClosure(real, readRepo, ownedBy(CODEOWNERS.replace(new RegExp(`^/web/cloud/sync/${f}\\.mjs.*$`, "m"), ""))), [`job delete-trial runs web/cloud/sync/${f}.mjs with its secrets, and CODEOWNERS doesn't list it`]);
});
test("dev-probe: exactly its text; another command, secret, permission, runner, condition or step, or its inputs elsewhere: refused", () => {
  const probe = (a, b) => inJob(real, "dev-probe", (t) => { assert.equal(t.split(a).length, 2, a); return t.replace(a, b); }), RE = /job dev-probe isn't exactly DEV_PROBE_JOB/;
  const CMD = "        run: node web/cloud/sync/dev-delete-probe.mjs\n";
  refuses(probe(CMD, "        run: node web/cloud/sync/dev-delete-probe.mjs && true\n"), RE);
  refuses(probe(CMD, "        run: |\n          node web/cloud/sync/dev-delete-probe.mjs\n"), RE);
  refuses(probe(CMD, CMD + "      - run: env\n"), RE);
  refuses(probe(CMD, "        continue-on-error: true\n" + CMD), RE);
  refuses(probe("      deployments: read\n", "      deployments: write\n"), RE);
  // (the volume check's step: its own command and condition, DEV's token and nothing else)
  const VOL = "        run: node web/cloud/sync/dev-volume-check.mjs\n";
  refuses(probe(VOL, "        run: node web/cloud/sync/dev-volume-check.mjs | tee log\n"), RE);
  refuses(probe("        if: inputs.probe == 'volume-check'\n", ""), RE);
  refuses(probe("        if: inputs.probe != 'volume-check' && inputs.probe != 'host-relay'\n", ""), RE);
  refuses(probe("always() && inputs.probe != 'volume-check' && inputs.probe != 'host-relay'", "always()"), RE);
  refuses(probe(VOL, "          GITHUB_TOKEN: ${{ github.token }}\n" + VOL), RE);
  // (the host relay's check: its step has no secret, its packages run no install script, and the session always ends)
  const SMOKE = '        run: SMOKE_SESSION="$RUNNER_TEMP/relay-session" bun web/cloud/hostrelay/smoke.mjs\n';
  refuses(probe(SMOKE, "          DEV_AUTH_TOKEN: ${{ secrets.DEV_AUTH_TOKEN }}\n" + SMOKE), RE);
  refuses(probe(SMOKE, SMOKE.replace("smoke.mjs", "other.mjs")), RE);
  refuses(probe('          version: "11.9.0"\n', '          version: 11\n'), RE);
  refuses(probe("--frozen-lockfile --ignore-scripts", "--frozen-lockfile"), RE);
  refuses(probe("        if: always() && inputs.probe == 'host-relay'\n", "        if: inputs.probe == 'host-relay'\n"), RE);
  assert.ok(!secretClosure(real, readRepo, ownedBy(CODEOWNERS)).length && /dev-session\.mjs with its secrets/.test(secretClosure(real, readRepo, ownedBy(CODEOWNERS.replace(/^\/web\/cloud\/hostrelay\/dev-session.*$/m, ""))).join()), "the command that has the token is an owned one");
  refuses(probe(" && github.ref == 'refs/heads/master'", ""), RE);
  refuses(probe("github.event_name == 'workflow_dispatch' && ", ""), RE);
  refuses(probe("inputs.mode == 'dev-probe'", "inputs.mode == 'deploy'"), RE);
  refuses(once("  cancel-in-progress: false\n", "  cancel-in-progress: true\n"), /concurrency isn't group cloud-dev/);
  refuses(probe("          ref: master\n", ""), RE);
  refuses(probe("          OP: ${{ inputs.probe }}\n", "          OP: ${{ inputs.probe }}\n          T: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n"), /secret CF_DEV_WORKER_TOKEN in job dev-probe/);
  refuses(probe("          REPO: ${{ github.repository }}\n", "          REPO: ${{ github.repository }}\n          T: ${{ secrets.DEV_AUTH_TOKEN }}\n"), RE);
  refuses(probe("    environment: dev\n", ""), /job dev-probe's environment is undefined/);
  refuses(probe("    runs-on: ubuntu-24.04\n", "    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-24.04' }}\n"), /job dev-probe runs on /);
  refuses(once("          ACK_VERSION: ${{ inputs.ack_version }}\n", "          ACK_VERSION: ${{ inputs.ack_version }}\n          P: ${{ inputs.probe_run }}\n"), /inputs probe and probe_run are used outside/);
  for (const x of ["inputs['probe_run']", "toJSON(inputs)", "join(inputs.*)", "github.event.inputs['probe']", "github.event['inputs'].probe", "toJSON(github.event)", "toJSON(github)", "github['event']"]) refuses(once("          ACK_VERSION: ${{ inputs.ack_version }}\n", `          ACK_VERSION: \${{ inputs.ack_version }}\n          P: \${{ ${x} }}\n`), /inputs are used other than each by its name/);
  refuses(once("    if: (github.event_name == 'schedule' || inputs.mode == 'deploy') && needs.plan.outputs.deploy_action == 'deploy'\n", "    if: (github.event_name == 'schedule' || inputs.mode == 'deploy') && needs.plan.outputs.deploy_action == 'deploy' || inputs.mode == 'dev-probe'\n"), /mode dev-probe is named outside/);
  // (in a run: script's comment too, where Actions substitutes it all the same)
  for (const [x, re] of [["format('{0}', inputs.probe_run)", /inputs probe and probe_run are used outside/], ["inputs['probe_run']", /inputs are used other than each by its name/]]) refuses(once("        run: |\n          CHECKOUT_HEAD=", `        run: |\n          # \${{ ${x} }}\n          CHECKOUT_HEAD=`), re);
  refuses(real.replace(jobOf(real, "dev-probe"), "\n"), RE);
  // (its comments are free)
  assert.deepEqual(check(probe("    environment: dev\n", "    # a note\n    environment: dev\n"), { enabled: ENABLED }), []);
});
test("dev-version.mjs: the workflow's newest success only, with its Worker version", async () => {
  const V = "0800eb97-4bd2-4b00-9217-b35d9181a857", W = "11111111-2222-4333-8444-555555555555", sha = "a".repeat(40), bot = "github-actions[bot]";
  const rec = (id, state, o = {}, login = bot) => ({ id, state, creator: { login }, payload: { cloud: sha, core: sha, migrations_applied: [], worker_version: V, ...o } });
  const at = (list) => devVersion({ list: async (p) => (assert.equal(p, "/repos/o/r/deployments?environment=dev-site"), { items: list, complete: true }), get: async (p) => [{ state: list.find((d) => p.includes(`/deployments/${d.id}/`)).state }] }, "o/r");
  assert.deepEqual(await at([rec(3, "failure", { worker_version: W }), rec(2, "success"), rec(1, "success", { worker_version: W })]), { version: V, cloud: sha });
  assert.equal((await at([rec(4, "success", { worker_version: W, attempt: true }), rec(3, "success", { worker_version: W }, "someone"), rec(2, "success")])).version, V);
  // (nothing usable: refused, not an older version; and nothing that could add a line to $GITHUB_OUTPUT)
  for (const l of [[], [rec(1, "failure")], [rec(2, "success", { worker_version: undefined }), rec(1, "success")], [rec(1, "success", { worker_version: V + "\nx=1" })]]) await assert.rejects(at(l), /no deploy's record names DEV's Worker version/);
});

// (census r3 §6, the coordinator's ruling; a review's T-1 static row: MB3-wire)
const GATE_STEP = "      - name: the compat gate (the artifact's release n against the DEV site's public C, logged; before anything is deployed)\n        run: |\n          echo compat-gate > \"$RUNNER_TEMP/step\"\n          node web/cloud/deploy/gates.mjs compat https://dev.sagebrush.space --artifact \"$RUNNER_TEMP/release\"\n";
test("the compat gate's step: removed, skippable by if: or continue-on-error, or after the publish: refused", () => {
  refuses(once(GATE_STEP, ""), /compat gate exactly once/);
  refuses(once(GATE_STEP, GATE_STEP.replace("        run: |\n", "        continue-on-error: true\n        run: |\n")), /can be skipped/);
  refuses(once(GATE_STEP, GATE_STEP.replace("        run: |\n", "        if: false\n        run: |\n")), /can be skipped/);
  const AFTER = "      - name: the deployed engine, the smoke checks, the served release and stamp, and the secret names\n";
  const moved = once(GATE_STEP, "").replace(AFTER, GATE_STEP + AFTER);
  refuses(moved, /doesn't run before/);
});

// ---- the runner policy (SEC's H1/H2 on #195): only the allowed jobs leave GitHub's hosted image, holding nothing
const selfhost = readFileSync(new URL("../../../.github/workflows/cloud-selfhost.yml", import.meta.url), "utf8");
const VAR = "    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-24.04' }}";
const SELF = "    runs-on: [self-hosted, sagebrush-cloud-private]";
// (cloud-selfhost.yml's compare runs for pull requests, so a fork's pull request takes GitHub's label before CI_RUNNER is
//  read: #15952)
const FORK_VAR = "    runs-on: ${{ (github.event_name == 'pull_request' || github.event_name == 'pull_request_target') && github.event.pull_request.head.repo.full_name != github.repository && 'ubuntu-24.04' || vars.CI_RUNNER || 'ubuntu-24.04' }}";
// (a job's block: from its two-space name to the next one)
// (searched below jobs: only, so a trigger of the same name (on: push:) is never taken for the job)
// (up to the next job, or a comment above it; each line matched one way only, or a miss would take for ever)
const jobOf = (text, j) => { const at = text.indexOf("\njobs:\n"); assert.ok(at >= 0); const m = new RegExp(`\\n  ${j}:\\n(?:(?:    .*|)\\n)*?(?=  (?:[A-Za-z0-9_-]+:|#.*)\\n|$)`).exec(text.slice(at)); assert.ok(m, j); return m[0]; };
const inJob = (text, j, f) => { const at = text.indexOf("\njobs:\n"), b = jobOf(text, j); return text.slice(0, at) + text.slice(at).replace(b, f(b)); };
const runsTo = (to) => (b) => b.replace(/\n    runs-on: .*\n/, `\n${to}\n`);
test("runner policy: the real workflows are clean; the allowed jobs use the variable, every other job a fixed ubuntu image", () => {
  assert.deepEqual(runnerPolicy(real, RUNNER_ALLOWED["cloud-dev.yml"]), []);
  assert.deepEqual(runnerPolicy(selfhost, RUNNER_ALLOWED["cloud-selfhost.yml"]), []);
  for (const [text, file] of [[real, "cloud-dev.yml"], [selfhost, "cloud-selfhost.yml"]]) {
    const want = file === "cloud-selfhost.yml" ? FORK_VAR : VAR;
    for (const j of RUNNER_ALLOWED[file]) assert.ok(jobOf(text, j).includes(`\n${want}\n`), `${file} ${j}`);
  }
});
test("runner policy: a protected job moved to the variable or the self-hosted label is refused (auto-dev and selfhost-artifact)", () => {
  for (const [text, file, jobs] of [[real, "cloud-dev.yml", ["deploy", "token-check", "dev-probe", "delete-trial", "delete-trial-refused", "record-stop"]], [selfhost, "cloud-selfhost.yml", ["build", "docker", "push"]]]) {
    for (const j of jobs) for (const to of [VAR, SELF]) {
      const p = runnerPolicy(inJob(text, j, runsTo(to)), RUNNER_ALLOWED[file]);
      assert.ok(p.some((x) => x.startsWith(`job ${j} runs on `)), `${file} ${j} -> ${to.trim()}: ${JSON.stringify(p)}`);
    }
  }
  // (through check() and the CLI's own call too, for auto-dev)
  assert.ok(check(inJob(real, "record-stop", runsTo(VAR)), { enabled: ENABLED }).some((x) => x.startsWith("job record-stop runs on ")));
});
test("runner policy (H1): comments change nothing: a reviewer's record-stop mutant, with commented write permissions, is refused", () => {
  // (the mutant: record-stop moved, and each of its write permissions carrying an inline comment)
  const commented = (b) => b.replace(/\n      (deployments|issues): write\n/g, "\n      $1: write  # the halt records\n");
  for (const to of [VAR, SELF]) {
    const text = inJob(real, "record-stop", (b) => commented(runsTo(to)(b)));
    assert.ok(/write {2}# the halt records/.test(jobOf(text, "record-stop")), "the mutant carries the comments");
    assert.ok(runnerPolicy(text, RUNNER_ALLOWED["cloud-dev.yml"]).some((x) => x.startsWith("job record-stop runs on ")), to);
    assert.ok(check(text, { enabled: ENABLED }).length > 0, `check() refuses it too: ${to}`);
  }
});
test("runner policy: an allowed job that holds anything is refused, however it is written", () => {
  const A = RUNNER_ALLOWED["cloud-dev.yml"];
  const perm = (line) => (b) => b.replace(/\n    permissions:\n/, `\n    permissions:\n      ${line}\n`);
  for (const line of ["contents: write", "contents: write # a comment", "deployments:   write", "id-token: write", "contents: 'write'", "contents: ${{ 'write' }}"]) {
    assert.ok(runnerPolicy(inJob(real, "plan", perm(line)), A).some((x) => /job plan runs off the hosted image with a permission/.test(x)), line);
  }
  for (const inline of ["write-all", "write-all # x", "{ contents: write }"]) {
    const t = inJob(real, "plan", (b) => b.replace(/\n    permissions:\n(?:      .*\n)+/, `\n    permissions: ${inline}\n`));
    assert.ok(runnerPolicy(t, A).some((x) => /job plan runs off the hosted image with permissions:/.test(x)), inline);
  }
  assert.ok(runnerPolicy(inJob(real, "rehearse", (b) => b.replace(/\n    permissions:\n(?:      .*\n)+/, "\n")), A).some((x) => /rehearse runs off the hosted image without stating its permissions/.test(x)));
  assert.ok(runnerPolicy(inJob(real, "build", (b) => b.replace(/\n    timeout-minutes:/, "\n    environment: dev\n    timeout-minutes:")), A).some((x) => /build runs off the hosted image with an environment/.test(x)));
  assert.ok(runnerPolicy(inJob(real, "build", (b) => b.replace(/\n    steps:\n/, "\n    steps:\n      - env:\n          T: ${{ secrets.SESSION_KEY }}\n        run: true\n")), A).some((x) => /build runs off the hosted image and names a secret/.test(x)));
  const S = RUNNER_ALLOWED["cloud-selfhost.yml"];
  for (const cmd of ["sudo tee -a /etc/hosts", "docker load -i x", "echo ok && sudo true"]) {
    assert.ok(runnerPolicy(inJob(selfhost, "compare", (b) => b.replace(/\n    steps:\n/, `\n    steps:\n      - run: ${cmd}\n`)), S).some((x) => /compare runs off the hosted image and uses sudo, docker/.test(x)), cmd);
  }
  assert.ok(runnerPolicy(inJob(selfhost, "compare", (b) => b.replace(/\n    steps:\n/, "\n    container: node:24\n    steps:\n")), S).some((x) => /a service or a container/.test(x)));
  // (two runs-on lines, or a list: never taken as hosted)
  assert.ok(runnerPolicy(inJob(real, "deploy", (b) => b.replace(/\n    runs-on: .*\n/, "\n    runs-on: ubuntu-24.04\n    runs-on: [self-hosted]\n")), A).some((x) => /deploy has 2 runs-on lines/.test(x)));
  assert.ok(runnerPolicy(inJob(real, "deploy", (b) => b.replace(/\n    runs-on: .*\n/, "\n    runs-on:\n      - self-hosted\n")), A).some((x) => x.startsWith("job deploy runs on a list")));
});
test("runner policy through the lint CLI itself: a protected cloud-selfhost.yml job moved off the hosted image exits 1", () => {
  // (a copy of web/cloud/{deploy,auto-dev} and the two workflows, so the CLI reads the moved file from where it always
  // reads it)
  const root = mkdtempSync(join(tmpdir(), "cloud-dev-lint-"));
  try {
    cpSync(fileURLToPath(new URL(".", import.meta.url)), join(root, "web/cloud/deploy"), { recursive: true });
    cpSync(fileURLToPath(new URL("../auto-dev/", import.meta.url)), join(root, "web/cloud/auto-dev"), { recursive: true });
    mkdirSync(join(root, ".github/workflows"), { recursive: true });
    writeFileSync(join(root, ".github/workflows/cloud-dev.yml"), real);
    // (what the CLI's ownership check reads besides: CODEOWNERS, the PROD workflow and the probe scripts)
    const repo = fileURLToPath(new URL("../../../", import.meta.url));
    for (const f of [".github/CODEOWNERS", ".github/workflows/cloud-prod.yml", ".github/workflows/cloud-dev-tick.yml", "web/cloud/sync/dev-delete-probe.mjs", "web/cloud/sync/dev-volume-check.mjs", "web/cloud/sync/dev-trial-session.mjs", "web/cloud/sync/dev-delete-trial.mjs", "web/cloud/sync/delete-trial.mjs", "web/cloud/sync/trial-browser.mjs", "web/cloud/hostrelay/dev-session.mjs", ".github/workflows/cloud-dev-d1-inspect.yml", ".github/workflows/cloud-prod-d1.yml", ".github/workflows/cloud-dev-rollback.yml", ".github/workflows/cloud-entry.yml", "web/cloud/sync/dev-dbsize-probe.mjs", "web/cloud/sync/dev-purge-canary.mjs", "web/cloud/sync/size-fixture.mts"]) {
      mkdirSync(join(root, f, ".."), { recursive: true });
      cpSync(join(repo, f), join(root, f));
    }
    const lint = (text) => {
      writeFileSync(join(root, ".github/workflows/cloud-selfhost.yml"), text);
      return spawnSync(process.execPath, [join(root, "web/cloud/deploy/check-workflow.mjs")], { encoding: "utf8" });
    };
    const clean = lint(selfhost);
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
    for (const j of ["build", "docker", "push"]) for (const to of [VAR, SELF]) {
      const r = lint(inJob(selfhost, j, runsTo(to)));
      assert.equal(r.status, 1, `${j} -> ${to.trim()}: ${r.stdout}${r.stderr}`);
      assert.ok(r.stdout.includes(`FAIL cloud-selfhost.yml: job ${j} runs on `), r.stdout);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the sync probe: the plan's probe output, and the deploy step that runs the probe and canary only on it, after verify", () => {
  // (the plan job maps its outputs step's probe; outputs.mjs writes it, yes only for a deploy acknowledging a sync change)
  assert.match(real, /\n      probe: \$\{\{ steps\.out\.outputs\.probe \}\}\n/);
  assert.match(real, /\n          ACK_SYNC: \$\{\{ inputs\.ack_sync \}\}\n/);
  const at = real.indexOf("      - name: the DEV size probe and purge canary");
  assert.ok(at > 0, "the probe step is in the workflow");
  const step = real.slice(at, real.indexOf("\n      - ", at + 1));
  assert.match(step, /\n        if: needs\.plan\.outputs\.probe == 'yes'\n/);
  assert.match(step, /\n        timeout-minutes: 10\n/);
  assert.match(step, /\n          DEV_AUTH_TOKEN: \$\{\{ secrets\.DEV_AUTH_TOKEN \}\}\n/);
  assert.match(step, /node web\/cloud\/sync\/dev-dbsize-probe\.mjs\n[^\n]*node web\/cloud\/sync\/dev-purge-canary\.mjs/);
  // (in the deploy job, after verify and before the record: a failure is recovered as a failed post-deploy check)
  const verify = real.indexOf("dev-state.mjs verify"), record = real.indexOf("      - name: record the deploy (the next baseline)");
  assert.ok(verify > 0 && verify < at && at < record, "verify, then the probe, then the record");
  // (the records' upload never fails the job: a failed upload after a passing probe must not roll back a good deploy)
  const up = real.slice(real.indexOf("\n", at + step.length), record);
  assert.match(up, /actions\/upload-artifact@[0-9a-f]{40}[^\n]*\n        if: always\(\) && needs\.plan\.outputs\.probe == 'yes'\n        continue-on-error: true\n/);
});

test("adopt_run: only plan's decision gets it, as ADOPT_RUN with MODE beside it; anywhere else, or without the mode: refused", () => {
  assert.match(real, /\n      adopt_run:\n        description: "deploy only, with resume: [^"\n]+"\n        type: string\n        default: ""\n/);
  refuses(once("          MODE: ${{ inputs.mode }}\n", ""), /adopt_run doesn't reach exactly plan's decision step/);
  refuses(once("          ADOPT_RUN: ${{ inputs.adopt_run }}\n", ""), /adopt_run doesn't reach exactly plan's decision step/);
  // (ack_version: one env entry of plan's decision step, nowhere else: removed, defaulted, duplicated or moved, refused)
  refuses(once("          ACK_VERSION: ${{ inputs.ack_version }}\n", ""), /ack_version doesn't reach exactly plan's decision step/);
  refuses(once("          ACK_VERSION: ${{ inputs.ack_version }}\n", "          ACK_VERSION: ${{ inputs.ack_version || '*' }}\n"), /ack_version doesn't reach exactly plan's decision step/);
  refuses(once("          ACK_VERSION: ${{ inputs.ack_version }}\n", "          ACK_VERSION: ${{ inputs.ack_version }}\n          ACK_VERSION2: ${{ inputs.ack_version }}\n"), /ack_version doesn't reach exactly plan's decision step/);
  refuses(once("          ACK_VERSION: ${{ inputs.ack_version }}\n", "").replace("      - id: out\n        run: ", "      - id: out\n        env:\n          ACK_VERSION: ${{ inputs.ack_version }}\n        run: "), /ack_version doesn't reach exactly plan's decision step/);
  // (and its declaration: removed, a non-empty default, another type, required, or declared twice: refused)
  const AVD = "        type: string\n        default: \"\"\n      tick:\n";
  refuses(once("      ack_version:\n", "      ack_versionx:\n"), /ack_version isn't declared once as a dispatch input/);
  refuses(once(AVD, "        type: string\n        default: \"7c023c7d-3944-499c-95b5-398637d088a3\"\n      tick:\n"), /ack_version isn't declared once as a dispatch input/);
  refuses(once(AVD, "        type: choice\n        default: \"\"\n      tick:\n"), /ack_version isn't declared once as a dispatch input/);
  refuses(once(AVD, "        type: string\n        default: \"\"\n        required: true\n      tick:\n"), /ack_version isn't declared once as a dispatch input/);
  refuses(once(AVD, "        type: string\n        default: \"\"\n      ack_version:\n        type: string\n        default: \"\"\n      tick:\n"), /ack_version isn't declared once as a dispatch input/);
  refuses(once("          ADOPT_RUN: ${{ inputs.adopt_run }}\n", "          ADOPT_RUN: ${{ inputs.adopt_run || '1' }}\n"), /adopt_run doesn't reach exactly plan's decision step/);
  // (in the deploy job too, beside its message: refused)
  const env = "\n      AUTO_DEV_MESSAGE: auto-dev run ${{ github.run_id }} attempt ${{ github.run_attempt }}\n";
  refuses(real.replace(env, `${env}      ADOPT_RUN: \${{ inputs.adopt_run }}\n`), /adopt_run doesn't reach exactly plan's decision step/);
  // (both moved, in valid YAML, from the decision step to the next one in plan: refused)
  const moved = once("          MODE: ${{ inputs.mode }}\n          ADOPT_RUN: ${{ inputs.adopt_run }}\n", "").replace("      - id: out\n        run: ", "      - id: out\n        env:\n          MODE: ${{ inputs.mode }}\n          ADOPT_RUN: ${{ inputs.adopt_run }}\n        run: ");
  assert.notEqual(moved, real.replace("          MODE: ${{ inputs.mode }}\n          ADOPT_RUN: ${{ inputs.adopt_run }}\n", ""), "the mutation applied");
  refuses(moved, /adopt_run doesn't reach exactly plan's decision step/);
  // (a second MODE or ADOPT_RUN elsewhere, the decision step's kept: refused)
  refuses(once("      - id: out\n        run: ", "      - id: out\n        env:\n          MODE: ${{ inputs.mode }}\n        run: "), /adopt_run doesn't reach exactly plan's decision step/);
});

// ---- who a deploy secret reaches (the security review's G1, G2)
import { ownedBy, secretClosure, guardEnvironments } from "./check-workflow.mjs";
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const readRepo = (f) => { try { return readFileSync(ROOT + f, "utf8"); } catch { return null; } };
const CODEOWNERS = readFileSync(ROOT + ".github/CODEOWNERS", "utf8");
test("CODEOWNERS: its patterns, as GitHub reads these", () => {
  const owned = ownedBy("/a/b/ @x\n/c/*.yml @x\n/d/e.mjs @x\n**/m/ @x\n# /z/ @x\n");
  for (const f of ["a/b/c.mjs", "a/b/d/e.mjs", "c/cloud-dev.yml", "d/e.mjs", "q/m/0001.sql", "m/x"]) assert.ok(owned(f), f);
  for (const f of ["a/bc.mjs", "c/d/x.yml", "d/e.mjsx", "z/q", "a/b"]) assert.ok(!owned(f), f);
  // (a trailing "/**": everything below the directory, as GitHub reads it, and not the directory's name alone)
  const below = ownedBy("/k/** @x\n");
  for (const f of ["k/a.ts", "k/src/dev.ts", "k/.gitignore"]) assert.ok(below(f), f);
  for (const f of ["k", "kx/a.ts", "a/k/b.ts"]) assert.ok(!below(f), f);
  for (const f of ["web/cloud/keys/keys.ts", "web/cloud/keys/src/dev.ts", "web/cloud/keys/cloudflare.config.ts"]) assert.ok(ownedBy(CODEOWNERS)(f), f);
});
test("every script a secret-holding step of the cloud workflows runs, with its imports, is owned; a step reaching an unowned one is refused", () => {
  const owned = ownedBy(CODEOWNERS);
  for (const n of ["cloud-dev.yml", "cloud-prod.yml", "cloud-selfhost.yml"]) assert.deepEqual(secretClosure(readRepo(`.github/workflows/${n}`), readRepo, owned), [], n);
  // (the probe's fixture, imported by the probe, dropped from CODEOWNERS: named; a new script in deploy's job: named)
  const less = ownedBy(CODEOWNERS.replace(/^\/web\/cloud\/sync\/size-fixture\.mts.*$/m, ""));
  assert.match(secretClosure(real, readRepo, less).join(), /job deploy runs web\/cloud\/sync\/size-fixture\.mts with its secrets/);
  const extra = real.replace("          bash web/cloud/deploy/smoke-dev.sh --removed\n", "          bash web/cloud/deploy/smoke-dev.sh --removed\n          node scripts/web-tests.mjs check\n");
  assert.match(secretClosure(extra, readRepo, owned).join(), /job deploy runs scripts\/web-tests\.mjs with its secrets, and CODEOWNERS doesn't list it/);
  const viaBash = real.replace("          bash web/cloud/deploy/smoke-dev.sh --removed\n", "          bash web/cloud/deploy/smoke-dev.sh --removed\n          bash web/cloud/ci-portable.sh x\n");
  assert.match(secretClosure(viaBash, readRepo, owned).join(), /job deploy runs web\/cloud\/ci-portable\.sh with its secrets, and CODEOWNERS doesn't list it/);
  assert.match(secretClosure(real.replace("node web/cloud/deploy/scan-log.mjs", "node web/cloud/deploy/nope.mjs"), readRepo, owned).join(), /nope\.mjs, which isn't in the repository/);
});
test("the guard: no workflow but the cloud's names a deploy environment (literal, nested or an expression) or secret, or passes every secret on", () => {
  const wf = Object.fromEntries(readdirSync(ROOT + ".github/workflows").filter((n) => /\.ya?ml$/.test(n)).map((n) => [n, readRepo(`.github/workflows/${n}`)]));
  assert.deepEqual(guardEnvironments(wf), []);
  const bad = guardEnvironments({
    "ci.yml": "jobs:\n  x:\n    environment: dev\n",
    "a.yml": "jobs:\n  y:\n    environment:\n      name: prod\n",
    "b.yml": "jobs:\n  z:\n    environment: ${{ inputs.e }}\n",
    "c.yml": "jobs:\n  z:\n    env:\n      T: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n",
    "d.yml": "jobs:\n  z:\n    secrets: inherit\n",
    "e.yml": "jobs:\n  z:\n    environment: pypi\n    # environment: dev\n",
    "f.yml": "jobs:\n  z:\n    environment: { name: dev }\n",
    "g.yml": "jobs:\n  z:\n    environment: {name: prod, url: 'https://x'}\n",
    "h.yml": "jobs:\n  z:\n    environment: { url: 'https://x' }\n",
    "i.yml": "jobs:\n  z:\n    environment: { name: pypi }\n",
    "j.yml": "jobs:\n  z:\n    env:\n      A: ${{ toJSON(secrets) }}\n",
    "k.yml": "jobs:\n  z:\n    env:\n      A: ${{ secrets[format('CF_{0}_WORKER_TOKEN', 'DEV')] }}\n",
    "cloud-x.yml": "jobs:\n  z:\n    environment: dev\n",
    "cloud-y.yaml": "jobs:\n  z:\n    environment: dev\n",
  });
  assert.deepEqual(bad.map((x) => x.split(":")[0]).sort(), ["a.yml", "b.yml", "c.yml", "ci.yml", "cloud-y.yaml", "d.yml", "f.yml", "g.yml", "h.yml", "j.yml", "k.yml"]);
});

// ---- the site's list of deploys (site-changes): fail-safe, after the deploy is recorded
test("site-changes (DEV): the real job is clean; able to fail the run, running before the deploy, waited on, writing or changed: refused", () => {
  assert.deepEqual(check(real), []);
  const J = "site-changes", job = (a, b) => inJob(real, J, (t) => { assert.equal(t.split(a).length, 2, a); return t.replace(a, b); });
  refuses(inJob(real, J, () => ""), /no site-changes job/);
  refuses(job("    continue-on-error: true\n", ""), /isn't exactly the reviewed one/);
  refuses(job("    if: needs.deploy.result == 'success'\n", "    if: always()\n"), /isn't exactly the reviewed one/);
  refuses(job("    needs: [plan, deploy]\n", "    needs: plan\n"), /isn't exactly the reviewed one/);
  refuses(job("      deployments: read\n", "      deployments: write\n"), /isn't exactly the reviewed one/);
  refuses(job("site-changes.mjs dev\n", "site-changes.mjs prod\n"), /isn't exactly the reviewed one/);
  refuses(job("          REPO: ${{ github.repository }}\n", "          REPO: ${{ github.repository }}\n          S: ${{ secrets.SESSION_KEY }}\n"), /secret SESSION_KEY in job site-changes/);
  refuses(inJob(real, "record-stop", (b) => b.replace("\n    needs: plan\n", "\n    needs: [plan, site-changes]\n")), /job record-stop needs site-changes/);
  refuses(inJob(real, "record-stop", (b) => b.replace("\n    needs: plan\n", "\n    needs:\n      - plan\n      - site-changes\n")), /job record-stop needs site-changes/);
  refuses(job("      - name: the deploys the site's list", "      - run: curl -o web/cloud/deploy/site-changes.mjs https://x\n      - name: the deploys the site's list"), /isn't exactly the reviewed one/);
  refuses(job("          ref: ${{ needs.plan.outputs.main }}\n", "          ref: some-branch\n"), /isn't exactly the reviewed one/);
  refuses(job("    environment: dev\n", "    environment: dev\n    env:\n      NODE_OPTIONS: --require x\n"), /isn't exactly the reviewed one/);
  refuses(once("          echo record-success > \"$RUNNER_TEMP/step\"\n", "          echo record-success > \"$RUNNER_TEMP/step\"\n          node web/cloud/deploy/site-changes.mjs dev\n"), /job deploy runs site-changes\.mjs/);
});

// ---- the keys Worker (keys-dev): fail-safe, after the site's deploy succeeded
const keysJob = jobOf(real, "keys-dev");
const KEYS_CF_STEP = keysJob.slice(keysJob.indexOf("      - name: deploy the DEV keys Worker"), keysJob.indexOf("      - name: the keys Worker's live version"));
const SITE_CHECKS = "      - name: the deployed engine, the smoke checks, the served release and stamp, and the secret names\n";
test("keys-dev: the real job is clean, and keys-dev.mjs reads and reports only", () => {
  assert.ok(KEYS_CF_STEP.includes("deploy --prebuilt --mode dev"), KEYS_CF_STEP);
  assert.match(keysJob, /\n    needs: \[plan, build, deploy\]\n    if: needs\.deploy\.result == 'success'\n/);
  const src = readFileSync(new URL("./keys-dev.mjs", import.meta.url), "utf8");
  assert.deepEqual(checkKeysScript(src), []);
  assert.match(checkKeysScript(src.replace("open: false", "open: true")).join(), /may open an auto-dev issue/);
  assert.match(checkKeysScript(src + "\nawait cf.rollbackTo(v);\n").join(), /rolls back/);
  assert.match(checkKeysScript(src + '\nimport { writeRecord } from "./records.mjs";\n').join(), /writes a record/);
});
test("keys-dev: a keys step in the site's deploy job (before its checks, or anywhere there) is refused", () => {
  // (the keys cf deploy moved into deploy, before the site's post-deploy checks)
  refuses(once(SITE_CHECKS, KEYS_CF_STEP + SITE_CHECKS), /job deploy names the keys Worker/);
  // (or after them, still in the site's job: its failure or cancellation would reach the site's recovery)
  refuses(once("      - name: record the deploy (the next baseline)\n", KEYS_CF_STEP + "      - name: record the deploy (the next baseline)\n"), /job deploy names the keys Worker/);
  refuses(once('          node web/cloud/deploy/check-artifact.mjs "$RUNNER_TEMP/release" "${{ needs.plan.outputs.main }}" "${{ needs.plan.outputs.core }}" "${{ github.run_id }}" dev\n', '          node web/cloud/deploy/check-artifact.mjs "$RUNNER_TEMP/release" "${{ needs.plan.outputs.main }}" "${{ needs.plan.outputs.core }}" "${{ github.run_id }}" dev\n          node web/cloud/deploy/keys-dev.mjs health "$RUNNER_TEMP/keys"\n'), /job deploy names the keys Worker/);
});
test("keys-dev: before the site's deploy succeeded, or something waiting on it: refused", () => {
  for (const to of ["    if: always()\n", "    if: needs.deploy.result != 'failure'\n", "    if: needs.build.result == 'success'\n", ""]) {
    refuses(inJob(real, "keys-dev", (b) => b.replace("    if: needs.deploy.result == 'success'\n", to)), /keys-dev's if: is/);
  }
  refuses(inJob(real, "keys-dev", (b) => b.replace("    needs: [plan, build, deploy]\n", "    needs: [plan, build]\n")), /job keys-dev doesn't need exactly \[plan, build, deploy\]/);
  refuses(inJob(real, "record-stop", (b) => b.replace("\n    needs: plan\n", "\n    needs: [plan, keys-dev]\n")), /job record-stop needs keys-dev/);
  refuses(inJob(real, "keys-dev", () => ""), /no keys-dev job/);
});
test("keys-dev: a keys step that can fail the job, a job that can fail the run, a recovery: refused", () => {
  refuses(inJob(real, "keys-dev", (b) => b.replace("\n    continue-on-error: true\n", "\n")), /job keys-dev doesn't continue on error/);
  // (each step's continue-on-error, removed alone)
  const steps = keysJob.split(/\n(?= {6}- )/).slice(1);
  assert.ok(steps.length >= 8, String(steps.length));
  for (const st of steps) {
    assert.ok(st.includes("\n        continue-on-error: true\n"), st.slice(0, 80));
    refuses(inJob(real, "keys-dev", (b) => b.replace(st, st.replace("\n        continue-on-error: true\n", "\n"))), /doesn't continue on error: it could fail the job/);
  }
  refuses(inJob(real, "keys-dev", (b) => b.replace("        if: always()\n", "        if: failure() || cancelled()\n")), /runs on failure\(\) or cancelled\(\)/);
  refuses(inJob(real, "keys-dev", (b) => b.replace('          node web/cloud/deploy/keys-dev.mjs report "$RUNNER_TEMP/keys"\n', '          node web/cloud/deploy/keys-dev.mjs report "$RUNNER_TEMP/keys"\n          node web/cloud/deploy/record.mjs failure x y z\n')), /records, recovers or rolls back/);
  refuses(inJob(real, "keys-dev", (b) => b.replace('          node web/cloud/deploy/keys-dev.mjs report "$RUNNER_TEMP/keys"\n', '          node web/cloud/deploy/keys-dev.mjs report "$RUNNER_TEMP/keys"\n          node web/cloud/deploy/dev-state.mjs recover a b c\n')), /records, recovers or rolls back/);
});
test("keys-dev: a secrets file, another secret, install scripts, another deploy: refused", () => {
  refuses(inJob(real, "keys-dev", (b) => b.replace(' --message "$AUTO_DEV_MESSAGE")', ' --secrets-file x.json --message "$AUTO_DEV_MESSAGE")')), /secrets file/);
  refuses(inJob(real, "keys-dev", (b) => b.replace("          SCAN_NAMES: CLOUDFLARE_API_TOKEN\n", "          SESSION_KEY: ${{ secrets.SESSION_KEY }}\n          SCAN_NAMES: CLOUDFLARE_API_TOKEN\n")), /secret SESSION_KEY in job keys-dev/);
  refuses(inJob(real, "keys-dev", (b) => b.replace("run: cd web/cloud/site && npm ci --ignore-scripts", "run: cd web/cloud/site && npm ci")), /keys-dev's npm ci without --ignore-scripts/);
  refuses(inJob(real, "keys-dev", (b) => b.replace(" deploy --prebuilt --mode dev --message", " deploy --message")), /exactly one cf deploy --prebuilt --mode dev/);
  refuses(inJob(real, "keys-dev", (b) => b.replace("\n    environment: dev\n", "\n")), /job keys-dev's environment is undefined/);
  // (it holds the DEV token: a fixed GitHub-hosted image only)
  for (const to of [VAR, SELF]) assert.ok(runnerPolicy(inJob(real, "keys-dev", runsTo(to)), RUNNER_ALLOWED["cloud-dev.yml"]).some((x) => x.startsWith("job keys-dev runs on ")), to);
});
test("keys-dev: the scripts it runs with the DEV token, and what they import, are owned; unowned, refused", () => {
  const owned = ownedBy(CODEOWNERS);
  assert.deepEqual(secretClosure(real, readRepo, owned), []);
  const less = ownedBy(CODEOWNERS.replace(/^\/web\/cloud\/deploy\/ .*$/m, ""));
  const p = secretClosure(real, readRepo, less).join("\n");
  assert.match(p, /job keys-dev runs web\/cloud\/deploy\/keys-dev\.mjs with its secrets, and CODEOWNERS doesn't list it/);
});

// ---- the payments Worker (pay-dev): held to the same
test("pay-dev: after the site's deploy succeeded, nothing waits on it, no step can fail the job, no secret, one cf deploy", () => {
  const job = jobOf(real, "pay-dev"), of = (f) => inJob(real, "pay-dev", f), REPORT = '          node web/cloud/deploy/pay-dev.mjs report "$RUNNER_TEMP/pay"\n';
  const src = readFileSync(new URL("./pay-dev.mjs", import.meta.url), "utf8");
  assert.deepEqual(checkKeysScript(src, "pay-dev.mjs"), []);
  assert.match(checkKeysScript(src.replace("open: false", "open: true"), "pay-dev.mjs").join(), /pay-dev\.mjs may open an auto-dev issue/);
  const cf = job.slice(job.indexOf("      - name: deploy the DEV payments Worker"), job.indexOf("      - name: the payments Worker's live version"));
  assert.ok(cf.includes("deploy --prebuilt --mode dev"), cf);
  refuses(once(SITE_CHECKS, cf + SITE_CHECKS), /job deploy names the payments Worker/);
  refuses(of((b) => b.replace("    if: needs.deploy.result == 'success'\n", "    if: always()\n")), /pay-dev's if: is/);
  refuses(of((b) => b.replace("    needs: [plan, build, deploy]\n", "    needs: [plan, build]\n")), /job pay-dev doesn't need exactly/);
  refuses(inJob(real, "record-stop", (b) => b.replace("\n    needs: plan\n", "\n    needs: [plan, pay-dev]\n")), /job record-stop needs pay-dev/);
  refuses(of(() => ""), /no pay-dev job/);
  refuses(of((b) => b.replace("\n    continue-on-error: true\n", "\n")), /job pay-dev doesn't continue on error/);
  const steps = job.split(/\n(?= {6}- )/).slice(1);
  assert.equal(steps.length, 8);
  for (const st of steps) refuses(of((b) => b.replace(st, st.replace("\n        continue-on-error: true\n", "\n"))), /doesn't continue on error: it could fail the job/);
  refuses(of((b) => b.replace(REPORT, REPORT + "          node web/cloud/deploy/dev-state.mjs recover a b c\n")), /job pay-dev records, recovers or rolls back/);
  refuses(of((b) => b.replace(' --message "$AUTO_DEV_MESSAGE")', ' --secrets-file x.json --message "$AUTO_DEV_MESSAGE")')), /job pay-dev deploys with a secrets file/);
  refuses(of((b) => b.replace("          SCAN_NAMES: CLOUDFLARE_API_TOKEN\n", "          SESSION_KEY: ${{ secrets.SESSION_KEY }}\n          SCAN_NAMES: CLOUDFLARE_API_TOKEN\n")), /secret SESSION_KEY in job pay-dev/);
  refuses(of((b) => b.replace("npm ci --ignore-scripts", "npm ci")), /pay-dev's npm ci without --ignore-scripts/);
  // (its own token: not the site's here, not this one in another job or workflow, and only in the two steps that need it)
  const OWN = "secrets.CF_DEV_PAY_TOKEN }}", SITES = "secrets.CF_DEV_WORKER_TOKEN }}", TWICE = /job pay-dev doesn't have its token exactly twice/;
  refuses(of((b) => b.replace(OWN, SITES)), /secret CF_DEV_WORKER_TOKEN in job pay-dev/);
  refuses(of((b) => b.replaceAll(OWN, SITES)), /secret CF_DEV_WORKER_TOKEN in job pay-dev/);
  for (const other of ["deploy", "keys-dev", "site-changes"]) refuses(inJob(real, other, (b) => b.replace(SITES, OWN)), new RegExp(`secret CF_DEV_PAY_TOKEN in job ${other}`));
  refuses(of((b) => b.replace("          PAY_NPM:", `          T: \${{ ${OWN}\n          PAY_NPM:`)), TWICE);
  refuses(of((b) => b.replace("      AUTO_DEV_MESSAGE:", `      T: \${{ ${OWN}\n      AUTO_DEV_MESSAGE:`)), TWICE);
  refuses(of((b) => b.replace("          SCAN_NAMES:", `          T: \${{ ${OWN}\n          SCAN_NAMES:`)), TWICE);
  const LINE = `          CLOUDFLARE_API_TOKEN: \${{ ${OWN}\n`, last = (b, to) => b.slice(0, b.lastIndexOf(LINE)) + to + b.slice(b.lastIndexOf(LINE) + LINE.length);
  refuses(of((b) => b.replace(LINE, "")), TWICE);
  refuses(of((b) => last(b, "")), TWICE);
  refuses(of((b) => last(b, "").replace("          PAY_NPM:", `${LINE}          PAY_NPM:`)), TWICE);
  for (const name of ["cloud-prod.yml", "cloud-dev-rollback.yml", "ci.yml"]) assert.match(guardEnvironments({ [name]: `        env:\n          T: \${{ ${OWN}\n` }).join(), /names (?:the deploy secret )?CF_DEV_PAY_TOKEN/, name);
  assert.deepEqual(guardEnvironments({ "cloud-dev.yml": real }), []);
  refuses(of((b) => b.replace("release/pay-dev/output", "release/pay-prod/output")), /exactly one cf deploy --prebuilt --mode dev/);
  refuses(of((b) => b.replace("\n    environment: dev\n", "\n")), /job pay-dev's environment is undefined/);
  for (const to of [VAR, SELF]) assert.ok(runnerPolicy(of(runsTo(to)), RUNNER_ALLOWED["cloud-dev.yml"]).some((x) => x.startsWith("job pay-dev runs on ")), to);
});

// ---- the D1 migrations step (d1-migrate.mjs): DEV's, in deploy, before cf deploy, failing closed
import { d1StepLines } from "./check-workflow.mjs";
const DEV_D1_HEAD = "      - name: DEV's D1 migrations, only the files named (pending list, apply, pending list []; before cf deploy)\n";
const DEV_CF_HEAD = "      - name: deploy the DEV site (cf deploy --prebuilt; no domains)\n";
const DEV_D1 = real.slice(real.indexOf(DEV_D1_HEAD), real.indexOf(DEV_CF_HEAD));
const D1_CHECK = '              node web/cloud/deploy/d1-migrate.mjs check "$D" "$db" "$phase" "$OUT"\n';
const D1_SCAN = '              node web/cloud/deploy/scan-log.mjs "$OUT" "$ERR"\n              tail -n 40 "$OUT" "$ERR"\n';
const D1_CF = '              rc=0; (cd web/cloud/site && npx cf d1 migrations "$verb" "$id" --dir "$dir" < /dev/null) > "$OUT" 2> "$ERR" || rc=$?\n';
// (the refusals every D1 step shares, on a workflow, its step and its checker)
const d1Refusals = (text, step, refuse, token, afterCf) => {
  const inStep = (a, b) => { assert.equal(step.split(a).length, 2, `not once in the step: ${a}`); return text.replace(step, step.replace(a, b)); };
  refuse(text.replace(step, ""), /no D1 migrations step/);
  refuse(inStep("        env:\n", "        if: inputs.mode == 'deploy'\n        env:\n"), /can be skipped/);
  refuse(inStep("        env:\n", "        continue-on-error: true\n        env:\n"), /can be skipped/);
  refuse(inStep("          SCAN_NAMES: CLOUDFLARE_API_TOKEN\n", ""), /no SCAN_NAMES: CLOUDFLARE_API_TOKEN/);
  refuse(inStep(`          CLOUDFLARE_API_TOKEN: \${{ secrets.${token} }}\n`, `          CF_TOKEN: \${{ secrets.${token} }}\n`), new RegExp(`doesn't hold ${token} as CLOUDFLARE_API_TOKEN`));
  refuse(inStep(D1_SCAN, '              tail -n 40 "$OUT" "$ERR"\n              node web/cloud/deploy/scan-log.mjs "$OUT" "$ERR"\n'), /prints cf's logs before scan-log\.mjs scans both/);
  refuse(inStep(D1_SCAN, '              tail -n 40 "$OUT" "$ERR"\n'), /prints cf's logs before scan-log\.mjs scans both/);
  // (stderr unscanned: refused)
  refuse(inStep(D1_SCAN, D1_SCAN.replace('scan-log.mjs "$OUT" "$ERR"', 'scan-log.mjs "$OUT"')), /prints cf's logs before scan-log\.mjs scans both/);
  // (the SEC review's P1: stderr merged into the parsed log, where a stray [] could pass for the list; the check on the merged log)
  refuse(inStep(D1_CF, D1_CF.replace('> "$OUT" 2> "$ERR"', '> "$OUT" 2>&1')), /stdout and stderr logged apart/);
  refuse(inStep(D1_CHECK, D1_CHECK.replace('"$OUT"', '"$ERR"')), /pending check doesn't fail closed/);
  // (apply on the full dir, where cf would apply every pending file, named or not; or apply where nothing was named: refused)
  refuse(inStep(D1_CF, D1_CF.replace('--dir "$dir"', '--dir "$D/$db"')), /cf call isn't the reviewed one/);
  refuse(inStep('                verb=apply; dir="$D/$db-apply"\n', '                verb=apply\n'), /apply doesn't use only <db>-apply/);
  refuse(inStep('                verb=apply; dir="$D/$db-apply"\n', '                verb=apply; dir="$D/$db"\n'), /apply doesn't use only <db>-apply/);
  refuse(inStep('                [ -d "$D/$db-apply" ] || continue\n', ""), /apply doesn't use only <db>-apply/);
  for (const to of [D1_CHECK.replace("\n", " || true\n"), D1_CHECK.replace("\n", " || :\n"), D1_CHECK.replace("\n", "; true\n"), ""]) refuse(inStep(D1_CHECK, to), /pending check doesn't fail closed/);
  refuse(inStep("for phase in before apply after; do", "for phase in apply after; do"), /isn't exactly the reviewed one/);
  refuse(inStep('              [ "$rc" = 0 ] || exit "$rc"\n', ""), /isn't exactly the reviewed one/);
  refuse(inStep('          echo d1-migrate > "$RUNNER_TEMP/step"\n', ""), /isn't exactly the reviewed one/);
  // (the empty-input skip: each database the plan didn't write is skipped before any cf call; without it, or after
  // the cf call, nothing named would still call cf with the token: refused)
  const GUARD = '              [ -f "$D/$db.id" ] || continue\n';
  refuse(inStep(GUARD, ""), /doesn't skip each database the plan didn't write/);
  refuse(inStep(GUARD, '              [ -f "$D/$db.id" ] || true\n'), /doesn't skip each database the plan didn't write/);
  refuse(inStep(GUARD, "").replace("            done\n          done\n", "            done\n" + GUARD + "          done\n"), /doesn't skip each database the plan didn't write/);
  // (an empty input skipped in the shell before any node call, so an older commit without d1-migrate.mjs promotes: the
  // skip removed, or after the plan's node call; and the refusal of a commit without the script, removed or after it)
  const SKIP = '          if [ -z "$M" ] || [ "$M" = "[]" ]; then echo "no migrations named: D1 untouched"; exit 0; fi\n';
  const PLAN = step.split("\n").find((l) => l.includes("d1-migrate.mjs plan --mode")) + "\n";
  refuse(inStep(SKIP, ""), /empty-input skip doesn't come before any node call/);
  refuse(inStep(SKIP, "").replace(PLAN, PLAN + SKIP), /empty-input skip doesn't come before any node call/);
  refuse(inStep("          M=$(printf '%s' \"${MIGRATIONS:-}\" | tr -d '[:space:]')\n", ""), /empty-input skip doesn't come before any node call/);
  const PRESENT = step.split("\n").find((l) => l.includes("[ -f web/cloud/deploy/d1-migrate.mjs ]")) + "\n";
  refuse(inStep(PRESENT, ""), /doesn't refuse a commit without d1-migrate\.mjs before calling it/);
  refuse(inStep(PRESENT, "").replace(PLAN, PLAN + PRESENT), /doesn't refuse a commit without d1-migrate\.mjs before calling it/);
  // (the database loop outside the phase loop: a database changed before another's preflight: refused)
  refuse(inStep("          for phase in before apply after; do\n            for db in share fleet; do\n", "          for db in share fleet; do\n            for phase in before apply after; do\n"), /doesn't preflight every database before any apply/);
  refuse(inStep('          echo d1-migrate > "$RUNNER_TEMP/step"\n', '          echo d1-migrate > "$RUNNER_TEMP/step"\n          echo "$CLOUDFLARE_API_TOKEN"\n'), /names \$CLOUDFLARE_API_TOKEN/);
  // (after cf deploy: refused)
  assert.equal(text.split(afterCf).length, 2, afterCf);
  refuse(text.replace(step, "").replace(afterCf, step + afterCf), /doesn't run before cf deploy/);
  // (a second step, before cf deploy, running the step's own cf line with the job's token: refused, whatever it's named)
  const second = `      - name: a second D1 call\n        env:\n          CLOUDFLARE_API_TOKEN: \${{ secrets.${token} }}\n        run: |\n${D1_CF}`;
  refuse(text.replace(step, step + second), /runs outside the one D1 migrations step/);
};
test("DEV's D1 step: the real one is clean, the reviewed script in mode dev, after the attempt record and before cf deploy", () => {
  assert.ok(DEV_D1.startsWith(DEV_D1_HEAD) && DEV_D1.length > DEV_D1_HEAD.length);
  assert.ok(DEV_D1.includes(d1StepLines("dev").join("\n") + "\n"));
  assert.ok(real.indexOf("attempt.mjs start") < real.indexOf(DEV_D1_HEAD) && real.indexOf(DEV_D1_HEAD) < real.indexOf(DEV_CF_HEAD));
  assert.match(DEV_D1, /\n          CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CF_DEV_WORKER_TOKEN \}\}\n/);
  assert.match(DEV_D1, /\n          MIGRATIONS: \$\{\{ inputs\.migrations_applied \}\}\n/);
});
test("DEV's D1 step: removed, skippable, unscanned, a pending check that can't fail, after cf deploy: refused", () => {
  d1Refusals(real, DEV_D1, refuses, "CF_DEV_WORKER_TOKEN", "      - name: what DEV runs after the deploy (read back, whatever cf deploy exited)\n");
  // (before the attempt record, or the prior state: refused)
  const ATTEMPT = "      - name: the write-ahead attempt record";
  refuses(once(DEV_D1, "").replace(ATTEMPT, DEV_D1 + ATTEMPT), /doesn't run after attempt\.mjs start/);
  const PRIOR = "      - name: what DEV runs now";
  refuses(once(DEV_D1, "").replace(PRIOR, DEV_D1 + PRIOR), /doesn't run after dev-state\.mjs prior/);
  // (in mode prod, with another secret beside the token: refused)
  refuses(once(DEV_D1, DEV_D1.replace("plan --mode dev", "plan --mode prod")), /no D1 migrations step/);
  refuses(once(DEV_D1, DEV_D1.replace("          SCAN_NAMES:", "          SESSION_KEY: ${{ secrets.SESSION_KEY }}\n          SCAN_NAMES:")), /holds 2 secrets/);
});
test("DEV's D1 step: migrations_applied anywhere but plan's decision and this step: refused", () => {
  refuses(once("          MIGRATIONS: ${{ inputs.migrations_applied }}\n", ""), /doesn't take the input migrations_applied as MIGRATIONS|migrations_applied doesn't reach exactly/);
  refuses(once("          MIGRATIONS: ${{ inputs.migrations_applied }}\n", "          MIGRATIONS: ${{ inputs.ack_drift }}\n"), /doesn't take the input migrations_applied/);
  refuses(once("      - id: out\n        run: ", "      - id: out\n        env:\n          A: ${{ inputs.migrations_applied }}\n        run: "), /migrations_applied doesn't reach exactly/);
});

// ---- PROD's D1 step (cloud-prod.yml, checkProd): in deploy (Environment prod), after npm ci, before cf deploy
import { checkProd, DEPLOY_SECRETS, prodLookStep } from "./check-workflow.mjs";
const prod = readFileSync(new URL("../../../.github/workflows/cloud-prod.yml", import.meta.url), "utf8");
const pOnce = (a, b) => {
  assert.equal(prod.split(a).length, 2, `the mutation's anchor isn't in cloud-prod.yml exactly once: ${a}`);
  return prod.replace(a, b);
};
const refusesProd = (text, re) => {
  assert.notEqual(text, prod, "the mutation applied");
  const p = checkProd(text);
  assert.ok(p.some((x) => re.test(x)), `expected ${re}, got ${JSON.stringify(p)}`);
};
const PROD_LOOK = prod.slice(prod.indexOf("      - name: PROD's settings read and compared"), prod.indexOf("      - name: PROD's D1 migrations, exactly"));
const PROD_D1_HEAD = "      - name: PROD's D1 migrations, exactly the files named (pending list, apply, pending list []; before the Workers)\n";
const PROD_CF_HEAD = "      - name: deploy the PROD site and files Workers (cf deploy --prebuilt; their secrets as they are)\n";
const PROD_D1 = prod.slice(prod.indexOf(PROD_D1_HEAD), prod.indexOf(PROD_CF_HEAD));
const PROD_NPM = "      - name: the cf CLI, from the lockfiles, without install scripts\n";
test("PROD's D1 step: the real workflow is clean; the reviewed script in mode prod, in deploy (Environment prod), after npm ci, before cf deploy", () => {
  assert.deepEqual(checkProd(prod), []);
  assert.ok(PROD_D1.startsWith(PROD_D1_HEAD) && PROD_D1.length > PROD_D1_HEAD.length);
  assert.ok(PROD_D1.includes(d1StepLines("prod").join("\n") + "\n"));
  const deploy = prod.indexOf("\n  deploy:\n");
  assert.ok(deploy > 0 && deploy < prod.indexOf(PROD_NPM) && prod.indexOf(PROD_NPM) < prod.indexOf(PROD_D1_HEAD) && prod.indexOf(PROD_D1_HEAD) < prod.indexOf(PROD_CF_HEAD));
  assert.match(prod.slice(deploy), /^ {4}environment: prod$/m);
  assert.match(PROD_D1, /\n          CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CF_PROD_D1_TOKEN \}\}\n/);
  assert.match(prod, /\n      migrations:\n        description: "[^"\n]+"\n        type: string\n        default: ""\n/);
  // (the guard keeps the D1 token out of every other workflow)
  assert.ok(DEPLOY_SECRETS.includes("CF_PROD_D1_TOKEN"));
  // (the header says what an empty input means: no cf call, and PROD's D1 unchecked; the check runs whenever files are named)
  assert.match(prod, /^# {3}- EMPTY \("" or \[\]\): the step does nothing, no cf call and no use of the token/m);
  assert.match(prod, /PROD's D1 ISN'T CHECKED/);
  // (the token is what Cloudflare can make it: account-scoped D1 edit, used only by this step, for PROD's ids)
  assert.match(prod, /CF_PROD_D1_TOKEN: D1 edit \(account-scoped: Cloudflare can't narrow D1 tokens per database\); used only\n# by this step and the site's list of deploys, for PROD's ids read from cloudflare\.config\.ts/);
  assert.doesNotMatch(prod, /PROD's databases only/);
  assert.match(prod, /^# {3}- Files named: the pending-set check always runs, FAIL CLOSED\./m);
});
test("PROD's D1 step: removed, skippable, unscanned, a pending check that can't fail, after cf deploy or before npm ci: refused", () => {
  d1Refusals(prod, PROD_D1, refusesProd, "CF_PROD_D1_TOKEN", "      - name: PROD serves the artifact's n and exactly its stamp\n");
  refusesProd(pOnce(PROD_D1, "").replace(PROD_NPM, PROD_D1 + PROD_NPM), /doesn't run after npm ci --ignore-scripts/);
  refusesProd(pOnce(PROD_D1, PROD_D1.replace("plan --mode prod", "plan --mode dev")), /no D1 migrations step/);
  // (in another job, or the deploy job out of Environment prod: refused)
  refusesProd(pOnce("    timeout-minutes: 20\n", "    timeout-minutes: 20\n    environment: prod\n"), /job evidence's environment is prod/);
  refusesProd(pOnce("    environment: prod\n", "    environment: dev\n"), /job deploy's environment is dev/);
});
test("PROD's D1 step: CF_PROD_D1_TOKEN anywhere but that step's CLOUDFLARE_API_TOKEN, or another secret: refused", () => {
  const TOK = "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_PROD_D1_TOKEN }}\n", WTOK = "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_PROD_WORKER_TOKEN }}\n";
  // (the tokens swapped, or the D1 token beside the Worker token in cf deploy's step)
  const CF = prod.slice(prod.indexOf(PROD_CF_HEAD), prod.indexOf("      - name: PROD serves the artifact's n")), inCf = (a, b) => { assert.equal(CF.split(a).length, 2); return pOnce(CF, CF.replace(a, () => b)); };
  refusesProd(inCf(WTOK, TOK), /secret CF_PROD_D1_TOKEN isn't exactly twice/); refusesProd(inCf(WTOK, TOK), /secret CF_PROD_WORKER_TOKEN isn't exactly twice/);
  refusesProd(inCf(WTOK, WTOK + "          D1: ${{ secrets.CF_PROD_D1_TOKEN }}\n"), /secret CF_PROD_D1_TOKEN isn't exactly twice/);
  // (at the job level, or in the evidence job)
  refusesProd(pOnce("      PROD_MESSAGE: cloud-prod run", "      T: ${{ secrets.CF_PROD_D1_TOKEN }}\n      PROD_MESSAGE: cloud-prod run"), /secret CF_PROD_D1_TOKEN isn't exactly twice/);
  refusesProd(pOnce("          DEV_RUN: ${{ steps.run.outputs.dev_run }}\n", "          DEV_RUN: ${{ steps.run.outputs.dev_run }}\n          T: ${{ secrets.CF_PROD_D1_TOKEN }}\n"), /secret CF_PROD_D1_TOKEN isn't exactly twice/);
  refusesProd(pOnce(PROD_D1, PROD_D1.replace(TOK, TOK + "          X: ${{ secrets.SESSION_KEY }}\n")), /secret SESSION_KEY, not one of/);
});
test("PROD's look at the settings: the Worker token in that step and cf deploy's alone; the step line for line, right before the D1 step", () => {
  const re = /look at PROD's settings isn't exactly the reviewed step, right before the D1 migrations/, tok = /secret CF_PROD_WORKER_TOKEN isn't exactly twice/, W = "${{ secrets.CF_PROD_WORKER_TOKEN }}", step = (a, b) => { assert.equal(PROD_LOOK.split(a).length, 2, a); return pOnce(PROD_LOOK, PROD_LOOK.replace(a, () => b)); };
  const SUM = /([0-9a-f]{64}) {2}\$CHECK/.exec(PROD_LOOK)[1];
  assert.equal(PROD_LOOK, prodLookStep(SUM).join("\n") + "\n"); assert.equal(prod.split(W).length, 3);
  // (a third use, in another step, the job's env or the other job; the token under another name)
  refusesProd(pOnce("          MIGRATIONS: ${{ inputs.migrations }}\n", `          MIGRATIONS: \${{ inputs.migrations }}\n          T: ${W}\n`), tok); refusesProd(pOnce("      PROD_MESSAGE: cloud-prod run", `      T: ${W}\n      PROD_MESSAGE: cloud-prod run`), tok); refusesProd(pOnce("          DEV_RUN: ${{ steps.run.outputs.dev_run }}\n", `          DEV_RUN: \${{ steps.run.outputs.dev_run }}\n          T: ${W}\n`), tok);
  refusesProd(step("CLOUDFLARE_API_TOKEN: ", "CF_TOKEN: "), re);
  // (gone, twice, after the D1 step, before npm ci, or with a step in between)
  refusesProd(pOnce(PROD_LOOK, ""), re); refusesProd(pOnce(PROD_LOOK, ""), tok); refusesProd(pOnce(PROD_LOOK, PROD_LOOK + PROD_LOOK), tok);
  refusesProd(pOnce(PROD_LOOK + PROD_D1, PROD_D1 + PROD_LOOK), re); refusesProd(pOnce(PROD_LOOK, "").replace(PROD_NPM, PROD_LOOK + PROD_NPM), re); refusesProd(pOnce(PROD_LOOK, PROD_LOOK + "      - run: echo\n"), re);
  // (skippable, or able to fail without stopping the job; one line more, another program, another phase)
  for (const more of ["        if: always()\n", "        continue-on-error: true\n", "        shell: bash {0}\n", "        working-directory: web\n", "        timeout-minutes: 1\n", "        # a note\n"]) refusesProd(step("        env:\n", more + "        env:\n"), re);
  for (const [a, b] of [["          COMMIT: ", "          X: y\n          COMMIT: "], ["          node ", "          npx cf whoami\n          node "], ['"$RUNNER_TEMP/release"\n', '"$RUNNER_TEMP/release" || true\n'], [" look ", " before "], ["sha256sum -c -\n", "sha256sum -c - || true\n"], [".workflow/web", "web"], ["; then exit 0; fi", "; then true; fi"], ["(nothing was changed)", ""]]) refusesProd(step(a, b), re);
  refusesProd(step(SUM, "0".repeat(64)), /sum isn't checked exactly twice, the same/);
  // (the commit: one place, whole or empty)
  const O = '      PAST_STRICT_ONCE: ""\n', once = /PAST_STRICT_ONCE isn't exactly in its three lines/, whole = `      PAST_STRICT_ONCE: "${"a".repeat(40)}"\n`;
  const now = prod.split("\n").find((l) => /PAST_STRICT_ONCE:/.test(l)) + "\n"; assert.deepEqual(checkProd(prod.replace(now, () => O)), []); assert.deepEqual(checkProd(prod.replace(now, () => whole)), []);
  for (const to of ["", '      PAST_STRICT_ONCE: "abc"\n', "      PAST_STRICT_ONCE: ${{ inputs.commit }}\n", now + now, whole.replace("a\"", "\" # x")]) refusesProd(pOnce(now, to), once);
  // (however it's written: a quoted key in cf deploy's env, a write to $GITHUB_ENV, a second comparison, another case)
  const forty = "b".repeat(40), CFENV = "          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n", CF = prod.slice(prod.indexOf(PROD_CF_HEAD), prod.indexOf("      - name: PROD serves the artifact's n"));
  for (const k of ['"PAST_STRICT_ONCE"', "'PAST_STRICT_ONCE'", "PAST_STRICT_ONCE", "past_strict_once"]) refusesProd(pOnce(CF, CF.replace(CFENV, () => `${CFENV}          ${k}: "${forty}"\n`)), once);
  const NPM = '          echo npm-ci > "$RUNNER_TEMP/step"\n'; refusesProd(pOnce(NPM, `${NPM}          echo "PAST_STRICT_ONCE=${forty}" >> "$GITHUB_ENV"\n`), once);
  refusesProd(pOnce('[ "$PAST_STRICT_ONCE" = "$COMMIT" ]; then', "true; then"), once);
  refusesProd(step("          COMMIT: ", '          PAST_STRICT_ONCE: ""\n          COMMIT: '), once); refusesProd(pOnce(now, "").replace("    timeout-minutes: 20\n", `    timeout-minutes: 20\n    env:\n${now}`), once);
});
test("PROD's list of deploys: removed, able to fail the deploy, before the record, or changed: refused", () => {
  assert.deepEqual(checkProd(prod), []);
  const at = prod.indexOf("      - name: the site's list of deploys"), end = prod.indexOf('      - name: "record the failure once', at), STEP = prod.slice(at, end), REC = "      - name: record the deploy\n";
  assert.ok(at > 0 && end > at);
  const re = /list of deploys isn't exactly the reviewed step/;
  refusesProd(pOnce(STEP, ""), re);
  refusesProd(pOnce(STEP, STEP.replace(/^.*\n/, "      - if: always()\n")), re);
  // (what keeps a run cancelled while the list is written from recording the deploy as failed)
  const MARK = '          echo recorded > "$RUNNER_TEMP/step"\n', GUARD = `          if [ "$STEP" = recorded ]; then echo "the deploy is recorded: nothing to note"; exit 0; fi\n`, GET = '          STEP=$(cat "$RUNNER_TEMP/step" 2>/dev/null || echo setup)\n';
  for (const to of ["", MARK.replace("recorded", "record"), "          # " + MARK.trim() + "\n", MARK + "          echo later\n"]) refusesProd(pOnce(MARK, to), /doesn't end by marking the deploy recorded/);
  const OK_REC = '          node web/cloud/deploy/record.mjs success "$COMMIT" "$RUNNER_TEMP/payload.json" "deployed to PROD by run ${{ github.run_id }}"\n';
  for (const to of [OK_REC + "          exit 0\n", MARK + OK_REC, OK_REC.trimEnd() + " || true\n", "          set +e\n" + OK_REC]) refusesProd(pOnce(OK_REC, to), /isn't exactly the reviewed lines/);
  for (const more of ["        if: false\n", "        continue-on-error: true\n", "        shell: bash {0}\n"]) refusesProd(pOnce("      - name: record the deploy\n", "      - name: record the deploy\n" + more), /isn't exactly the reviewed lines/);
  refusesProd(pOnce("      - name: record the deploy\n", '      - name: another\n        if: failure()\n        run: node web/cloud/deploy/record.mjs failure "$COMMIT" x y\n      - name: record the deploy\n'), /not exactly one step records a failure/);
  for (const to of ["", "          # " + GUARD.trim() + "\n", GUARD.replace("exit 0", "true"), "          echo first\n" + GUARD]) refusesProd(pOnce(GUARD, to), /doesn't start by stopping when the deploy is recorded/);
  refusesProd(pOnce(GET, "          node web/cloud/deploy/issue.mjs x y\n" + GET), /doesn't start by stopping when the deploy is recorded/);
  refusesProd(pOnce(STEP, STEP.replace("        continue-on-error: true\n", "")), re);
  refusesProd(pOnce(STEP, STEP.replace("        timeout-minutes: 5\n", "")), re);
  refusesProd(pOnce(STEP, "").replace(REC, STEP + REC), re);
  refusesProd(pOnce(STEP, STEP.replace("site-changes.mjs prod", "site-changes.mjs dev")), re);
  refusesProd(pOnce(STEP, STEP + STEP), re);
  refusesProd(pOnce(STEP, STEP.replace("        env:\n", "        env:\n          X: ${{ secrets.CF_PROD_D1_TOKEN }}\n")), re);
});
test("PROD's D1 step: the input migrations missing, or reaching anything but the step's MIGRATIONS: refused", () => {
  refusesProd(pOnce('        type: string\n        default: ""\n', '        type: string\n        default: "[]"\n'), /no input migrations/);
  refusesProd(pOnce("          MIGRATIONS: ${{ inputs.migrations }}\n", ""), /doesn't reach exactly the D1 migrations step|doesn't take the input migrations/);
  refusesProd(pOnce("          COMMIT: ${{ inputs.commit }}\n          DEV_RUN: ${{ needs.evidence.outputs.dev_run }}\n        run: |\n          echo check-artifact", "          COMMIT: ${{ inputs.commit }}\n          DEV_RUN: ${{ needs.evidence.outputs.dev_run }}\n          M: ${{ inputs.migrations }}\n        run: |\n          echo check-artifact"), /doesn't reach exactly the D1 migrations step/);
  refusesProd(pOnce("  workflow_dispatch:\n", "  push:\n  workflow_dispatch:\n"), /a trigger other than workflow_dispatch/);
});

// ---- the TESTS review: checkProd's workflow-level rules, and the CLI's own list of checks (what cloud-guard.yml runs)
import { cliProblems } from "./check-workflow.mjs";
test("PROD: permissions other than {}, a cancelling or renamed concurrency group, a pull_request_target or workflow_run trigger: refused", () => {
  refusesProd(pOnce("\npermissions: {}\n", "\npermissions:\n  contents: write\n"), /permissions aren't \{\}/);
  refusesProd(pOnce("cancel-in-progress: false", "cancel-in-progress: true"), /concurrency isn't group cloud-prod/);
  refusesProd(pOnce("  group: cloud-prod\n", "  group: cloud-dev\n"), /concurrency isn't group cloud-prod/);
  for (const t of ["pull_request_target", "workflow_run"]) refusesProd(pOnce("on:\n  workflow_dispatch:\n", `on:\n  ${t}:\n  workflow_dispatch:\n`), /pull_request_target or workflow_run/);
});
test("the CLI's checks (cliProblems) include checkProd: a cloud-prod.yml with permissions: {} removed is a cloud-prod.yml problem", () => {
  const reader = (over) => (f) => (f in over ? over[f] : readRepo(f));
  assert.deepEqual(cliProblems(reader({})), []);
  const p = cliProblems(reader({ ".github/workflows/cloud-prod.yml": pOnce("\npermissions: {}\n", "\n") }));
  assert.ok(p.some((x) => /^cloud-prod\.yml: the workflow's permissions aren't \{\}/.test(x)), JSON.stringify(p));
  // (the DEV workflow goes through the same list)
  assert.ok(cliProblems(reader({}), real.replace("\npermissions: {}\n", "\n")).some((x) => /^the workflow's permissions aren't \{\}/.test(x)));
  // (a file the checks need, missing: an error, never a pass)
  assert.throws(() => cliProblems(reader({ ".github/workflows/cloud-prod.yml": null })), /cloud-prod\.yml isn't in the repository/);
});

// ---- the DEV rollback workflow (cloud-dev-rollback.yml, Dec 9 2026): checkRollback on the real file and its mutations
import { checkRollback } from "./check-workflow.mjs";
const rbReal = readRepo(".github/workflows/cloud-dev-rollback.yml");
const rbOnce = (a, b) => {
  assert.equal(rbReal.split(a).length, 2, `once: ${a}`);
  return rbReal.replace(a, b);
};
const refusesRb = (text, re) => {
  const p = checkRollback(text);
  assert.ok(p.some((x) => re.test(x)), `${re}: ${JSON.stringify(p)}`);
};
test("the DEV rollback workflow passes checkRollback, and the CLI's list includes it", () => {
  assert.deepEqual(checkRollback(rbReal), []);
  const reader = (over) => (f) => (f in over ? over[f] : readRepo(f));
  const p = cliProblems(reader({ ".github/workflows/cloud-dev-rollback.yml": rbOnce("\npermissions: {}\n", "\n") }));
  assert.ok(p.some((x) => /^cloud-dev-rollback\.yml: the workflow's permissions aren't \{\}/.test(x)), JSON.stringify(p));
  assert.throws(() => cliProblems(reader({ ".github/workflows/cloud-dev-rollback.yml": null })), /cloud-dev-rollback\.yml isn't in the repository/);
  // (every script its secret-holding job runs is owned: the secret closure runs on it)
  assert.deepEqual(secretClosure(rbReal, readRepo, ownedBy(readRepo(".github/CODEOWNERS"))), []);
  assert.match(secretClosure(rbReal, readRepo, () => false).join(), /job rollback runs web\/cloud\/deploy\/dev-rollback\.mjs with its secrets/);
});
test("the DEV rollback workflow: triggers, inputs, permissions, the lock: refused when loosened", () => {
  refusesRb(rbOnce("on:\n  workflow_dispatch:\n", "on:\n  push:\n  workflow_dispatch:\n"), /triggers aren't exactly workflow_dispatch/);
  refusesRb(rbOnce("options: [sagebrush-site-dev, sagebrush-keys-dev]", "options: [sagebrush-site-dev, sagebrush-keys-dev, sagebrush-site]"), /isn't a choice of exactly/);
  refusesRb(rbOnce("        type: choice\n", "        type: string\n"), /isn't a choice of exactly/);
  refusesRb(rbOnce("      reason:\n        description: \"why (for the job summary and the auto-dev issue only)\"\n        type: string\n        required: true\n", "      reason:\n        description: \"why\"\n        type: string\n        required: false\n"), /the input reason isn't required/);
  refusesRb(rbOnce("\npermissions: {}\n", "\npermissions:\n  contents: write\n"), /permissions aren't \{\}/);
  refusesRb(rbOnce("  group: cloud-dev\n", "  group: cloud-dev-rollback\n"), /concurrency isn't cloud-dev\.yml's group/);
  refusesRb(rbOnce("cancel-in-progress: false", "cancel-in-progress: true"), /concurrency isn't/);
  refusesRb(rbOnce("    permissions:\n      contents: read\n    outputs:", "    permissions:\n      contents: read\n      issues: write\n    outputs:"), /job rollback's permissions aren't exactly contents: read/);
  refusesRb(rbOnce("      contents: read\n      issues: write\n", "      contents: write\n      issues: write\n"), /job record's permissions/);
});
test("the DEV rollback workflow: master only, hosted image, the environment and the token only where they belong", () => {
  refusesRb(rbOnce("    if: github.ref == 'refs/heads/master'\n", "    if: true\n"), /job rollback's if:/);
  refusesRb(rbOnce("    if: always() && github.ref == 'refs/heads/master'\n", "    if: always()\n"), /job record's if:/);
  refusesRb(rbOnce("    runs-on: ubuntu-24.04\n    timeout-minutes: 10\n", "    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-24.04' }}\n    timeout-minutes: 10\n"), /job rollback doesn't run on a fixed GitHub-hosted image/);
  refusesRb(rbOnce("    environment: dev\n", ""), /job rollback's environment is none/);
  refusesRb(rbOnce("    timeout-minutes: 5\n", "    timeout-minutes: 5\n    environment: dev\n"), /job record's environment is dev/);
  refusesRb(rbOnce("          GITHUB_TOKEN: ${{ github.token }}\n", "          GITHUB_TOKEN: ${{ github.token }}\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n"), /isn't exactly once in the workflow/);
  refusesRb(rbOnce("          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n", "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_PROD_WORKER_TOKEN }}\n"), /a secret other than the DEV Worker token/);
  refusesRb(rbOnce("        run: node web/cloud/deploy/dev-rollback.mjs roll\n", "        run: node web/cloud/deploy/dev-rollback.mjs roll \"${{ inputs.version }}\"\n"), /an event or input expression outside a step's env/);
  refusesRb(rbOnce("        run: node web/cloud/deploy/dev-rollback.mjs validate\n", "        run: echo ok\n"), /job rollback runs/);
  // (the first checkout, rollback's)
  refusesRb(rbReal.replace("        with:\n          persist-credentials: false\n", "        with:\n          fetch-depth: 1\n"), /job rollback: 1 checkouts, 0 with persist-credentials: false/);
  refusesRb(rbOnce("    needs: rollback\n", ""), /job record doesn't need rollback/);
});

// ---- the per-project entry Worker's deploy (cloud-entry.yml, Dec 11 2026): checkEntry on the real file and its mutations
import { checkEntry } from "./check-workflow.mjs";
const enReal = readRepo(".github/workflows/cloud-entry.yml");
const enOnce = (a, b) => {
  assert.equal(enReal.split(a).length, 2, `once: ${a}`);
  return enReal.replace(a, b);
};
// (the same text in the dev and the prod deploy job: the mutation in the prod one, the second)
const enProd = (a, b) => {
  assert.equal(enReal.split(a).length, 3, `twice: ${a}`);
  const i = enReal.lastIndexOf(a);
  return enReal.slice(0, i) + b + enReal.slice(i + a.length);
};
const refusesEn = (text, re) => {
  const p = checkEntry(text);
  assert.ok(p.some((x) => re.test(x)), `${re}: ${JSON.stringify(p)}`);
};
test("the entry Worker's deploy passes checkEntry, the CLI's list includes it, and every script its tokens reach is owned", () => {
  assert.deepEqual(checkEntry(enReal), []);
  const reader = (over) => (f) => (f in over ? over[f] : readRepo(f));
  const p = cliProblems(reader({ ".github/workflows/cloud-entry.yml": enOnce("\npermissions: {}\n", "\n") }));
  assert.ok(p.some((x) => /^cloud-entry\.yml: the workflow's permissions aren't \{\}/.test(x)), JSON.stringify(p));
  assert.throws(() => cliProblems(reader({ ".github/workflows/cloud-entry.yml": null })), /cloud-entry\.yml isn't in the repository/);
  assert.deepEqual(secretClosure(enReal, readRepo, ownedBy(readRepo(".github/CODEOWNERS"))), []);
  assert.match(secretClosure(enReal, readRepo, () => false).join(), /job deploy-dev runs web\/cloud\/deploy\/cocalc-entry\.sh with its secrets/);
  // (the Worker's own directory, its code, routes and wrangler lockfile, is owned too)
  for (const f of ["web/cocalc-entry-worker/worker.mjs", "web/cocalc-entry-worker/wrangler.jsonc", "web/cocalc-entry-worker/package-lock.json"]) assert.ok(ownedBy(readRepo(".github/CODEOWNERS"))(f), f);
});
test("the entry Worker's deploy: triggers, the input, permissions, the lock: refused when loosened", () => {
  refusesEn(enOnce("on:\n  workflow_dispatch:\n", "on:\n  push:\n  workflow_dispatch:\n"), /triggers aren't exactly workflow_dispatch/);
  refusesEn(enOnce("        options: [dev, prod]\n", "        options: [dev, prod, both]\n"), /isn't a choice of exactly dev, prod/);
  refusesEn(enOnce("        default: dev\n", "        default: prod\n"), /isn't a choice of exactly dev, prod, default dev/);
  refusesEn(enOnce("\npermissions: {}\n", "\npermissions:\n  contents: write\n"), /permissions aren't \{\}/);
  refusesEn(enOnce("cancel-in-progress: false", "cancel-in-progress: true"), /concurrency isn't group cloud-entry/);
  refusesEn(enOnce("    permissions:\n      actions: read\n", "    permissions:\n      actions: write\n"), /job evidence's permissions aren't exactly actions: read/);
  refusesEn(enOnce("    environment: prod\n    permissions:\n      contents: read\n", "    environment: prod\n    permissions:\n      contents: write\n"), /job deploy-prod's permissions/);
  refusesEn(enOnce('          bun-version: "1.4.4"\n', '          bun-version: "1.4.4"\n          cache: true\n'), /a cache/);
});
test("the entry Worker's deploy: prod only after the dev evidence, master only, each token only in its own job's preflight and deploy", () => {
  refusesEn(enOnce("    needs: [build, evidence]\n", "    needs: build\n"), /job deploy-prod needs build, not \[build, evidence\]/);
  refusesEn(enOnce("    if: github.ref == 'refs/heads/master' && inputs.target == 'prod'\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n", "    if: inputs.target == 'prod'\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n"), /job evidence's if:/);
  refusesEn(enOnce("    environment: prod\n", "    environment: dev\n"), /job deploy-prod's environment is dev, not prod/);
  refusesEn(enOnce("    environment: dev\n", ""), /job deploy-dev's environment is none/);
  refusesEn(enOnce("          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_PROD_WORKER_TOKEN }}\n          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n        run: bash web/cloud/deploy/cocalc-entry.sh preflight prod\n", "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n        run: bash web/cloud/deploy/cocalc-entry.sh preflight prod\n"), /job deploy-prod names the secret CF_DEV_WORKER_TOKEN/);
  refusesEn(enOnce("        run: node web/cloud/deploy/core-wasm.mjs . --release\n", "        env:\n          T: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n        run: node web/cloud/deploy/core-wasm.mjs . --release\n"), /job build names the secret CF_DEV_WORKER_TOKEN: it holds none/);
  refusesEn(enOnce("        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n", "        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n"), /CF_DEV_WORKER_TOKEN isn't in exactly the preflight's and the deploy's env/);
  // (no preflight: the deploy would be the first thing to meet a scope gap)
  refusesEn(enOnce("        run: bash web/cloud/deploy/cocalc-entry.sh preflight prod\n", "        run: echo skipped\n"), /doesn't run cocalc-entry\.sh preflight, deploy and smoke prod, in that order/);
  refusesEn(enOnce("        run: bash web/cloud/deploy/cocalc-entry.sh smoke prod\n", "        run: echo none\n"), /doesn't run cocalc-entry\.sh preflight, deploy and smoke prod/);
  refusesEn(enOnce("        run: node web/cloud/deploy/entry-config.mjs --check\n", "        run: echo skipped\n"), /job build doesn't check wrangler\.jsonc's targets/);
  // (the evidence script's zero-match refusal removed or softened, or its set -e dropped)
  const refusal = `          [ "$n" -ge 1 ] || { echo "::error::no successful dev run of cloud-entry for $SHA: dispatch target dev at this commit first, and prod once it passes"; exit 1; }\n`;
  refusesEn(enOnce(refusal, ""), /job evidence doesn't refuse zero successful dev runs/);
  refusesEn(enOnce(refusal, refusal.replace("exit 1;", "exit 0;")), /job evidence doesn't refuse zero successful dev runs/);
  refusesEn(enOnce("          set -eo pipefail\n          # (every page", "          # (every page"), /job evidence doesn't refuse zero successful dev runs/);
});
test("the entry Worker's deploy: unpinned actions, kept credentials, install scripts, an input in a script: refused", () => {
  refusesEn(enReal.replace("actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093 # v4.3.0", "actions/download-artifact@v4"), /isn't pinned by a full commit sha/);
  refusesEn(enReal.replace("      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0\n        with:\n          fetch-depth: 0\n          persist-credentials: false\n", "      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0\n        with:\n          fetch-depth: 0\n"), /job build: 1 checkouts, 0 with persist-credentials: false/);
  refusesEn(enProd("(cd web/cocalc-entry-worker && npm ci --ignore-scripts)", "(cd web/cocalc-entry-worker && npm ci)"), /npm other than npm ci --ignore-scripts/);
  refusesEn(enOnce("        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n", "        run: bash web/cloud/deploy/cocalc-entry.sh smoke ${{ inputs.target }}\n"), /an event or input expression in a run: script/);
});
test("the entry Worker's deploy: no optional gate (continue-on-error, a step's if:), a queue that keeps pending runs, no tool cache, the build's commit checked", () => {
  // (continue-on-error on the evidence step, the dev smoke step, a job: each refused, whatever its value)
  refusesEn(enOnce("      - name: this commit's own dev run of this workflow succeeded\n", "      - name: this commit's own dev run of this workflow succeeded\n        continue-on-error: true\n"), /continue-on-error/);
  refusesEn(enOnce("      - name: smoke (a project origin, another name, a POST)\n        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n", "      - name: smoke (a project origin, another name, a POST)\n        continue-on-error: true\n        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n"), /continue-on-error/);
  refusesEn(enOnce("    timeout-minutes: 5\n", "    timeout-minutes: 5\n    continue-on-error: ${{ true }}\n"), /continue-on-error/);
  refusesEn(enOnce("        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n", "        if: false\n        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n"), /a step's if:/);
  refusesEn(enOnce("  queue: max\n", ""), /concurrency isn't group cloud-entry/);
  refusesEn(enOnce("          no-cache: true\n", ""), /setup-bun without no-cache: true/);
  refusesEn(enOnce('          jq -e --arg s "$GITHUB_SHA" \'.core == $s\' web/dist-cocalc/version.json\n', ""), /job build doesn't check the entry's version\.json/);
});

// ---- workflow-checker hardening (secrets-context references): checkEntry and cliProblems both refuse each fixture
import { entryCredentialProblems, checkEntryScript, SECRETS_REF, GITHUB_TOKEN_REF } from "./check-workflow.mjs";
const enReader = (over) => (f) => (f in over ? over[f] : readRepo(f));
// (both checkers, each with its own reason: checkEntry's list, and the CLI's under cloud-entry.yml:)
const refusesBoth = (text, re, file = ".github/workflows/cloud-entry.yml", prefix = "cloud-entry.yml") => {
  if (file === ".github/workflows/cloud-entry.yml") refusesEn(text, re);
  const p = cliProblems(enReader({ [file]: text }));
  assert.ok(p.some((x) => x.startsWith(`${prefix}: `) && re.test(x)), `cliProblems ${re}: ${JSON.stringify(p)}`);
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SECRETS_RE = new RegExp(esc(SECRETS_REF));
const TOKEN_RE = new RegExp(esc(GITHUB_TOKEN_REF));
// (the fixtures, made from the real text: a line inserted in job `name`, at a place found in that job's own lines)
const enLines = enReal.split("\n");
const jobRange = (name) => {
  const a = enLines.indexOf(`  ${name}:`);
  let b = a + 1;
  while (b < enLines.length && !/^ {2}\S/.test(enLines[b])) b++;
  return [a, b];
};
const insertAt = (i, add) => [...enLines.slice(0, i), ...add, ...enLines.slice(i)].join("\n");
const SETUP_NODE = enLines.find((l) => /^ {6}- uses: actions\/setup-node@/.test(l));
const placeIn = (name, where, value) => {
  const [a, b] = jobRange(name);
  const find = (re) => { for (let i = a; i < b; i++) if (re.test(enLines[i])) return i; return -1; };
  if (where === "job env") return insertAt(find(/^ {4}timeout-minutes:/) + 1, ["    env:", `      X: ${value}`]);
  if (where === "step env") {
    const e = find(/^ {8}env:$/);
    if (e >= 0) return insertAt(e + 1, [`          X: ${value}`]);
    return insertAt(find(/^ {8}run:/), ["        env:", `          X: ${value}`]);
  }
  const w = find(/^ {8}with:$/);
  if (w >= 0) return insertAt(w + 1, [`          x: ${value}`]);
  // (a job with no action step: one added, its with: holding the value)
  return insertAt(find(/^ {4}steps:$/) + 1, [SETUP_NODE, "        with:", `          node-version: ${value}`]);
};
test("workflow-checker hardening (secrets-context references): the real workflow and script are clean in both checkers", () => {
  assert.deepEqual(entryCredentialProblems(enReal), []);
  assert.deepEqual(checkEntryScript(readRepo("web/cloud/deploy/cocalc-entry.sh")), []);
  assert.deepEqual(cliProblems(enReader({})), []);
});
for (const name of ["deploy-dev", "deploy-prod", "build", "evidence"]) {
  for (const where of ["step env", "with: of a uses: step", "job env"]) {
    test(`workflow-checker hardening (secrets-context references): a whole-context secrets reference in a ${where} of job ${name} is refused by checkEntry and cliProblems`, () => {
      const t = placeIn(name, where, "${{ toJSON(secrets) }}");
      assert.ok(t.includes("toJSON(secrets)") && t !== enReal);
      refusesBoth(t, SECRETS_RE);
    });
  }
}
test("workflow-checker hardening (secrets-context references): other forms of a secrets reference are refused by both checkers", () => {
  const forms = [
    "${{ secrets[format('CF_{0}_WORKER_TOKEN', 'DEV')] }}",
    "${{ format('{0}', secrets) }}",
    "${{ SECRETS.CF_DEV_WORKER_TOKEN }}",
    "${{ secrets.CF_PROD_WORKER_TOKEN }}",
    "${{ secrets.GITHUB_TOKEN }}",
    "${{ fromJSON(toJSON(secrets)).CF_DEV_WORKER_TOKEN }}",
  ];
  for (const f of forms) for (const name of ["deploy-dev", "build"]) refusesBoth(placeIn(name, "step env", f), SECRETS_RE);
  // (an expression over two lines, and one in a run: script's comment line)
  refusesBoth(placeIn("build", "step env", "\"${{ toJSON(\n            secrets) }}\""), SECRETS_RE);
  refusesBoth(enOnce("          set -eo pipefail\n", "          set -eo pipefail\n          # ${{ toJSON(secrets) }}\n"), SECRETS_RE);
  // (outside an expression: secrets: inherit)
  refusesBoth(placeIn("evidence", "job env", "x\n    secrets: inherit"), SECRETS_RE);
  // (a reviewed token line in a step other than the reviewed preflight and deploy)
  refusesBoth(enOnce("        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n", "        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}\n        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n"), SECRETS_RE);
  // (the reviewed deploy step with one more env entry)
  refusesBoth(enOnce("          NO_COLOR: \"1\"\n        run: bash web/cloud/deploy/cocalc-entry.sh deploy dev\n", "          NO_COLOR: \"1\"\n          EXTRA: \"1\"\n        run: bash web/cloud/deploy/cocalc-entry.sh deploy dev\n"), SECRETS_RE);
  // (an expression left open, and a YAML escape)
  refusesBoth(placeIn("build", "step env", "\"${{ vars.X\""), /an expression with no closing \}\} on its own line/);
  refusesBoth(placeIn("build", "step env", "\"\\x41\""), /a YAML escape or an escaped line break/);
});
test("workflow-checker hardening (secrets-context references): the workflow's token anywhere but the evidence job's GH_TOKEN is refused by both checkers", () => {
  for (const f of ["${{ github.token }}", "${{ github['token'] }}", "${{ toJSON(github) }}", "${{ GITHUB.TOKEN }}"]) for (const name of ["deploy-dev", "deploy-prod", "build", "evidence"]) refusesBoth(placeIn(name, "step env", f), TOKEN_RE);
  refusesBoth(enOnce("          GH_TOKEN: ${{ github.token }}\n", "          GITHUB_TOKEN: ${{ github.token }}\n"), TOKEN_RE);
  refusesBoth(enOnce("          GH_TOKEN: ${{ github.token }}\n", "          GH_TOKEN: ${{ github.token }}\n          GH2: ${{ github.token }}\n"), TOKEN_RE);
});
test("workflow-checker hardening (secrets-context references): a credential toward a runner file, or an artifact upload outside build, is refused by both checkers", () => {
  const runs = [
    'echo "T=$CLOUDFLARE_API_TOKEN" >> "$GITHUB_ENV"',
    'echo "t=$GH_TOKEN" >> "$GITHUB_OUTPUT"',
    'echo ok >> "$GITHUB_STEP_SUMMARY"',
  ];
  for (const r of runs) for (const name of ["deploy-dev", "deploy-prod", "evidence"]) {
    const [a] = jobRange(name);
    const s = enLines.indexOf("    steps:", a);
    refusesBoth(insertAt(s + 1, ["      - name: x", `        run: ${r}`]), /runner file/);
  }
  // (an upload in a deploy job, and the build's upload widened)
  const [a] = jobRange("deploy-dev");
  const up = enLines.find((l) => /actions\/upload-artifact@/.test(l));
  refusesBoth(insertAt(enLines.indexOf("    steps:", a) + 1, [up, "        with:", "          name: x", "          path: ."]), /an artifact upload outside job build/);
  refusesBoth(enOnce("          path: web/dist-cocalc\n          retention-days", "          path: .\n          retention-days"), /isn't uploaded exactly once, by job build, from exactly web\/dist-cocalc/);
  // (a deploy job's extra step, job outputs, a custom shell; a workflow env:)
  refusesBoth(enProd("        run: (cd web/cocalc-entry-worker && npm ci --ignore-scripts)\n", "        run: (cd web/cocalc-entry-worker && npm ci --ignore-scripts)\n      - run: env | sort\n"), /run: steps aren't exactly/);
  refusesBoth(enOnce("    environment: dev\n", "    environment: dev\n    outputs:\n      x: y\n"), /job deploy-dev, which holds a credential, has outputs:/);
  refusesBoth(enOnce("        run: bash web/cloud/deploy/cocalc-entry.sh smoke prod\n", "        shell: bash\n        run: bash web/cloud/deploy/cocalc-entry.sh smoke prod\n"), /job deploy-prod, which holds a credential, has shell:/);
  refusesBoth(enOnce("\npermissions: {}\n", "\nenv:\n  X: y\npermissions: {}\n"), /top-level keys aren't exactly/);
  // (the script: a runner file, or tracing)
  const sh = readRepo("web/cloud/deploy/cocalc-entry.sh");
  refusesBoth(sh.replace("set -uo pipefail\n", "set -uo pipefail\nset -x\n"), /traces its commands/, "web/cloud/deploy/cocalc-entry.sh", "cocalc-entry.sh");
  refusesBoth(sh.replace("set -uo pipefail\n", 'set -uo pipefail\necho "t=1" >> "$GITHUB_OUTPUT"\n'), /names a runner file/, "web/cloud/deploy/cocalc-entry.sh", "cocalc-entry.sh");
});

// ---- workflow-checker hardening (line breaks, quoted and flow keys, tracing): checkEntry and cliProblems both refuse
// each fixture, made from the real text
const LINE_BREAK_RE = /a line break other than \\n/;
const BACKSLASH_BREAK_RE = /a backslash directly before a line break/;
const PLAIN_RE = /which holds a credential, has a line that isn't a plain key: value/;
const SCRIPT = "web/cloud/deploy/cocalc-entry.sh";
const enSh = readRepo(SCRIPT);
const refusesSh = (src, re) => {
  assert.ok(checkEntryScript(src).some((x) => re.test(x)), `${re}: ${JSON.stringify(checkEntryScript(src))}`);
  refusesBoth(src, re, SCRIPT, "cocalc-entry.sh");
};
// (a reviewed line of the real text, its value continued onto the next line across `br`)
const SMOKE_DEV = "        run: bash web/cloud/deploy/cocalc-entry.sh smoke dev\n";
const continued = (br, backslash = true) => enOnce(SMOKE_DEV, `        run: "bash web/cloud/deploy/cocalc-entry.sh smoke dev${backslash ? "\\" : ""}${br}          "\n`);
test("workflow-checker hardening (line breaks): the real workflow and script pass the new rules", () => {
  assert.deepEqual(entryCredentialProblems(enReal), []);
  assert.deepEqual(checkEntry(enReal), []);
  assert.deepEqual(checkEntryScript(enSh), []);
});
test("workflow-checker hardening (line breaks): a scalar continued across a carriage return is refused", () => {
  for (const br of ["\r\n", "\r"]) {
    refusesBoth(continued(br), LINE_BREAK_RE);
    refusesBoth(continued(br), BACKSLASH_BREAK_RE);
  }
});
test("workflow-checker hardening (line breaks): a scalar continued across U+0085, U+2028 or U+2029 is refused", () => {
  for (const br of ["\u0085", "\u2028", "\u2029"]) {
    refusesBoth(continued(br), LINE_BREAK_RE);
    refusesBoth(continued(br), BACKSLASH_BREAK_RE);
    refusesBoth(continued(br, false), LINE_BREAK_RE);
  }
});
test("workflow-checker hardening (line breaks): the whole workflow with CRLF line ends is refused", () => {
  refusesBoth(enReal.replace(/\n/g, "\r\n"), LINE_BREAK_RE);
});
test("workflow-checker hardening (line breaks): a backslash directly before a line break is refused", () => {
  refusesBoth(continued("\n"), BACKSLASH_BREAK_RE);
});
test("workflow-checker hardening (quoted and flow keys): a quoted key in a credential job is refused", () => {
  refusesBoth(enOnce(SMOKE_DEV, SMOKE_DEV.replace("run:", '"run":')), PLAIN_RE);
  refusesBoth(enOnce("        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_PROD_WORKER_TOKEN }}\n          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n          DEPLOY", "        'env':\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_PROD_WORKER_TOKEN }}\n          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}\n          DEPLOY"), PLAIN_RE);
  refusesBoth(enOnce("          SHA: ${{ github.sha }}\n", '          SHA: ${{ github.sha }}\n          "X": y\n'), PLAIN_RE);
  // (a job's own key quoted under jobs:)
  refusesBoth(enOnce("\n  deploy-dev:\n", '\n  "deploy-dev":\n'), /a key under jobs: that isn't a bare job name/);
});
test("workflow-checker hardening (quoted and flow keys): a flow mapping or sequence in a credential job is refused", () => {
  refusesBoth(enOnce("      - name: smoke (a project origin, another name, a POST)\n" + SMOKE_DEV, "      - {name: smoke, run: bash web/cloud/deploy/cocalc-entry.sh smoke dev}\n"), PLAIN_RE);
  refusesBoth(enOnce("          SHA: ${{ github.sha }}\n", "          SHA: ${{ github.sha }}\n          X: [a, b]\n"), PLAIN_RE);
  refusesBoth(enOnce("    needs: build\n", "    needs: [build]\n"), PLAIN_RE);
  refusesBoth(enProd("        with:\n          persist-credentials: false\n", "        with: {persist-credentials: false}\n"), PLAIN_RE);
});
test("workflow-checker hardening (quoted and flow keys): anchors, aliases, tags, explicit keys and multi-line scalars in a credential job are refused", () => {
  refusesBoth(enOnce("    environment: dev\n", "    environment: &e dev\n"), PLAIN_RE);
  refusesBoth(enOnce("    environment: dev\n", "    environment: dev\n    x: *e\n"), PLAIN_RE);
  refusesBoth(enOnce("    environment: dev\n", "    environment: !!str dev\n"), PLAIN_RE);
  refusesBoth(enOnce("    environment: dev\n", "    environment: dev\n    ? x\n    : y\n"), PLAIN_RE);
  refusesBoth(enOnce(SMOKE_DEV, "        run: >\n          bash web/cloud/deploy/cocalc-entry.sh smoke dev\n"), PLAIN_RE);
  refusesBoth(enOnce(SMOKE_DEV, "        run: bash web/cloud/deploy/cocalc-entry.sh\n          smoke dev\n"), PLAIN_RE);
  refusesBoth(enOnce(SMOKE_DEV, '        run: "bash web/cloud/deploy/cocalc-entry.sh\n          smoke dev"\n'), PLAIN_RE);
  refusesBoth(enOnce(SMOKE_DEV, SMOKE_DEV.replace("run:", "run :")), PLAIN_RE);
});
test("workflow-checker hardening (tracing): a deploy job naming RUNNER_TEMP is refused", () => {
  refusesBoth(enProd("        run: (cd web/cocalc-entry-worker && npm ci --ignore-scripts)\n", '        run: (cd web/cocalc-entry-worker && npm ci --ignore-scripts) > "$RUNNER_TEMP/npm.log"\n'), /names a runner file \(RUNNER_TEMP\)/);
});
// (RUNNER_TEMP in each credential job, the evidence job included: a line of its own run: | script, or its first one-line
// run: writing a log there; made from the real text, the job's own lines)
for (const name of ["deploy-dev", "deploy-prod", "evidence"]) {
  test(`workflow-checker hardening (tracing): RUNNER_TEMP in job ${name} is refused by checkEntry and cliProblems`, () => {
    const [a, b] = jobRange(name);
    let t;
    const one = enLines.findIndex((l, i) => i > a && i < b && /^ {8}run: [^|]/.test(l));
    if (one >= 0) t = enLines.map((l, i) => (i === one ? `${l} > "$RUNNER_TEMP/x.log"` : l)).join("\n");
    else {
      const block = enLines.findIndex((l, i) => i > a && i < b && l === "        run: |");
      assert.ok(block > a);
      t = insertAt(block + 2, ['          ls "$RUNNER_TEMP"']);
    }
    // (the job named it nowhere before, and does now: one line changed or added, inside the job)
    assert.ok(!/RUNNER_TEMP/.test(enLines.slice(a, b).join("\n")) && /RUNNER_TEMP/.test(t.split("\n").slice(a, b + 1).join("\n")));
    refusesBoth(t, new RegExp(`job ${name}, which holds a credential, names a runner file \\(RUNNER_TEMP\\)`));
  });
}
test("workflow-checker hardening (tracing): the script tracing in any spelling, or naming RUNNER_TEMP, is refused", () => {
  const at = "set -uo pipefail\n";
  assert.equal(enSh.split(at).length, 2);
  const traced = [
    "set -e -x", "set -ex", "set -xe", "set -uxo pipefail", "set -o xtrace", "set -o x'trace'", "set -$'x'", "set -${T:-x}", "set $T",
    "builtin set -x", 'eval "set -x"', "'set' -x", "set -e \\\n  -x", "shopt -so xtrace",
    "bash -x \"$0\" \"$@\"", "sh -x \"$0\"", "/bin/bash -ex \"$0\"", "bash -$'x' \"$0\"",
    "export SHELLOPTS", "BASH_XTRACEFD=2", "exec {BASH_XTRACEFD}>&2",
  ];
  for (const t of traced) refusesSh(enSh.replace(at, () => `${at}${t}\n`), /traces its commands/);
  refusesSh(enSh.replace("#!/bin/bash\n", "#!/bin/bash -x\n"), /traces its commands/);
  refusesSh(enSh.replace(at, () => `${at}cd "$RUNNER_TEMP"\n`), /names a runner file/);
});

// ---- workflow-checker hardening (evidence step pinned, deploy inputs pinned, document markers): checkEntry and
// cliProblems both refuse each fixture, made from the real text
import { GITHUB_TOKEN_ONCE, EVIDENCE_STEPS_REF, DEPLOY_WITH_REF, DOC_MARKER_REF } from "./check-workflow.mjs";
const ONCE_RE = new RegExp(esc(GITHUB_TOKEN_ONCE));
const EV_STEPS_RE = new RegExp(esc(EVIDENCE_STEPS_REF));
const WITH_RE = new RegExp(esc(DEPLOY_WITH_REF));
const MARKER_RE = new RegExp(esc(DOC_MARKER_REF));
const GH_LINE = "          GH_TOKEN: ${{ github.token }}";
// (the evidence job's one step in the real text: its "- " line to the job's last non-blank line)
const evStep = (() => {
  const [a, b] = jobRange("evidence");
  const s = enLines.findIndex((l, i) => i > a && i < b && /^ {6}- /.test(l));
  let e = b;
  while (!enLines[e - 1].trim()) e--;
  assert.ok(s > a && enLines.slice(s, e).includes(GH_LINE));
  return [s, e];
})();
const refusesAll = (t, res) => { for (const re of res) refusesBoth(t, re); };
test("workflow-checker hardening (evidence step pinned): the real workflow names the token once, in its one evidence step", () => {
  assert.equal(enLines.filter((l) => /GH_TOKEN|github\s*\.\s*token|GITHUB_TOKEN/i.test(l)).length, 1);
  assert.deepEqual(entryCredentialProblems(enReal), []);
  assert.deepEqual(cliProblems(enReader({})), []);
});
test("workflow-checker hardening (evidence step pinned): an extra evidence step holding the token is refused by both checkers", () => {
  const [, e] = evStep;
  for (const at of [evStep[0], e]) {
    const t = insertAt(at, ["      - name: the runs", "        env:", GH_LINE, "        run: gh api user"]);
    refusesAll(t, [TOKEN_RE, ONCE_RE, EV_STEPS_RE]);
  }
  // (the token moved out of the reviewed step into another: still once, but not in the reviewed step)
  const moved = [...enLines.slice(0, e).filter((l) => l !== GH_LINE), "      - name: the runs", "        env:", GH_LINE, "        run: gh api user", ...enLines.slice(e)].join("\n");
  refusesAll(moved, [TOKEN_RE, EV_STEPS_RE]);
  // (an extra step without the token, before or after the reviewed one)
  for (const at of [evStep[0], e]) refusesBoth(insertAt(at, ["      - run: echo x"]), EV_STEPS_RE);
});
test("workflow-checker hardening (evidence step pinned): a duplicate GH_TOKEN line is refused by both checkers", () => {
  refusesAll(enOnce(`${GH_LINE}\n`, `${GH_LINE}\n${GH_LINE}\n`), [TOKEN_RE, ONCE_RE, EV_STEPS_RE]);
  // (one more line naming it, a comment included)
  refusesBoth(enOnce("\npermissions: {}\n", "\n# GH_TOKEN\npermissions: {}\n"), ONCE_RE);
});
test("workflow-checker hardening (evidence step pinned): a duplicated evidence step is refused by both checkers", () => {
  const [s, e] = evStep;
  refusesAll(insertAt(e, enLines.slice(s, e)), [ONCE_RE, EV_STEPS_RE]);
});
// (a line of a deploy job, replaced exactly once in that job)
const inDeploy = (name, from, to) => {
  const [a, b] = jobRange(name);
  const at = enLines.findIndex((l, i) => i > a && i < b && l === from);
  assert.ok(at > a && enLines.slice(a, b).filter((l) => l === from).length === 1, `${name}: ${from}`);
  return [...enLines.slice(0, at), ...to, ...enLines.slice(at + 1)].join("\n");
};
for (const name of ["deploy-dev", "deploy-prod"]) {
  test(`workflow-checker hardening (deploy inputs pinned): job ${name}'s action inputs changed are refused by both checkers`, () => {
    refusesBoth(inDeploy(name, "          path: web/dist-cocalc", ["          path: ."]), WITH_RE);
    refusesBoth(inDeploy(name, "          name: cocalc-entry-${{ github.run_id }}", ["          name: cocalc-entry-other"]), WITH_RE);
    refusesBoth(inDeploy(name, "          path: web/dist-cocalc", ["          path: web/dist-cocalc", "          merge-multiple: true"]), WITH_RE);
    refusesBoth(inDeploy(name, '          node-version: "24.21.0"', ['          node-version: "22.0.0"']), WITH_RE);
    refusesBoth(inDeploy(name, "          persist-credentials: false", ["          persist-credentials: false", "          repository: other/repo"]), WITH_RE);
    // (the action named on a later line of the step, under a name)
    const dl = enLines.find((l) => /^ {6}- uses: actions\/download-artifact@/.test(l));
    refusesBoth(inDeploy(name, dl, ["      - name: the entry", dl.replace("      - ", "        ")]), WITH_RE);
  });
}
test("workflow-checker hardening (document markers): YAML document markers and directives are refused by both checkers", () => {
  refusesBoth(`%YAML 1.2\n---\n${enReal}`, MARKER_RE);
  refusesBoth(`---\n${enReal}`, MARKER_RE);
  refusesBoth(`${enReal}...\n`, MARKER_RE);
  refusesBoth(`${enReal}---\nname: other\n`, MARKER_RE);
  refusesBoth(`%TAG !e! tag:example.com,2026:\n---\n${enReal}`, MARKER_RE);
  refusesBoth(enOnce("\npermissions: {}\n", "\n--- # x\npermissions: {}\n"), MARKER_RE);
});
