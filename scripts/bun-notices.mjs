#!/usr/bin/env node
// What a program made by `bun build --compile` has to say about the Bun inside it: Bun's own licence page, whole, and the
// licence texts of everything that page names, each from the place the page names: a library Bun links, at the commit that
// version of Bun is built with (its scripts/build/deps); what Bun has ports of, whose version it doesn't say, from its
// default branch. Fails if a text can't be found, but for the few that have none (NO_TEXT below).
//   bun scripts/bun-notices.mjs 1.4.4        writes packages/sagebrush/BUN-NOTICES.txt (for a new Bun; needs the network)
//
// The file has three marks, which each program's build fills in (scripts/build-cli.mjs, host/build.ts): {{PROGRAM}} its name,
// {{SOURCE}} the commit it's built from, {{BUILD}} the commands, a line each, that make it with the `bun` first in PATH.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("bun-notices: which version of Bun?");
// (what Bun says it has; the page names only the major version)
if (process.versions.bun !== version) throw new Error(`bun-notices: run it with that Bun: bun scripts/bun-notices.mjs ${version}`);
const ICU = process.versions.icu;
const RAW = "https://raw.githubusercontent.com/", BUN = `oven-sh/bun/bun-v${version}`;
const get = async (url) => {
  for (let i = 0; ; i++) {
    const r = await fetch(url).catch(() => null);
    if (r?.ok) return (await r.text()).replaceAll("\r", "").replaceAll("\f", "").split("\n").map((l) => l.trimEnd()).join("\n").trim() + "\n";
    if (r?.status === 404) return null;
    if (i === 3) throw new Error(`bun-notices: ${url}: ${r?.status ?? "no answer"}`);
    await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
  }
};
const NAMES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE-MIT", "COPYING", "COPYING.txt", "LICENCE", "license", "license.md", "License.txt", "LICENSE-MIT.txt", "LICENSE.TXT", "MIT-LICENSE.txt", "LICENSE-APACHE", "readme.markdown", "README.md", "Readme.md", "readme.md"];
const text = async (repo, ref, dirs = [""]) => {
  for (const d of dirs) for (const n of NAMES) {
    let t = await get(`${RAW}${repo}/${ref}/${d}${n}`);
    // (a readme only for the licence in it)
    if (t && /readme/i.test(n)) t = /(^|\n)#* *(the )?(mit )?licen[cs]e[^\n]*\n[\s\S]*/i.exec(t)?.[0].trim().concat("\n") ?? null;
    if (t) return { t, file: `${repo}/${ref}/${d}${n}` };
  }
  return null;
};

