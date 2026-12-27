// (a browser fills at most 65536 bytes in one call)
export const randomBytes = (n: number) => {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, i + 65536));
  return out;
};
// src/compile.ts only hashes for its on-disk cache, which browsers don't have.
export function createHash(_alg: string): never {
  throw new Error("createHash is not available in a browser");
}
export default { randomBytes, createHash };
