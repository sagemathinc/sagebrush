// The test suites a pull request changes, run by the pull request itself.
//
// Under PR CI fast (.github/pr-ci-fast) an ordinary pull request ran none of the browser suites, not even one it wrote
// or changed: the first run of a new suite was a train's, and a red one there sent every pull request of the train back.
// So a fast pull request that changes a suite's file runs that file, in one job, whatever job the suite belongs to:
// scripts/ci-paths.mjs turns the web-runner job on, and there `node scripts/web-tests.mjs run web-runner --shard 1/1` runs the
// changed suites instead of its own list (runChanged).  One setup, and only the suites changed; the same suites run in
// their own jobs, with all the others, in the train.
//
// GROUND says what each target needs beyond that job's own setup (the built site served on port 8765): the installs
// and the build its own job makes first.  A target that isn't in it isn't run here: the checks job's (every pull
// request runs it), the long tier's, the hosted service's, those a workflow runs by a step of its own ("ci: inline"), and
// the few whose job is no browser's (LEFT_OUT, each with its reason).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SITE = [["scripts/ci-npm-ci.sh", "web/site"], ["scripts/ci-npm-ci.sh", "web/test-workers"]];
const BOARD = [["bash", "-c", "cd packages/sagebrush-board && bun build.mjs"]];
const TERMINAL = { build: { SAGEBRUSH_TERMINAL: "1" } };
// (target: {before: commands, build: the environment of a build of the site made for it, env: its suites', as its own
//  job's step has it: a header's own value wins})
// In this order: what runs on the site as the job built it first, then those with builds of their own.  web-sync.4 is
// the last, as in its own job: one of its suites builds web/dist without web/site.
const GROUND = {
  "web-runner": {},
  "web-export": {},
  "web-lookalike": {},
  "web-runner-sync.1": {},
  "web-hosts.1": {},
  "web-sync-ops": {},
  "web-browser/notebook": {},
  "web-browser/reactive": {},
  "web-browser/preload": {},
  "web-browser/space": {},
  // (its first-paint gate is off on a shared runner, as in its own job)
  "web-browser/board-a": { env: { BOARD_PAINT_GATE: "0" } },
  "web-browser/board-b": {},
  "web-browser/board-c": {},
  "web-browser/board-unit.1": { before: BOARD },
  "web-browser/board-unit.2": { before: BOARD },
  "web-browser/remote-preview": {},
  "web-browser/terminal.1": {},
  "web-browser/terminal.2": {},
  "web-sync.1": { before: SITE },
  "web-sync.2": { before: SITE },
  "web-sync.3": { before: SITE },
  "web-sync.5": { before: SITE },
  "web-sync.6": { before: SITE },
  "web-sync.8": { before: SITE },
  "web-sync.9": { before: SITE },
  "web-sync.15": { before: SITE },
  "web-browser/terminal.3": TERMINAL,
  "web-browser/terminal.4": { ...TERMINAL, after: [["node", "app/build-frontend.mjs"]] },
  "web-browser/latex": { build: { SAGEBRUSH_LATEX_PREVIEW: "test" } },
  "web-artifacts.1": { build: { SAGEBRUSH_AGENTS: "1" } },
  "web-artifacts-files.1": { build: { SAGEBRUSH_AGENTS: "1" } },
  // (the CLI a host's notebooks run on, built again to hold the page, as in its own job)
  "web-artifacts-hosts.1": { build: { SAGEBRUSH_AGENTS: "1" }, after: [["node", "scripts/build-cli.mjs"]] },
  "web-sync.4": { before: SITE },
};
// (the web-browser job's groups run in google-chrome, where a suite may default to the image's chromium)
for (const [t, g] of Object.entries(GROUND)) if (t.startsWith("web-browser/")) GROUND[t] = { ...g, env: { CHROME: "google-chrome", ...g.env } };
export const TARGETS = Object.keys(GROUND);
const HOSTED = "the hosted service's: its site is prepared by that service's own code, which this file may not name";
export const LEFT_OUT = {
  checks: "every pull request runs the checks job",
  census: "every pull request runs the census job",
  records: "every pull request runs the records job",
  "web-sync.7": "the long tier's: the share dialog's big listing",
  "web-artifacts.2": "the long tier's: the page with the LaTeX editor's test build",
  "web-artifacts.3": "the long tier's: the page without the LaTeX editor",
  "web-runner-sync.2": "the long tier's: the Numbl corpus",
  "export-controls": "the long tier's: each control builds the site again",
  "lookalike-controls": "the long tier's: each control builds the site again",
  "sync-slowed": "the long tier's: the sync suites slowed down",
  // (its preparation is a program of the hosted service's own tree, which has another license: a file here may not name it,
  // scripts/check-no-server-imports.mjs)
  "web-sync.10": HOSTED, "web-sync.11": HOSTED, "web-sync.12": HOSTED, "web-sync.13": HOSTED, "web-sync.14": HOSTED,
  inline: "a workflow runs it by a step of its own, with what that step prepares (another browser, a server, a build)",
  "interrupt-matrix": "a job of its own, by the clock: nothing may run beside it",
};
export const ran = (target) => Object.hasOwn(GROUND, target);
export const leftOut = (target) => LEFT_OUT[target] ?? LEFT_OUT[target.split(/[./]/)[0]];

