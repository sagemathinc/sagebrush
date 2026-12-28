// The SHA-256 of a file's bytes, lower-case hex, as this browser's place gives it (location-browser.ts) and the Code page
// asks for it. Also in a page on plain http, as from one's own server on the network, which has no crypto.subtle.
import { sha256Hex } from "../sha256";

export async function sha256Bytes(content: unknown): Promise<string> {
  const b = content instanceof Uint8Array ? content : new TextEncoder().encode(String(content));
  if (!globalThis.crypto?.subtle) return sha256Hex(b);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource)), (x) => x.toString(16).padStart(2, "0")).join("");
}
