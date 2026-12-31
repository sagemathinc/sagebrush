// ci: none (run by test-transport.mjs, not a suite itself)
// A client that stands still: paired over loopback, it asks for `n` answers of `size` bytes, reads nothing for `ms`, then
// reads on (`waits`: with a call before them that the host answers later; `leaves`: it removes itself right after them). It
// prints which answers came whole, whether the removal's did, and how the connection ended if it did.
//   bun host/test/slow-reader.mjs '{"at":{"url","hostId","hostKey"(base64)},"code","n","size","ms","waits","leaves"}'
import { existsSync } from "node:fs";
import { keyOf, newDevice, pairedClient } from "./client.mjs";

const { at, code, n, size, ms, waits, leaves } = JSON.parse(process.argv[2]), device = newDevice();
const { client, reply } = await pairedClient({ ...at, hostKey: new Uint8Array(Buffer.from(at.hostKey, "base64")), device }, { kind: "cli", code });
// (a second device here waits for the person's yes, which the suite gives)
while (reply.result?.answered === false && !client.notes.some((m) => m.method === "device.answered")) await new Promise((r) => setTimeout(r, 5));
if (waits) void client.call("chat.waits", {}, 30_000);
const asked = Array.from({ length: n }, (_, i) => client.call("chat.much", { i, size }, 15_000));
const left = leaves ? client.call("device.remove", { key: keyOf(device) }, 15_000) : null;
await new Promise((r) => setTimeout(r, 50)); // (all of it is sent)
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// (`till`: it goes on standing still till that file is there, however long that is)
const { till } = JSON.parse(process.argv[2]);
while (till && !existsSync(till)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
const got = await Promise.all(asked), whole = got.filter((r, i) => r.result?.i === i && r.result.text.length === size).length;
const removed = (await left)?.result?.removed;
if (left || till) await Promise.race([client.closed, new Promise((r) => setTimeout(r, 5000))]);
console.log(JSON.stringify({ whole, ...(left ? { removed } : {}), closed: client.closeInfo?.code ?? null, reason: client.closeInfo?.reason }));
process.exit(0);
