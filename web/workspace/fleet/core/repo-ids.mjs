// The repository key's two derivations (plans/repo-key-op.md, "The rustic password and the repository id", rulings G1
// and G2, Dec 4 2026). The one place they are made: the host, the page and the tools import this module, never derive
// them again. Its vectors are test/fixtures/fleet/repo-ids-vectors.json.
// - The rustic password: base64url of the 32-byte key, unpadded (43 ASCII characters, no newline). A key of any other
//   length is refused before rustic sees it.
// - The repository's id: lowercase hex of sha256("sagebrush.repo-id.v1\n" || repo_id), repo_id being the chain
//   binding's 64 lowercase hex digits as ASCII (the chain's own form, canonical since its repo entry, Dec 3). The host's first-save init makes the rustic repository with this id;
//   restore and the repository check compare the id rustic reports with it.

import { b64, enc, refuse, sha256 } from "./bytes.mjs";

export const REPO_KEY_BYTES = 32;
/** The chain binding's repo_id: 256 random bits as 64 lowercase hex digits (the chain's repo entry checks the same). */
export const REPO_ID = /^[0-9a-f]{64}$/;
const ID_LABEL = "sagebrush.repo-id.v1\n";

/** The rustic password for a repository key (a Uint8Array of exactly 32 bytes). */
export function repoPassword(key) {
  if (!(key instanceof Uint8Array) || key.length !== REPO_KEY_BYTES) refuse("bad_form", "a repository key is 32 bytes");
  return b64(key);
}

/** The rustic repository id for a binding's repo_id: 64 lowercase hex characters. */
export async function repoEngineId(repoId) {
  if (typeof repoId !== "string" || !REPO_ID.test(repoId)) refuse("bad_form", "a repo_id is 64 lowercase hex digits");
  const h = await sha256(enc(ID_LABEL + repoId));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}
