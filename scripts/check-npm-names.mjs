#!/usr/bin/env node
// The names this repository asks npm for. Its own packages there are `sagebrush`, `sagebrush-web` and those under
// @sagemathinc/. A name under the scope of optional/ and packages/ (SCOPE below) is a package set's: it is fetched from
// sagebrush.space by its checksum (src/pkgset.ts) and never through a package manager. So this refuses that scope
//   - anywhere in a package.json, a lock file, a workspace file or an .npmrc: names, versions, aliases, overrides;
//   - in a line of any tracked text that asks a package manager for it (npm install, npx, pnpm add, bun add, yarn add,
//     deno add, …; as shell, or as a list of words), an `npm:` specifier, or an address of an npm registry or mirror.
//   node scripts/check-npm-names.mjs [ROOT]
// scripts/test-check-npm-names.mjs runs it on made-up trees.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCOPE = "@sagebrush";
const FILES = /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lock|deno\.lock|\.npmrc)$/;
// (the scope, also as an address writes it)
const NAME = String.raw`(?:@|%40)${SCOPE.slice(1)}(?:\/|%2f)`;
const ANY = new RegExp(NAME, "i");
// (between a command's words: spaces, or a list's quotes and commas; then other words, options and packages)
const GAP = String.raw`["'\`]?[\s,\[]+["'\`]?`;
const ASKED = [
  new RegExp(String.raw`\b(?:npm|pnpm|yarn|bun|deno|corepack)(?:\.cmd)?\b(?:${GAP}--?[\w-]+(?:=\S*)?)*${GAP}(?:install|i|in|ins|add|exec|x|dlx|create|init|update|up|upgrade|link|ci|view|info|pack)\b.*${NAME}`, "i"),
  new RegExp(String.raw`\b(?:npx|bunx|pnpx)\b.*${NAME}`, "i"),
  new RegExp(String.raw`\bnpm:\/?${NAME}`, "i"),
  new RegExp(String.raw`(?:registry\.npmjs\.org|registry\.yarnpkg\.com|npm\.jsr\.io|jsdelivr\.net\/npm|unpkg\.com|esm\.sh|esm\.run|skypack\.dev|npmjs\.com\/package)\/\S*?${NAME}`, "i"),
];

/** What's wrong in the text of `file`: [line number, the line]. */
export function findings(file, text) {
  const out = [], whole = FILES.test(file), lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    // (a command goes on after a backslash: it is one line, named by its first)
    let line = lines[i];
    const at = i + 1;
    if (!whole) while (/\\\r?$/.test(line) && i + 1 < lines.length) line = line.replace(/\\\r?$/, " ") + lines[++i];
    if (!ANY.test(line)) continue;
    if (whole || ASKED.some((r) => r.test(line))) out.push([at, line.trim().slice(0, 200)]);
  }
  return out;
}

/** The same for every tracked file of the repository at `root`. */
export function check(root) {
  const out = [];
  for (const f of execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0")) {
    if (!f) continue;
    const p = join(root, f);
    // (a submodule, a link, a file deleted here but not yet in git)
    if (!lstatSync(p, { throwIfNoEntry: false })?.isFile()) continue;
    const b = readFileSync(p);
    if (!b.includes(SCOPE.slice(1)) || b.subarray(0, 8000).includes(0)) continue;
    for (const [n, line] of findings(f, b.toString("utf8"))) out.push(`${f}:${n}: ${line}`);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bad = check(resolve(process.argv[2] ?? join(fileURLToPath(import.meta.url), "..", "..")));
  if (bad.length) {
    console.error(`${bad.join("\n")}\n${bad.length} place(s) ask npm for a name under ${SCOPE}: this project's packages there are sagebrush, sagebrush-web and @sagemathinc/…`);
    process.exit(1);
  }
  console.log(`npm names: nothing asks npm for a name under ${SCOPE}`);
}
