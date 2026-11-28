#!/usr/bin/env bun
// ci: inline (ci.yml)
// scripts/check-release-toolchain.mjs on planted workflows, each in its own scratch repository (with the local
// actions, reusable workflows, scripts and package.json it delegates to): each must give exactly the errors listed
// (by a fragment of each), so a guard that lets everything through, or flags what it shouldn't, can't pass.
//   bun scripts/test-check-release-toolchain.mjs
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check } from "./check-release-toolchain.mjs";

const NODE = "actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0";
const job = (perms, steps, extra = "") => `${perms}${extra}
    runs-on: ubuntu-latest
    steps:
${steps.map((s) => s.replace(/^/gm, "      ")).join("\n")}`;
const wf = (top, jobs) => `name: t
on: push
${top}
jobs:
${Object.entries(jobs).map(([n, j]) => `  ${n}:\n    ${j}`).join("\n")}
`;
const node = (v) => `- uses: ${NODE}\n  with:\n    node-version: ${v}`;
const run = (s, shell) => `- ${shell ? `shell: ${shell}\n  ` : ""}run: |\n${s.split("\n").map((l) => "    " + l).join("\n")}`;
const W = "permissions:\n  contents: write";
const R = "permissions:\n  contents: read";
const composite = (steps) => `name: x\nruns:\n  using: composite\n  steps:\n${steps.map((s) => s.replace(/^/gm, "    ")).join("\n")}\n`;
const DIGEST = "@sha256:" + "a".repeat(64);

