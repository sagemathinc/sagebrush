// sw.js's DIGESTS in its short form (the coordinator's ruling, Dec 18 2026: sw.js's offline size gate).  Every entry
// but a page's has exactly the default headers (its type by its extension, cross-origin isolated: web/build.ts), and
// web/sw.js rebuilds them from its TYPES table (headersOf), so the build writes such an entry as { sha256, size }.  A
// page (.html) keeps its whole record: its policy and X-Frame-Options are its own.
//
// What a kept copy is served with is what SEC-8D6-1 / SEC-522-1 rest on (design/security.md), so the build checks,
// for every entry, that sw.js's own expansion of the short entry gives the full record's headers byte for byte
// (checkExpansion), and fails otherwise.  web/test-sw-digests.mjs checks the same against records of the long form.

/** the short form of a full DIGESTS: headers dropped from every entry not a page's */
export function shortDigests(full) {
  return Object.fromEntries(Object.entries(full).map(([p, d]) => [p, isPage(p) ? d : { sha256: d.sha256, size: d.size }]));
}

/** a DIGESTS key names a page: "./" (the first page), a folder, a name with no extension (the site's notebook), a .html file */
export const isPage = (p) => p === "./" || p.endsWith("/") || p.endsWith(".html") || !p.includes(".");

/** sw.js's own TYPES and headersOf, evaluated from its source (the template or a built file): the code that serves */
export function swHeadersOf(swText) {
  const types = /^const TYPES = (\{.*\});$/m.exec(swText), fn = /^const headersOf = (.*);$/m.exec(swText);
  if (!types || !fn) throw new Error("sw.js: no TYPES or headersOf line");
  return new Function("TYPES", `return ${fn[1]};`)(JSON.parse(types[1]));
}

/** every entry's headers as sw.js serves them (its `wanted` map's) equal the full record's, byte for byte as JSON (the
 *  same names in the same order, the same values); throws naming the first entries that differ */
export function checkExpansion(swText, full, short = shortDigests(full)) {
  const headersOf = swHeadersOf(swText);
  const keys = Object.keys(full);
  if (JSON.stringify(Object.keys(short)) !== JSON.stringify(keys)) throw new Error("sw.js DIGESTS: the short form's keys are not the full form's");
  const bad = keys.filter((p) => JSON.stringify(headersOf(p, short[p])) !== JSON.stringify(full[p].headers)
    || short[p].sha256 !== full[p].sha256 || short[p].size !== full[p].size);
  if (bad.length) throw new Error(`sw.js DIGESTS: ${bad.length} entries served with headers other than their full record's: ${bad.slice(0, 5).join(", ")}`);
  return keys.length;
}
