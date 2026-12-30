// The DEV deploy workflow's credential rules (.github/workflows/cloud-dev.yml; plan-auto-dev-deploy r2 §2, a reviewer's
// AD-S2), checked on its text:
//   - top-level permissions: {}; every job states its own; one concurrency group cloud-dev, never cancelling;
//   - no pull_request_target or workflow_run trigger, and no schedule: the schedule is cloud-dev-tick.yml's (checkTick),
//     on exactly when the one switch is (web/cloud/deploy/auto-dev.config.json at this commit, flag.mjs's reading): one
//     source of truth for "the automation is on"; the input tick only as plan's EVENT (schedule);
//   - every action pinned by a full commit sha; every checkout with persist-credentials: false; no cache;
//   - each secret only in its job (the deploy's in deploy, the DEV token in token-check and keys-dev, DEV_AUTH_TOKEN in dev-probe too) and only in a
//     STEP's env, never a job's or the workflow's, never in a run: line; only deploy, token-check, dev-probe and
//     keys-dev have an environment, and it's dev;
//   - deploy's and keys-dev's npm ci is --ignore-scripts; no ${{ github.event... }} or ${{ inputs... }} inside a run:
//     script;
//   - plan and build check out the full history (fetch-depth: 0): the release n is derived from it, and a shallow clone
//     refuses (release-id.mjs);
//   - a job that checks out this repository has contents: read;
//   - every inputs.mode == 'deploy' is (github.event_name == 'schedule' || inputs.mode == 'deploy'): a schedule event
//     has no inputs and is a deploy cycle;
//   - the release artifact's upload keeps hidden files (cf build writes bundle/.vite/; MANIFEST lists it);
//   - token-check runs exactly `node web/cloud/deploy/token-check.mjs`, and that script reads only: every fetch method
//     is GET, and it has no S3 client or R2 credential (no put, get, POST, PUT, PATCH or DELETE);
//   - no R2 credential and no engine publisher anywhere (the deploy publishes nothing); deploy checks the engine's
//     presence and DEV's prior state before cf deploy, and recovers on failure() || cancelled();
//   - plan doesn't run in token-check or dev-probe mode;
//   - dev-probe is exactly DEV_PROBE_JOB's text (comments aside), and its inputs reach nothing else;
//   - the input ack_version, declared once (type string, default ""), reaches only plan's decision step, as ACK_VERSION
//     (gates.mjs and dev-state.mjs prior check it);
//   - the input adopt_run reaches only plan's decision step, as ADOPT_RUN, with MODE beside it (gates.mjs refuses it unless
//     a person's dispatch in mode deploy with resume);
//   - the keys Worker (keys-dev) is fail-safe (checkKeysJob): a job of its own, only after the site's deploy job
//     succeeded, which nothing needs; it and every step continue on error; it never records, recovers, rolls back or
//     halts, holds only the DEV Worker token, deploys with no secrets file, and no other job names the keys Worker;
//     keys-dev.mjs never rolls back, writes a record or opens an issue (checkKeysScript);
//   - DEV's D1 migrations step (checkD1Step, mode dev): in deploy, after the prior state and the attempt record, before
//     cf deploy, never skipped, the DEV Worker token only as CLOUDFLARE_API_TOKEN beside SCAN_NAMES, exactly the reviewed
//     script (each cf output scanned before it's printed; nothing named, no cf call; the pending check fails closed
//     whenever files are named); migrations_applied reaches
//     only plan's decision (ACK) and that step (MIGRATIONS);
//   - the runner policy (runnerPolicy, for this workflow and cloud-selfhost.yml): only the jobs listed in
//     RUNNER_ALLOWED may leave a fixed GitHub-hosted image (runs-on: ubuntu-<version>), and each of them holds nothing:
//     no environment, no secret, every permission read or none (comments stripped; any other form refused), and no
//     sudo, docker, service or container.
// The PROD workflow, cloud-prod.yml, is checked by checkProd (below) on every run of the CLI, and the DEV rollback
// workflow, cloud-dev-rollback.yml, by checkRollback, and the per-project entry Worker's deploy, cloud-entry.yml, by
// checkEntry.
//   node web/cloud/deploy/check-workflow.mjs [workflow.yml]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { enabledFrom } from "../auto-dev/flag.mjs";

// (dev-auto-deploy r3 §4: no R2 credential anywhere; the deploy publishes no engine)
export const SECRETS = {
  "token-check": ["CF_DEV_WORKER_TOKEN", "SYNC_URL_KEY"],
  "dev-probe": ["DEV_AUTH_TOKEN"],
  "delete-trial": ["DEV_AUTH_TOKEN"],
  "delete-trial-refused": ["DEV_AUTH_TOKEN"],
  // (the keys Worker has no secret of its own: the DEV Worker token deploys and reads it back, nothing else)
  "keys-dev": ["CF_DEV_WORKER_TOKEN"],
  // (the payments Worker's own token, which may edit that one Worker: in no other job, and the site's not in this one)
  "pay-dev": ["CF_DEV_PAY_TOKEN"],
  // (the site's list of deploys, written to DEV's D1 after the deploy)
  "site-changes": ["CF_DEV_WORKER_TOKEN"],
  deploy: ["CF_DEV_WORKER_TOKEN", "DEV_AUTH_TOKEN", "SESSION_KEY", "SYNC_ACCOUNTS", "SYNC_URL_KEY"],
};
// The probes of DEV a person dispatches (dev-probe), their lines without comments and blank lines: three node commands
// hold DEV_AUTH_TOKEN, never two in one run, another the read-only repository token; no other secret, no script, no
// write permission.  The host relay's check runs the host's and the page's own code and packages from the lockfile, so
// its step has no secret: the command before it (dev-session.mjs) leaves it a session of five minutes, the one after ends it.
export const DEV_PROBE_JOB = [
  "    if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master' && inputs.mode == 'dev-probe' && inputs.probe != 'delete-trial'",
  "    runs-on: ubuntu-24.04",
  "    timeout-minutes: 10",
  "    environment: dev",
  "    permissions:",
  "      contents: read",
  "      deployments: read",
  "    steps:",
  "      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0",
  "        with:",
  "          ref: master",
  "          persist-credentials: false",
  "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0",
  "        with:",
  "          node-version: \"24.21.0\"",
  "      - name: the version DEV runs, by its last deploy's record (no Cloudflare credential)",
  "        id: dev",
  "        if: inputs.probe != 'delete-cleanup' && inputs.probe != 'volume-check' && inputs.probe != 'host-relay'",
  "        env:",
  "          GITHUB_TOKEN: ${{ github.token }}",
  "          REPO: ${{ github.repository }}",
  "        run: node web/cloud/deploy/dev-version.mjs >> \"$GITHUB_OUTPUT\"",
  "      - name: the probe",
  "        if: inputs.probe != 'volume-check' && inputs.probe != 'host-relay'",
  "        env:",
  "          DEV_AUTH_TOKEN: ${{ secrets.DEV_AUTH_TOKEN }}",
  "          OP: ${{ inputs.probe }}",
  "          RUN: ${{ inputs.probe_run }}",
  "          EXPECT_VERSION: ${{ steps.dev.outputs.version }}",
  "          OUT_DIR: ${{ runner.temp }}/probe",
  "        run: node web/cloud/sync/dev-delete-probe.mjs",
  "      - name: the cloud volumes' signed-in check",
  "        if: inputs.probe == 'volume-check'",
  "        env:",
  "          DEV_AUTH_TOKEN: ${{ secrets.DEV_AUTH_TOKEN }}",
  "        run: node web/cloud/sync/dev-volume-check.mjs",
  "      - uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0",
  "        if: inputs.probe == 'host-relay'",
  "        with:",
  "          version: \"11.9.0\"",
  "      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0",
  "        if: inputs.probe == 'host-relay'",
  "        with:",
  "          bun-version: \"1.4.4\"",
  "          no-cache: true",
  "      - name: the host relay's check, its packages (no install scripts)",
  "        if: inputs.probe == 'host-relay'",
  "        run: pnpm install --frozen-lockfile --ignore-scripts",
  "      - name: the host relay's check, a session of five minutes",
  "        if: inputs.probe == 'host-relay'",
  "        env:",
  "          DEV_AUTH_TOKEN: ${{ secrets.DEV_AUTH_TOKEN }}",
  "        run: node web/cloud/hostrelay/dev-session.mjs open \"$RUNNER_TEMP/relay-session\"",
  "      - name: the host relay's check",
  "        if: inputs.probe == 'host-relay'",
  "        env:",
  "          CHROME: google-chrome",
  "        run: SMOKE_SESSION=\"$RUNNER_TEMP/relay-session\" bun web/cloud/hostrelay/smoke.mjs",
  "      - name: the host relay's check, signed out",
  "        if: always() && inputs.probe == 'host-relay'",
  "        run: node web/cloud/hostrelay/dev-session.mjs close \"$RUNNER_TEMP/relay-session\"",
  "      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2",
  "        if: always() && inputs.probe != 'volume-check' && inputs.probe != 'host-relay'",
  "        with:",
  "          name: dev-probe-${{ github.run_id }}",
  "          path: ${{ runner.temp }}/probe",
  "          retention-days: 90",
  "          if-no-files-found: warn",
].join("\n");
// The trial of deleting an account: its page runs in browsers, so the command before it is the last on that machine with a
// secret; what is asked with DEV's token afterwards is a job of its own, which reads no file of the trial's.
export const DELETE_TRIAL_JOB = [
  "    if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master' && inputs.mode == 'dev-probe' && inputs.probe == 'delete-trial'",
  "    runs-on: ubuntu-24.04",
  "    timeout-minutes: 165",
  "    environment: dev",
  "    permissions:",
  "      contents: read",
  "    outputs:",
  "      closed: ${{ steps.trial.outputs.closed }}",
  "    steps:",
  "      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0",
  "        with:",
  "          ref: master",
  "          persist-credentials: false",
  "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0",
  "        with:",
  "          node-version: \"24.21.0\"",
  "      - name: signed in as the trial's three accounts",
  "        env:",
  "          DEV_AUTH_TOKEN: ${{ secrets.DEV_AUTH_TOKEN }}",
  "          TRIAL: ${{ inputs.probe_run }}",
  "        run: node web/cloud/sync/dev-trial-session.mjs open \"$RUNNER_TEMP/trial-sessions\"",
  "      - name: the trial",
  "        id: trial",
  "        env:",
  "          CHROME: google-chrome",
  "        timeout-minutes: 155",
  "        run: SESSIONS=\"$RUNNER_TEMP/trial-sessions\" node web/cloud/sync/dev-delete-trial.mjs",
  "      - name: signed out",
  "        if: always()",
  "        run: node web/cloud/sync/dev-trial-session.mjs close \"$RUNNER_TEMP/trial-sessions\"",
].join("\n");
export const DELETE_TRIAL_REFUSED_JOB = [
  "    needs: delete-trial",
  "    if: always() && github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master' && inputs.mode == 'dev-probe' && inputs.probe == 'delete-trial'",
  "    runs-on: ubuntu-24.04",
  "    timeout-minutes: 10",
  "    environment: dev",
  "    permissions:",
  "      contents: read",
  "    steps:",
  "      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0",
  "        with:",
  "          ref: master",
  "          persist-credentials: false",
  "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0",
  "        with:",
  "          node-version: \"24.21.0\"",
  "      - name: no closed account signs in again",
  "        env:",
  "          DEV_AUTH_TOKEN: ${{ secrets.DEV_AUTH_TOKEN }}",
  "          TRIAL: ${{ inputs.probe_run }}",
  "          CLOSED: ${{ needs.delete-trial.outputs.closed }}",
  "        run: node web/cloud/sync/dev-trial-session.mjs refused",
].join("\n");
// (the jobs that hold the DEV Worker token and install the cf CLI: never with install scripts)
const CREDENTIALED = ["deploy", "keys-dev", "pay-dev"];
export const NO_SECRET_ANYWHERE = /R2_(?:ENDPOINT|BUCKET|ACCESS_KEY_ID|SECRET_ACCESS_KEY)|publish-engine\.mjs/;

