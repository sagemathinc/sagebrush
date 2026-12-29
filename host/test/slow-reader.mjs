// ci: none (run by test-transport.mjs, not a suite itself)
// A client that stands still: paired over loopback, it asks for `n` answers of `size` bytes, reads nothing for `ms`, then
// reads on (`waits`: with a call before them that the host answers later). It prints which answers came whole, and how the connection ended if it did.
//   bun host/test/slow-reader.mjs '{"at":{"url","hostId","hostKey"(base64)},"code","n","size","ms","waits"}'
import { newDevice, pairedClient } from "./client.mjs";

const { at, code, n, size, ms, waits } = JSON.parse(process.argv[2]);
const { client } = await pairedClient({ ...at, hostKey: new Uint8Array(Buffer.from(at.hostKey, "base64")), device: newDevice() }, { kind: "cli", code });
if (waits) void client.call("chat.waits", {}, 30_000);
const asked = Array.from({ length: n }, (_, i) => client.call("chat.much", { i, size }, 15_000));
await new Promise((r) => setTimeout(r, 50)); // (all of it is sent)
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const got = await Promise.all(asked), whole = got.filter((r, i) => r.result?.i === i && r.result.text.length === size).length;
console.log(JSON.stringify({ whole, closed: client.closeInfo?.code ?? null }));
process.exit(0);
