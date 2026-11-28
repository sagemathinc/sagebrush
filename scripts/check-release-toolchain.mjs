#!/usr/bin/env bun
// The toolchain of every job that can write (a release's contents, a package registry through OIDC, ...) is pinned
// to exact versions, as its actions are pinned to commits (scripts/check-action-pins.mjs): an action's commit doesn't
// pin the node, npm or deno it then installs.  In such a job (its permissions, or else the workflow's, grant any
// `write`, or are absent: the token's default is then the repository's setting, not this file):
//   - each setup action (the table below) names its version input, an exact X.Y.Z;
//   - an action whose name says it sets up a toolchain but isn't in the table fails, so a new one is decided here;
//   - a package a script installs globally or runs from a registry (npm, pnpm, yarn, bun: install -g, add -g,
//     npx, dlx, bunx) is name@X.Y.Z; one pip installs is name==X.Y.Z, or a local path.
// A job with read-only permissions isn't checked.
//   bun scripts/check-release-toolchain.mjs [files...]   (default: .github/workflows/*.yml)
// scripts/test-check-release-toolchain.mjs runs it on planted workflows first.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const EXACT = /^\d+\.\d+\.\d+$/;
// owner/repo of each setup action, and the input that names its version
export const SETUP = {
  "actions/setup-node": "node-version",
  "actions/setup-python": "python-version",
  "actions/setup-go": "go-version",
  "actions/setup-java": "java-version",
  "denoland/setup-deno": "deno-version",
  "oven-sh/setup-bun": "bun-version",
  "pnpm/action-setup": "version",
};
// (an action this matches and the table doesn't name)
const LOOKS_SETUP = /(^|\/)(setup-|action-setup|.*-toolchain)/;

function defaultFiles(root = ".") {
  const wf = join(root, ".github/workflows");
  return existsSync(wf) ? readdirSync(wf).sort().filter((f) => /\.ya?ml$/.test(f)).map((f) => join(wf, f)) : [];
}

// the permissions in force for a job: any write, or none stated at either level
export function canWrite(job, doc) {
  const p = job.permissions !== undefined ? job.permissions : doc.permissions;
  if (p === undefined || p === null) return true;
  if (typeof p === "string") return p === "write-all";
  return Object.values(p).some((v) => v === "write");
}

// the words of each command in a script: lines, then && || ; | split, quotes dropped
function commands(script) {
  const out = [];
  for (const line of script.replace(/\\\n/g, " ").split("\n")) {
    const code = line.replace(/(^|\s)#.*$/, "");
    for (const part of code.split(/&&|\|\||;|\|/)) {
      const words = part.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/^["']|["']$/g, ""));
      if (words.length) out.push(words);
    }
  }
  return out;
}

// the registry packages a command installs or runs, and the rule each must meet: [spec, "npm" | "pip"]
function installs(words) {
  const base = (w) => w.split("/").pop();
  const args = (from) => words.slice(from).filter((w) => !w.startsWith("-"));
  const w0 = base(words[0] ?? "");
  const global = words.includes("-g") || words.includes("--global");
  if (w0 === "npm" && ["install", "i", "add"].includes(words[1]) && global) return args(2).map((s) => [s, "npm"]);
  if (w0 === "npx") return args(1).slice(0, 1).map((s) => [s, "npm"]);
  if (w0 === "npm" && words[1] === "exec") return args(2).slice(0, 1).map((s) => [s, "npm"]);
  if (w0 === "pnpm" && words[1] === "dlx") return args(2).slice(0, 1).map((s) => [s, "npm"]);
  if (w0 === "pnpm" && ["add", "install", "i"].includes(words[1]) && global) return args(2).map((s) => [s, "npm"]);
  if (w0 === "bunx") return args(1).slice(0, 1).map((s) => [s, "npm"]);
  if (w0 === "bun" && ["add", "install", "i"].includes(words[1]) && global) return args(2).map((s) => [s, "npm"]);
  if (w0 === "bun" && words[1] === "x") return args(2).slice(0, 1).map((s) => [s, "npm"]);
  if (w0 === "yarn" && words[1] === "global" && words[2] === "add") return args(3).map((s) => [s, "npm"]);
  // pip, pip3, a venv's bin/pip, python -m pip
  let i = -1;
  if (/^pip3?$/.test(w0)) i = 1;
  else if (/^python3?(\.\d+)?$/.test(w0) && words[1] === "-m" && /^pip3?$/.test(words[2])) i = 3;
  if (i >= 0 && words[i] === "install") return args(i + 1).map((s) => [s, "pip"]);
  return [];
}

function exactSpec(spec, kind) {
  if (kind === "pip") {
    // a local path or file (a wheel, a directory): built here, not fetched by name
    if (/^[./~$]/.test(spec) || spec.includes("/") || /\.(whl|tar\.gz|zip)$/.test(spec)) return true;
    const m = spec.match(/^([A-Za-z0-9_.-]+(?:\[[A-Za-z0-9_,.-]+\])?)==(.+)$/);
    return !!m && EXACT.test(m[2]);
  }
  // name@X.Y.Z or @scope/name@X.Y.Z
  const m = spec.match(/^(@[^@/]+\/[^@]+|[^@]+)@(.+)$/);
  return !!m && EXACT.test(m[2]);
}

export function check(files) {
  const errors = [];
  let jobs = 0;
  for (const file of files) {
    const doc = Bun.YAML.parse(readFileSync(file, "utf8"));
    for (const [name, job] of Object.entries(doc?.jobs ?? {})) {
      if (!job || typeof job !== "object" || !canWrite(job, doc)) continue;
      jobs++;
      (job.steps ?? []).forEach((step, k) => {
        const where = `${file}: job ${name}, step ${k + 1}${step.name ? ` (${step.name})` : ""}`;
        if (typeof step.uses === "string" && !step.uses.startsWith("./") && !step.uses.startsWith("docker://")) {
          const repo = step.uses.split("@")[0].split("/").slice(0, 2).join("/");
          const input = SETUP[repo];
          if (input !== undefined) {
            const v = step.with?.[input];
            if (v === undefined) errors.push(`${where}: ${repo} without ${input}: its default is whatever is current`);
            else if (typeof v !== "string" || !EXACT.test(v))
              errors.push(`${where}: ${repo} ${input} ${JSON.stringify(v)} is not an exact X.Y.Z (a string)`);
          } else if (LOOKS_SETUP.test(repo)) {
            errors.push(`${where}: ${repo} looks like a toolchain setup the guard doesn't know: add its version input to SETUP`);
          }
        }
        if (typeof step.run === "string")
          for (const words of commands(step.run))
            for (const [spec, kind] of installs(words))
              if (!exactSpec(spec, kind))
                errors.push(`${where}: "${words.join(" ")}" fetches ${spec}, not ${kind === "pip" ? "name==X.Y.Z" : "name@X.Y.Z"}`);
      });
    }
  }
  return { errors, jobs };
}

if (import.meta.main) {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : defaultFiles();
  const { errors, jobs } = check(files);
  for (const e of errors) console.log(e);
  console.log(errors.length ? `${errors.length} mutable toolchain inputs in jobs that can write` : `ok: ${jobs} jobs that can write, every toolchain input exact (${files.length} workflows)`);
  process.exit(errors.length ? 1 : 0);
}
