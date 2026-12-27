// Readers who leave while a file is sent to them: never the disk's fault, so the site goes on.  A real read error still
// stops it (disk-gate.ts).
//
//   bun web/cloud/portable/test/leavers.ts <run-dir>
import { mkdirSync, readdirSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { connect as tcp, type Socket } from "node:net";
import { join } from "node:path";
import { DiskGate, freshSite, readRecord, setGate } from "../disk-gate";
import { listenFiles } from "../files-listener";
import { guardedBody, PortableDiskBucket } from "../r2-disk";

let count = 0, failures = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) failures++;
  console.log(`${c ? "ok  " : "FAIL"} ${what}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const root = process.argv[2] ?? "/tmp/sagebrush-portable-leavers";
rmSync(root, { recursive: true, force: true });
/** A new site's gate, the one in force until the next */
function site(name: string): DiskGate {
  const state = join(root, name, "state");
  mkdirSync(state, { recursive: true });
  freshSite(state);
  const g = new DiskGate(state);
  setGate(g);
  return g;
}
const say = (g: DiskGate) => (g.poisoned ? `stopped: ${g.reason}` : "running");

// ---- the body alone: a reader that leaves while a slow read is on its way
for (const done of [false, true]) {
  const g = site(`slow-${done}`);
  const slow = new ReadableStream<Uint8Array>({ async pull(c) { await sleep(100); try { done ? c.close() : c.enqueue(new Uint8Array(10)); } catch {} } });
  const b = guardedBody("k", slow);
  await sleep(20);
  await b.cancel();
  await sleep(200);
  ok(!g.poisoned && readRecord(g.stateDir)?.state !== "poisoned", `a reader that leaves during a slow read${done ? ", the file's last" : ""}: the site goes on (${say(g)})`);
}
{
  const g = site("error");
  const bad = new ReadableStream<Uint8Array>({ async pull() { await sleep(50); throw Object.assign(new Error("i/o error"), { code: "EIO" }); } });
  const e = await guardedBody("k", bad).getReader().read().then(() => "read", (x) => (x as Error).constructor.name);
  ok(e === "DiskPoisoned" && g.poisoned, `a read that fails still stops the site (${e}, ${say(g)})`);
}

// ---- a bucket's object: left at once, during a read, and read whole after
const big = new Uint8Array(20_000_000).fill(7);
{
  const g = site("bucket"), b = new PortableDiskBucket(join(root, "bucket", "b"));
  await b.put("k", big);
  const open = async () => ((await b.get("k")) as unknown as { body: ReadableStream<Uint8Array> }).body;
  for (let i = 0; i < 50 && !g.poisoned; i++) {
    await (await open()).cancel();
    const r = (await open()).getReader();
    await r.read();
    const p = r.read();
    await r.cancel();
    await p;
    await sleep(2);
  }
  ok(!g.poisoned, `an object let go of at once, or during a read, 50 times each: the site goes on (${say(g)})`);
  let n = 0;
  for await (const x of (await open()) as unknown as AsyncIterable<Uint8Array>) n += x.byteLength;
  ok(n === big.byteLength, `…and it is read whole after (${n})`);
}

// ---- over both listeners: connections closed after 0 to 150 ms
const ask = (port: number, method = "GET") => new Promise<Socket>((done) => {
  const s = tcp(port, "127.0.0.1", () => {
    s.write(`${method} /k HTTP/1.1\r\nhost: x\r\n\r\n`);
    done(s);
  });
  s.on("error", () => {});
});
{
  const g = site("http"), b = new PortableDiskBucket(join(root, "http", "b"));
  await b.put("k", big);
  const answer = async () => new Response(((await b.get("k")) as unknown as { body: ReadableStream<Uint8Array> }).body, { headers: { "content-length": String(big.byteLength) } });
  const main = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: answer }), other = await listenFiles("127.0.0.1", 0, answer);
  for (const [name, port] of [["the site's listener", main.port!], ["the files listener", other.port]] as const) {
    await Promise.all(Array.from({ length: 8 }, async (_, k) => {
      for (let i = 0; i < 25 && !g.poisoned; i++) {
        const s = await ask(port, i % 5 === 4 ? "HEAD" : "GET");
        await sleep(((i * 8 + k) * 37) % 150);
        s.destroy();
      }
    }));
    await sleep(100);
    ok(!g.poisoned, `${name}: 200 readers that close their connection: the site goes on (${say(g)})`);
    const got = await fetch(`http://127.0.0.1:${port}/k`).then((r) => r.arrayBuffer(), () => null);
    ok(got?.byteLength === big.byteLength, `…and a whole download after them (${got?.byteLength})`);
  }
  main.stop(true);
  other.stop(true);
}
// ---- a stored file that was cut, or grew: over both listeners never a download that looks whole, and the site stops
for (const [what, harm] of [["cut", (f: string) => truncateSync(f, 150_000)], ["emptied", (f: string) => truncateSync(f, 0)], ["longer", (f: string) => writeFileSync(f, new Uint8Array(200_004))]] as const) for (const files of [false, true]) {
  const name = `odd-${what}-${files}`, g = site(name), b = new PortableDiskBucket(join(root, name, "b"));
  await b.put("k", new Uint8Array(200_003).fill(5));
  const answer = async () => new Response(((await b.get("k")) as unknown as { body: ReadableStream<Uint8Array> }).body, { headers: { "content-length": "200003" } });
  const l = files ? await listenFiles("127.0.0.1", 0, answer) : Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: answer, error: () => new Response("", { status: 500 }) });
  const get = () => fetch(`http://127.0.0.1:${l.port}/k`, { signal: AbortSignal.timeout(10_000) }).then(async (r) => `${r.status}, ${(await r.arrayBuffer()).byteLength} bytes`, (e) => (e as Error).name).catch((e) => (e as Error).name);
  const before = await get(), data = join(root, name, "b", "data");
  harm(join(data, readdirSync(data)[0]));
  const got = await get();
  ok(before === "200, 200003 bytes" && !got.startsWith("200") && got !== "TimeoutError" && g.poisoned && readRecord(g.stateDir)?.state === "poisoned", `a stored file ${what}, over ${files ? "the files" : "the site's"} listener: refused (${got}), and the site stops (${say(g)})`);
  l.stop(true);
}
setGate(null);
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
