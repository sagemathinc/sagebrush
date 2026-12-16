// Known answers for the pinned age library (backup/archive.ts's decrypt): every vector of the age project's test suite
// (CCTV, the `cctv-age` package, pinned) that this site's configuration can meet (X25519 identities, binary, no
// passphrase) decrypts exactly to its payload's sha256 when it expects success, and fails, by a throw, whatever else it
// expects (header, payload, HMAC failure, no match).  The rest (armor, passphrase, post-quantum) are counted, not run.
//   bun web/cloud/portable/test/backup-vectors.ts
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import * as vectors from "cctv-age";
import { decrypt } from "../backup/archive.ts";

let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};

let run = 0, skipped = 0, successes = 0;
const kinds = new Map<string, number>();
for (const [name, file] of Object.entries(vectors as Record<string, Uint8Array>)) {
  // (a vector: "key: value" lines, a blank line, then the age file, zlib-compressed if it says so)
  let cut = -1;
  for (let i = 0; i + 1 < file.length; i++) if (file[i] === 10 && file[i + 1] === 10) { cut = i; break; }
  const head = new TextDecoder().decode(file.subarray(0, cut));
  const f = new Map<string, string[]>();
  for (const l of head.split("\n")) {
    const i = l.indexOf(": ");
    f.set(l.slice(0, i), [...(f.get(l.slice(0, i)) ?? []), l.slice(i + 2)]);
  }
  let body = file.subarray(cut + 2);
  if (f.get("compressed")?.[0] === "zlib") body = new Uint8Array(inflateSync(body));
  const ids = f.get("identity") ?? [];
  if (f.has("armored") || f.has("passphrase") || !ids.length || !ids.every((x) => x.startsWith("AGE-SECRET-KEY-1"))) {
    skipped++;
    continue;
  }
  run++;
  const expect = f.get("expect")![0];
  kinds.set(expect, (kinds.get(expect) ?? 0) + 1);
  // (more than one identity: the library is given them all, as age's own tests do; ours ever uses one)
  let got: string | null = null, err: string | null = null;
  try {
    const age = await import("age-encryption");
    const d = new age.Decrypter();
    for (const id of ids) d.addIdentity(id);
    const out = ids.length === 1 ? await decrypt(ids[0], new Response(body).body!) : ((await d.decrypt(new Response(body).body!)) as ReadableStream<Uint8Array>);
    got = createHash("sha256").update(new Uint8Array(await new Response(out).arrayBuffer())).digest("hex");
  } catch (e) {
    err = (e as Error).message;
  }
  if (expect === "success") {
    successes++;
    ok(got === f.get("payload")![0], `${name}: decrypts to its payload${err ? ` (threw: ${err})` : ""}`);
  } else ok(err !== null, `${name}: expects ${expect}, and fails${got ? " (it decrypted)" : ""}`);
}
ok(run === 66 && successes === 14, `vectors run (cctv-age 0.2.0 has 66 this configuration meets, 14 of them successes): ${run} (${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")}); not this configuration: ${skipped}`);
console.log(`${count - failures}/${count} checks passed (${run} vectors run, ${skipped} not this configuration)`);
process.exit(failures ? 1 : 0);
