// The Agents page's notices stay with the package's notices file (packages/sagebrush/THIRD-PARTY-NOTICES.txt, served
// as /THIRD-PARTY-NOTICES.txt) but out of the engine worker's copy (build/cli/lib-meta.gen.js, for `--licenses`):
// the worker contains none of the Agents page's code, and every page load would carry their texts.
// scripts/third-party-notices.mjs writes them last, under AGENTS_NOTICES; withoutAgentsNotices cuts from there.
export const AGENTS_NOTICES = "== JavaScript packages only the Agents page loads";
// (a package in web/js-dependencies.json only the Agents page's own chunks contain: web/build.ts names each of them
// "the Agents page's ...")
export const agentsOnly = (d) => Array.isArray(d.in) && d.in.length > 0 && d.in.every((w) => w.startsWith("the Agents page's "));
export function withoutAgentsNotices(text) {
  const parts = text.split("\n" + AGENTS_NOTICES);
  if (parts.length === 1) return text;
  if (parts.length !== 2) throw new Error("Generated package notices must contain the Agents page's section at most once");
  // (everything after the heading is the Agents page's: any other section there would be lost from the worker's copy)
  const other = ("\n" + AGENTS_NOTICES + parts[1]).split("\n").filter((l) => l.startsWith("== ") && !l.includes("Agents page"));
  if (other.length) throw new Error(`Generated package notices: the Agents page's section must be last, but ${other[0]} follows it`);
  return parts[0].trimEnd() + "\n";
}
