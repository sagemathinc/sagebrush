// ci: checks.3 order=31
// The licence texts of what the browser's worker contains (web/build.ts, sagebrush-licenses.txt): whole, exactly what
// `sagebrush --licenses` prints, in no start's download, and with every copy of the worker: the first line names the
// file, and the site, the engine's folder and manifest, the desktop app and its engine have it.  (The app's page:
// web/test-app-frontend.mjs.  A board downloaded with its Python: web/board/test-offline.mjs.)
// Build first: pnpm run build:cli && bun web/build.ts
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, root = join(here, ".."), dist = join(here, "dist");
let failures = 0;
const ok = (cond, name) => { console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; };
const NAME = "sagebrush-licenses.txt", read = (...p) => readFileSync(join(...p), "utf8");

const text = read(dist, NAME), worker = read(dist, "sagebrush-worker.js");
const printed = execFileSync(process.execPath, [join(root, "build", "cli", "pyjs.cjs"), "--licenses"], { encoding: "utf8", maxBuffer: 1 << 26 });
ok(text === printed, `the file is what sagebrush --licenses prints, byte for byte (${text.length} characters, ${printed.length} printed)`);
for (const f of ["LICENSE-MIT", "LICENSE-APACHE", "cdn/LICENSE-CPython.txt", "LICENSE-Artistic-2.0.txt", "packages/sagebrush/THIRD-PARTY-NOTICES.txt"])
  ok(text.includes(`==== ${f.split("/").pop()} ====\n\n${read(root, f).trim()}\n`), `${f}: whole`);

ok(worker.split("\n", 1)[0] === `// The licences of Sagebrush and of what this file contains: ${NAME}, beside it.`, "the worker's first line names the file: " + worker.slice(0, 100));
ok(!worker.includes("Permission is hereby granted, free of charge") && !worker.includes("Apache License\\n"), "the worker has none of the texts itself");

const { id } = JSON.parse(read(dist, "engine", "latest.json")), folder = join(dist, "engine", id);
const entry = JSON.parse(read(folder, "manifest.json")).files[NAME];
ok(existsSync(join(folder, "sagebrush-worker.js")) && read(folder, NAME) === text, "the engine's folder has it beside the worker");
ok(entry?.sha256 === createHash("sha256").update(text).digest("hex") && entry.size === Buffer.byteLength(text) && entry.headers["Content-Type"] === "text/plain; charset=utf-8", "the engine's manifest has its SHA-256, size and type: " + JSON.stringify(entry));
const site = join(here, "site", "public");
if (existsSync(join(site, "sagebrush-worker.js"))) ok(existsSync(join(site, NAME)) && read(site, NAME) === text, "the site has it beside the worker");
// (the app's engine: the files it copies beside its Node)
const files = /^const ROOT_FILES = (\[.*\]);$/m.exec(read(root, "app", "engine", "bundle.mjs"));
ok(files && ["sagebrush-worker.js", NAME].every((f) => JSON.parse(files[1]).includes(f)), "the desktop app's engine copies both");

console.log(failures ? `${failures} failure(s)` : "the worker's licence texts: all controls pass");
process.exit(failures ? 1 : 0);
