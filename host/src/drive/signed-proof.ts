// What a browser of the person's signs before a folder is saved whole (host/docs/drive.md, "Put away"): that it opened a small first save in the
// folder's own place in Cloud with what the ACCOUNT keeps NOW, and read there the value that the computer had put in. By itself it's no yes: that
// is the person's press (away-asks.ts). The page makes it (web/workspace/hostlink/opened-word.ts); the computer checks the signature against
// the account's key chain, and each line against what it knows itself.
//
//   Ed25519, by the browser's own key in the account's chain, over these lines as UTF-8, with a newline between them:
//     sagebrush-folder-proved-v1
//     account   as the chain names it
//     host      the id of the computer
//     volume    the folder's place
//     epoch     the chain's epoch that the key is sealed for
//     snapshot
//     head      SHA-256 of HEAD's bytes
//     key       SHA-256 of the key file that opened
//     row       SHA-256 of the account's sealed row, as the site gave it a moment before
//     value     64 hex digits, read out of the first save's one file
//     number    64 hex digits, new for each time the computer asks
//     signer    the browser, as the chain names it
//
// Asked once more before the copy is final, where the account's keys have changed since: the first line is then sagebrush-folder-proved-again-v1,
// snapshot and head are those of the copy as it is, and value is the SHA-256 of one small file in it that the computer names. Each is good only for
// what it was asked for.
export type Proved = { account: string; host: string; volume: string; epoch: number; snapshot: string; head: string; key: string; row: string; value: string; number: string; signer: string; again?: true };
export function provedText(o: Proved): string {
  const HEX = /^[0-9a-f]{64}$/;
  // (a line within a line would be another word with the same bytes)
  if (![o.snapshot, o.head, o.key, o.row, o.value, o.number].every((x) => HEX.test(x)) || !Number.isSafeInteger(o.epoch) || o.epoch < 0 || ![o.account, o.host, o.volume, o.signer].every((x) => /^[\w-]+$/.test(x))) throw new Error("not what was seen of a copy");
  return [o.again ? "sagebrush-folder-proved-again-v1" : "sagebrush-folder-proved-v1", o.account, o.host, o.volume, o.epoch, o.snapshot, o.head, o.key, o.row, o.value, o.number, o.signer].join("\n");
}
