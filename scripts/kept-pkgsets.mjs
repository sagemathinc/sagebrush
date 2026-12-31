// The kept package sets (web/pkgsets/<S>.json): indexes of sets the site named before today's. A notebook keeps the id of
// the set it first used, so the site goes on serving these beside the newest one (web/build.ts). A kept index adds only
// itself: every package file it names has to be in the build.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sha = (b) => createHash("sha256").update(b).digest("hex");

/** Copy each kept index of `from` into dist/pkgset, once its bytes are those its name says and dist/pkg has every file it
 * names; the ids. Anything else is an error, and nothing is copied. */
export function addKeptSets(from, dist) {
  const kept = readdirSync(from).sort().map((f) => {
    const S = /^([0-9a-f]{64})\.json$/.exec(f)?.[1], bytes = readFileSync(join(from, f));
    if (S === undefined || sha(bytes) !== S) throw new Error(`kept package set ${f}: its name is not the SHA-256 of its bytes`);
    for (const [id, p] of Object.entries(JSON.parse(bytes.toString("utf8")).packages)) {
      const refs = [p.src, p.js, ...Object.values(p.pre ?? {})].filter(Boolean);
      if (!refs.length) throw new Error(`kept package set ${f}: ${id} names no file`);
      for (const ref of refs) {
        const at = join(dist, "pkg", ref.sha256 + ".json"), b = existsSync(at) ? readFileSync(at) : null;
        if (b === null) throw new Error(`kept package set ${f}: this build has no pkg/${ref.sha256}.json, which it names for ${id} (the package has changed since): notebooks that use this set could not import it. Keep that file too, or take the set out of web/pkgsets/`);
        if (b.length !== ref.size || sha(b) !== ref.sha256) throw new Error(`kept package set ${f}: pkg/${ref.sha256}.json is not the file it names for ${id}`);
      }
    }
    return [S, bytes];
  });
  mkdirSync(join(dist, "pkgset"), { recursive: true });
  for (const [S, bytes] of kept) writeFileSync(join(dist, "pkgset", S + ".json"), bytes);
  return kept.map(([S]) => S);
}
