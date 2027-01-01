// The proof that a browser of the person's has the password a computer saved a folder's copy with (host/docs/drive.md, "Put away"), and
// opened that very version with it. The browser has it from the account's sealed row alone, and never hands it over:
//
//   proof = HMAC-SHA256, key: the password as UTF-8; over these lines as UTF-8, each ended by a newline, the last one too:
//     sagebrush folder opened v1
//     number    64 hex digits, new for each time the computer asks
//     host      the id of the computer that saved it
//     volume
//     snapshot
//     head      SHA-256 of HEAD's bytes
//     key       SHA-256 of the key file that the password opened
//     row       SHA-256 of the account's sealed row: of its `sealed`, the text that the site gives, as UTF-8
//     then for each file of the sample, in the order they were asked for: its size, a space, its SHA-256. No file's name
//
// So a word for another version, another HEAD, another key file or an earlier question proves nothing. WebCrypto alone: the page makes it, the
// computer checks it.
export type Opened = { host: string; volume: string; snapshot: string; head: string; key: string; row: string; sums: { size: number; sha256: string }[] };
const te = new TextEncoder(), HEX = /^[0-9a-f]{64}$/;

export async function openedProof(password: string, number: string, o: Opened): Promise<string> {
  const lines = ["sagebrush folder opened v1", number, o.host, o.volume, o.snapshot, o.head, o.key, o.row, ...o.sums.map((s) => `${s.size} ${s.sha256}`)];
  // (a line within a line would be another word with the same bytes)
  if (![number, o.snapshot, o.head, o.key, o.row, ...o.sums.map((s) => s.sha256)].every((x) => HEX.test(x)) || !o.sums.every((s) => Number.isSafeInteger(s.size) && s.size >= 0) || !/^\w+$/.test(o.host) || !/^\w+$/.test(o.volume)) throw new Error("not what was seen of a copy");
  const k = await crypto.subtle.importKey("raw", te.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, te.encode(lines.map((l) => l + "\n").join("")))), (x) => x.toString(16).padStart(2, "0")).join("");
}
/** Compared in a time that doesn't tell where they differ. */
export async function provesOpened(proof: string, password: string, number: string, o: Opened): Promise<boolean> {
  let own: string;
  try { own = await openedProof(password, number, o); } catch { return false; }
  if (typeof proof !== "string" || !HEX.test(proof)) return false;
  let d = 0;
  for (let i = 0; i < 64; i++) d |= own.charCodeAt(i) ^ proof.charCodeAt(i);
  return d === 0;
}
