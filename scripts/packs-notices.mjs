// The packs' notices (NOTICE.md's section on them, written by scripts/packs.mjs sync) stay with the package's notices
// file (packages/sagebrush/THIRD-PARTY-NOTICES.txt, served as /THIRD-PARTY-NOTICES.txt) but out of the engine worker's
// copy (build/cli/lib-meta.gen.js, for `--licenses`): the worker contains no pack (each area's wasm module is a file of
// its own, fetched at the first call), and every page load would carry an entry for each of them.
export const PACKS_NOTICES = "### The packs' kernels";
export function withoutPacksNotices(text) {
  const parts = text.split(`\n${PACKS_NOTICES}\n`);
  if (parts.length === 1) return text;
  if (parts.length !== 2) throw new Error("Generated package notices must contain the packs' section at most once");
  // (up to the next heading of its own level or above; an entry has none)
  const next = parts[1].search(/^(?:#{1,3} |== )/m);
  if (next < 0) throw new Error("Generated package notices: a section must follow the packs'");
  return parts[0] + "\n" + parts[1].slice(next);
}