const page = await get(`${RAW}${BUN}/LICENSE.md`);
// the libraries Bun links, at their commits
const deps = await (await fetch(`https://api.github.com/repos/oven-sh/bun/contents/scripts/build/deps?ref=bun-v${version}`)).json();
const pinned = [];
let webkit = null;
for (const f of deps.filter((f) => f.name.endsWith(".ts"))) {
  const s = await get(`${RAW}${BUN}/scripts/build/deps/${f.name}`);
  webkit ??= /WEBKIT_VERSION = "([0-9a-f]{40})"/.exec(s)?.[1] ?? null;
  const commit = /_COMMIT = "([0-9a-f]{40})"/.exec(s)?.[1], repo = /^\s*repo: "([^"]+)"/m.exec(s)?.[1];
  if (commit && repo) pinned.push([repo, commit, /_COMMIT = "[0-9a-f]{40}"; \/\/ (v[\d.]+)/.exec(s)?.[1]]);
}
if (!webkit || pinned.length < 15) throw new Error("bun-notices: Bun's list of what it links has another form now: read it");
// where a text is, for what doesn't have it where the page or the package says
const AT = { "webmproject/libwebp": (tag) => `webmproject/libwebp/${tag}/COPYING`, acorn: "acornjs/acorn/HEAD/acorn/LICENSE", "acorn-walk": "acornjs/acorn/HEAD/acorn-walk/LICENSE", esquery: "estools/esquery/HEAD/license.txt", "eslint-plugin-react-hooks": "facebook/react/HEAD/LICENSE", process: "defunctzombie/node-process/HEAD/LICENSE", "querystring-es3": "mike-spainhower/querystring/HEAD/License.md" };
// what has no text of its own: named with its licence on Bun's page, which is above them all
const NO_TEXT = { "@evanw": "a person's page", "@kipply": "a person's page", "https-browserify": "MIT", "@handlebars/parser": "ISC", boringssl: "above, at its commit", "several licenses": "above" };
const parts = [];
const add = (title, t) => parts.push({ title, t });
const need = async (title, repo, ref, dirs) => {
  const got = await text(repo, ref, dirs);
  if (got) add(`${title}  (${got.file})`, got.t);
  return !!got;
};
for (const f of ["Source/JavaScriptCore/COPYING.LIB", "Source/WebCore/LICENSE-LGPL-2.1", "Source/WebCore/LICENSE-APPLE"]) {
  const t = await get(`${RAW}oven-sh/WebKit/${webkit}/${f}`);
  if (!t) throw new Error(`bun-notices: WebKit has no ${f}`);
  add(`WebKit  (oven-sh/WebKit/${webkit}/${f})`, t);
}
const missing = [];
for (const [repo, ref, tag] of pinned) {
  const name = repo.split("/")[1];
  if (repo === "h2o/picohttpparser") {
    // (its licence is the comment its header begins with)
    const c = /^\/\*([\s\S]*?)\*\//.exec((await get(`${RAW}${repo}/${ref}/picohttpparser.h`)) ?? "")?.[1];
    if (c && /Permission is hereby granted/.test(c)) add(`${name}  (${repo}/${ref}/picohttpparser.h)`, c.split("\n").map((l) => l.replace(/^ \* ?/, "")).join("\n").trim() + "\n");
    else missing.push(repo);
  } else if (AT[repo] && tag) {
    const t = await get(RAW + AT[repo](tag));
    if (t) add(`${name}  (${AT[repo](tag)})`, t); else missing.push(repo);
  } else if (!(await need(name, repo, ref))) missing.push(repo);
}
const chrome = pinned.find(([r]) => r.endsWith("/lsquic"));
add("lsquic, the parts from Chromium", (await get(`${RAW}${chrome[0]}/${chrome[1]}/LICENSE.chrome`)) ?? (missing.push("LICENSE.chrome"), ""));
// everything else the page names
const have = new Set(["bun", "webkit", ...pinned.map(([r]) => r.split("/")[1].toLowerCase())]);
const links = [...page.matchAll(/\[`?([^\]`]+)`?(?:[^\]]*)\]\((https:\/\/[^)\s]+)\)/g)].map((m) => [m[1], m[2]]);
const found = await Promise.all(links.map(async ([name, url]) => {
  if (Object.hasOwn(NO_TEXT, name)) return;
  if (typeof AT[name] === "string") {
    const t = await get(RAW + AT[name]);
    if (!t) missing.push(`${name} ${url}`);
    return t && [`${name}  (${AT[name]})`, t];
  }
  if (name === "libicu") {
    const at = `unicode-org/icu/release-${ICU}/LICENSE`, t = await get(RAW + at);
    if (!t) missing.push(at);
    return t && [`${name}  (${at})`, t];
  }
  let m = /^https:\/\/github\.com\/([^/]+\/[^/#]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)\/([^#]*))?(?:#.*)?$/.exec(url), repo = m?.[1], dir = m?.[3];
  if (/npmjs\.com|crates\.io/.test(url)) {
    const id = url.replace(/^.*\/(?:package|crates)\/|^https:\/\/npmjs\.com\/(?!package)/, "");
    const meta = await (await fetch(url.includes("crates.io") ? `https://crates.io/api/v1/crates/${id}` : `https://registry.npmjs.org/${id}`, { headers: { "User-Agent": "licence-notices" } })).json();
    const at = meta.crate?.repository ?? meta.repository?.url ?? meta.repository ?? "";
    m = /github\.com[/:]([^/]+\/[^/#]+?)(?:\.git)?(?:[/#].*)?$/.exec(at) ?? /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(at);
    repo = m?.[1], dir = meta.repository?.directory;
  }
  if (!repo) return void missing.push(`${name} ${url}`);
  if (have.has(repo.split("/")[1].toLowerCase())) return;
  if (dir && /\.\w+$/.test(dir)) dir = dirname(dir);
  // (and in the folders above it)
  const up = (dir ?? "").replace(/\/$/, "").split("/").filter(Boolean), dirs = up.map((_, i) => up.slice(0, up.length - i).join("/") + "/").concat("");
  const got = await text(repo, m?.[2] && /^[0-9a-f]{40}$|\d\.\d/.test(m[2]) ? m[2] : "HEAD", dirs);
  if (!got) missing.push(`${name} ${url}`);
  return got && [`${name}  (${got.file})`, got.t];
}));
for (const f of found) if (f) add(...f);
// the notices Apache-2.0 asks to pass on
for (const at of ["microsoft/TypeScript/HEAD/NOTICE.txt", "microsoft/typescript-go/HEAD/NOTICE.txt"]) {
  const t = await get(RAW + at);
  if (t) add(`${at.split("/")[1]}: notices  (${at})`, t); else missing.push(at);
}
// (each text once, under all its names)
const byText = new Map();
for (const { title, t } of parts) byText.set(t, [...(byText.get(t) ?? []), title]);
const first = [...byText].slice(0, 3), rest = [...byText].slice(3).sort((a, b) => (a[1][0].toLowerCase() < b[1][0].toLowerCase() ? -1 : 1));
const line = "=".repeat(78);
const head = `Notice: {{PROGRAM}} is made with Bun ${version} (https://bun.sh), which is in it. Below are Bun's own licence page, as Bun gives it, and
the texts of the licences of what it names.

JavaScriptCore, a part of WebKit, and TinyCC are under the GNU Lesser General Public License. You may change them, and make
{{PROGRAM}} again with yours. The source of each part is public:

  - Bun:        https://github.com/oven-sh/bun, tag bun-v${version}; its page, below, says how it's built and with which WebKit
  - WebKit:     https://github.com/oven-sh/WebKit, commit ${webkit}
  - TinyCC:     https://github.com/${pinned.find(([r]) => r.endsWith("/tinycc")).slice(0, 2).join(", commit ")}
  - Sagebrush:  https://github.com/sagemathinc/sagebrush, commit {{SOURCE}}

To make it with a Bun of your own, on the platform it's for: get Sagebrush's source, and there, with that Bun first in PATH,

{{BUILD}}

To build Bun with a changed WebKit, follow its page, below, with \`bun run build:release:local\` in place of \`build:local\`, and
with nasm installed too. It takes about 25 GB of disk.

Sagebrush's own licences (MIT or Apache-2.0) allow that, and taking the program apart to find a fault in your change.

This software is based in part on the work of the Independent JPEG Group.
`;
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "sagebrush", "BUN-NOTICES.txt"),
  [head, `${line}\nBun ${version}: LICENSE.md\n${line}\n\n${page}`, ...[...first, ...rest].map(([t, names]) => `${line}\n${[...new Set(names)].sort().join("\n")}\n${line}\n\n${t}`)].join("\n"));
console.log(`${byText.size} texts for ${parts.length} parts`);
if (missing.length) { console.error("no text found for:\n  " + missing.join("\n  ")); process.exitCode = 1; }
