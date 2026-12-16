// The wire tap (plan-sync-fuzz r1 §2): every socket the harness opens is one of
// these, whichever driver uses it, so every message in or out is written to the
// transcript and seen by the continuous checks (invariants 3, 4 and 6).
import { createWriteStream } from "node:fs";
import { createGzip } from "node:zlib";
import { createHash } from "node:crypto";

/** The run's transcript: JSONL, one line per action or message, numbered. */
/**
 * The run's transcript (r3 §8): gzip-streamed JSONL, one line per action or message, numbered. Bodies are kept by
 * length, sha256 and their first 64 bytes; other long strings are cut. The tail stays in memory for the failure
 * record. `bytes` is what was written before compression, for the byte cap.
 */
export class Transcript {
  constructor(path) {
    this.n = 0;
    this.bytes = 0;
    if (path) {
      this.gz = createGzip();
      this.file = createWriteStream(path.endsWith(".gz") ? path : path + ".gz");
      this.gz.pipe(this.file);
    }
    this.tail = [];
  }
  write(rec) {
    const line = JSON.stringify({ n: ++this.n, at: Date.now(), ...rec }, (k, v) => {
      if (k === "body" && typeof v === "string") {
        const b = Buffer.from(v, "base64");
        return { len: b.length, sha256: createHash("sha256").update(b).digest("hex"), head: b.subarray(0, 64).toString("base64") };
      }
      return typeof v === "string" && v.length > 300 ? v.slice(0, 300) + `…(${v.length})` : v;
    });
    this.bytes += line.length + 1;
    this.gz?.write(line + "\n");
    this.tail.push(line);
    if (this.tail.length > 400) this.tail.shift();
  }
  close() {
    return new Promise((res) => {
      if (!this.gz) return res();
      this.file.on("close", res);
      this.gz.end();
    });
  }
}

let sockets = 0;

/**
 * A tapped socket over a Miniflare WebSocket.  `taps` are called with (socket, dir, message) for every message;
 * `ask` sends a request and waits for its answer by `req`; `next` waits for a message that matches.
 */
export function tapped(ws, { kind, device, doc = null, transcript, taps, attachedAt }) {
  const id = `s${++sockets}`;
  const queue = [];
  const waiting = [];
  let closed = null;
  let req = 0;
  const s = {
    id,
    kind,
    device,
    doc,
    /** the transcript line before the upgrade was requested: anything acknowledged before it is "before the attach" */
    attachedAt,
    ws,
    queue,
    get closed() {
      return closed;
    },
    send(m) {
      if (closed !== null) return false;
      transcript.write({ sock: id, dir: "out", device, m });
      for (const t of taps) t(s, "out", m);
      try {
        ws.send(JSON.stringify(m));
        return true;
      } catch {
        return false;
      }
    },
    /** The next message `match` accepts, or null after `ms`. */
    next(match = () => true, ms = 5000) {
      const i = queue.findIndex(match);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      if (closed !== null) return Promise.resolve(null);
      return new Promise((resolve) => {
        const w = { match, resolve };
        waiting.push(w);
        w.timer = setTimeout(() => {
          const j = waiting.indexOf(w);
          if (j >= 0) waiting.splice(j, 1), resolve(null);
        }, ms);
      });
    },
    /** Send a request (a fresh `req`) and wait for its answer, or null. */
    ask(m, ms = 10_000) {
      const r = ++req;
      if (!s.send({ ...m, req: r })) return Promise.resolve(null);
      return s.next((x) => x.req === r, ms);
    },
    /** Send a request and don't wait: the answer is matched later by `req` (a mid-batch drop, a held gate). */
    fire(m) {
      const r = ++req;
      s.send({ ...m, req: r });
      return r;
    },
    close(code = 1000) {
      if (closed !== null) return;
      try {
        ws.close(code);
      } catch {}
      onClose(code);
    },
  };
  function onClose(code) {
    if (closed !== null) return;
    closed = code;
    transcript.write({ sock: id, dir: "close", device, code });
    for (const w of waiting.splice(0)) clearTimeout(w.timer), w.resolve(null);
  }
  ws.addEventListener("message", (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      m = { t: "__unparsed", data: String(e.data).slice(0, 200) };
    }
    transcript.write({ sock: id, dir: "in", device, m });
    for (const t of taps) t(s, "in", m);
    const w = waiting.findIndex((x) => x.match(m));
    if (w >= 0) {
      const x = waiting.splice(w, 1)[0];
      clearTimeout(x.timer);
      x.resolve(m);
    } else queue.push(m);
    if (queue.length > 2000) queue.splice(0, queue.length - 2000);
  });
  ws.addEventListener("close", (e) => onClose(e.code));
  return s;
}