export function check(text, { enabled = false } = {}) {
  const problems = [];
  const fail = (m) => problems.push(m);
  const lines = text.split("\n");
  if (!/\npermissions: \{\}\n/.test(text)) fail("the workflow's permissions aren't {}");
  if (!/\nconcurrency:\n {2}group: cloud-dev\n {2}cancel-in-progress: false\n/.test(text)) fail("concurrency isn't group cloud-dev without cancelling");
  if (/^\s*(pull_request_target|workflow_run)\s*:/m.test(text)) fail("a pull_request_target or workflow_run trigger");
  // (the schedule is cloud-dev-tick.yml's (checkTick): a schedule event here could cancel a person's queued dispatch)
  if (/^ {2}schedule:/m.test(text)) fail("cloud-dev.yml has a schedule: the schedule is cloud-dev-tick.yml's, which dispatches only when no run is queued or running");
  // (the tick input reaches only plan's EVENT, as schedule: a tick run decides as a schedule event)
  const ticks = text.split("inputs.tick").length - 1;
  if (ticks !== 1 || !text.includes("          EVENT: ${{ inputs.tick && 'schedule' || github.event_name }}\n")) fail(`the input tick isn't used exactly once, as plan's EVENT: \${{ inputs.tick && 'schedule' || github.event_name }} (${ticks} uses)`);
  if (/actions\/cache|^\s+cache:/m.test(text)) fail("a cache");
  // (plan and build derive the release n from master's first-parent line: their checkout is the full history)
  // jobs, by their two-space names under jobs:
  const start = lines.indexOf("jobs:");
  if (start < 0) { fail("no jobs:"); return problems; }
  const jobs = {};
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[i]);
    if (m) { cur = m[1]; jobs[cur] = []; continue; }
    if (cur) jobs[cur].push([i + 1, lines[i]]);
  }
  for (const [name, body] of Object.entries(jobs)) {
    const t = body.map(([, l]) => l).join("\n");
    if (!/^ {4}permissions:/m.test(t)) fail(`job ${name} doesn't state its permissions`);
    if (!/^ {4}timeout-minutes: \d+/m.test(t)) fail(`job ${name} has no timeout`);
    const env = /^ {4}environment: (.*)$/m.exec(t)?.[1];
    if (["deploy", "token-check", "dev-probe", "delete-trial", "delete-trial-refused", "keys-dev", "pay-dev", "site-changes"].includes(name) ? env !== "dev" : env !== undefined) fail(`job ${name}'s environment is ${env}`);
    // (a page's code in a browser could have written any file of its machine: no secret in a step after it)
    const steps = t.split(/\n(?= {6}- )/), browser = steps.findIndex((x) => /^ {10}CHROME:|dev-delete-trial\.mjs|hostrelay\/smoke\.mjs/m.test(x));
    if (browser >= 0 && steps.slice(browser).some((x) => /\bsecrets\b/.test(x))) fail(`job ${name} has a secret in or after the step that runs a browser`);
    // (the release n comes from master's first-parent line: plan's and build's checkouts are the full history)
    if (["plan", "build"].includes(name)) for (const st of t.split(/\n(?= {6}- )/).filter((x) => /uses: actions\/checkout@/.test(x))) if (!/\n {10}fetch-depth: 0\n/.test(st + "\n")) fail(`job ${name} checks out without fetch-depth: 0`);
    if (name === "plan" && !/^ {4}if: inputs\.mode != 'token-check' && inputs\.mode != 'dev-probe'$/m.test(t)) fail("job plan runs in token-check or dev-probe mode (N-TC-1: if: inputs.mode != 'token-check' && inputs.mode != 'dev-probe')");
    if (name === "token-check") {
      const runs = [...t.matchAll(/^ {8}run: (.*)$/gm)].map((m) => m[1]);
      if (runs.length !== 1 || runs[0] !== "node web/cloud/deploy/token-check.mjs") fail(`job token-check runs ${JSON.stringify(runs)}, not exactly node web/cloud/deploy/token-check.mjs`);
      if (/^ {8}(?:- )?run: \|/m.test(t) || /^ {6}- run:/m.test(t)) fail("job token-check has a run: block");
    }
    // (this repository's checkouts: an actions/checkout whose with: block names no repository)
    const own = t.split(/\n(?= {6}- )/).filter((st) => /uses: actions\/checkout@/.test(st) && !/\n {10}repository: /.test(st)).length;
    if (own && !/^ {4}permissions:\n(?: {6}[a-z-]+: (?:read|write)\n)*? {6}contents: (?:read|write)$/m.test(t)) fail(`job ${name} checks out this repository without contents: read`);
    let checkouts = 0, persistOff = 0, inRun = false, runIndent = 0;
    for (const [n, l] of body) {
      const uses = /^\s+(?:- )?uses: ([^\s#]+)/.exec(l)?.[1];
      if (uses) {
        if (!/^[\w.-]+\/[\w.\/-]+@[0-9a-f]{40}$/.test(uses)) fail(`line ${n}: ${uses} isn't pinned by a full commit sha`);
        if (uses.startsWith("actions/checkout@")) checkouts++;
      }
      if (/^\s+persist-credentials: false\s*$/.test(l)) persistOff++;
      // (a run: script: its own line or a block under it)
      const r = /^(\s+)(?:- )?run: (\|)?(.*)$/.exec(l);
      if (r) { inRun = r[2] === "|"; runIndent = r[1].length; if (!inRun && /\$\{\{\s*(github\.event|inputs)\./.test(r[3])) fail(`line ${n}: an event or input expression inside a run: line`); if (/\$\{\{\s*secrets\./.test(r[3])) fail(`line ${n}: a secret in a run: line`); if (!inRun && CREDENTIALED.includes(name) && /npm ci(?! --ignore-scripts)/.test(r[3])) fail(`line ${n}: ${name}'s npm ci without --ignore-scripts`); continue; }
      if (inRun) {
        if (l.trim() && l.search(/\S/) <= runIndent) inRun = false;
        else {
          if (/\$\{\{\s*(github\.event|inputs)\./.test(l)) fail(`line ${n}: an event or input expression inside a run: script`);
          if (/\$\{\{\s*secrets\./.test(l)) fail(`line ${n}: a secret inside a run: script`);
          if (/npm ci(?! --ignore-scripts)/.test(l) && CREDENTIALED.includes(name)) fail(`line ${n}: ${name}'s npm ci without --ignore-scripts`);
          continue;
        }
      }
      const s = /\$\{\{\s*secrets\.([A-Z0-9_]+)\s*\}\}/.exec(l)?.[1];
      if (s) {
        if (!(SECRETS[name] ?? []).includes(s)) fail(`line ${n}: secret ${s} in job ${name}`);
        // (a step's env entries are indented 10 spaces: `      - name:` steps, `        env:`, `          KEY:`)
        if (!/^ {10}[A-Z0-9_]+: \$\{\{ secrets\.[A-Z0-9_]+ \}\}$/.test(l)) fail(`line ${n}: secret ${s} isn't a step's env entry`);
      }
    }
    if (checkouts !== persistOff) fail(`job ${name}: ${checkouts} checkouts, ${persistOff} with persist-credentials: false`);
  }
  for (const [job, names] of Object.entries(SECRETS)) for (const s of names) if (!text.includes(`secrets.${s} }}`)) fail(`secret ${s} isn't used (job ${job})`);
  if (NO_SECRET_ANYWHERE.test(text)) fail("an R2 credential or the engine publisher in the workflow (r3: it never publishes an engine)");
  const deployModes = text.split("inputs.mode == 'deploy'").length - 1, paired = text.split("(github.event_name == 'schedule' || inputs.mode == 'deploy')").length - 1;
  if (!/\n {10}name: release-\$\{\{ github\.run_id \}\}\n(?: {10}(?:[a-z-]+: .*|# .*|  .*)\n)*? {10}include-hidden-files: true\n/.test(text)) fail("the release artifact's upload doesn't keep hidden files (include-hidden-files: true)");
  // (census r3 §6, the coordinator's ruling: the compat gate runs in deploy, after the artifact's check and before anything is
  // published or deployed, with no `if:` and no continue-on-error on its step)
  const GATE = 'node web/cloud/deploy/gates.mjs compat https://dev.sagebrush.space --artifact "$RUNNER_TEMP/release"';
  const dj = (jobs.deploy ?? []).map(([, l]) => l);
  const at = (needle) => dj.findIndex((l) => l.includes(needle));
  const g = at(GATE);
  if (g < 0 || dj.filter((l) => l.includes(GATE)).length !== 1) fail("deploy doesn't run the compat gate exactly once");
  else {
    if (!(at("check-artifact.mjs") >= 0 && at("check-artifact.mjs") < g)) fail("the compat gate runs before the artifact's check");
    for (const later of ["engine-check.mjs https://dev.sagebrush.space \"$RUNNER_TEMP/release/engine/$E/manifest.json\" --present", "dev-state.mjs prior", "npx cf deploy"]) if (!(at(later) > g)) fail(`the compat gate doesn't run before ${later}`);
    // (r3 §1, §6: the engine's presence and DEV's prior state are checked before the deploy, the recovery after any failure)
    if (!(at("--present") < at("dev-state.mjs prior") && at("dev-state.mjs prior") < at("npx cf deploy"))) fail("the engine-present check and the prior state don't both run before cf deploy, in that order");
    if (!(at("dev-state.mjs recover") > at("npx cf deploy"))) fail("deploy has no recovery after cf deploy");
    // (SEC's H1, H2: the write-ahead attempt before cf deploy, which carries this run's own message)
    if (!(at("attempt.mjs start") > at("dev-state.mjs prior") && at("attempt.mjs start") < at("npx cf deploy"))) fail("no write-ahead attempt record between the prior state and cf deploy");
    if (!dj.some((l) => l.includes("npx cf deploy") && l.includes('--message "$AUTO_DEV_MESSAGE"'))) fail("cf deploy doesn't carry this run's message (--message \"$AUTO_DEV_MESSAGE\")");
    if (!/^ {6}AUTO_DEV_MESSAGE: auto-dev run \$\{\{ github\.run_id \}\} attempt \$\{\{ github\.run_attempt \}\}$/m.test(dj.join("\n"))) fail("deploy's AUTO_DEV_MESSAGE isn't exactly this run's");
    const rec = dj.findIndex((l) => l.includes("dev-state.mjs recover"));
    let rs = rec; while (rs > 0 && !/^ {6}- /.test(dj[rs])) rs--;
    if (!/^ {8}if: failure\(\) \|\| cancelled\(\)$/m.test(dj.slice(rs, rec).join("\n"))) fail("the recovery step doesn't run on failure() || cancelled()");
    let s = g; while (s > 0 && !/^ {6}- /.test(dj[s])) s--;
    let e = g + 1; while (e < dj.length && !/^ {6}- /.test(dj[e])) e++;
    const step = dj.slice(s, e).join("\n");
    if (/^ {8}if:/m.test(step) || /continue-on-error/.test(step)) fail("the compat gate's step can be skipped (if: or continue-on-error)");
  }
  // (adopt_run: one env entry of plan's decision step (the step named "the cycle's decision"), and the mode its gate
  // checks beside it; neither anywhere else)
  const ADOPT = "          ADOPT_RUN: ${{ inputs.adopt_run }}", MODE = "          MODE: ${{ inputs.mode }}";
  const pj = (jobs.plan ?? []).map(([, l]) => l), ds = pj.findIndex((l) => l === "      - name: the cycle's decision");
  let de = ds + 1; while (ds >= 0 && de < pj.length && !/^ {6}- /.test(pj[de]) && !/^ {4}\S/.test(pj[de])) de++;
  const decisionStep = ds < 0 ? [] : pj.slice(ds, de);
  if (lines.filter((l) => /inputs\.adopt_run\b|\bADOPT_RUN\b/.test(l)).length !== 1 || lines.filter((l) => /^\s+MODE:/.test(l)).length !== 1 || !decisionStep.includes(ADOPT) || !decisionStep.includes(MODE)) fail("adopt_run doesn't reach exactly plan's decision step (ADOPT_RUN, with MODE beside it, nowhere else)");
  // (ack_version: likewise one env entry of plan's decision step only; the decision carries it to dev-state.mjs prior)
  if (lines.filter((l) => /inputs\.ack_version\b|\bACK_VERSION\b/.test(l)).length !== 1 || !decisionStep.includes("          ACK_VERSION: ${{ inputs.ack_version }}")) fail("ack_version doesn't reach exactly plan's decision step (ACK_VERSION, nowhere else)");
  // (and its declaration: a dispatch input of type string whose default is empty, so a blank dispatch acknowledges nothing)
  const av = lines.flatMap((l, i) => (/^ {6}ack_version:$/.test(l) ? [i] : []));
  let ae = av[0] + 1; while (av.length === 1 && ae < lines.length && /^ {8}/.test(lines[ae])) ae++;
  const decl = av.length === 1 ? lines.slice(av[0] + 1, ae).filter((l) => !/^ {8}description: /.test(l)) : null;
  if (!decl || decl.join("\n") !== '        type: string\n        default: ""') fail('ack_version isn\'t declared once as a dispatch input, type string, default ""');
  if (!/^ {4}needs: \[plan, build\]$/m.test(dj.join("\n"))) fail("deploy doesn't need build (whose build-release.sh writes the release it gates)");
  // (DEV's D1 migrations: after the prior state and the write-ahead attempt, before cf deploy; migrations_applied
  // reaches only plan's decision (ACK) and this step (MIGRATIONS))
  for (const x of checkSiteChangesJob(jobs)) fail(x);
  for (const x of checkD1Step(dj, { mode: "dev", token: "CF_DEV_WORKER_TOKEN", input: "migrations_applied", after: ["npm ci --ignore-scripts", "dev-state.mjs prior", "attempt.mjs start"] })) fail(x);
  if (lines.filter((l) => /inputs\.migrations_applied\b/.test(l)).length !== 2 || !pj.includes("          ACK: ${{ inputs.migrations_applied }}")) fail("migrations_applied doesn't reach exactly plan's decision (ACK) and deploy's D1 migrations step (MIGRATIONS)");
  for (const x of [...checkKeysJob(jobs), ...checkPayJob(jobs)]) fail(x);
  // (the probe of DEV: its whole job, to the letter; its two inputs in its own steps only)
  for (const [name, exactly, as] of [["dev-probe", DEV_PROBE_JOB, "DEV_PROBE_JOB"], ["delete-trial", DELETE_TRIAL_JOB, "DELETE_TRIAL_JOB"], ["delete-trial-refused", DELETE_TRIAL_REFUSED_JOB, "DELETE_TRIAL_REFUSED_JOB"]])
    if ((jobs[name] ?? []).map(([, l]) => l).filter((l) => l.trim() && !/^ *#/.test(l)).join("\n") !== exactly) fail(`job ${name} isn't exactly ${as}`);
  // (on the whole text, comments too: Actions substitutes an expression in a run: script's comment as well)
  if (text.split("inputs.probe").length !== 22) fail("the inputs probe and probe_run are used outside dev-probe's steps and the trial's");
  if (text.split("'dev-probe'").length !== 5) fail("the mode dev-probe is named outside plan's, dev-probe's and the trial's two if:");
  // (an input by its own name only: inputs['probe_run'], inputs.*, toJSON(inputs) or the event itself would pass the rules above)
  if (/\binputs\s*\[|\binputs\s*\.\s*\*|\(\s*inputs\s*[,)]|\binputs\s*\}\}|\bgithub\s*(?:\[|\.\s*(?:event\b|\*))|\(\s*github\s*[,)]/.test(text)) fail("the inputs are used other than each by its name");
  for (const x of runnerPolicy(text, RUNNER_ALLOWED["cloud-dev.yml"])) fail(x);
  if (deployModes !== paired) fail(`${deployModes - paired} of ${deployModes} inputs.mode == 'deploy' tests don't also take a schedule event (github.event_name == 'schedule' || ...)`);
  return problems;
}

// A deploy job's D1 migrations step (d1-migrate.mjs, DEV's in cloud-dev.yml, PROD's in cloud-prod.yml): one step, after
// every step in `after` (npm ci's, ...) and before cf deploy, with no if: and no continue-on-error; the job's token only
// as CLOUDFLARE_API_TOKEN, with SCAN_NAMES: CLOUDFLARE_API_TOKEN; the input only as MIGRATIONS; and exactly the
// reviewed script (d1StepLines): set -o pipefail, echo d1-migrate to the step file, the plan in its mode, then for each
// phase (before, apply, after) every database in turn, so no database is changed unless all of them passed before;
// an empty input exits before any node call (an older commit, without d1-migrate.mjs, still promotes), and a commit
// without the script is refused when files are named; the lists against the full flat dir, apply against <db>-apply (only that
// database's named files, so cf can't apply an unnamed one) and not at all when the plan wrote no such dir; cf's stdout
// and stderr logged apart (only stdout is parsed), both scanned by scan-log.mjs before tail prints either; cf's failure
// an exit; then d1-migrate.mjs check of that phase on the stdout log, alone on its line, so nothing (|| true, ;) can
// swallow it: the pending check fails closed.  Nothing named, the plan has no database and the loop's
// `[ -f "$D/$db.id" ] || continue` skips every one: no cf call, no token use.  lines: the job's lines.
export const d1StepLines = (mode) => [
  "          set -o pipefail",
  '          echo d1-migrate > "$RUNNER_TEMP/step"',
  "          M=$(printf '%s' \"${MIGRATIONS:-}\" | tr -d '[:space:]')",
  '          if [ -z "$M" ] || [ "$M" = "[]" ]; then echo "no migrations named: D1 untouched"; exit 0; fi',
  '          [ -f web/cloud/deploy/d1-migrate.mjs ] || { echo "::error::d1-migrate.mjs is not in ${COMMIT:-the commit deployed}: promote a commit that has it"; exit 1; }',
  '          D="$RUNNER_TEMP/d1"',
  `          node web/cloud/deploy/d1-migrate.mjs plan --mode ${mode} "$D"`,
  "          for phase in before apply after; do",
  "            for db in share fleet; do",
  '              [ -f "$D/$db.id" ] || continue',
  '              id=$(cat "$D/$db.id")',
  '              verb=list; dir="$D/$db"',
  '              if [ "$phase" = apply ]; then',
  '                [ -d "$D/$db-apply" ] || continue',
  '                verb=apply; dir="$D/$db-apply"',
  "              fi",
  '              OUT="$D/$db-$phase.out"; ERR="$D/$db-$phase.err"',
  '              rc=0; (cd web/cloud/site && npx cf d1 migrations "$verb" "$id" --dir "$dir" < /dev/null) > "$OUT" 2> "$ERR" || rc=$?',
  '              node web/cloud/deploy/scan-log.mjs "$OUT" "$ERR"',
  '              tail -n 40 "$OUT" "$ERR"',
  '              [ "$rc" = 0 ] || exit "$rc"',
  '              node web/cloud/deploy/d1-migrate.mjs check "$D" "$db" "$phase" "$OUT"',
  "            done",
  "          done",
];
// The schedule's workflow, cloud-dev-tick.yml (#5685): its schedule on exactly when the switch is; no other trigger;
// permissions {} at the top and one job, tick, on a fixed GitHub-hosted image, whose only permission is actions: write;
// no action (no uses:), no checkout, no secret, no environment; and its one step reads cloud-dev.yml's runs and makes
// exactly one dispatch: cloud-dev.yml on master, mode deploy, tick true, nothing else.
export const TICK_DISPATCH = 'gh workflow run cloud-dev.yml --repo "$GITHUB_REPOSITORY" --ref master -f mode=deploy -f tick=true';
export function checkTick(text, { enabled = false } = {}) {
  const problems = [];
  const fail = (m) => problems.push(m);
  if (text === null) return enabled === true ? ["the switch is on, but there's no cloud-dev-tick.yml"] : [];
  // (a comment: after ASCII spaces or tabs only, as the shell has it (a line led by U+00A0 is a command); and no
  // expression in a run: script, its comments included: Actions substitutes ${{ }} before the shell runs, so a value
  // with a newline ends a comment's line and runs the rest (#5843).  A run: value is its line and every line after it
  // that is blank or indented past the run: key; a YAML comment outside one is dropped by the parser, never substituted.
  // A CR before the LF is YAML's line break (CRLF), not content.)
  const code = text.split("\n").filter((l) => !/^[ \t]*#/.test(l)).join("\n");
  const tl = text.split("\n"), inRun = [];
  for (let i = 0, k = -1; i < tl.length; i++) {
    const r = /^( *(?:- )?)run:/.exec(tl[i]);
    if (r) k = r[1].length;
    else if (k >= 0 && !/^[ \t]*\r?$/.test(tl[i]) && !tl[i].startsWith(" ".repeat(k + 1))) k = -1;
    if (k >= 0) inRun.push(tl[i]);
  }
  const others = inRun.filter((l) => /\$\{\{/.test(l));
  if (others.length) fail(`an expression in a run: script (Actions substitutes it into the script before the shell runs): ${JSON.stringify(others.map((l) => l.trim()))}`);
  const on = /\non:\n((?: {2}.*\n|\s*\n)+)/.exec(code)?.[1] ?? "";
  const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
  const scheduled = triggers.includes("schedule");
  if (scheduled && enabled !== true) fail("the schedule is on, but the switch is off (web/cloud/deploy/auto-dev.config.json)");
  if (!scheduled && enabled === true) fail("the switch is on (web/cloud/deploy/auto-dev.config.json), but the schedule is off");
  if (triggers.some((t) => t !== "schedule")) fail(`a trigger besides the schedule: ${triggers.join(", ")}`);
  if (!/\npermissions: \{\}\n/.test(code)) fail("the workflow's permissions aren't {}");
  const jobs = code.split("\njobs:\n")[1] ?? "";
  const names = [...jobs.matchAll(/^ {2}([a-z][a-z0-9-]*):\n/gm)].map((m) => m[1]);
  if (names.join() !== "tick") fail(`its jobs aren't exactly tick: ${names.join(", ") || "none"}`);
  if (!/\n {4}runs-on: ubuntu-\d\d\.\d\d\n/.test("\n" + jobs)) fail("tick doesn't run on a fixed GitHub-hosted image (runs-on: ubuntu-<version>)");
  const perms = /\n {4}permissions:\n((?: {6}.*\n)+)/.exec("\n" + jobs)?.[1] ?? "";
  if (perms !== "      actions: write\n") fail(`tick's permissions aren't exactly actions: write: ${JSON.stringify(perms)}`);
  if (/^\s+(?:- )?uses:/m.test(code)) fail("an action (uses:): the tick runs gh only");
  if (/secrets\./.test(code)) fail("a secret");
  if (/^\s+environment:/m.test(code)) fail("an environment");
  if (/\$\{\{\s*(?:github\.event|inputs)/.test(code)) fail("an event or input expression");
  // (the whole line: nothing appended, nothing before it)
  const dispatches = code.split("\n").filter((l) => /gh workflow run/.test(l));
  if (dispatches.length !== 1 || dispatches[0].replace(/^ +|[ \t]*\r?$/g, "") !== TICK_DISPATCH) fail(`the dispatch isn't exactly once, as the whole line: ${TICK_DISPATCH} (${JSON.stringify(dispatches.map((l) => l.trim()))})`);
  // (and the last line: only blank lines (ASCII spaces or tabs, and CRLF's CR: U+00A0 is a command to the shell) or
  // comments after it, so nothing runs after the dispatch and the step's status is the dispatch's; a line appended to its script, with or
  // without a final newline or after a whitespace line, stays in YAML's block scalar (#5843))
  const cl = code.split("\n"), after = cl.slice(cl.findIndex((l) => /gh workflow run/.test(l)) + 1).filter((l) => !/^[ \t]*\r?$/.test(l));
  if (dispatches.length && after.length) fail(`something after the dispatch, which must be the workflow's last line: ${JSON.stringify(after.map((l) => l.replace(/^[ \t]+/, "")))}`);
  if ((code.match(/gh workflow run/g) ?? []).length !== 1 || /gh api [^\n]*(?:-X|--method)\b/.test(code) || /\bgh (?:run|pr|issue|release|secret|variable|repo)\b/.test(code)) fail("a gh call besides reading cloud-dev.yml's runs and the one dispatch");
  if (!code.includes('gh api "repos/$GITHUB_REPOSITORY/actions/workflows/cloud-dev.yml/runs?status=$s&per_page=1" --jq .total_count') || !/for s in queued in_progress waiting requested pending; do/.test(code)) fail("tick doesn't read cloud-dev.yml's runs in every active status (queued in_progress waiting requested pending) before it dispatches");
  return problems;
}

// The site's list of deploys (site-changes.mjs), fail-safe in both workflows: it runs only once the deploy is recorded,
// its failure is never the deploy's, and its step runs that script alone.  DEV: a job of its own that nothing needs.
// PROD: the step right after the record's in the approved deploy job (a second job would ask for a second approval).
export const siteChangesStep = (mode, token) => [...(mode === "prod" ? ["        continue-on-error: true", "        timeout-minutes: 5"] : []), "        env:", `          CLOUDFLARE_API_TOKEN: \${{ secrets.${token} }}`,
  "          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}", "          GITHUB_TOKEN: ${{ github.token }}", "          REPO: ${{ github.repository }}", `        run: node web/cloud/deploy/site-changes.mjs ${mode}`];
// (PROD's record, exactly: nothing may skip it or let the job go on without it, and "recorded" is said only after it)
const RECORD_STEP = ["      - name: record the deploy", "        env:", "          GITHUB_TOKEN: ${{ github.token }}", "          REPO: ${{ github.repository }}", "          RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}",
  "          RECORD_ENV: prod-site", "          COMMIT: ${{ inputs.commit }}", "          DEV_RUN: ${{ needs.evidence.outputs.dev_run }}", "        run: |", ...['echo record-success > "$RUNNER_TEMP/step"', 'node web/cloud/deploy/prod.mjs payload "$RUNNER_TEMP/release" "$DEV_RUN" "${{ github.run_id }}" > "$RUNNER_TEMP/payload.json"',
  'node web/cloud/deploy/record.mjs success "$COMMIT" "$RUNNER_TEMP/payload.json" "deployed to PROD by run ${{ github.run_id }}"', 'echo recorded > "$RUNNER_TEMP/step"'].map((l) => " ".repeat(10) + l)];
// (DEV's whole job, exactly: a step before the script's own could change the script that then runs beside the token)
export const siteChangesJob = () => ["    needs: [plan, deploy]", "    if: needs.deploy.result == 'success'", "    continue-on-error: true", "    runs-on: ubuntu-24.04", "    timeout-minutes: 5", "    environment: dev",
  "    permissions:", "      contents: read", "      deployments: read", "    steps:",
  "      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0", "        with:", "          ref: ${{ needs.plan.outputs.main }}", "          persist-credentials: false",
  "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0", "        with:", '          node-version: "24.21.0"',
  "      - name: the deploys the site's list doesn't have yet", ...siteChangesStep("dev", "CF_DEV_WORKER_TOKEN")];
export function checkSiteChangesJob(jobs) {
  const problems = [], fail = (m) => problems.push(m);
  for (const [name, body] of Object.entries(jobs)) {
    let needs = false;
    for (const [n, l] of body) {
      if (name !== "site-changes" && !/^\s*#/.test(l) && /site-changes\.mjs/.test(l)) fail(`line ${n}: job ${name} runs site-changes.mjs, which runs only in its own job`);
      // (needs: on its line, or a list under it)
      if (/^ {4}\S/.test(l)) needs = /^ {4}needs:/.test(l);
      if (needs && !/^\s*#/.test(l) && /\bsite-changes\b/.test(l)) fail(`line ${n}: job ${name} needs site-changes: nothing may wait on the list`);
    }
  }
  if (!jobs["site-changes"]) return [...problems, "no site-changes job"];
  const lines = jobs["site-changes"].map(([, l]) => l).filter((l) => l.trim() && !/^ {2}#/.test(l)), want = siteChangesJob();
  const at = want.findIndex((l, i) => l !== lines[i]);
  if (at >= 0 || lines.length !== want.length) fail(`job site-changes isn't exactly the reviewed one, from ${JSON.stringify(at < 0 ? lines[want.length] : lines[at] ?? null)}`);
  return problems;
}

export function checkD1Step(lines, { mode, token, input, after }) {
  const problems = [];
  const fail = (m) => problems.push(m);
  const steps = [];
  for (const l of lines) {
    if (/^ {6}- /.test(l)) steps.push([l]);
    else if (steps.length && !/^ {0,4}\S/.test(l)) steps.at(-1).push(l);
  }
  const stepOf = (needle) => steps.findIndex((st) => st.some((l) => l.includes(needle)));
  const d1 = stepOf(`d1-migrate.mjs plan --mode ${mode} `);
  if (d1 < 0) return [`the deploy job has no D1 migrations step (d1-migrate.mjs plan --mode ${mode})`];
  if (steps.filter((st) => st.some((l) => /d1-migrate\.mjs|cf d1 /.test(l))).length !== 1) fail("d1-migrate.mjs or cf d1 runs outside the one D1 migrations step");
  for (const a of after) { const i = stepOf(a); if (!(i >= 0 && i < d1)) fail(`the D1 migrations step doesn't run after ${a}`); }
  if (!(stepOf("npx cf deploy") > d1)) fail("the D1 migrations step doesn't run before cf deploy");
  const st = steps[d1];
  if (st.some((l) => /^ {8}if:/.test(l) || /continue-on-error/.test(l))) fail("the D1 migrations step can be skipped (if: or continue-on-error)");
  if (!st.includes(`          CLOUDFLARE_API_TOKEN: \${{ secrets.${token} }}`)) fail(`the D1 migrations step doesn't hold ${token} as CLOUDFLARE_API_TOKEN`);
  const secrets = st.filter((l) => /secrets\./.test(l));
  if (secrets.length !== 1) fail(`the D1 migrations step holds ${secrets.length} secrets, not only ${token}`);
  if (!st.includes("          SCAN_NAMES: CLOUDFLARE_API_TOKEN")) fail("the D1 migrations step has no SCAN_NAMES: CLOUDFLARE_API_TOKEN");
  if (!st.includes(`          MIGRATIONS: \${{ inputs.${input} }}`)) fail(`the D1 migrations step doesn't take the input ${input} as MIGRATIONS`);
  const ri = st.indexOf("        run: |");
  const script = ri < 0 ? [] : st.slice(ri + 1);
  while (script.length && !script.at(-1).trim()) script.pop();
  const want = d1StepLines(mode);
  if (JSON.stringify(script) !== JSON.stringify(want)) {
    fail("the D1 migrations step's script isn't exactly the reviewed one (d1StepLines: every cf output scanned before it is printed, and the pending check failing closed)");
    const at = (needle) => script.findIndex((l) => l.includes(needle));
    const scan = script.indexOf('              node web/cloud/deploy/scan-log.mjs "$OUT" "$ERR"');
    if (scan < 0 || !(scan < at("tail -n 40"))) fail("the D1 migrations step prints cf's logs before scan-log.mjs scans both (stdout and stderr)");
    const cf = script.filter((l) => l.includes("npx cf d1 migrations"));
    if (cf.length !== 1 || cf[0] !== want.find((l) => l.includes("npx cf d1 migrations"))) fail("the D1 migrations step's cf call isn't the reviewed one: stdout and stderr logged apart (no 2>&1), --dir \"$dir\"");
    if (!script.includes('                verb=apply; dir="$D/$db-apply"') || !script.includes('                [ -d "$D/$db-apply" ] || continue') || script.filter((l) => /verb=apply/.test(l)).length !== 1) fail("the D1 migrations step's apply doesn't use only <db>-apply (the named files), skipped when the plan wrote none");
    const guard = script.indexOf('              [ -f "$D/$db.id" ] || continue');
    if (guard < 0 || !(guard < at("npx cf d1 migrations"))) fail("the D1 migrations step doesn't skip each database the plan didn't write before any cf call (nothing named: no cf call, no token use)");
    // (an empty input: done before any node call, so an older commit without d1-migrate.mjs still promotes; files named
    // and the script missing: a clear refusal before it is called)
    const skip = script.indexOf(want[3]), firstNode = script.findIndex((l) => /(^|[\s;(&|])node /.test(l));
    if (skip < 0 || script.indexOf(want[2]) < 0 || !(script.indexOf(want[2]) < skip) || !(skip < firstNode)) fail("the D1 migrations step's empty-input skip doesn't come before any node call (an older commit has no d1-migrate.mjs)");
    const present = script.indexOf(want[4]);
    if (present < 0 || !(present < at("d1-migrate.mjs plan"))) fail("the D1 migrations step doesn't refuse a commit without d1-migrate.mjs before calling it");
    // (every database's before check, then the applies, then every after: the phase loop outside the database loop)
    if (!(at("for phase in before apply after; do") >= 0 && at("for phase in before apply after; do") < at("for db in share fleet; do"))) fail("the D1 migrations step doesn't preflight every database before any apply (for phase outside for db)");
    const chk = script.filter((l) => l.includes("d1-migrate.mjs check"));
    if (chk.length !== 1 || chk[0] !== want.at(-3)) fail("the D1 migrations step's pending check doesn't fail closed (d1-migrate.mjs check, alone on its line)");
  }
  if (st.some((l) => /\$\{?CLOUDFLARE_API_TOKEN\b/.test(l))) fail("the D1 migrations step's script names $CLOUDFLARE_API_TOKEN");
  return problems;
}

// The PROD deploy workflow's credential rules (.github/workflows/cloud-prod.yml), checked on its text:
//   - permissions: {}; concurrency group cloud-prod, never cancelling; workflow_dispatch its only trigger; only the
//     deploy job has an environment, and it's prod;
//   - each secret (PROD_SECRETS) exactly twice in the workflow, as CLOUDFLARE_API_TOKEN in the env of steps of the deploy
//     job: CF_PROD_WORKER_TOKEN in cf deploy's and in the settings' look (prodLookStep, line for line, right before the D1
//     migrations), CF_PROD_D1_TOKEN in the D1 migrations step's and the list of deploys'; no other secret;
//   - PAST_STRICT_ONCE in three lines alone, comments aside: the deploy job's env (empty or a whole commit) and the two
//     steps' comparisons;
//   - the input migrations (a string, default "") reaches only the D1 migrations step, as MIGRATIONS;
//   - the D1 migrations step (checkD1Step, mode prod): after the artifact's check and the cf CLI's npm ci, before cf
//     deploy, never skipped, SCAN_NAMES beside the token, exactly the reviewed script (nothing named: no cf call, no
//     token use, PROD's D1 unchecked; files named: the pending check runs and fails closed).
// (the look at PROD's settings: reads with the Worker token by one script of the workflow's own commit, its sum checked; the
// same sum stands in cf deploy's step.  Nothing else runs in it, and nothing of the promoted commit)
export const prodLookStep = (sum) => ["      - name: PROD's settings read and compared, before anything changes (only for the one commit named; writes nothing)", "        env:",
  "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_PROD_WORKER_TOKEN }}", "          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}", "          COMMIT: ${{ inputs.commit }}", "        run: |",
  ...['if [ -z "$PAST_STRICT_ONCE" ] || [ "$PAST_STRICT_ONCE" != "$COMMIT" ]; then exit 0; fi', 'echo "settings-look (nothing was changed)" > "$RUNNER_TEMP/step"', "CHECK=.workflow/web/cloud/deploy/prod-settings.mjs",
    `echo "${sum}  $CHECK" | sha256sum -c -`, 'node "$CHECK" look "$RUNNER_TEMP/release"'].map((l) => " ".repeat(10) + l)];
export const PROD_SECRETS = { CF_PROD_WORKER_TOKEN: "npx cf deploy --prebuilt", CF_PROD_D1_TOKEN: "d1-migrate.mjs plan --mode prod" };
export function checkProd(text) {
  const problems = [];
  const fail = (m) => problems.push(m);
  const lines = text.split("\n");
  if (!/\npermissions: \{\}\n/.test(text)) fail("the workflow's permissions aren't {}");
  if (!/\nconcurrency:\n {2}group: cloud-prod\n {2}cancel-in-progress: false\n/.test(text)) fail("concurrency isn't group cloud-prod without cancelling");
  if (/^ {2}(?!workflow_dispatch:)[a-z_]+:\s*$/m.test(text.slice(0, text.indexOf("\npermissions:")))) fail("a trigger other than workflow_dispatch");
  if (/^\s*(pull_request_target|workflow_run)\s*:/m.test(text)) fail("a pull_request_target or workflow_run trigger");
  if (!/\n {6}migrations:\n {8}description: "[^"\n]+"\n {8}type: string\n {8}default: ""\n/.test(text)) fail('no input migrations (a string, default "")');
  const start = lines.indexOf("jobs:");
  if (start < 0) return [...problems, "no jobs:"];
  const jobs = {};
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[i]);
    if (m) { cur = m[1]; jobs[cur] = []; continue; }
    if (cur) jobs[cur].push(lines[i]);
  }
  for (const [name, body] of Object.entries(jobs)) {
    const env = body.map((l) => /^ {4}environment: (.*)$/.exec(l)?.[1]).find((x) => x !== undefined);
    if (name === "deploy" ? env !== "prod" : env !== undefined) fail(`job ${name}'s environment is ${env}`);
  }
  const dj = jobs.deploy ?? [];
  if (!dj.length) return [...problems, "no deploy job"];
  const steps = [];
  for (const l of dj) {
    if (/^ {6}- /.test(l)) steps.push([l]);
    else if (steps.length && !/^ {0,4}\S/.test(l)) steps.at(-1).push(l);
  }
  for (const [i, l] of lines.entries()) for (const m of l.matchAll(/secrets\s*[.[]\s*['"]?([A-Za-z0-9_]+)/g)) if (!(m[1] in PROD_SECRETS)) fail(`line ${i + 1}: secret ${m[1]}, not one of ${Object.keys(PROD_SECRETS).join(", ")}`);
  // (the list of deploys: the one other step with the D1 token, after the record's, exactly as reviewed)
  const list = steps.findIndex((st) => st.some((l) => l.includes("site-changes.mjs"))), rec = steps.findIndex((st) => st.some((l) => l.includes("record.mjs success")));
  // (the record's step ends by saying that it is recorded, and the failure's does nothing once it says so: a run cancelled
  // while the list is written would otherwise record a deploy that succeeded as failed)
  const code = (st) => (st ?? []).filter((l) => l.trim() && !/^\s*#/.test(l)), failed = steps.findIndex((st) => st.some((l) => l.includes("record.mjs failure"))), run = code(steps[failed]);
  const recorded = code(steps[rec]);
  if (recorded.at(-1) !== '          echo recorded > "$RUNNER_TEMP/step"') fail("the record's step doesn't end by marking the deploy recorded");
  if (JSON.stringify(recorded) !== JSON.stringify(RECORD_STEP)) fail("the record's step isn't exactly the reviewed lines");
  if (steps.filter((st) => st.some((l) => l.includes("record.mjs failure"))).length !== 1) fail("not exactly one step records a failure");
  const g = run.indexOf('          STEP=$(cat "$RUNNER_TEMP/step" 2>/dev/null || echo setup)');
  if (g < 1 || run[g - 1] !== "        run: |" || run[g + 1] !== '          if [ "$STEP" = recorded ]; then echo "the deploy is recorded: nothing to note"; exit 0; fi') fail("the failure's step doesn't start by stopping when the deploy is recorded");
  if (list >= 0 && !steps[list][0].startsWith("      - name: the site's list of deploys (")) fail("the site's list of deploys isn't exactly the reviewed step: its first line isn't its name");
  if (list < 0 || list !== rec + 1 || rec < 0 || JSON.stringify(steps[list].slice(1).filter((l) => l.trim())) !== JSON.stringify(siteChangesStep("prod", "CF_PROD_D1_TOKEN")) || lines.filter((l) => l.includes("site-changes.mjs")).length !== 1) fail("the site's list of deploys isn't exactly the reviewed step, right after the deploy's record");
  const sums = lines.map((l) => /^ +echo "([0-9a-f]{64}) {2}\$CHECK" \| sha256sum -c -$/.exec(l)?.[1]).filter(Boolean), look = steps.findIndex((st) => st.some((l) => / look /.test(l) && l.includes("$CHECK")));
  if (sums.length !== 2 || sums[0] !== sums[1]) fail("prod-settings.mjs's sum isn't checked exactly twice, the same");
  if (look < 0 || JSON.stringify(steps[look].filter((l) => l.trim())) !== JSON.stringify(prodLookStep(sums[0])) || !steps[look + 1]?.some((l) => l.includes(PROD_SECRETS.CF_PROD_D1_TOKEN))) fail("the look at PROD's settings isn't exactly the reviewed step, right before the D1 migrations");
  // (every line outside comments that holds the word, however it's written: "KEY":, 'KEY':, a write to $GITHUB_ENV)
  const once = lines.filter((l) => /PAST_STRICT_ONCE/i.test(l) && !/^\s*#/.test(l)), head = dj.slice(0, dj.indexOf("    steps:"));
  if (once.length !== 3 || !/^ {6}PAST_STRICT_ONCE: "([0-9a-f]{40})?"$/.test(once[0]) || !head.includes(once[0]) || once[1] !== prodLookStep("")[6] || once[2] !== '          if [ -n "$PAST_STRICT_ONCE" ] && [ "$PAST_STRICT_ONCE" = "$COMMIT" ]; then') fail("PAST_STRICT_ONCE isn't exactly in its three lines: once in the deploy job's env, empty or a whole commit, and in the two steps' comparisons");
  for (const [s, marker] of Object.entries(PROD_SECRETS)) {
    const n = lines.filter((l) => new RegExp(`secrets\\s*[.[]\\s*['"]?${s}\\b`).test(l)).length;
    const at = steps.findIndex((st) => st.some((l) => l.includes(marker)));
    if (n !== 2 || at < 0 || !steps[at].includes(`          CLOUDFLARE_API_TOKEN: \${{ secrets.${s} }}`)) fail(`secret ${s} isn't exactly twice (${s === "CF_PROD_D1_TOKEN" ? "the D1 migrations and the site's list of deploys" : "the look at PROD's settings and cf deploy"}) in the workflow, as CLOUDFLARE_API_TOKEN in the env of the deploy job's step that runs ${marker}`);
  }
  if (lines.filter((l) => /inputs\.migrations\b/.test(l)).length !== 1) fail("the input migrations doesn't reach exactly the D1 migrations step, as MIGRATIONS");
  for (const x of checkD1Step(dj, { mode: "prod", token: "CF_PROD_D1_TOKEN", input: "migrations", after: ["check-artifact.mjs", "npm ci --ignore-scripts"] })) fail(x);
  return problems;
}

// The keys Worker's job (keys-dev): FAIL-SAFE, after the site's deploy (DEV only, after the site's deploy has fully
// finished and been verified; a keys failure never blocks the site's deploy, never triggers its rollback or a halt,
// never makes its record a failure, and never stops a future cycle).  jobs: { name: [[line, text]] }.
//   - only after the site's deploy job SUCCEEDED (deployed, read back, checked, recorded): needs it, and runs exactly
//     when its result is success; and no job needs keys-dev, so nothing waits on it or reads its outcome;
//   - the job and each of its steps continue on error, so no keys step can fail the job, let alone the run;
//   - it never records, recovers, rolls back or halts: none of record.mjs, attempt.mjs, payload.mjs, issue.mjs,
//     dev-state.mjs, publish-engine.mjs; no failure() or cancelled() step;
//   - its cf deploy is --prebuilt --mode dev of the artifact's keys-dev/output, with no --secrets-file;
//   - no other job names the keys Worker (keys-dev.mjs, keys-dev/, sagebrush-keys): a keys step in the site's deploy
//     job, before or after its checks, is refused.
// The payments Worker's job (pay-dev) is held to the same; and its own token (CF_DEV_PAY_TOKEN) stands exactly twice, as
// CLOUDFLARE_API_TOKEN in the env of its cf deploy's step and of its read-back's (elsewhere: SECRETS, guardEnvironments).
export const checkKeysJob = (jobs) => checkSafeJob(jobs, "keys-dev", "the keys Worker", /keys-dev\.mjs|keys-dev\/|sagebrush-keys|keys-deploy\.log/);
export function checkPayJob(jobs) {
  const problems = checkSafeJob(jobs, "pay-dev", "the payments Worker", /pay-dev\.mjs|pay-dev\/|sagebrush-pay|pay-deploy\.log/);
  const steps = [[]], LINE = "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_PAY_TOKEN }}";
  for (const [, l] of jobs["pay-dev"] ?? []) if (/^ {6}- /.test(l)) steps.push([l]); else steps.at(-1).push(l);
  const at = steps.filter((st) => st.some((l) => /secrets\s*[.[]/.test(l)));
  const right = (st, runs) => st?.filter((l) => /secrets\s*[.[]/.test(l)).join("\n") === LINE && st.some((l) => l.includes(runs));
  if (at.length !== 2 || !right(at[0], "deploy --prebuilt --mode dev") || !right(at[1], "pay-dev.mjs readback")) problems.push("job pay-dev doesn't have its token exactly twice, as CLOUDFLARE_API_TOKEN of cf deploy's step and of the read-back's");
  return problems;
}
function checkSafeJob(jobs, job, what, mark) {
  const problems = [];
  const fail = (m) => problems.push(m);
  for (const [name, body] of Object.entries(jobs)) {
    if (name === job) continue;
    for (const [n, l] of body) {
      if (mark.test(l)) fail(`line ${n}: job ${name} names ${what}: its steps run only in ${job}, after the site's deploy succeeded`);
      if ((/^ {4}needs:/.test(l) && l.includes(job))) fail(`line ${n}: job ${name} needs ${job}: nothing may wait on ${what}`);
    }
  }
  const kb = jobs[job];
  if (!kb) return [...problems, `no ${job} job (${what}'s fail-safe DEV deploy)`];
  const lines = kb.map(([, l]) => l);
  const t = lines.join("\n");
  if (!/^ {4}needs: \[plan, build, deploy\]$/m.test(t)) fail(`job ${job} doesn't need exactly [plan, build, deploy]: it runs only after the site's deploy`);
  const ifs = lines.filter((l) => /^ {4}if:/.test(l));
  if (ifs.length !== 1 || ifs[0] !== "    if: needs.deploy.result == 'success'") fail(`job ${job}'s if: is ${JSON.stringify(ifs)}, not exactly needs.deploy.result == 'success' (only after the site's deploy, read-back and checks all passed)`);
  if (!/^ {4}continue-on-error: true$/m.test(t)) fail(`job ${job} doesn't continue on error: its failure would fail the run`);
  if (!/^ {4}timeout-minutes: \d+$/m.test(t)) fail(`job ${job} has no timeout`);
  // (its steps: from each `      - ` to the next)
  const si = lines.findIndex((l) => /^ {4}steps:$/.test(l));
  const steps = [];
  for (let i = si + 1; si >= 0 && i < lines.length; i++) {
    if (/^ {6}- /.test(lines[i])) steps.push([lines[i]]);
    else if (steps.length && (/^ {7,}\S/.test(lines[i]) || !lines[i].trim())) steps.at(-1).push(lines[i]);
    else if (lines[i].trim() && !/^\s*#/.test(lines[i])) break;
  }
  if (!steps.length) fail(`job ${job} has no steps`);
  for (const st of steps) {
    const head = st[0].trim().slice(2, 90);
    if (!st.some((l) => l === "        continue-on-error: true")) fail(`job ${job}'s step "${head}" doesn't continue on error: it could fail the job`);
    if (st.some((l) => /^ {8}if:.*\b(?:failure|cancelled)\(\)/.test(l))) fail(`job ${job}'s step "${head}" runs on failure() or cancelled(): it has nothing to recover`);
  }
  if (/record\.mjs|attempt\.mjs|payload\.mjs|issue\.mjs|dev-state\.mjs|publish-engine\.mjs|rollback/.test(t)) fail(`job ${job} records, recovers or rolls back: ${what} never touches the site's record, recovery or halt`);
  const cf = lines.filter((l) => !/^ {6}- name:/.test(l) && /\bcf"? deploy\b/.test(l));
  if (cf.length !== 1 || !/ deploy --prebuilt --mode dev --message "\$AUTO_DEV_MESSAGE"\)/.test(cf[0]) || !t.includes(`release/${job}/output`)) fail(`job ${job} doesn't run exactly one cf deploy --prebuilt --mode dev (with this run's message) of the artifact's ${job}/output`);
  if (/--secrets-file/.test(t)) fail(`job ${job} deploys with a secrets file: ${what} has no secret`);
  return problems;
}

// keys-dev.mjs reads and reports only: it never rolls back, reads the site's secrets, writes a record, or opens an issue
// (a keys failure is a line on the issue already open: note(..., open: false))
export function checkKeysScript(src, name = "keys-dev.mjs") {
  const problems = [];
  if (/rollbackTo|secretNames|recover\(|writeRecord|records\.mjs|attempt\.mjs|payload\.mjs/.test(src)) problems.push(`${name} rolls back, reads secrets or writes a record`);
  // (each call on one line, as keys-dev.mjs writes it)
  const notes = src.split("\n").filter((l) => /\bnote\(\{/.test(l));
  if (notes.some((l) => !/\bopen: false\b/.test(l))) problems.push(`${name} may open an auto-dev issue (note without open: false)`);
  if (/["'`](?:POST|PUT|PATCH|DELETE)["'`]/.test(src)) problems.push(`${name} names a write method`);
  return problems;
}

// The jobs that may leave GitHub's hosted image (vars.CI_RUNNER: the repository's own runners, shared): only these, and
// only while they hold nothing (runnerPolicy).  Every other job stays on a fixed ubuntu-<version> image.
export const RUNNER_ALLOWED = {
  "cloud-dev.yml": ["plan", "build", "rehearse"],
  "cloud-selfhost.yml": ["compare"],
};
const HOSTED = /^ubuntu-[0-9.]+$/;
export function runnerPolicy(text, allowed) {
  const problems = [];
  const fail = (m) => problems.push(m);
  const lines = text.split("\n");
  const start = lines.indexOf("jobs:");
  if (start < 0) return ["no jobs:"];
  const jobs = {};
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(lines[i]);
    if (m) { cur = m[1]; jobs[cur] = []; continue; }
    if (/^\S/.test(lines[i])) cur = null;
    if (cur) jobs[cur].push(lines[i]);
  }
  for (const a of allowed) if (!jobs[a]) fail(`job ${a}, allowed off the hosted image, isn't in the workflow`);
  // (a YAML comment: a # at the start or after whitespace, to the end of the line)
  const strip = (l) => l.replace(/(^|\s)#.*$/, "").replace(/\s+$/, "");
  for (const [name, raw] of Object.entries(jobs)) {
    const b = raw.map(strip);
    const runs = b.filter((l) => /^ {4}runs-on\s*:/.test(l)).map((l) => l.replace(/^ {4}runs-on\s*:\s*/, ""));
    if (runs.length !== 1) { fail(`job ${name} has ${runs.length} runs-on lines, not one`); continue; }
    if (HOSTED.test(runs[0])) continue;
    if (!allowed.includes(name)) { fail(`job ${name} runs on ${runs[0] || "a list"}: only ${allowed.join(", ")} may leave a fixed GitHub-hosted image`); continue; }
    // (allowed off the hosted image: it holds nothing)
    if (b.some((l) => /^ {4}environment\s*:/.test(l))) fail(`job ${name} runs off the hosted image with an environment`);
    if (raw.some((l) => /secrets\s*[.[]/.test(l))) fail(`job ${name} runs off the hosted image and names a secret`);
    if (b.some((l) => /(?:^|[\s;&|(])(?:sudo|docker)\b|^ {4}(?:services|container)\s*:/.test(l))) fail(`job ${name} runs off the hosted image and uses sudo, docker, a service or a container`);
    const pi = b.findIndex((l) => /^ {4}permissions\s*:/.test(l));
    if (pi < 0) { fail(`job ${name} runs off the hosted image without stating its permissions`); continue; }
    const inline = b[pi].replace(/^ {4}permissions\s*:\s*/, "");
    if (inline) { if (inline !== "{}" && inline !== "read-all") fail(`job ${name} runs off the hosted image with permissions: ${inline}`); continue; }
    let n = 0;
    for (let k = pi + 1; k < b.length; k++) {
      const l = b[k];
      if (!l.trim()) continue;
      if (/^ {0,4}\S/.test(l)) break;
      n++;
      if (!/^ {6}[a-z-]+:\s*(?:read|none)$/.test(l)) fail(`job ${name} runs off the hosted image with a permission that isn't read or none: ${l.trim()}`);
    }
    if (!n) fail(`job ${name} runs off the hosted image with an empty permissions block`);
  }
  return problems;
}

// The DEV rollback workflow, cloud-dev-rollback.yml (Dec 9 2026), checked on its text:
//   - workflow_dispatch its only trigger, with exactly the inputs worker (a choice of exactly the two DEV Workers),
//     version and reason (required strings); permissions: {}; cloud-dev.yml's own concurrency group, never cancelling;
//   - its jobs exactly rollback and record, each on master only (if: on github.ref), on a fixed GitHub-hosted image;
//   - rollback: Environment dev, permissions exactly contents: read; the DEV Worker token exactly once, as
//     CLOUDFLARE_API_TOKEN in the env of the step that runs dev-rollback.mjs roll, after a step that runs its validate;
//   - record: no environment and no secret; permissions exactly contents: read and issues: write; runs after rollback
//     whatever its outcome, and runs only dev-rollback.mjs report;
//   - every input only in a step's env (never a run: line), every action pinned by a full sha, every checkout with
//     persist-credentials: false, no cache.
export const ROLLBACK_WORKERS = ["sagebrush-site-dev", "sagebrush-keys-dev"];
export function checkRollback(text) {
  const problems = [];
  const fail = (m) => problems.push(m);
  const lines = text.split("\n");
  const code = lines.filter((l) => !/^\s*#/.test(l)).join("\n");
  const on = /\non:\n((?: {2}.*\n|\s*\n)+)/.exec(code)?.[1] ?? "";
  const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
  if (triggers.join() !== "workflow_dispatch") fail(`its triggers aren't exactly workflow_dispatch: ${triggers.join(", ") || "none"}`);
  const inputs = [...on.matchAll(/^ {6}([a-z_]+):$/gm)].map((m) => m[1]);
  if (inputs.join() !== "worker,version,reason") fail(`its inputs aren't exactly worker, version, reason: ${inputs.join(", ")}`);
  const input = (n) => /^ {6}[a-z_]+:\n((?: {8}.*\n)+)/m.exec(on.slice(on.search(new RegExp(`^ {6}${n}:$`, "m"))))?.[1] ?? "";
  if (!input("worker").includes("        type: choice\n") || !input("worker").includes(`        options: [${ROLLBACK_WORKERS.join(", ")}]\n`)) fail(`the input worker isn't a choice of exactly ${ROLLBACK_WORKERS.join(", ")}`);
  for (const n of ["worker", "version", "reason"]) if (!input(n).includes("        required: true\n")) fail(`the input ${n} isn't required`);
  for (const n of ["version", "reason"]) if (!input(n).includes("        type: string\n")) fail(`the input ${n} isn't a string`);
  if (!/\npermissions: \{\}\n/.test(code)) fail("the workflow's permissions aren't {}");
  if (!/\nconcurrency:\n {2}group: cloud-dev\n {2}cancel-in-progress: false\n/.test(code)) fail("concurrency isn't cloud-dev.yml's group cloud-dev without cancelling");
  if (/actions\/cache|^\s+cache:/m.test(code)) fail("a cache");
  const start = lines.indexOf("jobs:");
  if (start < 0) return [...problems, "no jobs:"];
  const jobs = {};
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[i]);
    if (m) { cur = m[1]; jobs[cur] = []; continue; }
    if (cur && !/^\s*#/.test(lines[i])) jobs[cur].push([i + 1, lines[i]]);
  }
  if (Object.keys(jobs).join() !== "rollback,record") return [...problems, `its jobs aren't exactly rollback, record: ${Object.keys(jobs).join(", ")}`];
  const SECRET = "          CLOUDFLARE_API_TOKEN: ${{ secrets.CF_DEV_WORKER_TOKEN }}";
  for (const [name, body] of Object.entries(jobs)) {
    const b = body.map(([, l]) => l);
    const t = b.join("\n");
    const ifs = b.filter((l) => /^ {4}if:/.test(l));
    const wantIf = name === "rollback" ? "    if: github.ref == 'refs/heads/master'" : "    if: always() && github.ref == 'refs/heads/master'";
    if (ifs.length !== 1 || ifs[0] !== wantIf) fail(`job ${name}'s if: is ${JSON.stringify(ifs)}, not exactly ${wantIf.trim()}`);
    if (!/^ {4}runs-on: ubuntu-\d\d\.\d\d$/m.test(t)) fail(`job ${name} doesn't run on a fixed GitHub-hosted image (runs-on: ubuntu-<version>)`);
    if (!/^ {4}timeout-minutes: \d+$/m.test(t)) fail(`job ${name} has no timeout`);
    const env = b.map((l) => /^ {4}environment: (.*)$/.exec(l)?.[1]).filter((x) => x !== undefined);
    if (name === "rollback" ? env.join() !== "dev" : env.length) fail(`job ${name}'s environment is ${env.join() || "none"}`);
    const pi = b.indexOf("    permissions:");
    const perms = [];
    for (let k = pi + 1; pi >= 0 && k < b.length && /^ {6}\S/.test(b[k]); k++) perms.push(b[k].trim());
    const wantPerms = name === "rollback" ? ["contents: read"] : ["contents: read", "issues: write"];
    if (JSON.stringify(perms) !== JSON.stringify(wantPerms)) fail(`job ${name}'s permissions aren't exactly ${wantPerms.join(", ")}: ${JSON.stringify(perms)}`);
    let checkouts = 0, persistOff = 0;
    for (const [n, l] of body) {
      const uses = /^\s+(?:- )?uses: ([^\s#]+)/.exec(l)?.[1];
      if (uses) {
        if (!/^[\w.-]+\/[\w.\/-]+@[0-9a-f]{40}$/.test(uses)) fail(`line ${n}: ${uses} isn't pinned by a full commit sha`);
        if (uses.startsWith("actions/checkout@")) checkouts++;
      }
      if (/^\s+persist-credentials: false\s*$/.test(l)) persistOff++;
      if (/secrets\s*[.[]/.test(l) && l !== SECRET) fail(`line ${n}: a secret other than the DEV Worker token as CLOUDFLARE_API_TOKEN in a step's env`);
      if (/\$\{\{\s*(?:github\.event|inputs)\./.test(l) && !/^ {10}ROLLBACK_(?:WORKER|VERSION|REASON): \$\{\{ inputs\.(?:worker|version|reason) \}\}$/.test(l)) fail(`line ${n}: an event or input expression outside a step's env (ROLLBACK_WORKER, ROLLBACK_VERSION, ROLLBACK_REASON)`);
    }
    if (checkouts !== persistOff) fail(`job ${name}: ${checkouts} checkouts, ${persistOff} with persist-credentials: false`);
    const runs = b.filter((l) => /^\s+(?:- )?run:/.test(l)).map((l) => l.trim().replace(/^- /, ""));
    const wantRuns = name === "rollback" ? ["run: node web/cloud/deploy/dev-rollback.mjs validate", "run: node web/cloud/deploy/dev-rollback.mjs roll"] : ["run: node web/cloud/deploy/dev-rollback.mjs report"];
    if (JSON.stringify(runs) !== JSON.stringify(wantRuns)) fail(`job ${name} runs ${JSON.stringify(runs)}, not exactly ${JSON.stringify(wantRuns)}`);
  }
  // (the token: once in the workflow, in the roll step only)
  const rb = jobs.rollback.map(([, l]) => l);
  const steps = [];
  for (const l of rb) {
    if (/^ {6}- /.test(l)) steps.push([l]);
    else if (steps.length && !/^ {0,4}\S/.test(l)) steps.at(-1).push(l);
  }
  const roll = steps.findIndex((st) => st.includes("        run: node web/cloud/deploy/dev-rollback.mjs roll"));
  if (lines.filter((l) => /secrets\s*[.[]/.test(l)).length !== 1 || roll < 0 || !steps[roll].includes(SECRET)) fail("the DEV Worker token isn't exactly once in the workflow, as CLOUDFLARE_API_TOKEN in the env of the roll step");
  if (!jobs.record.some(([, l]) => l === "    needs: rollback")) fail("job record doesn't need rollback");
  return problems;
}

// The per-project entry Worker's deploy, cloud-entry.yml (Dec 11 2026), checked on its text:
//   - workflow_dispatch its only trigger, with exactly the input target (a choice of exactly dev, prod; default dev);
//     permissions: {}; its own concurrency group cloud-entry, never cancelling, queue: max; no cache (setup-bun with
//     no-cache: true); no continue-on-error anywhere and no step-level if: (no gate is optional);
//   - its jobs exactly build, evidence, deploy-dev, deploy-prod, each on master only, on a fixed GitHub-hosted image,
//     with a timeout; evidence only for target prod; deploy-dev only for target dev, after build; deploy-prod only for
//     target prod, after build and evidence;
//   - build and evidence: no environment and no secret (build contents: read, evidence actions: read); deploy-dev:
//     Environment dev and only the DEV Worker token; deploy-prod: Environment prod and only the PROD Worker token; each
//     deploy job's permissions exactly contents: read;
//   - in each deploy job, its token exactly in the env of the preflight step and of the deploy step (cocalc-entry.sh
//     preflight, then deploy, of the job's own target), as CLOUDFLARE_API_TOKEN, and the smoke after them; npm only as
//     npm ci --ignore-scripts;
//   - evidence refuses zero qualifying dev runs (set -eo pipefail, and its [ "$n" -ge 1 ] || ... exit 1 line exactly);
//   - build checks wrangler.jsonc's targets first (entry-config.mjs --check: a placeholder zone id fails the run), and
//     that the entry's version.json names this commit;
//   - every action pinned by a full commit sha, every checkout with persist-credentials: false, and no event or input
//     expression in a run: script;
//   - the credentials (entryCredentialProblems, on the whole text, comment lines included; cliProblems runs it too):
//     see below.
export const ENTRY_JOBS = {
  build: { if: "github.ref == 'refs/heads/master'", perms: ["contents: read"] },
  evidence: { if: "github.ref == 'refs/heads/master' && inputs.target == 'prod'", perms: ["actions: read"] },
  "deploy-dev": { if: "github.ref == 'refs/heads/master' && inputs.target == 'dev'", needs: "build", perms: ["contents: read"], env: "dev", secret: "CF_DEV_WORKER_TOKEN" },
  "deploy-prod": { if: "github.ref == 'refs/heads/master' && inputs.target == 'prod'", needs: "[build, evidence]", perms: ["contents: read"], env: "prod", secret: "CF_PROD_WORKER_TOKEN" },
};
const EVIDENCE_REFUSAL = `          [ "$n" -ge 1 ] || { echo "::error::no successful dev run of cloud-entry for $SHA: dispatch target dev at this commit first, and prod once it passes"; exit 1; }`;

// cloud-entry.yml's credentials, on the whole text (workflow-checker hardening, secrets-context references):
//   - the secrets context appears nowhere (in any ${{ … }}, whatever the form: a property, the whole context, a
//     computed property, an argument; nor outside one, as in secrets: inherit) but the four reviewed lines,
//     CLOUDFLARE_API_TOKEN: ${{ secrets.<the job's token> }}, each in its own deploy job, in a step exactly as reviewed
//     (its preflight's or its deploy's env and run, nothing else); every ${{ is scanned, comment lines included (GitHub
//     substitutes expressions inside a run: script's comment lines too), and one with no closing }} on its own line is
//     refused;
//   - the workflow's token (github.token, the whole github context, a computed property of it, GITHUB_TOKEN) nowhere
//     but the evidence job's GH_TOKEN line, in the one reviewed evidence step exactly as written (ENTRY_EVIDENCE_STEP),
//     and exactly once in the whole text (any line naming github.token, GITHUB_TOKEN or GH_TOKEN, comments included);
//     the evidence job's steps are exactly that one step;
//   - each deploy job's action inputs exactly as reviewed (ENTRY_DEPLOY_WITH): checkout persist-credentials: false,
//     setup-node's version, download-artifact this run's entry into web/dist-cocalc; nothing else in those steps;
//   - no YAML document marker (---, ...) and no directive (%) at a line's start: the checks read one document as written;
//   - no YAML escape (\x, \u, \U) and no escaped line break: the checks read the text as written; no line break but
//     \n anywhere (no \r, U+0085, U+2028 or U+2029: the checks split lines at \n only), and no backslash directly
//     before any line break;
//   - the top-level keys exactly name, run-name, on, permissions, concurrency, jobs (no workflow env: or defaults:);
//   - the jobs that hold a credential (deploy-dev, deploy-prod, evidence) never name a runner file (GITHUB_ENV,
//     GITHUB_OUTPUT, GITHUB_STATE, GITHUB_PATH, GITHUB_STEP_SUMMARY) and not RUNNER_TEMP either, and no
//     line anywhere names a credential beside one of them; every line of those jobs outside a run: | block is a plain
//     `key: value` (a bare name as the key; no quoted key, flow collection, anchor, alias, tag or multi-line scalar,
//     which the line checks below wouldn't read as YAML does; deploy-prod's needs: [build, evidence] the one flow
//     line), and every key under jobs: is a bare job name; they have no outputs:, env:, defaults:, container:,
//     services:, shell: or working-directory:; evidence uses no
//     action; each deploy job uses exactly checkout, setup-node and download-artifact and runs exactly the preflight,
//     npm ci --ignore-scripts, the deploy and the smoke, in that order;
//   - an artifact is uploaded only by build (which holds no credential), exactly once, from exactly web/dist-cocalc.
// Static checks on this text only: what the reviewed scripts and actions do with the token is theirs (checkEntryScript
// reads cocalc-entry.sh for runner files and tracing).
export const ENTRY_TOKEN_LINE = (secret) => `          CLOUDFLARE_API_TOKEN: \${{ secrets.${secret} }}`;
export const ENTRY_GH_TOKEN_LINE = "          GH_TOKEN: ${{ github.token }}";
// (the evidence job's one step, exactly as reviewed: the only place the workflow's token may appear)
export const ENTRY_EVIDENCE_STEP = [
  "      - name: this commit's own dev run of this workflow succeeded",
  "        env:",
  ENTRY_GH_TOKEN_LINE,
  "          REPO: ${{ github.repository }}",
  "          SHA: ${{ github.sha }}",
  "        run: |",
  "          set -eo pipefail",
  "          # (every page of the list, not only the first 100 runs: gh api --paginate writes one JSON answer a page, and",
  "          # jq -s reads them all from the pipe, no file; pipefail: a gh api failure fails the step)",
  "          n=$(gh api --paginate \"repos/$REPO/actions/workflows/cloud-entry.yml/runs?head_sha=$SHA&branch=master&event=workflow_dispatch&status=success&per_page=100\" | jq -s --arg t \"cloud-entry dev $SHA\" --arg s \"$SHA\" '[.[].workflow_runs[] | select(.display_title == $t and .head_branch == \"master\" and .head_sha == $s and .conclusion == \"success\")] | length')",
  EVIDENCE_REFUSAL,
  "          echo \"dev evidence: $n successful dev run(s) of $SHA\"",
];
// (each deploy job's action steps: exactly these with: lines, nothing else in the step)
export const ENTRY_NODE_VERSION = "24.21.0";
export const ENTRY_DEPLOY_WITH = {
  "actions/checkout": ["persist-credentials: false"],
  "actions/setup-node": [`node-version: "${ENTRY_NODE_VERSION}"`],
  "actions/download-artifact": ["name: cocalc-entry-${{ github.run_id }}", "path: web/dist-cocalc"],
};
export const entryTokenStep = (env, verb) => [
  "        env:",
  ENTRY_TOKEN_LINE(ENTRY_JOBS[`deploy-${env}`].secret),
  "          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}",
  ...(verb === "deploy" ? ["          DEPLOY_MESSAGE: cloud-entry run ${{ github.run_id }}", "          SCAN_NAMES: CLOUDFLARE_API_TOKEN", '          WRANGLER_SEND_METRICS: "false"', '          NO_COLOR: "1"'] : []),
  `        run: bash web/cloud/deploy/cocalc-entry.sh ${verb} ${env}`,
];
const ENTRY_RUNS = (env) => [`bash web/cloud/deploy/cocalc-entry.sh preflight ${env}`, "(cd web/cocalc-entry-worker && npm ci --ignore-scripts)", `bash web/cloud/deploy/cocalc-entry.sh deploy ${env}`, `bash web/cloud/deploy/cocalc-entry.sh smoke ${env}`];
const ENTRY_DEPLOY_USES = ["actions/checkout", "actions/setup-node", "actions/download-artifact"];
const ENTRY_TOP = ["name", "run-name", "on", "permissions", "concurrency", "jobs"];
export const RUNNER_FILES = /GITHUB_(?:ENV|OUTPUT|STATE|PATH|STEP_SUMMARY)/i;
// (the runner's temporary directory, shared by a job's steps: no credential job and not cocalc-entry.sh names it)
export const RUNNER_TEMP = /RUNNER_TEMP/i;
const ENTRY_CREDENTIAL_JOBS = ["evidence", "deploy-dev", "deploy-prod"];
// (a line of a credential job outside a run: | block: a bare key, then nothing, a plain scalar, a quoted scalar closed
// on its line, or exactly | (a block scalar); deploy-prod's needs the one flow line)
const PLAIN_KEY_LINE = /^( *)((?:- )?)([A-Za-z0-9_-]+):(?: +(.*))?$/;
const PLAIN_VALUE = /^(?:\||"(?:[^"\\]|\\.)*"(?: +#.*)?|'(?:[^']|'')*'(?: +#.*)?|[^\s\[\]{}&*!|>'"%@`?#,-][^\n]*|-[^\s][^\n]*)$/;
const ENTRY_FLOW_LINES = { "deploy-prod": ["    needs: [build, evidence]"] };
const CREDENTIAL_NAMES = /CLOUDFLARE_API_TOKEN|CF_(?:DEV|PROD)_WORKER_TOKEN|GH_TOKEN|GITHUB_TOKEN/i;
export const SECRETS_REF = "a reference to the secrets context (only each deploy job's token, as CLOUDFLARE_API_TOKEN in its preflight's and its deploy's env, as reviewed)";
export const GITHUB_TOKEN_REF = "the workflow's token (github.token, the github context whole or by a computed property, GITHUB_TOKEN): only the evidence job's GH_TOKEN, in its one reviewed step";
export const GITHUB_TOKEN_ONCE = "the workflow's token isn't named exactly once (one GH_TOKEN line, in the reviewed evidence step)";
export const EVIDENCE_STEPS_REF = "job evidence's steps aren't exactly the one reviewed evidence step";
export const DEPLOY_WITH_REF = "an action step of a deploy job isn't exactly as reviewed (checkout persist-credentials: false; setup-node's version; download-artifact this run's entry into web/dist-cocalc)";
export const DOC_MARKER_REF = "a YAML document marker (---, ...) or directive (%) at a line's start: the checks read one document as written";
export function entryCredentialProblems(text) {
  const problems = [];
  const fail = (m) => problems.push(m);
  // (lines are split at \n only: any other line break YAML or a reader might see, and a backslash before a line break,
  // are refused outright)
  if (/[\r\u0085\u2028\u2029]/.test(text)) fail("a line break other than \\n (a carriage return, U+0085, U+2028 or U+2029): the checks read lines split at \\n only");
  if (/\\(?:\r\n|[\n\r\u0085\u2028\u2029])/.test(text)) fail("a backslash directly before a line break");
  const lines = text.split("\n");
  // (each line's job, a key at two spaces under jobs:, and its step, the line index of its "- " at six spaces; a job's
  // own key at four spaces ends a step, and any other top-level key ends the jobs)
  const job = [], step = [];
  let inJobs = false, j = null, s = -1;
  for (const [i, l] of lines.entries()) {
    if (/^[^\s#]/.test(l)) { inJobs = l === "jobs:"; j = null; s = -1; }
    else if (inJobs && /^ {2}[^\s#]/.test(l)) {
      j = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(l)?.[1] ?? null; s = -1;
      if (!j) fail(`line ${i + 1}: a key under jobs: that isn't a bare job name`);
    }
    else if (j && /^ {4}[^\s#]/.test(l)) s = -1;
    else if (j && /^ {6}- /.test(l)) s = i;
    job.push(j); step.push(s);
  }
  const stepBody = (s) => {
    const b = [];
    for (let k = s + 1; k < lines.length && step[k] === s; k++) b.push(lines[k]);
    while (b.length && b.at(-1).trim() === "") b.pop();
    return b.join("\n");
  };
  const tokenPlace = (i) => {
    const want = ENTRY_JOBS[job[i]];
    if (!want?.secret || lines[i] !== ENTRY_TOKEN_LINE(want.secret) || step[i] < 0 || !/^ {6}- name: [^$#]*$/.test(lines[step[i]])) return false;
    return ["preflight", "deploy"].some((v) => stepBody(step[i]) === entryTokenStep(want.env, v).join("\n"));
  };
  const ghTokenPlace = (i) => job[i] === "evidence" && step[i] >= 0 && lines[i] === ENTRY_GH_TOKEN_LINE && lines[step[i]] === ENTRY_EVIDENCE_STEP[0] && stepBody(step[i]) === ENTRY_EVIDENCE_STEP.slice(1).join("\n");
  const lineAt = (at) => text.slice(0, at).split("\n").length - 1;
  for (const m of text.matchAll(/\$\{\{/g)) {
    const i = lineAt(m.index);
    const end = text.indexOf("}}", m.index + 3);
    if (end < 0) { fail(`line ${i + 1}: an expression with no closing }} on its own line`); continue; }
    const expr = text.slice(m.index + 3, end);
    const one = !expr.includes("\n");
    if (!one) fail(`line ${i + 1}: an expression with no closing }} on its own line`);
    if (/secrets/i.test(expr) && !(one && tokenPlace(i))) fail(`line ${i + 1}: ${SECRETS_REF}`);
    for (const g of expr.matchAll(/(?<![\w-])github(?![\w-])/gi)) {
      const prop = /^\s*\.\s*([A-Za-z_][\w-]*)/.exec(expr.slice(g.index + g[0].length))?.[1];
      if ((!prop || prop.toLowerCase() === "token") && !(one && ghTokenPlace(i))) fail(`line ${i + 1}: ${GITHUB_TOKEN_REF}`);
    }
  }
  // (the workflow's token named once in the whole text, comment lines included)
  if (lines.filter((l) => /github\s*\.\s*token|GITHUB_TOKEN|GH_TOKEN/i.test(l)).length !== 1) fail(GITHUB_TOKEN_ONCE);
  for (const [i, l] of lines.entries()) {
    const n = i + 1;
    if (/^\uFEFF?(?:---|\.\.\.|%)/.test(l)) fail(`line ${n}: ${DOC_MARKER_REF}`);
    if (/secrets/i.test(l) && !tokenPlace(i)) fail(`line ${n}: ${SECRETS_REF}`);
    if (/github\s*\.\s*token|GITHUB_TOKEN/i.test(l) && !ghTokenPlace(i)) fail(`line ${n}: ${GITHUB_TOKEN_REF}`);
    if (/\\[xuU]|\\$/.test(l)) fail(`line ${n}: a YAML escape or an escaped line break (the checks read the text as written)`);
    if (CREDENTIAL_NAMES.test(l) && (RUNNER_FILES.test(l) || RUNNER_TEMP.test(l))) fail(`line ${n}: a credential named beside a runner file (GITHUB_ENV, GITHUB_OUTPUT, GITHUB_STATE, GITHUB_PATH, GITHUB_STEP_SUMMARY, RUNNER_TEMP)`);
    if (ENTRY_CREDENTIAL_JOBS.includes(job[i]) && RUNNER_FILES.test(l)) fail(`line ${n}: job ${job[i]}, which holds a credential, names a runner file`);
    if (ENTRY_CREDENTIAL_JOBS.includes(job[i]) && RUNNER_TEMP.test(l)) fail(`line ${n}: job ${job[i]}, which holds a credential, names a runner file (RUNNER_TEMP)`);
    if (/upload[\w-]*artifact/i.test(l) && job[i] !== "build") fail(`line ${n}: an artifact upload outside job build`);
  }
  // (the credential jobs: every line outside a run: | block a plain key: value, as the line checks read it)
  let block = -1;
  for (const [i, l] of lines.entries()) {
    if (!ENTRY_CREDENTIAL_JOBS.includes(job[i])) { block = -1; continue; }
    const ind = l.search(/\S/);
    if (block >= 0) { if (ind < 0 || ind > block) continue; block = -1; }
    if (ind < 0 || /^\s*#/.test(l) || ENTRY_FLOW_LINES[job[i]]?.includes(l)) continue;
    const m = PLAIN_KEY_LINE.exec(l);
    if (!m || (m[4] !== undefined && !PLAIN_VALUE.test(m[4]))) { fail(`line ${i + 1}: job ${job[i]}, which holds a credential, has a line that isn't a plain key: value (quoted keys, flow collections, anchors, aliases, tags and multi-line scalars are refused there)`); continue; }
    if (m[4] === "|") block = m[1].length + m[2].length;
  }
  const top = [...text.matchAll(/^([^\s#][^:]*):/gm)].map((m) => m[1]);
  if (top.join() !== ENTRY_TOP.join()) fail(`its top-level keys aren't exactly ${ENTRY_TOP.join(", ")}: ${top.join(", ")}`);
  const uploads = lines.map((l, i) => [l, i]).filter(([l]) => /upload[\w-]*artifact/i.test(l));
  const upPaths = lines.filter((l, i) => job[i] === "build" && /^ {10}path:/.test(l));
  if (uploads.length !== 1 || upPaths.join() !== "          path: web/dist-cocalc") fail("the entry isn't uploaded exactly once, by job build, from exactly web/dist-cocalc");
  for (const [name, want] of Object.entries(ENTRY_JOBS)) {
    if (!want.secret && name !== "evidence") continue;
    const body = lines.filter((_, i) => job[i] === name);
    for (const l of body) if (/^ {4}(?:outputs|env|defaults|container|services|uses|secrets)\s*:/.test(l) || /^\s+(?:- )?(?:shell|working-directory)\s*:/.test(l)) fail(`job ${name}, which holds a credential, has ${l.trim()} (its steps run exactly as reviewed)`);
    const uses = body.map((l) => /^\s+(?:- )?uses:\s*(\S+)/.exec(l)?.[1].split("@")[0]).filter((x) => x !== undefined);
    const runs = body.map((l) => /^\s+(?:- )?run:\s*(.*)$/.exec(l)?.[1]).filter((x) => x !== undefined);
    const wantUses = want.secret ? ENTRY_DEPLOY_USES : [];
    if (uses.join() !== wantUses.join()) fail(`job ${name}, which holds a credential, uses ${uses.join(", ") || "no action"}, not exactly ${wantUses.join(", ") || "no action"}`);
    if (want.secret && JSON.stringify(runs) !== JSON.stringify(ENTRY_RUNS(want.env))) fail(`job ${name}'s run: steps aren't exactly the preflight, npm ci --ignore-scripts, the deploy and the smoke (${want.env})`);
    const idx = lines.flatMap((_, i) => (job[i] === name ? [i] : []));
    // (evidence: from its steps: key to the job's end, exactly the one reviewed step)
    if (!want.secret) {
      const si = idx.find((i) => lines[i] === "    steps:");
      const rest = si === undefined ? [] : idx.filter((i) => i > si).map((i) => lines[i]);
      while (rest.length && rest.at(-1).trim() === "") rest.pop();
      if (JSON.stringify(rest) !== JSON.stringify(ENTRY_EVIDENCE_STEP)) fail(EVIDENCE_STEPS_REF);
      continue;
    }
    // (a deploy job's action steps, a uses: anywhere in the step: `- uses:` its first line, the rest exactly its reviewed
    // with: block)
    for (const i of idx) {
      if (step[i] !== i || !idx.some((k) => step[k] === i && /^\s+(?:- )?uses\s*:/.test(lines[k]))) continue;
      const a = /^ {6}- uses: ([^@\s]+)@/.exec(lines[i])?.[1];
      const w = a === undefined ? undefined : ENTRY_DEPLOY_WITH[a];
      if (!w || stepBody(i) !== ["        with:", ...w.map((x) => `          ${x}`)].join("\n")) fail(`line ${i + 1}: job ${name}: ${DEPLOY_WITH_REF}`);
    }
  }
  return [...new Set(problems)];
}

// cocalc-entry.sh, which holds a deploy token: it names no runner file and not RUNNER_TEMP (the token can't reach a
// later step or job through them) and never traces (tracing would print the curl header's token).  Tracing, on the
// code read with its comment lines dropped, its line continuations joined and its quotes and backslashes removed:
// xtrace, BASH_XTRACEFD or SHELLOPTS anywhere; a set whose arguments have an x in a -cluster, or any $ or `; a
// bash, sh, dash, ksh or zsh option with an x or a $ (the shebang's too).
export function checkEntryScript(src) {
  const problems = [];
  if (RUNNER_FILES.test(src) || RUNNER_TEMP.test(src)) problems.push("names a runner file (GITHUB_ENV, GITHUB_OUTPUT, GITHUB_STATE, GITHUB_PATH, GITHUB_STEP_SUMMARY, RUNNER_TEMP)");
  const code = src.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").replace(/\\\r?\n/g, " ").replace(/[\\'"]/g, "");
  const shebang = /^#!.*/.exec(src)?.[0] ?? "";
  const dashX = (args) => args.split(/\s+/).some((t) => /^-\S*[x$]/.test(t));
  const traces =
    /xtrace|BASH_XTRACEFD|SHELLOPTS/i.test(src) || /xtrace|BASH_XTRACEFD|SHELLOPTS/i.test(code) ||
    /\s-\S*[x$]/.test(shebang) ||
    [...code.matchAll(/(?:^|[\s;&|(){}`!])set[ \t]+([^\n;&|)]*)/g)].some(([, a]) => /[$`]/.test(a) || dashX(a)) ||
    [...code.matchAll(/(?:^|[\s;&|(){}`!\/])(?:ba|da|k|z)?sh[ \t]+((?:[-+]\S*[ \t]*)+)/g)].some(([, a]) => dashX(a));
  if (traces) problems.push("traces its commands (set -x, xtrace, a shell's -x), which would print the token");
  return problems;
}

export function checkEntry(text) {
  if (text === null) return ["cloud-entry.yml isn't in the repository"];
  const problems = [...entryCredentialProblems(text)];
  const fail = (m) => problems.push(m);
  const lines = text.split("\n");
  const code = lines.filter((l) => !/^\s*#/.test(l)).join("\n");
  const on = /\non:\n((?: {2}.*\n|\s*\n)+)/.exec(code)?.[1] ?? "";
  const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
  if (triggers.join() !== "workflow_dispatch") fail(`its triggers aren't exactly workflow_dispatch: ${triggers.join(", ") || "none"}`);
  const inputs = [...on.matchAll(/^ {6}([a-z_]+):$/gm)].map((m) => m[1]);
  if (inputs.join() !== "target") fail(`its inputs aren't exactly target: ${inputs.join(", ") || "none"}`);
  if (!on.includes("        type: choice\n") || !on.includes("        options: [dev, prod]\n") || !on.includes("        default: dev\n")) fail("the input target isn't a choice of exactly dev, prod, default dev");
  if (!/\npermissions: \{\}\n/.test(code)) fail("the workflow's permissions aren't {}");
  if (!/\nconcurrency:\n {2}group: cloud-entry\n {2}cancel-in-progress: false\n {2}queue: max\n/.test(code)) fail("concurrency isn't group cloud-entry without cancelling, queue: max (pending runs kept, not replaced)");
  if (/actions\/cache|^\s+cache:/m.test(code)) fail("a cache");
  // (no gate may be optional: continue-on-error on any job or step, whatever its value, or a step's own if:)
  for (const [i, l] of lines.entries()) {
    if (/^\s*#/.test(l)) continue;
    if (/^\s+(?:- )?continue-on-error\s*:/.test(l)) fail(`line ${i + 1}: continue-on-error (every job and step of this deploy must succeed)`);
    if (/^ {6,}(?:- )?if\s*:/.test(l)) fail(`line ${i + 1}: a step's if: (each step of this deploy always runs)`);
  }
  // (setup-bun saves and restores its downloaded bun in the actions cache unless no-cache: true)
  const bunSteps = code.split(/\n(?= {6}- )/).filter((st) => /uses: oven-sh\/setup-bun@/.test(st));
  for (const st of bunSteps) if (!/\n {10}no-cache: true(?:\n|$)/.test(st)) fail("setup-bun without no-cache: true (its default caches the bun executable)");
  const start = lines.indexOf("jobs:");
  if (start < 0) return [...problems, "no jobs:"];
  const jobs = {};
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[i]);
    if (m) { cur = m[1]; jobs[cur] = []; continue; }
    if (cur && !/^\s*#/.test(lines[i])) jobs[cur].push([i + 1, lines[i]]);
  }
  if (Object.keys(jobs).join() !== Object.keys(ENTRY_JOBS).join()) return [...problems, `its jobs aren't exactly ${Object.keys(ENTRY_JOBS).join(", ")}: ${Object.keys(jobs).join(", ")}`];
  for (const [name, body] of Object.entries(jobs)) {
    const want = ENTRY_JOBS[name];
    const b = body.map(([, l]) => l);
    const t = b.join("\n");
    const ifs = b.filter((l) => /^ {4}if:/.test(l));
    if (ifs.length !== 1 || ifs[0] !== `    if: ${want.if}`) fail(`job ${name}'s if: is ${JSON.stringify(ifs)}, not exactly ${want.if}`);
    const needs = b.map((l) => /^ {4}needs: (.*)$/.exec(l)?.[1]).filter((x) => x !== undefined);
    if (needs.join() !== (want.needs ?? "")) fail(`job ${name} needs ${needs.join() || "nothing"}, not ${want.needs ?? "nothing"}`);
    if (!/^ {4}runs-on: ubuntu-\d\d\.\d\d$/m.test(t)) fail(`job ${name} doesn't run on a fixed GitHub-hosted image (runs-on: ubuntu-<version>)`);
    if (!/^ {4}timeout-minutes: \d+$/m.test(t)) fail(`job ${name} has no timeout`);
    const env = b.map((l) => /^ {4}environment: (.*)$/.exec(l)?.[1]).filter((x) => x !== undefined);
    if (env.join() !== (want.env ?? "")) fail(`job ${name}'s environment is ${env.join() || "none"}, not ${want.env ?? "none"}`);
    const pi = b.indexOf("    permissions:");
    const perms = [];
    for (let k = pi + 1; pi >= 0 && k < b.length && /^ {6}\S/.test(b[k]); k++) perms.push(b[k].trim());
    if (JSON.stringify(perms) !== JSON.stringify(want.perms)) fail(`job ${name}'s permissions aren't exactly ${want.perms.join(", ")}: ${JSON.stringify(perms)}`);
    let checkouts = 0, persistOff = 0;
    for (const [n, l] of body) {
      const uses = /^\s+(?:- )?uses: ([^\s#]+)/.exec(l)?.[1];
      if (uses) {
        if (!/^[\w.-]+\/[\w.\/-]+@[0-9a-f]{40}$/.test(uses)) fail(`line ${n}: ${uses} isn't pinned by a full commit sha`);
        if (uses.startsWith("actions/checkout@")) checkouts++;
      }
      if (/^\s+persist-credentials: false\s*$/.test(l)) persistOff++;
      for (const m of l.matchAll(/secrets\s*[.[]\s*['"]?([A-Za-z0-9_]+)/g)) if (m[1] !== want.secret || l !== `          CLOUDFLARE_API_TOKEN: \${{ secrets.${want.secret} }}`) fail(`line ${n}: job ${name} names the secret ${m[1]}: ${want.secret ? `only ${want.secret}, as CLOUDFLARE_API_TOKEN in a step's env` : "it holds none"}`);
      // (a run: line, or a line of a run: block, which isn't a key: no event or input expression there)
      if ((/^\s+(?:- )?run:/.test(l) || !/^\s+(?:- )?[A-Za-z_][\w-]*:/.test(l)) && /\$\{\{\s*(?:github\.event|inputs)\./.test(l)) fail(`line ${n}: an event or input expression in a run: script`);
      if (/\bnpm (?:ci|install|i)\b/.test(l) && !/\bnpm ci --ignore-scripts\b/.test(l)) fail(`line ${n}: npm other than npm ci --ignore-scripts`);
    }
    if (checkouts !== persistOff) fail(`job ${name}: ${checkouts} checkouts, ${persistOff} with persist-credentials: false`);
    if (name === "build" && !b.includes("        run: node web/cloud/deploy/entry-config.mjs --check")) fail("job build doesn't check wrangler.jsonc's targets (entry-config.mjs --check: no placeholder zone id)");
    if (name === "build" && !b.includes(`          jq -e --arg s "$GITHUB_SHA" '.core == $s' web/dist-cocalc/version.json`)) fail("job build doesn't check the entry's version.json names this commit (the smoke's proof of the served build)");
    // (the evidence step fails on zero qualifying dev runs: its set -e and its refusal, exactly)
    if (name === "evidence" && (!b.includes("          set -eo pipefail") || !b.includes(EVIDENCE_REFUSAL))) fail("job evidence doesn't refuse zero successful dev runs (set -eo pipefail and its [ \"$n\" -ge 1 ] || ... exit 1)");
    if (!want.secret) continue;
    // (the deploy job's steps: its token in exactly the preflight's and the deploy's env, in that order, the smoke after)
    const steps = [];
    for (const l of b) {
      if (/^ {6}- /.test(l)) steps.push([l]);
      else if (steps.length && !/^ {0,4}\S/.test(l)) steps.at(-1).push(l);
    }
    const at = (verb) => steps.findIndex((st) => st.includes(`        run: bash web/cloud/deploy/cocalc-entry.sh ${verb} ${want.env}`));
    const pre = at("preflight"), dep = at("deploy"), smoke = at("smoke");
    if (pre < 0 || !(pre < dep && dep < smoke)) fail(`job ${name} doesn't run cocalc-entry.sh preflight, deploy and smoke ${want.env}, in that order`);
    const holds = steps.map((st, i) => (st.includes(`          CLOUDFLARE_API_TOKEN: \${{ secrets.${want.secret} }}`) ? i : -1)).filter((i) => i >= 0);
    if (JSON.stringify(holds) !== JSON.stringify([pre, dep])) fail(`job ${name}: ${want.secret} isn't in exactly the preflight's and the deploy's env`);
  }
  return problems;
}

// token-check.mjs reads only: every fetch method is GET, no S3 client at all (r3: no R2 key), no write verb anywhere
export function checkTokenScript(src) {
  const problems = [];
  const methods = [...src.matchAll(/method:\s*["'`]?([A-Za-z]+)/g)].map((m) => m[1]);
  if (!methods.length || methods.some((m) => m !== "GET")) problems.push(`token-check.mjs's fetch methods are ${JSON.stringify(methods)}, not GET only`);
  if (/\.(?:put|get|send|delete|head)\(/.test(src.replace(/headers\.get\(/g, "")) || /s3\.mjs|makeS3|R2_/.test(src)) problems.push("token-check.mjs uses an S3 client or an R2 credential");
  if (/["'`](?:POST|PUT|PATCH|DELETE)["'`]/.test(src)) problems.push("token-check.mjs names a write method");
  return problems;
}

// CODEOWNERS' patterns (the leading-slash paths this repository uses: a directory ends in "/", "*" stays in one segment,
// "**/" any directories, a trailing "/**" everything below) as one predicate: whether a repository path is owned
export function ownedBy(codeowners) {
  const res = codeowners.split("\n").map((l) => l.replace(/#.*$/, "").trim()).filter(Boolean).map((l) => l.split(/\s+/)[0]).map((p) => {
    const body = p.replace(/^\//, "").split(/(\*\*\/|\*\*$|\*)/).map((x) => (x === "**/" ? "(?:.*/)?" : x === "**" ? ".+" : x === "*" ? "[^/]*" : x.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("");
    return new RegExp("^" + body + (p.endsWith("/") ? "" : "$"));
  });
  return (path) => res.some((re) => re.test(path));
}

// The scripts a job holding a secret runs (a job with an environment: `node <path>`, `bash <path>` and `bun <path>` in its steps,
// also those whose own step has no secret: it is the same machine),
// with every relative import they reach (static imports and exports, and import()), each of which must be owned:
// code that a deploy secret reaches changes only with the owner's review.  read(path) -> its text, or null.
// (but for the host relay's check, from before bun was asked about: it runs the host's own code, some fifty files that change daily)
const HOST_CHECK = "web/cloud/hostrelay/smoke.mjs";
export function secretClosure(text, read, owned) {
  const problems = [];
  const lines = text.split("\n");
  const start = lines.indexOf("jobs:");
  const jobs = {};
  let cur = null;
  for (let i = start + 1; start >= 0 && i < lines.length; i++) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[i]);
    if (m) { cur = m[1]; jobs[cur] = []; continue; }
    if (cur) jobs[cur].push(lines[i]);
  }
  const seen = new Set();
  for (const [name, body] of Object.entries(jobs)) {
    if (!body.some((l) => /^ {4}environment:/.test(l))) continue;
    const todo = [...body.join("\n").matchAll(/(?:^|[\s;(&|])(?:node|bash|bun) ((?:web|scripts)\/[\w./-]+\.(?:mjs|js|mts|ts|sh))\b/g)].map((m) => m[1]).filter((f) => f !== HOST_CHECK);
    while (todo.length) {
      const f = posix.normalize(todo.shift());
      if (seen.has(f)) continue;
      seen.add(f);
      if (!owned(f)) problems.push(`job ${name} runs ${f} with its secrets, and CODEOWNERS doesn't list it`);
      const src = read(f);
      if (src === null) { problems.push(`job ${name} runs ${f}, which isn't in the repository`); continue; }
      for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["'`](\.{1,2}\/[^"'`]+)["'`]/gm)) todo.push(posix.join(posix.dirname(f), m[1]));
    }
  }
  return problems;
}

// The guard (cloud-guard.yml, a required check): no workflow but the cloud's own (cloud-*.yml) may run a job in the
// deploy environments or name a deploy secret, since an environment hands its secrets to any job on master that names
// it, whatever workflow it is in.  An environment given by an expression is refused there too.
export const DEPLOY_ENVIRONMENTS = ["dev", "prod"];
export const DEPLOY_SECRETS = ["CF_DEV_WORKER_TOKEN", "CF_DEV_PAY_TOKEN", "CF_PROD_WORKER_TOKEN", "CF_PROD_D1_TOKEN", "DEV_AUTH_TOKEN", "SESSION_KEY", "SYNC_ACCOUNTS", "SYNC_URL_KEY", "DOCKERHUB"];
export function guardEnvironments(files) {
  const problems = [];
  for (const [name, text] of Object.entries(files)) {
    // (exactly the names CODEOWNERS owns, /.github/workflows/cloud-*.yml: a .yaml one is checked like any other)
    if (/^cloud-[\w-]+\.yml$/.test(name)) {
      if (name !== "cloud-dev.yml" && text.includes("CF_DEV_PAY_TOKEN")) problems.push(`${name}: names CF_DEV_PAY_TOKEN, which only cloud-dev.yml's job pay-dev may`);
      continue;
    }
    const t = text.split("\n").map((l) => l.replace(/(^|\s)#.*$/, "")).join("\n");
    for (const m of t.matchAll(/^[ \t]+environment:[ \t]*(.*)$/gm)) {
      const v = m[1].trim().replace(/^["']|["']$/g, "");
      // (block form: the next `name:` line; flow form, `{ name: dev, url: … }`: its name field; else the value itself)
      const named = v === "" ? (/^[ \t]+name:[ \t]*["']?([^"'\s]+)/m.exec(t.slice(m.index + m[0].length + 1)) ?? [])[1] : v.startsWith("{") ? (/[{,]\s*name\s*:\s*["']?([^"',}\s]+)/.exec(v) ?? [])[1] : v;
      if (!named || /\$\{\{/.test(named) || DEPLOY_ENVIRONMENTS.includes(named)) problems.push(`${name}: a job runs in environment ${JSON.stringify(named ?? v)}, which only the cloud's own workflows may name`);
    }
    for (const s of DEPLOY_SECRETS) if (new RegExp(`secrets\\s*[.[]\\s*['"]?${s}\\b`).test(t)) problems.push(`${name}: names the deploy secret ${s}`);
    if (/secrets:\s*inherit/.test(t)) problems.push(`${name}: passes every secret on (secrets: inherit)`);
    // (every secret at once, or one picked by an expression: no name to check, so none outside the cloud's workflows)
    if (/toJSON\(\s*secrets\s*\)/.test(t) || /secrets\s*\[\s*[^'"\s]/.test(t)) problems.push(`${name}: reads secrets by an expression (toJSON(secrets) or secrets[...])`);
  }
  return problems;
}

// Every check the CLI runs (cloud-guard.yml runs exactly this), as one list of problems.  read(path) -> the text of a
// repository path, or null; dev: cloud-dev.yml's text (the CLI's argument, else the repository's).  A file the checks
// need that isn't there is a problem, never a pass.
export function cliProblems(read, dev = read(".github/workflows/cloud-dev.yml")) {
  const need = (f) => { const t = read(f); if (t === null) throw new Error(`${f} isn't in the repository`); return t; };
  const wf = (n) => need(`.github/workflows/${n}`);
  const enabled = enabledFrom(need("web/cloud/deploy/auto-dev.config.json"));
  if (dev === null) throw new Error(".github/workflows/cloud-dev.yml isn't in the repository");
  const p = [...check(dev, { enabled }), ...checkTokenScript(need("web/cloud/deploy/token-check.mjs")), ...checkKeysScript(need("web/cloud/deploy/keys-dev.mjs")), ...checkKeysScript(need("web/cloud/deploy/pay-dev.mjs"), "pay-dev.mjs")];
  p.push(...checkTick(read(".github/workflows/cloud-dev-tick.yml"), { enabled }).map((x) => `cloud-dev-tick.yml: ${x}`));
  p.push(...runnerPolicy(wf("cloud-selfhost.yml"), RUNNER_ALLOWED["cloud-selfhost.yml"]).map((x) => `cloud-selfhost.yml: ${x}`));
  p.push(...checkProd(wf("cloud-prod.yml")).map((x) => `cloud-prod.yml: ${x}`));
  p.push(...checkRollback(wf("cloud-dev-rollback.yml")).map((x) => `cloud-dev-rollback.yml: ${x}`));
  // (the credential checks run here on their own as well, not only through checkEntry: one list, each problem once)
  const entry = wf("cloud-entry.yml");
  p.push(...new Set([...checkEntry(entry), ...entryCredentialProblems(entry)].map((x) => `cloud-entry.yml: ${x}`)));
  p.push(...checkEntryScript(need("web/cloud/deploy/cocalc-entry.sh")).map((x) => `cocalc-entry.sh: ${x}`));
  const owned = ownedBy(need(".github/CODEOWNERS"));
  for (const n of ["cloud-dev.yml", "cloud-prod.yml", "cloud-selfhost.yml", "cloud-dev-d1-inspect.yml", "cloud-prod-d1.yml", "cloud-dev-rollback.yml", "cloud-entry.yml"]) p.push(...secretClosure(wf(n), read, owned).map((x) => `${n}: ${x}`));
  return p;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const wf = (n) => `${root}.github/workflows/${n}`;
  const read = (f) => (existsSync(root + f) ? readFileSync(root + f, "utf8") : null);
  if (args.includes("--guard")) {
    const files = Object.fromEntries(readdirSync(`${root}.github/workflows`).filter((n) => /\.ya?ml$/.test(n)).map((n) => [n, readFileSync(wf(n), "utf8")]));
    const p = guardEnvironments(files);
    for (const x of p) console.log("FAIL", x);
    console.log(p.length ? `${p.length} problems` : `ok: no workflow but the cloud's names a deploy environment or secret (${Object.keys(files).length} workflows)`);
    process.exit(p.length ? 1 : 0);
  }
  const file = args.find((a) => !a.startsWith("--")) ?? wf("cloud-dev.yml");
  let p;
  try { p = cliProblems(read, readFileSync(file, "utf8")); } catch (e) { p = [e.message]; }
  for (const x of p) console.log("FAIL", x);
  console.log(p.length ? `${p.length} problems in ${file}` : `ok: ${file}`);
  process.exit(p.length ? 1 : 0);
}
