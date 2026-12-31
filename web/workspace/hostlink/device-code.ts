// The code by which the person tells a new browser of theirs from a stranger's, at one host: the new browser shows it, and it
// is typed in on a browser that the host knows, or in the host's own command. Both sides make it from the same three things
// (the page: agents/page/new-browser.ts; the host has this file too), so nobody has to be believed.
//   - SHA-256 over a label of its own, the host's id and the new browser's whole public key (32 bytes), each with its length
//     in four bytes before it, so that nothing can pass from one into the next. The first 60 bits, in twelve characters.
//   - It's another at each host, and never the key's fingerprint, which the lists of browsers show.
//   - The alphabet has no I, L, O or U; one typed for a 1 or a 0 is taken as that.
import { sha256Hex } from "../../../src/runtime/sha256";

const LABEL = "sagebrush-host browser code v1", ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 12;
/** "K7QF-2M4T-9XRA" */
export function browserCode(host: string, key: Uint8Array): string {
  if (key.length !== 32 || !host) throw new Error("a browser's code: the computer's id, and a key of 32 bytes");
  const enc = new TextEncoder(), parts = [enc.encode(LABEL), enc.encode(host), key], all = new Uint8Array(parts.reduce((n, p) => n + 4 + p.length, 0)), view = new DataView(all.buffer);
  let at = 0;
  for (const p of parts) { view.setUint32(at, p.length); all.set(p, at + 4); at += 4 + p.length; }
  const bits = BigInt(`0x${sha256Hex(all).slice(0, 15)}`);
  return Array.from({ length: CODE_LENGTH }, (_, i) => ALPHABET[Number((bits >> BigInt(55 - 5 * i)) & 31n)]).join("").match(/.{4}/g)!.join("-");
}
/** What was typed, as a code is written: any case, with spaces or hyphens or none. "": it isn't twelve of these characters. */
export function typedCode(typed: string): string {
  const s = typed.toUpperCase().replace(/[\s\p{Pd}]/gu, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  return s.length === CODE_LENGTH && [...s].every((c) => ALPHABET.includes(c)) ? s.match(/.{4}/g)!.join("-") : "";
}
