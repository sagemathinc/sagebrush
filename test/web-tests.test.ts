import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// scripts/web-tests.mjs on small repositories: the suites' "// ci:" headers,
// the plan they make, check's problems, and run's order, environment,
// arguments and first failure.
const script = join(__dirname, "..", "..", "scripts", "web-tests.mjs");

// (the quarantine's today, injected: the entries below are in force on it, whatever the wall clock says)
process.env.SB_QUARANTINE_TODAY = "2026-12-05";

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "web-tests-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
  ])
    assert.equal(spawnSync("git", args, { cwd: dir }).status, 0);
  return dir;
}

function cli(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: dir,
    encoding: "utf8",
  });
}

// (a suite that appends its name, arguments and FLAVOR to log.txt, then exits with CODE or 0)
const suite = (header: string, code = 0) =>
  `${header}\nimport { appendFileSync } from "node:fs";\n` +
  `appendFileSync("log.txt", [import.meta.url.split("/").pop(), ...process.argv.slice(2), process.env.FLAVOR ?? "-"].join(" ") + "\\n");\n` +
  `process.exit(${code});\n`;

const workflow = (...targets: string[]) =>
  `jobs:\n  web:\n    steps:\n      - run: |\n${targets.map((t) => `          node scripts/web-tests.mjs run ${t}\n`).join("")}`;

test("web-tests: the plan follows order, then the path; a file's header lines keep their order", () => {
  const dir = repo({
    "web/test-b.mjs": suite(
      "// ci: web order=10\n// ci: web order=30 env=FLAVOR=x -- one two",
    ),
    "web/a/test-a.mjs": suite(
      "// ci: web order=20 runner=bun chrome\n// ci: other test",
    ),
    ".github/workflows/ci.yml": workflow("web", "other"),
  });
  const r = cli(dir, "plan");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), [
    "other\tnode --test web/a/test-a.mjs",
    "web\tnode web/test-b.mjs",
    "web\tCHROME=google-chrome bun web/a/test-a.mjs",
    "web\tFLAVOR=x node web/test-b.mjs one two",
  ]);
  assert.equal(cli(dir, "check").status, 0);
});

test("web-tests run: in order, with each run's environment and arguments; the first failure stops it with its code", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10\n// ci: web order=40"),
    "web/test-2.mjs": suite("// ci: web order=20 env=FLAVOR=y -- a b"),
    "web/test-3.mjs": suite("// ci: web order=30", 3),
    ".github/workflows/ci.yml": workflow("web"),
  });
  const r = cli(dir, "run", "web");
  assert.equal(r.status, 3);
  assert.equal(
    readFileSync(join(dir, "log.txt"), "utf8"),
    "test-1.mjs -\ntest-2.mjs a b y\ntest-3.mjs -\n",
  );
  assert.match(r.stdout, /^START web: node web\/test-1\.mjs$/m);
  assert.match(r.stderr, /FAILED web: node web\/test-3\.mjs \(exit 3\)/);
  assert.equal(cli(dir, "run", "nothing").status, 1);
});

test("web-tests run: by any path to the script (a symlink too), it runs, and it ends with ran N of N", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10"),
    "web/test-2.mjs": suite("// ci: web order=20"),
    ".github/workflows/ci.yml": workflow("web"),
  });
  // (a guard that compared the raw argv[1] ran nothing through a symlink, and exited 0 with no output)
  const link = join(
    mkdtempSync(join(tmpdir(), "web-tests-link-")),
    "web-tests.mjs",
  );
  symlinkSync(script, link);
  const via = (...args: string[]) =>
    spawnSync(process.execPath, [link, ...args], {
      cwd: dir,
      encoding: "utf8",
    });
  const r = via("run", "web");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^web-tests: ran 2 of 2 \(web\)$/m);
  assert.equal(
    readFileSync(join(dir, "log.txt"), "utf8"),
    "test-1.mjs -\ntest-2.mjs -\n",
  );
  const none = via("run", "nosuch");
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no suite names target nosuch/);
  assert.equal(via("check").status, 0);
});

test("web-tests check: a suite without a header, a target no workflow runs, a workflow target with no suite", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web"),
    "web/test-2.mjs": suite("// not a header"),
    "scripts/test-3.mjs": suite("// ci: lost"),
    ".github/workflows/ci.yml": workflow("web", "ghost"),
  });
  const r = cli(dir, "check");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /web\/test-2\.mjs: no "\/\/ ci:" header/);
  assert.match(
    r.stderr,
    /scripts\/test-3\.mjs: target lost isn't run by any workflow/,
  );
  assert.match(r.stderr, /ci\.yml: runs target ghost, which no suite names/);
  assert.doesNotMatch(r.stderr, /test-1/);
});

test("web-tests check: inline is a suite a workflow's command names (a comment doesn't); none stands alone", () => {
  const files = {
    "web/test-1.mjs": suite("// ci: inline (ci.yml's own step)"),
    "web/test-2.mjs": suite("// ci: none (needs a DEV account)"),
    "web/test-3.mjs": suite("// ci: web"),
  };
  const named = repo({
    ...files,
    ".github/workflows/ci.yml":
      workflow("web") + '          node web/test-1.mjs "$X"\n',
  });
  assert.equal(cli(named, "check").status, 0, cli(named, "check").stderr);
  const comment = repo({
    ...files,
    ".github/workflows/ci.yml":
      workflow("web") +
      "          # node web/test-1.mjs\n          node web/test-3.mjs\n",
  });
  const r = cli(comment, "check");
  assert.equal(r.status, 1);
  assert.match(
    r.stderr,
    /web\/test-1\.mjs: "ci: inline" but no workflow names it/,
  );
  assert.match(
    r.stderr,
    /web\/test-3\.mjs: a workflow names it, but its header isn't "ci: inline"/,
  );
  const both = repo({
    "web/test-1.mjs": suite("// ci: none (x)\n// ci: web"),
    ".github/workflows/ci.yml": workflow("web"),
  });
  assert.match(cli(both, "check").stderr, /"ci: none" with other headers/);
});

