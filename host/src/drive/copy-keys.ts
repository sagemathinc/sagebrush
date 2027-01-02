// The second copy's public keys, built into this program: the copier signs its word that it has a folder (web/cloud/records/folder.ts), and without
// a good word nothing leaves a disk (away-word.ts).  Each half counts for one site alone.  One for tests is said to be one, and never counts for the
// site that people use; nor does any that also stands somewhere else.  Anything wrong here, and there are no keys: no folder can be put away.
//
// How the real half comes in: the pair is made where the copier runs, in its owner's own turn; its private half never leaves that machine.  The
// owner reads the half and its fingerprint there.  A commit of its own puts both here, and a test holds them against each other.  The owner compares
// the fingerprint once more in the commit.  Then a release, and the same half in the site's setting COPY_KEY.  To change it: the new one beside the
// old one, a release, and the old one goes with a later release.
import { createHash, type KeyObject } from "node:crypto";
import { wordKey } from "./away-word.ts";

/** half: base64, as in COPY_KEY.  sum: the SHA-256 of that text, hex, as its owner read it */
export interface CopyHalf { half: string; sum: string; forTests?: true }
export const PEOPLE = "https://sagebrush.space";
export const COPY_HALVES: Record<string, CopyHalf[]> = { [PEOPLE]: [], "https://dev.sagebrush.space": [] };

/** What is wrong with them, or null */
export function halvesNo(all: Record<string, CopyHalf[]>): string | null {
  const seen = new Set<string>();
  for (const [site, l] of Object.entries(all)) {
    if (l.length > 2) return `${site}: more than two`;
    for (const { half, sum, forTests } of l) {
      if (!/^[A-Za-z0-9+/]{43}=$/.test(half) || Buffer.from(half, "base64").toString("base64") !== half) return `${site}: one isn't in its form`;
      if (createHash("sha256").update(half).digest("hex") !== sum) return `${site}: one isn't the one of its fingerprint`;
      if ((site === PEOPLE) === !!forTests) return `${site}: one for tests in the wrong place, or not said to be one`;
      if (seen.has(half)) return `${site}: one stands twice`;
      seen.add(half);
    }
  }
  return null;
}
export const copyKeys = (site: string, all = COPY_HALVES): KeyObject[] => (Object.hasOwn(all, site) && !halvesNo(all) ? all[site].map((x) => wordKey(x.half)) : []);
