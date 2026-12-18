import { join, resolve } from "node:path";

const loader = join(import.meta.dir, "workspace", "cloud-core-wasm.ts");
const NAME = "__SB_CLOUD_CORE_HASH__";

// Without CLOUD_CORE_DEFINE the loader falls back to unverified bytes. Check each build that includes the loader:
// its own define must be exactly the pinned digest, the loader's identifier must not survive into any output
// (split chunks included), and the digest must appear in one of them. An unrelated copy of the digest (a pins
// manifest bundled beside the loader) satisfies none of the first two.
export async function checkCloudCoreDefine(what: string, inputs: string[], outputs: Blob[], sha256: string, define?: Record<string, string>): Promise<void> {
  if (!inputs.some((p) => resolve(p.split("?")[0]) === loader)) return;
  const fail = (why: string) => { throw new Error(`${what} includes web/workspace/cloud-core-wasm.ts without the pinned SHA-256 (${why})`); };
  if (define?.[NAME] !== JSON.stringify(sha256)) fail(define?.[NAME] === undefined ? "missing CLOUD_CORE_DEFINE" : "CLOUD_CORE_DEFINE is not the pinned digest");
  const texts = await Promise.all(outputs.map((o) => o.text()));
  if (texts.some((t) => t.includes(NAME))) fail(`${NAME} left unresolved in an output`);
  if (!texts.some((t) => t.includes(sha256))) fail("the digest is in no output");
}
