#!/usr/bin/env node
// Whether a folder holds exactly the files another job made: their sha256 come in $SUMS (that job's output, the text of
// its SHA256SUMS), apart from the files, so an artifact exchanged together with its SHA256SUMS is refused.
//   SUMS=... node scripts/exact-files.mjs FOLDER
// Exactly those files, and SHA256SUMS with the same text; no other file, no link. Nothing in the folder is started.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The names, checked, in the sums' order; an error says what is wrong. */
export function exactFiles(folder, sums) {
  const want = new Map();
  for (const line of String(sums ?? "").split("\n").filter(Boolean)) {
    const m = /^([0-9a-f]{64}) [ *]((?:[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(line);
    if (!m || want.has(m[2]) || m[2] === "SHA256SUMS") throw new Error(`not a line of sums: ${JSON.stringify(line.slice(0, 200))}`);
    want.set(m[2], m[1]);
  }
  if (!want.size) throw new Error("there are no sums: the job that made the files gave none");
  const have = [];
  const walk = (at) => {
    for (const e of readdirSync(join(folder, at), { withFileTypes: true })) {
      const name = at + e.name;
      if (e.isDirectory()) walk(name + "/");
      else if (e.isFile()) have.push(name);
      else throw new Error(`${name} is neither a file nor a folder`);
    }
  };
  walk("");
  const extra = have.filter((n) => n !== "SHA256SUMS" && !want.has(n)), missing = [...want.keys(), "SHA256SUMS"].filter((n) => !have.includes(n));
  if (extra.length || missing.length) throw new Error(`not exactly the files that were made: ${[...extra.map((n) => `${n} is new`), ...missing.map((n) => `${n} is missing`)].join(", ")}`);
  for (const [n, sum] of want) {
    const got = createHash("sha256").update(readFileSync(join(folder, n))).digest("hex");
    if (got !== sum) throw new Error(`${n} isn't the file that was made (its sha256 is ${got}, not ${sum})`);
  }
  const lines = (t) => String(t).split("\n").filter(Boolean).join("\n");
  if (lines(readFileSync(join(folder, "SHA256SUMS"), "utf8")) !== lines(sums)) throw new Error("its SHA256SUMS says something else");
  return [...want.keys()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const names = exactFiles(process.argv[2], process.env.SUMS);
    console.log(`exactly the files that were made: ${names.join(", ")}`);
  } catch (e) {
    console.error(`::error::${e.message}`);
    process.exit(1);
  }
}
