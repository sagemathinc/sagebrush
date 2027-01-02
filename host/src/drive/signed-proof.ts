// What a browser of the person's signs before a folder is saved whole (host/docs/drive.md, "Put away"): that it opened a small first save in the
// folder's own place in Cloud with what the ACCOUNT keeps NOW, and read there the value that the computer had put in. By itself it's no yes: that
// is the person's press (away-asks.ts). The page makes it (web/workspace/hostlink/opened-word.ts); the computer checks the signature against
// the account's key chain, and each line against what it knows itself.
//
//   Ed25519, by the browser's own key in the account's chain, over these lines as UTF-8, with a newline between them:
//     sagebrush-folder-proved-v2
//     account   as the chain names it
//     host      the id of the computer
//     volume    the folder's place
//     epoch     the chain's epoch that the key is sealed for
//     seq       the number of the chain's last entry, from 0, as the browser checked the chain in the moment that it opened the row
//     chain     that entry's hash, as the chain has it: 43 characters, base64url
//     snapshot
//     head      SHA-256 of HEAD's bytes
//     key       SHA-256 of the key file that opened
//     row       SHA-256 of the account's sealed row, as the site gave it a moment before
//     value     64 hex digits, read out of the first save's one file
//     number    64 hex digits, new for each time the computer asks
//     signer    the browser, as the chain names it
//
// Asked once more before the copy is final, where the account's keys have changed since: the first line is then sagebrush-folder-proved-again-v2,
// snapshot and head are those of the copy as it is, and value is the SHA-256 of one small file in it that the computer names. Each is good only for
// what it was asked for.
/** Where a key chain ends: its last entry's number, from 0, and that entry's hash as the chain has it (base64url) */
export type ChainEnd = { seq: number; head: string };
export const isChainEnd = (x: unknown): x is ChainEnd => { const c = x as ChainEnd | null; return !!c && typeof c === "object" && Number.isSafeInteger(c.seq) && c.seq >= 0 && typeof c.head === "string" && /^[A-Za-z0-9_-]{43}$/.test(c.head); };
export type Proved = { account: string; host: string; volume: string; epoch: number; seq: number; chain: string; snapshot: string; head: string; key: string; row: string; value: string; number: string; signer: string; again?: true };
export function provedText(o: Proved): string {
  const HEX = /^[0-9a-f]{64}$/;
  // (a line within a line would be another word with the same bytes)
  if (![o.snapshot, o.head, o.key, o.row, o.value, o.number].every((x) => HEX.test(x)) || !Number.isSafeInteger(o.epoch) || o.epoch < 0 || !isChainEnd({ seq: o.seq, head: o.chain }) || ![o.account, o.host, o.volume, o.signer].every((x) => /^[\w-]+$/.test(x))) throw new Error("not what was seen of a copy");
  return [o.again ? "sagebrush-folder-proved-again-v2" : "sagebrush-folder-proved-v2", o.account, o.host, o.volume, o.epoch, o.seq, o.chain, o.snapshot, o.head, o.key, o.row, o.value, o.number, o.signer].join("\n");
}