test("web-tests: a malformed header is an error naming its line", () => {
  for (const [header, message] of [
    ["// ci: web order=x", /web\/test-1\.mjs:1: unknown option "order=x"/],
    ["// ci: Web", /"Web" is not a target/],
    ["// ci: web runner=bun test", /test is node --test/],
    ["// ci: web -- $HOME", /argument "\$HOME" needs a shell/],
    ["// ci: web env=A=b;c", /unknown option/],
    ["// ci: none", /needs its reason in parentheses/],
  ] as const) {
    const dir = repo({
      "web/test-1.mjs": suite(header),
      ".github/workflows/ci.yml": workflow("web"),
    });
    const r = cli(dir, "check");
    assert.equal(r.status, 1, header);
    assert.match(r.stderr, message, header);
  }
});

// (a suite for a target in WORKERS: it marks itself started and running, logs how many run with it, waits until
// `meet` suites have started (a barrier: one at a time never gets there, and the suite exits 9 after 3000 looks), prints
// a line of its own, then ends with CODE)
const meeting = (header: string, meet: number, code = 0) =>
  `${header}\nimport { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";\n` +
  `const me = import.meta.url.split("/").pop();\n` +
  `for (const d of ["started", "running"]) mkdirSync(d, { recursive: true });\n` +
  `writeFileSync("started/" + me, ""); writeFileSync("running/" + me, "");\n` +
  `appendFileSync("log.txt", me + " " + readdirSync("running").length + "\\n");\n` +
  `let n = 0;\n` +
  `while (readdirSync("started").length < ${meet}) { if (++n > 3000) process.exit(9); await new Promise((r) => setTimeout(r, 10)); }\n` +
  `console.log("own line of " + me);\n` +
  `rmSync("running/" + me);\n` +
  `process.exit(${code});\n`;

test("web-tests run: a target in WORKERS runs that many suites at once, never more, and prints each suite's output whole", () => {
  const files: Record<string, string> = { ".github/workflows/ci.yml": workflow("web-runner") };
  for (let i = 1; i <= 10; i++) files[`web/test-${i}.mjs`] = meeting(`// ci: web-runner order=${i}0`, 3);
  const dir = repo(files);
  const r = cli(dir, "run", "web-runner");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^web-tests: ran 10 of 10 \(web-runner, 3 at a time\)$/m);
  const log = readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n");
  assert.equal(log.length, 10);
  assert.ok(log.every((l) => Number(l.split(" ")[1]) <= 3), log.join("; "));
  // (each suite's START, its own line and its END, together)
  for (let i = 1; i <= 10; i++)
    assert.match(r.stdout, new RegExp(`^START web-runner: node web/test-${i}\\.mjs\\nown line of test-${i}\\.mjs\\nEND web-runner: node web/test-${i}\\.mjs \\([0-9.]+s\\)$`, "m"));
});

test("web-tests run: in WORKERS, a failure is the run's code; no suite starts after it, and the ones that ran are the plan's first", () => {
  const files: Record<string, string> = { ".github/workflows/ci.yml": workflow("web-runner") };
  for (let i = 1; i <= 20; i++) files[`web/test-${i}.mjs`] = meeting(`// ci: web-runner order=${i}0`, 3, i === 2 ? 4 : 0);
  const dir = repo(files);
  const r = cli(dir, "run", "web-runner");
  assert.equal(r.status, 4);
  assert.match(r.stderr, /^FAILED web-runner: node web\/test-2\.mjs \(exit 4\) after [0-9.]+s$/m);
  assert.doesNotMatch(r.stdout, /web-tests: ran/);
  const ran = readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]);
  assert.ok(ran.length >= 3 && ran.length < 20, ran.join(" "));
  assert.deepEqual([...ran].sort(), Array.from({ length: ran.length }, (_, i) => `test-${i + 1}.mjs`).sort());
});

// (a solo suite: it marks itself started and running, logs how many run with it, then looks 20 times (a moment in
// which a suite started beside it would be seen; never a bound on anything), logs how many have started, and ends)
const alone = (header: string) =>
  `${header}\nimport { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";\n` +
  `const me = import.meta.url.split("/").pop();\n` +
  `for (const d of ["started", "running"]) mkdirSync(d, { recursive: true });\n` +
  `writeFileSync("started/" + me, ""); writeFileSync("running/" + me, "");\n` +
  `appendFileSync("log.txt", me + " " + readdirSync("running").length + "\\n");\n` +
  `for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 10));\n` +
  `appendFileSync("log.txt", "end " + me + " started=" + readdirSync("started").length + "\\n");\n` +
  `rmSync("running/" + me);\n`;

test("web-tests run: in WORKERS, a solo suite runs first and alone (nothing beside it, nothing started while it runs); the rest then run together", () => {
  const files: Record<string, string> = { ".github/workflows/ci.yml": workflow("web-runner") };
  // (the solo one is in the plan's middle; the three others meet: they only end once all three have started)
  files["web/test-1.mjs"] = meeting("// ci: web-runner order=10", 3);
  files["web/test-2.mjs"] = alone("// ci: web-runner order=15 solo");
  files["web/test-3.mjs"] = meeting("// ci: web-runner order=20", 3);
  files["web/test-4.mjs"] = meeting("// ci: web-runner order=30", 3);
  const dir = repo(files);
  const r = cli(dir, "run", "web-runner");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^web-tests: ran 4 of 4 \(web-runner, 3 at a time\)$/m);
  const log = readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n");
  assert.deepEqual(log.slice(0, 2), ["test-2.mjs 1", "end test-2.mjs started=1"], log.join("; "));
  assert.deepEqual(log.slice(2).map((l) => l.split(" ")[0]).sort(), ["test-1.mjs", "test-3.mjs", "test-4.mjs"]);
  assert.ok(r.stdout.indexOf("END web-runner: node web/test-2.mjs") < r.stdout.indexOf("START web-runner: node web/test-1.mjs"), r.stdout);
});

test("web-tests: solo is a header word; the plan's commands don't change with it", () => {
  const dir = repo({ ".github/workflows/ci.yml": workflow("web-runner"), "web/test-a.mjs": suite("// ci: web-runner order=1 runner=bun solo -- x") });
  const r = cli(dir, "plan", "web-runner");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "web-runner\tbun web/test-a.mjs x");
  assert.equal(cli(dir, "check").status, 0);
});

