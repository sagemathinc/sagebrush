// A WebSocket client by hand whose line can be slow or stopped: it reads `rate` bytes a second (0: nothing), so what's
// sent to it waits at the sender.  For the relays' tests.
import { connect } from "node:net";

/** `path` with its query, `say`: the text it sends first. The binary frames it gets are counted, not kept; onText hears the
 *  text ones. */
export async function slowLine(port, path, say, { rate = 0, headers = {}, host = `127.0.0.1:${port}` } = {}) {
  const s = connect(port, "127.0.0.1"), me = { sock: s, bytes: 0, messages: 0, code: null, rate };
  s.on("error", () => {});
  await new Promise((r) => s.once("connect", r));
  s.write([`GET ${path} HTTP/1.1`, `Host: ${host}`, "Upgrade: websocket", "Connection: Upgrade", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13", ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "", ""].join("\r\n"));
  let left = Buffer.alloc(0), up = null, need = 0, op = 0, text = "";
  const take = (b) => {
    left = left.length ? Buffer.concat([left, b]) : b;
    if (up) { const i = left.indexOf("\r\n\r\n"); if (i < 0) return; me.status = Number(left.toString("latin1", 9, 12)); left = left.subarray(i + 4); up(); up = null; }
    for (;;) {
      if (need) { const n = Math.min(need, left.length); if (op === 1) text += left.toString("utf8", 0, n); else if (op !== 8 && op !== 9) me.bytes += n; else if (op === 8 && n >= 2) me.code = left.readUInt16BE(0); need -= n; left = left.subarray(n); if (need) return; me.messages++; if (op === 1) { me.onText?.(text); text = ""; } }
      if (left.length < 2) return;
      const l = left[1] & 127, h = l === 126 ? 4 : l === 127 ? 10 : 2;
      if (left.length < h) return;
      op = left[0] & 15; need = l === 126 ? left.readUInt16BE(2) : l === 127 ? Number(left.readBigUInt64BE(2)) : l; left = left.subarray(h);
      if (!need) me.messages++;
    }
  };
  me.closed = new Promise((r) => s.once("close", r)); me.closed.then(() => { me.gone = true; });
  // (the answer to the upgrade, whatever the rate; then what it says, as a client does)
  const answered = new Promise((r) => { up = r; });
  let owed = 0;
  s.on("data", (b) => { owed -= b.length; take(b); if (!up && owed <= 0) s.pause(); });
  await Promise.race([answered, me.closed]);
  const mask = Buffer.from([1, 2, 3, 4]);
  me.say = (t) => { const body = Buffer.from(t); s.write(Buffer.concat([Buffer.from(body.length < 126 ? [0x81, 0x80 | body.length] : [0x81, 0xfe, body.length >> 8, body.length & 255]), mask, Buffer.from(body.map((b, i) => b ^ mask[i % 4]))])); };
  me.say(say);
  // (`rate` a second: paused whenever it has had its share, so nothing piles up on this side)
  const t = setInterval(() => { if (me.gone) clearInterval(t); owed = Math.min(owed + me.rate / 50, me.rate / 5); if (owed > 0) s.resume(); }, 20);
  s.on("end", () => s.destroy());
  me.end = () => { clearInterval(t); s.destroy(); };
  return me;
}
