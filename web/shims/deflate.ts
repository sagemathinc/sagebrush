// Only the worker resolves pako/lib/deflate here. The library loader checks
// the chunk's SHA-256 before we run it, as for precompiled Python modules.
import { matDeflateSource } from "../lib-lazy";
import { runInThisContext } from "./vm";

let compress: ((bytes: Uint8Array) => Uint8Array) | undefined;
export function deflate(bytes: Uint8Array): Uint8Array {
  compress ??= runInThisContext(matDeflateSource(), { filename: "mat-deflate.js" });
  return compress!(bytes);
}
