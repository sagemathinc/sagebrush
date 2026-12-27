// The files listener's limits (files-listener.ts): a reader that takes nothing is let go; one that takes a little, and one
// that waits for the server, never; and how many answers one address, and all of them, may have under way.
//
//   bun web/cloud/portable/test/files-limits.ts
import { readdirSync } from "node:fs";
import { connect } from "node:net";
import { listenFiles, network, type FilesLimits } from "../files-listener";

let count = 0, failures = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) failures++;
  console.log(`${c ? "ok  " : "FAIL"} ${what}`);
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 10_000) => {
  for (const end = Date.now() + ms; !f() && Date.now() < end; ) await sleep(20);
  return f();
};
const files = () => readdirSync("/proc/self/fd").length;

/** Readers in a process of their own, with a small buffer of theirs: `n` connections, each taking `rate` bytes a second (0:
 * nothing) for `secs`, then all the rest.  Each prints the status and how many bytes of the body it got */
const READER = `
import socket, sys, threading, time
port, path, who, n, rate, secs = int(sys.argv[1]), sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6])
from_ = sys.argv[7].split(":")
def one():
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 65536)
    s.bind((from_[0], int(from_[1])))
    s.connect(("127.0.0.1", port))
    s.sendall(f"GET {path} HTTP/1.1\\r\\nhost: x\\r\\nx-who: {who}\\r\\nconnection: close\\r\\n\\r\\n".encode())
    got, t = b"", time.time()
    size = 0
    try:
        while True:
            left = secs - (time.time() - t)
            if left > 0 and not rate:
                time.sleep(left)
                continue
            b = s.recv(1024 if left > 0 else 1 << 20)
            if not b: break
            if len(got) < 1000: got += b
            size += len(b)
            if left > 0: time.sleep(max(0, size / rate - (time.time() - t)))
    except OSError:
        pass
    head = got.find(b"\\r\\n\\r\\n") + 4
    print(got[9:12].decode(), size - head, flush=True)
ts = [threading.Thread(target=one) for _ in range(n)]
for x in ts: x.start()
for x in ts: x.join()
`;
function readers(port: number, path: string, o: { who?: string; n?: number; rate?: number; secs?: number; from?: string } = {}) {
  const p = Bun.spawn(["python3", "-c", READER, String(port), path, o.who ?? "a", String(o.n ?? 1), String(o.rate ?? 0), String(o.secs ?? 0), o.from ?? "127.0.0.1:0"], { stdout: "pipe" });
  return new Response(p.stdout).text().then((t) => t.trim().split("\n").map((l) => l.split(" ").map(Number) as [number, number]));
}

const SIZE = 12_000_000, PIECE = 500_000;
let open = 0;
/** /big: SIZE bytes at once; /slow: two pieces, the second after 3 s */
const body = (path: string) => {
  let i = 0;
  open++;
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      if (path === "/slow" && i === 1) await sleep(3000);
      if (i++ < (path === "/slow" ? 2 : SIZE / PIECE)) return c.enqueue(new Uint8Array(PIECE));
      open--;
      c.close();
    },
    cancel() { open--; },
  }, { highWaterMark: 0 });
};
const listen = (limits: FilesLimits) =>
  listenFiles("127.0.0.1", 0, async (req) => {
    const path = new URL(req.url).pathname;
    return new Response(body(path), { headers: { "content-length": String(path === "/slow" ? 2 * PIECE : SIZE) } });
  }, (req) => req.headers.get("x-who") ?? "none", limits);

// ---- who is cut off: nothing taken for 1.5 s here
{
  const l = await listen({ stallMs: 1500 });
  const before = files();
  const all = readers(l.port, "/big", { n: 20, secs: 5 });
  await until(() => open >= 20);
  const during = files();
  // (their process's output is a file here too)
  const freed = await until(() => files() <= before + 2 && open === 0, 4000);
  ok(during >= before + 20 && freed, `20 readers that take nothing are let go, their connections and files too (${before} open, ${during} during, ${files()} after)`);
  const got = await all;
  ok(got.length === 20 && got.every(([s, n]) => s === 200 && n < SIZE), "…none of them with a whole file");

  const [slow, source] = await Promise.all([readers(l.port, "/big", { rate: 100_000, secs: 7 }), readers(l.port, "/slow")]);
  ok(slow.join() === `200,${SIZE}`, `one that takes 100 kB a second, so less than what is buffered for it in four times the limit, gets it all (${slow})`);
  ok(source.join() === `200,${2 * PIECE}`, `one that waits twice the limit for the server gets it all (${source})`);

  // (two addresses, one port: one takes nothing, the other a little)
  const p = 20_000 + Math.floor(Math.random() * 10_000);
  const [none, some] = await Promise.all([readers(l.port, "/big", { secs: 5, from: `127.0.0.2:${p}` }), readers(l.port, "/big", { rate: 100_000, secs: 5, from: `127.0.0.3:${p}` })]);
  ok(none[0][1] < SIZE && some.join() === `200,${SIZE}`, `of two readers with the same port, at two addresses, only the one that takes nothing is let go (${none}; ${some})`);
  l.stop(true);
}