// (a suite that marks itself started, then on SIGTERM or SIGINT notes that it cleaned up and exits 0; otherwise it
// waits for a file no one writes, and exits 9 after 3000 looks)
const tidy = (header: string) =>
  `${header}\nimport { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";\n` +
  `const me = import.meta.url.split("/").pop();\n` +
  `for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { appendFileSync("log.txt", "cleaned " + me + " " + s + "\\n"); process.exit(0); });\n` +
  // (its handlers before its started mark: the run is signalled once three marks exist, so a suite marked but not yet
  // listening would die by the signal's default and log no cleanup)
  `mkdirSync("started", { recursive: true }); writeFileSync("started/" + me, "");\n` +
  `let n = 0;\n` +
  `while (!existsSync("never")) { if (++n > 3000) process.exit(9); await new Promise((r) => setTimeout(r, 10)); }\n`;

for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130]] as const)
  test(`web-tests run: in WORKERS, ${signal} stops the queue before it reaches the suites; they clean up and end, none starts after, and the run's code is ${code}`, async () => {
    const files: Record<string, string> = { ".github/workflows/ci.yml": workflow("web-runner") };
    for (let i = 1; i <= 10; i++) files[`web/test-${i}.mjs`] = tidy(`// ci: web-runner order=${i}0`);
    const dir = repo(files);
    const child = spawn(process.execPath, [script, "run", "web-runner"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    const closed = new Promise<number | null>((r) => child.on("close", (c) => r(c)));
    // (signalled once all three workers have started: they say so themselves)
    let n = 0;
    const started = () => (existsSync(join(dir, "started")) ? readdirSync(join(dir, "started")).length : 0);
    while (started() < 3) {
      assert.ok(++n < 3000, "three suites started");
      await new Promise((r) => setTimeout(r, 10));
    }
    child.kill(signal);
    assert.equal(await closed, code);
    assert.deepEqual(readdirSync(join(dir, "started")).sort(), ["test-1.mjs", "test-2.mjs", "test-3.mjs"]);
    assert.deepEqual(readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").sort(), [1, 2, 3].map((i) => `cleaned test-${i}.mjs ${signal}`));
    assert.doesNotMatch(stdout, /START web-runner: node web\/test-(?:4|5|6|7|8|9|10)\.mjs/);
    assert.doesNotMatch(stdout, /web-tests: ran/);
  });

// (the background-loading page is one run, in its own group, web-browser/preload: its ~114 s are spent once, never
// in the notebook group as well; this repository's own headers, as `plan` reads them)
test("web-tests plan: web/test-preload-page.mjs has exactly one run, web-browser/preload, and none in web-browser/notebook", () => {
  const root = join(__dirname, "..", "..");
  const plan = (...target: string[]) => {
    const r = spawnSync(process.execPath, [script, "plan", ...target], { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").filter(Boolean).map((line) => line.split("\t"));
  };
  const runs = plan().filter(([, cmd]) => cmd.split(" ").includes("web/test-preload-page.mjs"));
  assert.deepEqual(runs.map(([target]) => target), ["web-browser/preload"]);
  const notebook = plan("web-browser/notebook");
  assert.ok(notebook.length > 0, "the notebook group still has its suites");
  assert.deepEqual(notebook.filter(([, cmd]) => cmd.includes("test-preload-page")), []);
});

// (the reactive notebook's suites are web-browser/reactive, each one run: about 11 min that the notebook group had)
test("web-tests plan: every web/test-reactive*.mjs has exactly one run, in web-browser/reactive, which holds nothing else", () => {
  const root = join(__dirname, "..", "..");
  const r = spawnSync(process.execPath, [script, "plan"], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const runs = r.stdout.split("\n").filter(Boolean).map((line) => line.split("\t"));
  const reactive = runs.filter(([, cmd]) => /(?:^| )web\/test-reactive[^/ ]*\.mjs(?: |$)/.test(cmd));
  const files = readdirSync(join(root, "web")).filter((f) => /^test-reactive.*\.mjs$/.test(f));
  assert.ok(files.length >= 4, files.join(" "));
  assert.deepEqual(reactive.map(([target]) => target), files.map(() => "web-browser/reactive"));
  assert.equal(runs.filter(([target]) => target === "web-browser/reactive").length, files.length);
});

test("web-tests shards partition a target exactly once, in stable plan order", () => {
  const files: Record<string, string> = { ".github/workflows/ci.yml": workflow("web") };
  for (let i = 1; i <= 10; i++) files[`web/test-${i}.mjs`] = suite(`// ci: web order=${i}0`);
  const dir = repo(files);
  const whole = cli(dir, "plan", "web", "--json");
  assert.equal(whole.status, 0, whole.stderr);
  const commands = JSON.parse(whole.stdout).map((x: { command: string }) => x.command);
  const parts = [1, 2, 3].flatMap((k) => {
    const r = cli(dir, "plan", "web", "--shard", `${k}/3`, "--json");
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).map((x: { command: string }) => x.command);
  });
  assert.equal(parts.length, commands.length);
  assert.deepEqual([...parts].sort(), [...commands].sort());
  assert.equal(new Set(parts).size, commands.length);
  assert.equal(cli(dir, "run", "web", "--shard", "2/3").status, 0);
  assert.equal(readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").length, 3);
  for (const bad of ["0/3", "4/3", "1/0", "x/3"])
    assert.equal(cli(dir, "plan", "web", "--shard", bad).status, 2, bad);
});

test("web-runner's shards: every suite in exactly one, dealt by time, a new or renamed suite too", async () => {
  const root = join(__dirname, "..", ".."), W = await import(script);
  const plan = (...more: string[]) => {
    const r = spawnSync(process.execPath, [script, "plan", "web-runner", ...more, "--json"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).map((x: { command: string }) => x.command) as string[];
  };
  const all = plan(), halves = [plan("--shard", "1/2"), plan("--shard", "2/2")];
  assert.deepEqual(halves.flat().sort(), [...all].sort());
  assert.deepEqual(plan("--shard", "1/1"), all);
  const { other, suites } = W.SECONDS["web-runner"];
  const time = (l: string[]) => l.reduce((n, c) => n + (suites[/\S+\.mjs/.exec(c)![0]] ?? other), 0);
  assert.ok(Math.abs(time(halves[0]) - time(halves[1])) < 0.05 * time(all), `${halves.map(time)}`);
  // (made up: two long suites apart, whatever their order, and names no time is known of)
  const long = Object.entries(suites as Record<string, number>).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([file]) => ({ file, solo: false }));
  const runs = [...long, ...["web/test-new.mjs", "web/test-renamed.mjs", "constructor"].map((file) => ({ file, solo: false }))];
  const two = ["1/2", "2/2"].map((k) => W.shard(runs, k, "web-runner"));
  assert.deepEqual(two.map((l) => l.filter((r: any) => long.includes(r)).length), [1, 1]);
  assert.deepEqual(new Set(two.flat()), new Set(runs));
  assert.equal(two.flat().length, runs.length);
});

test("web-runner-sync's two halves: every suite in exactly one, and the same time in each", async () => {
  const root = join(__dirname, "..", ".."), W = await import(script);
  const plan = (...more: string[]) => {
    const r = spawnSync(process.execPath, [script, "plan", "web-runner-sync.1", ...more, "--json"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).map((x: { command: string }) => x.command) as string[];
  };
  const all = plan(), halves = [plan("--shard", "1/2"), plan("--shard", "2/2")];
  assert.deepEqual(halves.flat().sort(), [...all].sort());
  assert.equal(new Set(all).size, all.length);
  const { other, suites } = W.SECONDS["web-runner-sync.1"];
  // (each listed suite is one the target has: a renamed one would count as others)
  for (const file of Object.keys(suites)) assert.ok(all.some((c) => c.split(" ").includes(file)), file);
  const time = (l: string[]) => l.reduce((n, c) => n + (suites[/\S+\.mjs/.exec(c)![0]] ?? other), 0);
  assert.ok(Math.abs(time(halves[0]) - time(halves[1])) < 0.05 * time(all), `${halves.map(time)}`);
});

test("web-tests check: a target run in shards has each shard once, and a step's matrix part is one the job has", () => {
  const files = { "web/test-1.mjs": suite("// ci: web"), "web/test-2.mjs": suite("// ci: web") };
  const problems = (text: string) => {
    const r = cli(repo({ ...files, ".github/workflows/ci.yml": text }), "check");
    assert.equal(r.status, r.stderr ? 1 : 0, r.stderr);
    return r.stderr;
  };
  assert.equal(problems(workflow("web --shard 1/2", "web --shard 2/2")), "");
  assert.equal(problems(workflow("web --shard ${{ matrix.shard }}/2")), "");
  // (quoted, a shard is the same shard)
  assert.equal(problems(workflow('web --shard "1/2"', "web --shard '2/2'")), "");
  assert.match(problems(workflow('web --shard "1/2"')), /ci\.yml: target web is run as 1\/2: want each of 1\/2, 2\/2 once/);
  for (const bad of [["web --shard 1/2"], ["web --shard 1/2", "web --shard 1/2"], ["web --shard 1/2", "web --shard 2/3"], ["web --shard 1/2", "web --shard 2/2", "web"]])
    assert.match(problems(workflow(...bad)), /ci\.yml: target web is run as .*: want each of 1\/2, 2\/2 once/, bad.join("; "));
  const parts = (list: string) =>
    `jobs:\n  web:\n    strategy:\n      matrix:\n        part: [${list}]\n    steps:\n` +
    ["a", "b, c"].map((p, i) => `      - if: matrix.part == '${p}'\n        run: |\n          node scripts/web-tests.mjs run web --shard ${i + 1}/2\n`).join("");
  assert.equal(problems(parts('a, "b, c"')), "");
  assert.match(problems(parts("a, d")), /ci\.yml: a step of web runs for matrix\.part 'b, c', which its matrix doesn't have/);
  // (a comment after the list is no part of it, and the list is still read)
  assert.equal(problems(parts('a, "b, c"').replace("]\n", "] # (why)\n")), "");
  assert.match(problems(parts("a, d").replace("]\n", "] # (why)\n")), /runs for matrix\.part 'b, c', which its matrix doesn't have/);
  // (a list of one item a line, too)
  assert.match(problems(parts("a, d").replace("[a, d]", "\n          - a\n          - d")), /runs for matrix\.part 'b, c', which its matrix doesn't have/);
});

test("web-tests check: a step's if: names only keys its job's matrix declares", () => {
  const problems = (matrix: string, cond: string) => {
    const text = `jobs:\n  web:\n${matrix}    steps:\n      - if: ${cond}\n        run: |\n          node scripts/web-tests.mjs run web\n`;
    const r = cli(repo({ "web/test-1.mjs": suite("// ci: web"), ".github/workflows/ci.yml": text }), "check");
    assert.equal(r.status, r.stderr ? 1 : 0, r.stderr);
    return r.stderr;
  };
  const m = (body: string) => `    strategy:\n      matrix:\n${body}`;
  const part = m("        part: [a, b]\n");
  const undeclared = /ci\.yml: a step of web asks for matrix\.shard, which its matrix doesn't declare/;
  for (const cond of ["matrix.part == 'a'", "${{ !cancelled() && matrix['part'] == 'b' }}", "github.ref == 'matrix.shard'"]) assert.equal(problems(part, cond), "", cond);
  for (const cond of ["matrix.shard == 'a'", "matrix.shard != 'a'", "${{ !cancelled() && matrix.shard }}", "matrix['shard'] == 'a'", ">-\n          github.ref == 'x' ||\n          matrix.shard == 'a'"])
    assert.match(problems(part, cond), undeclared, cond);
  assert.match(problems("", "matrix.shard == 'a'"), undeclared, "no matrix at all");
  assert.match(problems(m("        shard2: ${{ fromJSON(needs.x.outputs.y) }}\n"), "matrix.shard == 'a'"), undeclared, "the values are the run's, the key isn't there");
  // (an include's keys count; one that is an expression declares what only the run knows)
  assert.equal(problems(m("        include:\n          - os: x\n            shard: a\n"), "matrix.shard == 'a'"), "");
  assert.match(problems(m("        include:\n          - os: x\n"), "matrix.shard == 'a'"), undeclared);
  assert.equal(problems(m("        include: ${{ fromJSON(needs.x.outputs.y) }}\n"), "matrix.shard == 'a'"), "");
});

test("web-tests run: a quarantined web suite is skipped in a pull request's, a merge group's and a push's run, and runs in every other", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10"),
    "web/test-2.mjs": suite("// ci: web order=20\n// ci: other order=10"),
    ".github/workflows/ci.yml": workflow("web", "other"),
  });
  const entry = { suite: "web", name: "web/test-2.mjs", issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] };
  writeFileSync(join(dir, "q.json"), JSON.stringify([entry]));
  const run = (env: Record<string, string>, ...args: string[]) => {
    rmSync(join(dir, "log.txt"), { force: true });
    const r = spawnSync(process.execPath, [script, "run", ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, GITHUB_EVENT_NAME: "", SB_QUARANTINE: "", SB_QUARANTINE_LIST: join(dir, "q.json"), ...env },
    });
    const log = existsSync(join(dir, "log.txt")) ? readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]) : [];
    return { ...r, log };
  };
  for (const event of ["pull_request", "merge_group", "push"]) {
    const r = run({ GITHUB_EVENT_NAME: event }, "web");
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.log, ["test-1.mjs"], event);
    assert.match(r.stdout, /quarantine: skipped \(it runs nightly\): web: node web\/test-2\.mjs \(#7, until 2026-12-10\)/);
    assert.match(r.stdout, /web-tests: ran 1 of 1 \(web\)/);
    // (every run of the suite: its other target too, where nothing else is left to run)
    const o = run({ GITHUB_EVENT_NAME: event }, "other");
    assert.equal(o.status, 0, o.stderr);
    assert.deepEqual(o.log, []);
    assert.match(o.stdout, /every suite of other is quarantined: nothing to run/);
  }
  const others: Record<string, string>[] = [{ GITHUB_EVENT_NAME: "schedule" }, { GITHUB_EVENT_NAME: "workflow_dispatch" }, {}, { GITHUB_EVENT_NAME: "merge_group", SB_QUARANTINE: "off" }, { GITHUB_EVENT_NAME: "push", SB_QUARANTINE: "off" }];
  for (const env of others) {
    const r = run(env, "web");
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.log, ["test-1.mjs", "test-2.mjs"], JSON.stringify(env));
  }
  // (a skip applies after the shard: the shards' suites don't move)
  const s = run({ GITHUB_EVENT_NAME: "merge_group" }, "web", "--shard", "2/2");
  assert.equal(s.status, 0, s.stderr);
  assert.deepEqual(s.log, []);
  // (a malformed list fails the run: nothing runs on a list nobody can read)
  writeFileSync(join(dir, "q.json"), JSON.stringify([{ ...entry, name: "web/helper.mjs" }]));
  const bad = run({ GITHUB_EVENT_NAME: "merge_group" }, "web");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /quarantine list is malformed/);
  assert.deepEqual(bad.log, []);
});

// (the four ways the gate's skip could go wrong unseen: the checked-in list unread, a name matched by its basename, a
// parallel target dispatched before the skip, and a malformed list accepted outside the gate)
test("web-tests run: a pull request's and a merge group's run read the list at their base commit, never their own tree's", () => {
  const entry = (name: string) => ({ suite: "web", name, issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] });
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10"),
    "web/test-2.mjs": suite("// ci: web order=20"),
    ".github/workflows/ci.yml": workflow("web"),
    "test/quarantine.json": JSON.stringify([entry("web/test-2.mjs")]),
  });
  // (the script and the list module copied beside the list, as in a checkout: the list is the one next to them)
  mkdirSync(join(dir, "scripts"));
  for (const f of ["web-tests.mjs", "changed-suites.mjs", "quarantine.mjs", "check-no-server-imports.mjs"]) writeFileSync(join(dir, "scripts", f), readFileSync(join(__dirname, "..", "..", "scripts", f)));
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const base = git("rev-parse", "HEAD");
  // (the change's own tree: it lists test-1 too, and drops test-2)
  writeFileSync(join(dir, "test/quarantine.json"), JSON.stringify([entry("web/test-1.mjs")]));
  const run = (env: NodeJS.ProcessEnv) => {
    rmSync(join(dir, "log.txt"), { force: true });
    const e: NodeJS.ProcessEnv = { ...process.env, SB_QUARANTINE: "", ...env };
    delete e.SB_QUARANTINE_LIST;
    const r = spawnSync(process.execPath, [join(dir, "scripts", "web-tests.mjs"), "run", "web"], { cwd: dir, encoding: "utf8", env: e });
    assert.equal(r.status, 0, r.stderr);
    return { ...r, log: readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]) };
  };
  const payload = (name: string, body: unknown) => {
    writeFileSync(join(dir, name), JSON.stringify(body));
    return join(dir, name);
  };
  const pr = payload("pr.json", { pull_request: { base: { sha: base } } });
  const mg = payload("mg.json", { merge_group: { base_sha: base } });
  for (const [event, path] of [["pull_request", pr], ["merge_group", mg]]) {
    const r = run({ GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: path });
    assert.deepEqual(r.log, ["test-1.mjs"], `${event}: the base's list (test-2 skipped), not the tree's (test-1 run)`);
    assert.match(r.stdout, /quarantine: skipped \(it runs nightly\): web: node web\/test-2\.mjs/);
  }
  // (a push reads its own tree's list)
  assert.deepEqual(run({ GITHUB_EVENT_NAME: "push", GITHUB_EVENT_PATH: pr }).log, ["test-2.mjs"], "push: the tree's list");
  // (no base sha, or a base that can't be read: nothing skipped, never the tree's list)
  for (const path of [payload("none.json", {}), payload("bad.json", { pull_request: { base: { sha: "0".repeat(40) } } })]) {
    const r = run({ GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: path });
    assert.deepEqual(r.log.sort(), ["test-1.mjs", "test-2.mjs"], `${path}: nothing skipped`);
  }
});