// (the switch: exactly "true" on the first line, a CRLF ending allowed; no other spacing)
export function switchOn(file) {
  if (!file) return false;
  try { return readFileSync(file, "utf8").split("\n")[0].replace(/\r$/, "") === "true"; } catch { return false; }
}

// Is this run a pull request's under PR CI fast?  Into master only, never a train's (a batch/* head), never one labelled full-ci.
export function fastPull({ event, base, headRef, labels, on }) {
  return event === "pull_request" && base === "master" && !(headRef ?? "").startsWith("batch/") && on && !labels.includes("full-ci");
}

// The changed files' runs (web-tests.mjs headers) that a pull request makes here.  A deleted suite has none.
export function changedRuns(files, headers, root = ".") {
  return files.filter((f) => /^(?:web|scripts|host)\/(?:.*\/)?test-[^/]*\.mjs$/.test(f) && existsSync(join(root, f)))
    .flatMap((f) => headers(f, readFileSync(join(root, f), "utf8"))).filter((h) => h.kind === "run" && ran(h.target));
}

// The label the queue puts on a pull request once its reviews are complete: the run that it starts (and a repeat of that
// run) has every node-tests shard.  No other run has: a push after it is a new head, whose reviews aren't complete, and
// another label or a reopening is no reason to run them all again.
export const REVIEWED = "reviews-complete";
export const reviewed = (labels, event) => labels.includes(REVIEWED) && event?.action === "labeled" && event.label?.name === REVIEWED;

export function payload(env = process.env) {
  try { return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")); } catch { return {}; }
}

// In a job's checkout (the pull request merged into its base, one commit deep): the files it changes.
function changedHere(env) {
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
  const parents = () => git("rev-list", "--parents", "-n", "1", "HEAD").trim().split(" ").length - 1;
  for (let i = 0; parents() < 2 && i < 3; i++) spawnSync("git", ["fetch", "--no-tags", "--depth=2", "origin", env.GITHUB_SHA], { stdio: "inherit" });
  if (parents() < 2) throw new Error("this checkout isn't a pull request's merge with its base, or its parents couldn't be fetched");
  return git("diff", "-z", "--name-only", "--no-renames", "HEAD^1", "HEAD").split("\0").filter(Boolean);
}

// The runs a fast pull request makes in the web-runner job; null for any other run (its own list).
export function changedForJob(headers, env = process.env) {
  if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_EVENT_NAME !== "pull_request") return null;
  const labels = (payload(env).pull_request?.labels ?? []).map((l) => l.name);
  if (!fastPull({ event: env.GITHUB_EVENT_NAME, base: env.GITHUB_BASE_REF, headRef: env.GITHUB_HEAD_REF, labels, on: switchOn(".github/pr-ci-fast") })) return null;
  return changedRuns(changedHere(env), headers);
}

// Each target's runs on its own ground, `run(runs, target)` its runner; every target is tried, the first failure's code is
// the answer, unless the job is cancelled.
export async function runChanged(runs, run, exec = (argv, env) => spawnSync(argv[0], argv.slice(1), { stdio: "inherit", env: { ...process.env, ...env } }).status ?? 1) {
  if (runs.length === 0) { console.error("web-tests: this pull request changes no suite that is run here"); return 1; }
  const done = new Set();
  let code = 0, built = "";
  for (const target of TARGETS) {
    const its = runs.filter((r) => r.target === target);
    if (!its.length) continue;
    const { before = [], build, after = [], env = {} } = GROUND[target];
    console.log(`web-tests: ${its.length} changed ${its.length === 1 ? "suite" : "suites"} of ${target}`);
    let rc = 0;
    const steps = before.filter((c) => !done.has(c.join(" "))).map((argv) => [argv, {}]);
    const want = build ? JSON.stringify(build) : "";
    if (want !== built) steps.push([["bun", "web/build.ts"], build ?? {}]);
    steps.push(...after.map((argv) => [argv, {}]));
    for (const [argv, e] of steps) {
      rc = exec(argv, e);
      if (rc) { console.error(`FAILED ${target}: ${argv.join(" ")} (exit ${rc})`); break; }
      done.add(argv.join(" "));
      if (argv[1] === "web/build.ts") built = want;
    }
    if (!rc) rc = await run(its.map((r) => ({ ...r, env: [...Object.entries(env).map(([k, v]) => `${k}=${v}`), ...r.env] })), target);
    code ||= rc;
    // (cancelled: SIGTERM's code or SIGINT's, and nothing more is started)
    if (rc === 143 || rc === 130) return rc;
  }
  return code;
}
