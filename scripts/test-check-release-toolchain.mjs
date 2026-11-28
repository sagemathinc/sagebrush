#!/usr/bin/env bun
// ci: inline (ci.yml)
// scripts/check-release-toolchain.mjs on planted workflows: each must give exactly the errors listed (by a fragment of
// each), so a guard that lets everything through, or flags what it shouldn't, can't pass.
//   bun scripts/test-check-release-toolchain.mjs
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "./check-release-toolchain.mjs";

const NODE = "actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0";
const job = (perms, steps) => `${perms}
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
const run = (s) => `- run: |\n${s.split("\n").map((l) => "    " + l).join("\n")}`;
const W = "permissions:\n  contents: write";
const R = "permissions:\n  contents: read";

const cases = [
  ["exact versions in a job that can write: nothing", wf(W, { a: job("", [node('"24.22.3"'), `- uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0\n  with:\n    version: "11.29.0"`, run("npm install -g npm@12.2.3\nnpx cowsay@1.6.0 hi\npip install jupyter_client==8.10.0\npython -m pip install dist/*.whl ./pkg\nyarn global add z@1.2.3")]) }), []],
  ["a read-only workflow: not checked", wf(R, { a: job("", [node("24"), run("npm install -g npm@latest")]) }), []],
  ["a job's own read-only permissions win over the workflow's write", wf(W, { a: job("permissions:\n      contents: read", [node("24")]) }), []],
  ["a job's own write wins over the workflow's read", wf(R, { a: job("permissions:\n      id-token: write", [node("24")]) }), ["node-version 24 is not an exact"]],
  ["no permissions at either level: the repository's default, so checked", wf("", { a: job("", [node('"24"')]) }), ['node-version "24" is not an exact']],
  ["write-all", wf("permissions: write-all", { a: job("", [node("lts/*")]) }), ['"lts/*" is not an exact']],
  ["a range and a missing version input", wf(W, { a: job("", [`- uses: denoland/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed # v2.0.5\n  with:\n    deno-version: v2.x`, `- uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0`]) }), ['deno-version "v2.x" is not an exact', "oven-sh/setup-bun without bun-version"]],
  ["a toolchain action the table doesn't know", wf(W, { a: job("", [`- uses: ruby/setup-ruby@0000000000000000000000000000000000000000 # v1.0.0\n  with:\n    ruby-version: "3.4.1"`]) }), ["ruby/setup-ruby looks like a toolchain setup"]],
  ["npm, pnpm, bun and yarn fetches not at an exact version", wf(W, { a: job("", [run("npm install -g npm@latest\ncd x && npm i --global typescript\nnpx cowsay hi\npnpm dlx create-x@^1\nbunx prettier@3\nyarn global add z")]) }), ["npm@latest", "fetches typescript,", "fetches cowsay,", "create-x@^1", "prettier@3", "fetches z,"]],
  ["pip installs by name without ==X.Y.Z", wf(W, { a: job("", [run('python3 -m venv /tmp/jv && /tmp/jv/bin/pip install -q jupyter_client\npip install "build>=1"\npython -m pip install wheel==0.45')]) }), ["fetches jupyter_client,", "fetches build>=1,", "fetches wheel==0.45,"]],
  ["a comment, a local pnpm install and a lockfile install: nothing", wf(W, { a: job("", [run("# npm install -g npm@latest\npnpm install --frozen-lockfile\nnpm ci")]) }), []],
];

const dir = mkdtempSync(join(tmpdir(), "release-toolchain-"));
let failures = 0;
try {
  cases.forEach(([what, text, want], i) => {
    const f = join(dir, `${i}.yml`);
    writeFileSync(f, text);
    const { errors } = check([f]);
    const ok = errors.length === want.length && want.every((w) => errors.some((e) => e.includes(w)));
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(errors)}`}`);
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
