// What the hosted site must serve of the service worker's lists: every SHELL entry is precached when the worker
// installs, so one the site lacks fails the install (no offline) and, for KaTeX's stylesheet, the page's math.
// Checked when web/build.ts stages the site, and again on the hosted release artifact,
// not only by the post-deploy smoke (Dec 5: katex/ and icons/ were never copied into the hosted site after it moved into this repository).

/** a SHELL entry's file: "./" is the page, a "?h=" query is dropped */
export const shellFile = (p) => (p === "./" ? "index.html" : p.split("?")[0]);

/** the SHELL entries whose file the site doesn't have (has(file) -> bool) */
export const missingShell = (shell, has) => shell.filter((p) => !has(shellFile(p)));

/** The bundles that builds before this one wrote and none writes now: taken out of a folder that is built into again, which
 * else has files web/build.ts knows nothing of (it stops at them) and the site would still serve. */
export const OLD_BUNDLES = ["sagebrush-algos.wasm"];
export const removeOldBundles = (dir, remove) => OLD_BUNDLES.forEach((f) => remove(`${dir}/${f}`));

/** sw.js's SHELL, read from its one `const SHELL = [...];` line */
export function swShell(sw) {
  const m = /^const SHELL = (\[.*\]);$/m.exec(sw);
  if (!m) throw new Error("sw.js has no SHELL");
  const shell = JSON.parse(m[1]);
  if (!Array.isArray(shell) || !shell.every((p) => typeof p === "string")) throw new Error("sw.js: SHELL isn't a list of paths");
  return shell;
}

// node web/site-shell.mjs <sw.js> <site public dir>: exit 1 naming what the site lacks
// (run as a script whatever its path: pathToFileURL encodes a space or any other character as import.meta.url does)
const { pathToFileURL } = await import("node:url");
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const [sw, dir] = process.argv.slice(2);
  const isFile = (f) => statSync(join(dir, f), { throwIfNoEntry: false })?.isFile() === true;
  const miss = missingShell(swShell(readFileSync(sw, "utf8")), isFile);
  if (miss.length) {
    console.error(`the site doesn't serve ${miss.length} of the service worker's SHELL files: ${miss.slice(0, 10).join(", ")}${miss.length > 10 ? ", ..." : ""}`);
    process.exit(1);
  }
  console.log(`site: every SHELL file served (${dir})`);
}