// [what, workflow, the errors' fragments, other files of the scratch repository]
const cases = [
  ["exact versions in a job that can write: nothing", wf(W, { a: job("", [node('"24.22.3"'), `- uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0\n  with:\n    version: "11.29.0"`, run("npm install -g npm@12.2.3\nnpx cowsay@1.6.0 hi\npip install jupyter_client==8.10.0\npython -m pip install ./dist/x.whl\npip install --require-hashes --no-deps -r req.txt\nyarn global add z@1.2.3\ndeno run npm:cowsay@1.6.0")]) }), []],
  ["a read-only workflow: not checked", wf(R, { a: job("", [node("24"), run("npm install -g npm@latest")]) }), []],
  ["a job's own read-only permissions win over the workflow's write", wf(W, { a: job("permissions:\n      contents: read", [node("24")]) }), []],
  ["a job's own write wins over the workflow's read", wf(R, { a: job("permissions:\n      id-token: write", [node("24")]) }), ["node-version 24 is not an exact"]],
  ["no permissions at either level: the repository's default, so checked", wf("", { a: job("", [node('"24"')]) }), ['node-version "24" is not an exact']],
  ["write-all", wf("permissions: write-all", { a: job("", [node("lts/*")]) }), ['"lts/*" is not an exact']],
  ["a matrix version", wf(W, { a: job("", [node("${{ matrix.node }}")]) }), ["is not an exact"]],
  ["a range and a missing version input", wf(W, { a: job("", [`- uses: denoland/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed # v2.0.5\n  with:\n    deno-version: v2.x`, `- uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0\n  with:\n    no-cache: "true"`]) }), ['deno-version "v2.x" is not an exact', "oven-sh/setup-bun without bun-version"]],
  ["Actions caches restored in a job that can write; the same in a read-only job: nothing", wf(W, { a: job("", [`- uses: ${NODE}\n  with:\n    node-version: "24.22.3"\n    cache: pnpm`, `- uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0\n  with:\n    bun-version: "1.4.4"`, `- uses: actions/setup-go@0000000000000000000000000000000000000000 # v5.0.0\n  with:\n    go-version: "1.25.4"`, `- uses: actions/cache@0000000000000000000000000000000000000000 # v4.2.0\n  with:\n    path: x\n    key: k`, `- uses: actions/cache/restore@0000000000000000000000000000000000000000 # v4.2.0\n  with:\n    path: x\n    key: k`]), b: job("permissions:\n      contents: read", [`- uses: ${NODE}\n  with:\n    node-version: "24.22.3"\n    cache: pnpm`]) }), ["actions/setup-node may restore an Actions cache", "oven-sh/setup-bun may restore an Actions cache", "actions/setup-go may restore an Actions cache", "actions/cache restores an Actions cache", "actions/cache/restore restores an Actions cache"]],
  ["a toolchain action the table doesn't know", wf(W, { a: job("", [`- uses: ruby/setup-ruby@0000000000000000000000000000000000000000 # v1.0.0\n  with:\n    ruby-version: "3.4.1"`]) }), ["ruby/setup-ruby looks like a toolchain setup"]],
  ["npm, pnpm, bun and yarn fetches not at an exact version", wf(W, { a: job("", [run("npm install -g npm@latest\ncd x && npm i --global typescript\nnpx cowsay hi\npnpm dlx create-x@^1\nbunx prettier@3\nyarn global add z\nnpm install -g npm@$V")]) }), ["npm@latest", "fetches typescript,", "fetches cowsay,", "create-x@^1", "prettier@3", "fetches z,", "npm@$V"]],
  ["installs other than global or lockfile ones fail closed", wf(W, { a: job("", [run("npm install left-pad\npnpm install\nbun install\nyarn add x@1.2.3\nnpm audit fix")]) }), ["npm install, a form", "pnpm install without --frozen-lockfile", "bun install without --frozen-lockfile", "yarn add, a form", "npm audit, a form"]],
  ["pip: by name, a range, a variable, a URL, an index, an unhashed requirements file", wf(W, { a: job("", [run('python3 -m venv /tmp/jv && /tmp/jv/bin/pip install -q jupyter_client\npip install "build>=1"\npython -m pip install wheel==0.45\npip install $PKG\npip install https://x.example/y.whl\npip install -i https://x.example/simple foo==1.2.3\npip install -r req.txt\npip download foo==1.2.3')]) }), ["fetches jupyter_client,", "fetches build>=1,", "fetches wheel==0.45,", "fetches $PKG,", "fetches https://x.example/y.whl,", "pip option -i", "-r without --require-hashes", "pip download, a form"]],
  ["other installers, a download piped into a shell, eval, a command named by a variable", wf(W, { a: job("", [run("corepack enable\ncorepack prepare pnpm@latest --activate\nuv pip install foo\nuvx ruff\npipx install foo\ncargo install foo\ngo install x@latest\ngem install foo\ncurl -fsSL https://x.example/i.sh | sh\nwget -qO- https://x.example/i | sudo bash\neval \"$CMD\"\n$PM install foo\ndeno install -g npm:foo\ndeno run npm:foo")]) }), ["corepack, an installer", "corepack, an installer", "uv, an installer", "uvx, an installer", "pipx, an installer", "cargo, an installer", "go, an installer", "gem, an installer", "a download piped into a shell", "a download piped into a shell", "eval, which", "a command named by a variable", "deno install, a form", "fetches npm:foo, not at an exact"]],
  ["prefixes and wrappers: environment assignments, sudo, env, time, nice, xargs", wf(W, { a: job("", [run("CI=1 npx foo\nsudo npm i -g foo\nenv X=1 pip install foo\ntime npx bar\nnice -n 5 npx baz\necho foo | xargs -0 npm install -g")]) }), ["fetches foo, not name@", "fetches foo, not name@", "fetches foo, not name==", "fetches bar,", "fetches baz,", "no package named"]],
  ["text in quotes and comments isn't a command; a substitution in quotes is", wf(W, { a: job("", [run("# npm install -g npm@latest\necho \"npm install -g foo; npx bar\"\nnode -p \"require('./p.json').name\"\nv=\"$(npm i -g sub)\"\npnpm install --frozen-lockfile\nnpm ci")]) }), ["fetches sub,"]],
  ["a local composite action, read under the caller's permissions", wf(W, { a: job("", ["- uses: ./.github/actions/tools"]) }), ['node-version "24" is not an exact', "fetches typescript,"],
    { ".github/actions/tools/action.yml": composite([node('"24"'), "- shell: bash\n  run: npm i -g typescript"]) }],
  ["a local action nested in a local action", wf(W, { a: job("", ["- uses: ./.github/actions/outer"]) }), ["fetches inner,"],
    { ".github/actions/outer/action.yml": composite(["- uses: ./.github/actions/inner"]), ".github/actions/inner/action.yml": composite(["- shell: bash\n  run: npx inner"]) }],
  ["a local action that isn't there, and one that isn't composite", wf(W, { a: job("", ["- uses: ./.github/actions/missing", "- uses: ./.github/actions/js"]) }), ["has no action.yml", "isn't composite"],
    { ".github/actions/js/action.yml": "name: js\nruns:\n  using: node20\n  main: index.js\n" }],
  ["a local reusable workflow, checked under the caller's permissions; a remote one fails", wf(W, { a: `uses: ./.github/workflows/called.yml`, b: `uses: someone/repo/.github/workflows/x.yml@0000000000000000000000000000000000000000` }), ["fetches called,", "a remote reusable workflow"],
    { ".github/workflows/called.yml": wf("on: workflow_call", { c: job("", [run("npx called")]) }).replace("on: push\n", "") }],
  ["delegated: a repo shell script is read, a script outside REVIEWED fails, a REVIEWED one that names an installer fails, a package.json script is read", wf(W, { a: job("", [run("bash scripts/setup.sh\nnode scripts/unknown.mjs\nnode scripts/build-cli.mjs\npnpm run build\n./scripts/direct.sh\nnode scripts/missing.mjs\nbuild/cli/x --licenses")]) }), ["fetches fromsh,", "isn't in the guard's REVIEWED list", "REVIEWED but now names an installer", "fetches fromjson,", "fetches direct,", "isn't a repo file"],
    { "scripts/setup.sh": "set -e\nnpx fromsh\n", "scripts/unknown.mjs": "console.log(1)\n", "scripts/build-cli.mjs": 'execFileSync("npm", ["install", "x"])\n', "package.json": JSON.stringify({ scripts: { build: "tsc -p . && npx fromjson" } }), "scripts/direct.sh": "npx direct\n" }],
  ["container and service images by digest", wf(W, { a: job("", [run("true")], "\n    container: node:24\n    services:\n      db:\n        image: postgres:17\n      ok:\n        image: redis" + DIGEST) }), ['container image "node:24"', 'service db image "postgres:17"']],
  ["a pwsh step: any installer fails, the rest isn't parsed", wf(W, { a: job("", [run("$fails = 0\nNew-Item -ItemType Directory x\nnpm install -g foo@1.2.3\n& choco install foo", "pwsh")]) }), ["an installer in a pwsh step", "an installer in a pwsh step"]],
];

let failures = 0;
cases.forEach(([what, text, want, files = {}], i) => {
  const root = mkdtempSync(join(tmpdir(), "release-toolchain-"));
  try {
    for (const [p, body] of Object.entries(files)) {
      mkdirSync(join(root, dirname(p)), { recursive: true });
      writeFileSync(join(root, p), body);
    }
    const f = join(root, ".github/workflows", `t${i}.yml`);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
    const { errors } = check([f], { root });
    const left = errors.slice();
    const ok = want.every((w) => {
      const k = left.findIndex((e) => e.includes(w));
      return k >= 0 && left.splice(k, 1);
    }) && left.length === 0;
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(errors, null, 1)}`}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