// ---- how many at once: 3 for one address, 5 in all here
{
  const l = await listen({ perAddress: 3, inAll: 5 });
  const a = readers(l.port, "/big", { who: "a", n: 3, secs: 3 });
  await until(() => open === 3);
  const fourth = await readers(l.port, "/big", { who: "a" });
  ok(fourth[0][0] === 503 && open === 3, `a fourth from one address is refused (${fourth[0][0]})`);
  const b = readers(l.port, "/big", { who: "b", n: 2, secs: 3 });
  await until(() => open === 5);
  const c = await readers(l.port, "/big", { who: "c" });
  ok(c.join() === `200,${SIZE}`, `a sixth in all, from a new address, is served (${c})`);
  const [ga, gb] = [await a, await b];
  const whole = (x: [number, number][]) => x.filter(([s, n]) => s === 200 && n === SIZE).length;
  ok(whole(ga) === 2 && whole(gb) === 2, `…in the place of one of the address with the most (${whole(ga)} of 3 and ${whole(gb)} of 2 got it all)`);
  l.stop(true);
  const one = await listen({ perAddress: 1 });
  const again = [...(await readers(one.port, "/big")), ...(await readers(one.port, "/big"))];
  ok(whole(again) === 2, `and a place is given back: with one for each address, two downloads after each other (${whole(again)} of 2)`);
  one.stop(true);
}

// ---- a reader that left while its file was looked up, or read, gives up its place before anyone else loses a download
for (const [path, during] of [["/lookup", "looked up"], ["/read", "read"]]) {
  let held = 0, go = () => {};
  const released = new Promise<void>((r) => (go = r));
  const l = await listenFiles("127.0.0.1", 0, async (req) => {
    const at = new URL(req.url).pathname;
    if (at === "/big") return new Response(body(at), { headers: { "content-length": String(SIZE) } });
    held++;
    if (at === "/lookup") await released;
    return new Response(new ReadableStream({ pull: (c) => released.then(() => c.enqueue(new Uint8Array(2))).then(() => c.close()) }, { highWaterMark: 0 }), { headers: { "content-length": "2" } });
  }, (req) => req.headers.get("x-who") ?? "none", { perAddress: 1, inAll: 2 });
  open = 0;
  const a = readers(l.port, "/big", { who: "a", secs: 2 });
  await until(() => open === 1);
  const b = connect(l.port, "127.0.0.1");
  b.on("error", () => {});
  b.write(`GET ${path} HTTP/1.1\r\nhost: x\r\nx-who: b\r\n\r\n`);
  await until(() => held === 1);
  await sleep(100);
  b.destroy();
  await sleep(150);
  const c = await readers(l.port, "/big", { who: "c" });
  const early = await readers(l.port, "/big", { who: "b" });
  const got = await a;
  ok(held === 1 && c.join() === `200,${SIZE}` && got.join() === `200,${SIZE}`, `a reader leaves while its file is ${during}: the next one takes that place, and a running download goes on (${c}; ${got})`);
  go();
  let late = 0;
  for (const end = Date.now() + 5000; late !== 200 && Date.now() < end; await sleep(50)) late = (await readers(l.port, "/big", { who: "b" }))[0][0];
  ok(early[0][0] === 503 && late === 200, `…while its own address has that one until the work is over (${early[0][0]}, then ${late})`);
  l.stop(true);
}

// ---- an IPv6 address counts by its first 64 bits, an IPv4 one as itself however it is written
{
  const same = [["2001:db8:1:2::5", "2001:db8:1:2:ffff:1:2:3"], ["2001:DB8:1:2:0:0:0:5", "2001:db8:1:2::"], ["::ffff:192.0.2.7", "192.0.2.7"], ["fe80::1%eth0", "fe80::2"]];
  const other = [["2001:db8:1:2::5", "2001:db8:1:3::5"], ["192.0.2.7", "192.0.2.8"], ["::ffff:192.0.2.7", "::ffff:192.0.2.8"], ["::1", "2001:db8::1"]];
  ok(same.every(([a, b]) => network(a) === network(b)) && other.every(([a, b]) => network(a) !== network(b)) && network("unknown") === "unknown", `what counts as one address (${[...same, ...other].map(([a, b]) => `${network(a)} ${network(b)}`).join("; ")})`);
  const l = await listen({ perAddress: 2 });
  open = 0;
  const two = [readers(l.port, "/big", { who: "2001:db8::1", secs: 1.5 }), readers(l.port, "/big", { who: "2001:db8::2", secs: 1.5 })];
  await until(() => open === 2);
  const [third, away] = [await readers(l.port, "/big", { who: "2001:db8::3" }), await readers(l.port, "/big", { who: "2001:db8:0:1::3" })];
  ok(third[0][0] === 503 && away[0][0] === 200, `with two each, a third from one /64 is refused, one from the next isn't (${third[0][0]}, ${away[0][0]})`);
  await Promise.all(two);
  l.stop(true);
}

// ---- a classroom behind one address, with the listener's own numbers; and the number the site's owner sets
{
  const l = await listen({});
  open = 0;
  const room = readers(l.port, "/big", { who: "school", n: 90, secs: 2 });
  ok(await until(() => open === 90), `90 people behind one address download at the same moment (${open} under way)`);
  const other = await readers(l.port, "/big", { who: "home" });
  const got = await room;
  ok(got.length === 90 && got.every((x) => x.join() === `200,${SIZE}`) && other.join() === `200,${SIZE}`, `…and each gets the whole file, as does someone elsewhere (${got.filter((x) => x.join() === `200,${SIZE}`).length} of 90)`);
  l.stop(true);
  const small = await listen({ perAddress: 4 }), large = await listen({ perAddress: 130 });
  const [a, b] = await Promise.all([readers(small.port, "/big", { n: 5, secs: 1 }), readers(large.port, "/big", { n: 130, secs: 1 })]);
  const refused = (x: [number, number][]) => x.filter(([s]) => s === 503).length;
  ok(refused(a) === 1 && refused(b) === 0, `the owner's number counts: of 5 at once ${refused(a)} is refused with 4, of 130 none with 130 (${refused(b)})`);
  small.stop(true);
  large.stop(true);
}
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