test("web-tests run: a listed suite is matched by its whole path, never its basename", () => {
  const dir = repo({
    "web/workspace/test-export.mjs": suite("// ci: web order=10 env=FLAVOR=workspace"),
    "web/board/test-export.mjs": suite("// ci: web order=20 env=FLAVOR=board"),
    ".github/workflows/ci.yml": workflow("web"),
    "q.json": JSON.stringify([{ suite: "web", name: "web/workspace/test-export.mjs", issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }]),
  });
  const r = spawnSync(process.execPath, [script, "run", "web"], { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: "merge_group", SB_QUARANTINE: "", SB_QUARANTINE_LIST: join(dir, "q.json") } });
  assert.equal(r.status, 0, r.stderr);
  // (each line: the script's basename, its arguments, then FLAVOR)
  assert.deepEqual(readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n"), ["test-export.mjs board"]);
});

test("web-tests run: in a parallel target a listed suite is skipped before any worker starts", () => {
  const files: Record<string, string> = { ".github/workflows/ci.yml": workflow("web-runner") };
  for (let i = 1; i <= 4; i++) files[`web/test-${i}.mjs`] = suite(`// ci: web-runner order=${i}0`);
  files["q.json"] = JSON.stringify([{ suite: "web", name: "web/test-3.mjs", issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }]);
  const dir = repo(files);
  const r = spawnSync(process.execPath, [script, "run", "web-runner"], { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: "pull_request", SB_QUARANTINE: "", SB_QUARANTINE_LIST: join(dir, "q.json") } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]).sort(), ["test-1.mjs", "test-2.mjs", "test-4.mjs"]);
  assert.doesNotMatch(r.stdout, /START web-runner: node web\/test-3\.mjs/);
  assert.match(r.stdout, /quarantine: skipped \(it runs nightly\): web-runner: node web\/test-3\.mjs/);
});

