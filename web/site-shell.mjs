// What the hosted site must serve of the service worker's lists: every SHELL entry is precached when the worker
// installs, so one the site lacks fails the install (no offline) and, for KaTeX's stylesheet, the page's math.
// Checked when web/build.ts stages the site, and again on the release artifact (web/cloud/deploy/build-release.sh),
// not only by the post-deploy smoke (Dec 5: katex/ and icons/ were never copied into the site after the cloud move).

/** a SHELL entry's file: "./" is the page, a "?h=" query is dropped */
export const shellFile = (p) => (p === "./" ? "index.html" : p.split("?")[0]);

/** the SHELL entries whose file the site doesn't have (has(file) -> bool) */
export const missingShell = (shell, has) => shell.filter((p) => !has(shellFile(p)));

/** sw.js's SHELL, read from its one `const SHELL = [...];` line */
export function swShell(sw) {
  const m = /^const SHELL = (\[.*\]);$/m.exec(sw);
  if (!m) throw new Error("sw.js has no SHELL");
  const shell = JSON.parse(m[1]);
  if (!Array.isArray(shell) || !shell.every((p) => typeof p === "string")) throw new Error("sw.js: SHELL isn't a list of paths");
  return shell;
}

// node web/site-shell.mjs <sw.js> <site public dir>: exit 1 naming what the site lacks
if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const [sw, dir] = process.argv.slice(2);
  const miss = missingShell(swShell(readFileSync(sw, "utf8")), (f) => existsSync(join(dir, f)));
  if (miss.length) {
    console.error(`the site doesn't serve ${miss.length} of the service worker's SHELL files: ${miss.slice(0, 10).join(", ")}${miss.length > 10 ? ", ..." : ""}`);
    process.exit(1);
  }
  console.log(`site: every SHELL file served (${dir})`);
}
