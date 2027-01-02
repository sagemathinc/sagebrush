// ci: web-runner order=609 runner=bun
// A file sent to a host in pieces (in-pieces.ts), over a line that is made up here (its own time, bytes a ms, ms there
// and back), to the host's own keeper of pieces (host/src/files/pieces.ts): what arrives is what was meant, a call made
// meanwhile waits for little of it, a fast line is filled, and a save given up sends no more.
//   bun web/workspace/hostlink/test-in-pieces.mjs
import { Pieces } from "../../../host/src/files/pieces.ts";
import { check } from "../../../host/test/kit.mjs";
import { PIECES_MIN, wantsWhole, writeInPieces } from "./in-pieces.ts";

const { ok, done } = check("in-pieces");
const b64 = (b) => Buffer.from(b).toString("base64");
const file = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 7 + (i >> 8)) & 255; return b; };

/** A line: `rate` bytes a ms out, `trip` ms there and back. Time goes on only when everybody waits. */
function line(rate, trip, host = new Pieces(8 << 20)) {
  let t = 0, free = 0;
  const due = [], names = [], L = {
    host, names, calls: 0, most: 0, now: () => t, written: null,
    answer(m, p) {
      try {
        if (m === "fs.part") return { result: { have: host.add("c", p.save, p.at, Buffer.from(p.data, "base64")) } };
        if (m === "fs.drop") return { result: { dropped: host.drop("c", p.save) } };
        if (m === "fs.write") { L.written = host.take("c", p.save, p.size, p.sha256); return { result: { etag: "new", path: p.path } }; }
        return { result: {} };
      } catch (e) { return { error: { code: e.code, message: e.message, data: e.data } }; }
    },
    call(m, p) {
      names.push(m);
      L.calls++; L.most = Math.max(L.most, L.calls);
      free = Math.max(free, t) + JSON.stringify(p).length / rate;
      return new Promise((r) => due.push({ at: free + trip, f: () => { L.calls--; r(L.answer(m, p)); } }));
    },
    /** runs until `p` is settled; `each`: as every answer comes */
    async run(p, each) {
      let over = false; p.then(() => { over = true; }, () => { over = true; });
      for (;;) {
        for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
        if (over) return p;
        if (!due.length) { await new Promise((r) => setTimeout(r, 1)); continue; }
        due.sort((a, b) => a.at - b.at);
        const d = due.shift(); t = d.at; d.f();
        await each?.();
      }
    },
  };
  return L;
}
const params = { path: "/a.ipynb", etag: "old" };

for (const [name, rate, trip, size] of [["a slow line", 60, 80, 700_000], ["a slow line far away", 60, 400, 400_000]]) {
  const L = line(rate, trip), bytes = file(size), waits = [];
  let next = 1000, have = [];
  const r = await L.run(writeInPieces(bytes, params, { call: L.call, b64, now: L.now, arrived: (n) => have.push(n) }), () => {
    if (L.now() < next) return;
    next = L.now() + 1000;
    const at = L.now(); void L.call("ping", {}).then(() => waits.push(L.now() - at - trip));
  });
  ok(r.result?.etag === "new" && r.result.path === "/a.ipynb" && Buffer.compare(L.written, bytes) === 0, `${name}: the file arrives as it was`, r);
  ok(waits.length > 4 && Math.max(...waits) < 700, `${name}: a call made meanwhile waits for under 0.7 s of it (in one call: ${Math.round(size * 4 / 3 / rate / 1000)} s)`, waits);
  const whole = size * 4 / 3 / rate + trip;
  ok(L.now() < 1.35 * whole + 500, `${name}: it takes about as long as in one call`, [L.now(), whole]);
  ok(have.at(-1) === size && have.every((n, i) => !i || n > have[i - 1]), `${name}: told as it moves`, have.length);
}
{
  const L = line(12_500, 40), bytes = file(8 << 20);
  const r = await L.run(writeInPieces(bytes, params, { call: L.call, b64, now: L.now }));
  const whole = bytes.length * 4 / 3 / 12_500 + 40;
  ok(r.result && Buffer.compare(L.written, bytes) === 0 && L.now() < whole + 900, "8 MiB on a fast line (100 Mbit/s): under a second longer than in one call", [L.now(), whole]);
  ok(L.most <= 16, "at most 16 calls at once", L.most);
}
{
  const L = line(60, 80), stop = new AbortController(), bytes = file(500_000);
  const r = await L.run(writeInPieces(bytes, params, { call: L.call, b64, now: L.now, signal: stop.signal, arrived: (n) => { if (n > 100_000) stop.abort(); } }));
  const parts = L.names.length;
  await L.run(new Promise((r) => setTimeout(r, 50)));
  ok(r.stopped === true && L.names.at(-1) === "fs.drop" && L.names.length === parts && !L.names.includes("fs.write") && L.host.bytes === 0, "given up: no more of it is sent, and the host forgets it", [r, L.names.slice(-3), L.host.bytes]);
}
{
  const bytes = file(200_000), was = bytes.slice(), L = line(60, 80);
  const r = await L.run(writeInPieces(bytes, params, { call: L.call, b64, now: L.now, arrived: () => bytes.fill(0) }));
  ok(r.result && Buffer.compare(L.written, was) === 0, "bytes changed here meanwhile: what is saved is what was there as it began", r);
}
{
  const L = line(60, 80), answer = L.answer; let n = 0;
  L.answer = (m, p) => { if (m === "fs.part" && ++n === 5) L.host.drop("c"); return answer(m, p); };
  const r = await L.run(writeInPieces(file(300_000), params, { call: L.call, b64, now: L.now }));
  ok(wantsWhole(r) && !L.names.includes("fs.write"), "the host has lost it: said so, for the file to go in one call", r);
  const gone = line(60, 80);
  gone.answer = () => ({ closed: { code: 1006, reason: "" } });
  const c = await gone.run(writeInPieces(file(300_000), params, { call: gone.call, b64, now: gone.now }));
  ok(c.closed?.code === 1006 && !wantsWhole(c), "the connection closed: that is the answer", c);
}
ok(PIECES_MIN <= 32 << 10, "a small file goes in one call");
done();