test("web-tests run: a malformed list fails the nightly run too, before any suite starts", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10"),
    ".github/workflows/ci.yml": workflow("web"),
    "q.json": "[{ not json",
  });
  for (const event of ["schedule", "push", ""]) {
    rmSync(join(dir, "log.txt"), { force: true });
    const r = spawnSync(process.execPath, [script, "run", "web"], { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: event, SB_QUARANTINE: "", SB_QUARANTINE_LIST: join(dir, "q.json") } });
    assert.equal(r.status, 1, event);
    assert.match(r.stderr, /quarantine list is malformed/);
    assert.equal(existsSync(join(dir, "log.txt")), false, `${event}: no suite ran`);
  }
});

// (a quarantined suite that still runs in CI, outside the gate, only reports: last, under a hard timeout that kills its
// whole process group, its result a warning that never fails the job; master's web-runner at 77487e93 failed on
// web/test-plotly.mjs's hang, #14396.  Outside CI it runs as any suite.)
const hangs = (header: string) =>
  `${header}\nimport { spawn } from "node:child_process";\nimport { appendFileSync, writeFileSync } from "node:fs";\n` +
  `appendFileSync("log.txt", import.meta.url.split("/").pop() + "\\n");\n` +
  // (its child holding the suite's output open; on Linux, where the marker sweep finds it, in a session of its own as
  //  web/plotly/browser.mjs starts Chrome, elsewhere in the suite's group, which is all the runner ends there.  Bounded:
  //  it exits by itself after 30 s, so a runner that fails to end it fails a row rather than hanging the test run)
  `const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "inherit", detached: process.platform === "linux" });\n` +
  `writeFileSync("grandchild.pid", String(c.pid));\nsetInterval(() => {}, 1000);\n`;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// (a killed process still answers kill(pid, 0) until it has died and been reaped, which nothing here waits for: polled,
// for much less than the 30 s after which the tests' helpers exit by themselves, so one never killed still fails, #22185)
const gone = async (pid: number) => {
  for (const end = Date.now() + 5000; alive(pid) && Date.now() < end;) await new Promise((r) => setTimeout(r, 20));
  return !alive(pid);
};
const reportRepo = (target: string) => {
  const dir = repo({
    "web/test-1.mjs": suite(`// ci: ${target} order=10`, 3),
    "web/test-2.mjs": hangs(`// ci: ${target} order=20`),
    "web/test-3.mjs": suite(`// ci: ${target} order=30`),
    "web/test-4.mjs": suite(`// ci: ${target} order=40`),
    ".github/workflows/ci.yml": workflow(target),
    "q.json": JSON.stringify(["web/test-1.mjs", "web/test-2.mjs"].map((name, i) => ({ suite: "web", name, issue: 7 + i, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }))),
  });
  return dir;
};
const ciEnv = (dir: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv =>
  ({ ...process.env, GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", SB_QUARANTINE: "", SB_QUARANTINE_LIST: join(dir, "q.json"), SB_QUARANTINE_TIMEOUT_S: "2", ...extra });

for (const target of ["web", "web-runner"]) {
  test(`web-tests run (${target}): in CI a quarantined suite that runs only reports its failure; a hang is the job's failure, once every suite has run`, async () => {
    const dir = reportRepo(target);
    const extras: Record<string, string>[] = [{}, { GITHUB_EVENT_NAME: "schedule", SB_QUARANTINE: "off" }];
    for (const extra of extras) {
      rmSync(join(dir, "log.txt"), { force: true });
      const t0 = Date.now();
      const r = spawnSync(process.execPath, [script, "run", target], { cwd: dir, encoding: "utf8", env: ciEnv(dir, extra) });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.ok(Date.now() - t0 < 30_000, "the hang ends at its timeout");
      // (the others first, in their order; then the quarantined ones)
      const log = readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]);
      // (the ordinary suites first, in either runner; then the report-only ones)
      assert.deepEqual(log.slice(0, 2).sort(), ["test-3.mjs", "test-4.mjs"]);
      assert.deepEqual(log.slice(2).sort(), ["test-1.mjs", "test-2.mjs"]);
      assert.match(r.stdout, /::warning::quarantine: [a-z-]+: node web\/test-1\.mjs failed \(exit 3\) after [0-9.]+s; reported, not counted \(#7, until 2026-12-10\)/);
      assert.match(r.stdout, /^::error::quarantine: [a-z-]+: node web\/test-2\.mjs cut off, its process group killed after [0-9.]+s: it has no result, which is no pass \(#8/m);
      assert.match(r.stdout, /web-tests: ran 4 of 4/);
      assert.ok(await gone(Number(readFileSync(join(dir, "grandchild.pid"), "utf8"))), "the hung suite's own child is killed too");
    }
  });
}

// (a suite of many cases says after each how many have ended: a run that stops short of them is red, however it ended, and
// says how far it came; one that reached the last is a warning, red or green; its header's limit= is its own timeout)
for (const target of ["web", "web-runner"]) {
  test(`web-tests run (${target}): a quarantined suite that ends before its last case is red, and says where`, () => {
    const says = (header: string, lines: string[], end: string) => `// ci: ${target} ${header}\nfor (const l of ${JSON.stringify(lines)}) console.log(l);\n${end}\n`;
    const run = (body: string) => {
      const dir = repo({
        "web/test-1.mjs": body,
        "web/test-2.mjs": suite(`// ci: ${target} order=20`),
        ".github/workflows/ci.yml": workflow(target),
        "q.json": JSON.stringify(["web/test-1.mjs", "web/test-2.mjs"].map((name) => ({ suite: "web", name, issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }))),
      });
      const env = ciEnv(dir);
      delete env.SB_QUARANTINE_TIMEOUT_S;
      const r = spawnSync(process.execPath, [script, "run", target], { cwd: dir, encoding: "utf8", env });
      assert.match(r.stdout, /quarantine: [a-z-]+: node web\/test-2\.mjs passed/, "the suite after it runs");
      return r;
    };
    const two = ["case a (1 of 3 cases)", "case b (2 of 3 cases)"], all = [...two, "case c (3 of 3 cases)"];
    const hang = run(says("order=10 limit=2", two, "setInterval(() => {}, 1000);"));
    assert.equal(hang.status, 1);
    assert.match(hang.stdout, /^::error::.*test-1\.mjs cut off, its process group killed, 2 of 3 cases after [2-9]\.[0-9]s: /m);
    const early = run(says("order=10", two, "process.exit(0);"));
    assert.equal(early.status, 1);
    assert.match(early.stdout, /^::error::.*test-1\.mjs ended early, 2 of 3 cases after /m);
    const unknown = run(says("order=10", ["(0 of ? cases)"], "process.exit(1);"));
    assert.equal(unknown.status, 1);
    assert.match(unknown.stdout, /^::error::.*test-1\.mjs ended early, 0 of \? cases after /m);
    // (one that says its count, by its limit=, and ended without any: its imports failed, say. Of any other that is a failure)
    const none = (header: string) => run(says(header, [], `throw new SyntaxError("no export named x");`));
    const first = none("order=10 limit=30"), other = none("order=10");
    assert.equal(first.status, 1);
    assert.match(first.stdout, /^::error::.*test-1\.mjs ended before its first case after /m);
    assert.equal(other.status, 0, other.stdout + other.stderr);
    assert.match(other.stdout, /^::warning::.*test-1\.mjs failed \(exit 1\) after /m);
    const killed = run(says("order=10", all, `process.kill(process.pid, "SIGKILL");`));
    assert.equal(killed.status, 1);
    assert.match(killed.stdout, /^::error::.*test-1\.mjs killed \(SIGKILL\), 3 of 3 cases after /m);
    for (const [code, how] of [[0, "passed"], [1, "failed \\(exit 1\\)"]] as const) {
      const whole = run(says("order=10", all, `process.exitCode = ${code};`));
      assert.equal(whole.status, 0, whole.stdout + whole.stderr);
      assert.match(whole.stdout, new RegExp(`^::warning::.*test-1\\.mjs ${how} after .*reported, not counted`, "m"));
    }
  });
}

test("web-tests run: outside CI a quarantined suite runs as any suite, its failure the run's", () => {
  const dir = reportRepo("web");
  const env = ciEnv(dir);
  delete env.GITHUB_ACTIONS;
  const r = spawnSync(process.execPath, [script, "run", "web"], { cwd: dir, encoding: "utf8", env });
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /FAILED web: node web\/test-1\.mjs \(exit 3\)/);
  assert.doesNotMatch(r.stdout, /::warning::quarantine/);
});

test("web-tests run: in CI a suite that isn't quarantined still fails the run", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10", 5),
    "web/test-2.mjs": suite("// ci: web order=20"),
    ".github/workflows/ci.yml": workflow("web"),
    "q.json": JSON.stringify([{ suite: "web", name: "web/test-2.mjs", issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }]),
  });
  const r = spawnSync(process.execPath, [script, "run", "web"], { cwd: dir, encoding: "utf8", env: ciEnv(dir) });
  assert.equal(r.status, 5, r.stdout + r.stderr);
});

test("web-tests run: a SIGTERM during a quarantined suite ends it, its group too, and the run with 143", async () => {
  const dir = repo({
    "web/test-2.mjs": hangs("// ci: web order=20"),
    ".github/workflows/ci.yml": workflow("web"),
    "q.json": JSON.stringify([{ suite: "web", name: "web/test-2.mjs", issue: 8, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }]),
  });
  const child = spawn(process.execPath, [script, "run", "web"], { cwd: dir, env: ciEnv(dir, { SB_QUARANTINE_TIMEOUT_S: "60" }), stdio: "ignore" });
  const pidFile = join(dir, "grandchild.pid");
  for (let i = 0; i < 200 && !existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(existsSync(pidFile), "the suite started");
  child.kill("SIGTERM");
  const code = await new Promise((r) => child.on("close", (c) => r(c)));
  assert.equal(code, 143);
  assert.ok(await gone(Number(readFileSync(pidFile, "utf8"))), "its group is ended");
});

// (a Codex review of #15803: a report-only suite's own exit is its result whatever holds its output; what it started is
// ended, the marked and the unmarked; no report-only suite starts beside an ordinary one; its warning starts a line;
// and a job's cancellation doesn't wait for its timeout)
const script2 = (header: string, body: string) => `${header}\nimport { spawn } from "node:child_process";\nimport { appendFileSync, writeFileSync } from "node:fs";\n${body}\n`;
// (helpers in sessions of their own: the marker sweep that ends them reads /proc, so Linux only; each exits by itself
// after 30 s)
for (const target of ["web", "web-runner"]) {
  test(`web-tests run (${target}): a report-only suite's exit is its result, though helpers hold its output`, { skip: process.platform !== "linux" && "the marker sweep is Linux's" }, async () => {
    const dir = repo({
      // (a helper in a session of its own holding stdout, with the marker; and one that drops the marker)
      "web/test-1.mjs": script2(`// ci: ${target} order=10`,
        `const a = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "inherit", detached: true });\n` +
        `const b = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "inherit", detached: true, env: { PATH: process.env.PATH } });\n` +
        `writeFileSync("helpers.pid", a.pid + " " + b.pid);\nprocess.stdout.write("progress...");\nprocess.exit(3);`),
      ".github/workflows/ci.yml": workflow(target),
      "q.json": JSON.stringify([{ suite: "web", name: "web/test-1.mjs", issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }]),
    });
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [script, "run", target], { cwd: dir, encoding: "utf8", env: ciEnv(dir, { SB_QUARANTINE_TIMEOUT_S: "60" }) });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(Date.now() - t0 < 15_000, `it ends at its exit, not at a helper's or the timeout's (${Date.now() - t0} ms)`);
    assert.match(r.stdout, /^::warning::quarantine: [a-z-]+: node web\/test-1\.mjs failed \(exit 3\)/m, "its own line, its own exit");
    const [a, b] = readFileSync(join(dir, "helpers.pid"), "utf8").split(" ").map(Number);
    assert.ok(await gone(a), "the marked helper is ended");
    if (alive(b)) process.kill(b, "SIGKILL");
  });
}

for (const solo of [true, false]) test(`web-tests run (web-runner): ordinary suites are drained before a report-only suite starts (${solo ? "solo" : "not solo"})`, () => {
  const mark = (name: string, ms: number) => script2(`// ci: web-runner order=${name === "q" ? 5 : name === "p1" ? 10 : 20}${name === "q" && solo ? " solo" : ""}`,
    `appendFileSync("log.txt", "${name}-start " + Date.now() + "\\n");\nsetTimeout(() => appendFileSync("log.txt", "${name}-end " + Date.now() + "\\n"), ${ms});`);
  const dir = repo({
    "web/test-q.mjs": mark("q", 100),
    "web/test-p1.mjs": mark("p1", 400),
    "web/test-p2.mjs": mark("p2", 300),
    ".github/workflows/ci.yml": workflow("web-runner"),
    "q.json": JSON.stringify([{ suite: "web", name: "web/test-q.mjs", issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }]),
  });
  const r = spawnSync(process.execPath, [script, "run", "web-runner"], { cwd: dir, encoding: "utf8", env: ciEnv(dir) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const ev = readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]);
  const qStart = ev.indexOf("q-start");
  assert.ok(qStart > ev.indexOf("p1-end") && qStart > ev.indexOf("p2-end"), ev.join(" "));
});

test("web-tests run: a cancelled report-only suite that ignores SIGTERM is killed after a grace, not at its timeout", async () => {
  const dir = repo({
    "web/test-1.mjs": script2("// ci: web order=10",
      `process.on("SIGTERM", () => {});\nwriteFileSync("started", String(process.pid));\nsetInterval(() => {}, 1000);`),
    ".github/workflows/ci.yml": workflow("web"),
    "q.json": JSON.stringify([{ suite: "web", name: "web/test-1.mjs", issue: 7, since: "2026-12-03", expires: "2026-12-10", evidence: [1] }]),
  });
  const child = spawn(process.execPath, [script, "run", "web"], { cwd: dir, env: ciEnv(dir, { SB_QUARANTINE_TIMEOUT_S: "120" }), stdio: "ignore" });
  for (let i = 0; i < 200 && !existsSync(join(dir, "started")); i++) await new Promise((r) => setTimeout(r, 50));
  const t0 = Date.now();
  child.kill("SIGTERM");
  const code = await new Promise((r) => child.on("close", (c) => r(c)));
  assert.equal(code, 143);
  assert.ok(Date.now() - t0 < 15_000, `ended after the grace (${Date.now() - t0} ms)`);
  assert.ok(await gone(Number(readFileSync(join(dir, "started"), "utf8"))), "the suite is killed");
});

// (an expired entry is inert, the coordinator's ruling of Dec 15 2026: the gate runs its suite, and in CI outside the gate
// its failure is the job's, not a report)
test("web-tests run: an expired web entry skips nothing and reports nothing; its failure is the run's", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10"),
    "web/test-2.mjs": suite("// ci: web order=20", 4),
    ".github/workflows/ci.yml": workflow("web"),
    "q.json": JSON.stringify([{ suite: "web", name: "web/test-2.mjs", issue: 7, since: "2026-11-20", expires: "2026-11-25", evidence: [1] }]),
  });
  for (const extra of [{ GITHUB_EVENT_NAME: "merge_group" }, { GITHUB_EVENT_NAME: "workflow_dispatch" }]) {
    rmSync(join(dir, "log.txt"), { force: true });
    const r = spawnSync(process.execPath, [script, "run", "web"], { cwd: dir, encoding: "utf8", env: ciEnv(dir, extra) });
    assert.equal(r.status, 4, `${extra.GITHUB_EVENT_NAME}: ${r.stdout}${r.stderr}`);
    assert.deepEqual(readFileSync(join(dir, "log.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]), ["test-1.mjs", "test-2.mjs"]);
    assert.doesNotMatch(r.stdout, /quarantine: skipped|::warning::quarantine/);
  }
});

test("web-tests run: an entry whose since is still to come skips nothing", () => {
  const dir = repo({
    "web/test-1.mjs": suite("// ci: web order=10"),
    "web/test-2.mjs": suite("// ci: web order=20", 4),
    ".github/workflows/ci.yml": workflow("web"),
    "q.json": JSON.stringify([{ suite: "web", name: "web/test-2.mjs", issue: 7, since: "2026-12-08", expires: "2026-12-15", evidence: [1] }]),
  });
  const r = spawnSync(process.execPath, [script, "run", "web"], { cwd: dir, encoding: "utf8", env: ciEnv(dir, { GITHUB_EVENT_NAME: "merge_group" }) });
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /quarantine: skipped/);
});
