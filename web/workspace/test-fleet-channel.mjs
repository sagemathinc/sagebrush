// ci: web-runner order=353 runner=bun chrome
// The host channel's page module (fleet-channel.ts: the browser channel of fleet/client/, @noble's Noise from
// fleet/channel/, both byte-pinned by test-fleet-core.mjs) in headless Chromium against an in-test host. The host is
// this process: a WebSocket server, the mirror's own Noise responder, and streams.mjs as the server, checking what the
// host's listener checks of an open (the query's suite is the record's, the record signed by the device, the prologue's
// fields the record's). fleet-channel.ts is built alone, as the chunk a page loads by a dynamic import, and its size is
// printed (the figure the pull request quotes). Only dev fixtures here: a device made from fixed test bytes.
//   CHROME=google-chrome bun web/workspace/test-fleet-channel.mjs
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";
import { fleetCore } from "./fleet/install.ts";
import { makeNoise } from "./fleet/channel/noise-core.mjs";
import { nobleCrypto, x25519GenerateNoble } from "./fleet/channel/crypto-noble.mjs";
import { prologueBytes } from "./fleet/channel/prologue.mjs";
import { streams } from "./fleet/channel/streams.mjs";
import { decodeFrame, decodeSt } from "./fleet/channel/frames.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };

const core = fleetCore();
const AUD = "https://dev.sagebrush.space";
const seed = Uint8Array.from({ length: 32 }, (_, i) => i + 7);
const deviceKey = await core.keyFromSeed(Uint8Array.from(seed));
// (the page holds the device key as production does, a non-extractable WebCrypto Ed25519 key, imported here from the
//  fixed test seed as PKCS#8; the channel's device is { id, signer } over it, built in the page by withSigner)
const PKCS8_ED25519 = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);
const device = { id: core.newId(), pk8: [...PKCS8_ED25519, ...seed], pub: [...deviceKey.raw] };
const hostKey = x25519GenerateNoble(), fleet = core.newId(), host = core.newId();
const { responder } = makeNoise(nobleCrypto);
const seen = [];
// (each files stream and each host socket is numbered as it opens, so a row checks its OWN stream's end and its OWN
//  socket's close, never one left over from the row before)
const prodKeys = new Map();
const files = { tree: new Map(), rev: 0, seen: [], mode: null, ends: [], wire: [], streams: 0, sockets: 0, socketsClosed: new Set() };

// ---- the host: one session per socket, after checking the open as the listener would
const hostServer = Bun.serve({ port: 0, hostname: "127.0.0.1",
  fetch(req, server) { return server.upgrade(req, { data: { url: req.url, origin: req.headers.get("origin") } }) ? undefined : new Response("no", { status: 400 }); },
  websocket: {
    open(ws) {
      const q = new URL(ws.data.url).searchParams;
      const prologue = { fleet: q.get("fleet"), aud: q.get("aud"), session: q.get("session"), host: q.get("host"), agent: q.get("agent"),
        browser_gen: Number(q.get("browser_gen")), host_gen: Number(q.get("host_gen")), resume_n: Number(q.get("resume_n")) };
      ws.data.sid = ++files.sockets;
      ws.data.suite = q.get("suite");
      ws.data.prologue = prologue;
      ws.data.R = responder({ s: hostKey, prologue: prologueBytes(prologue), suite: ws.data.suite });
    },
    close(ws) { files.socketsClosed.add(ws.data.sid); },
    async message(ws, m) {
      const u = new Uint8Array(typeof m === "string" ? new TextEncoder().encode(m) : m);
      if (ws.data.link) return ws.data.link.deliver(u);
      if (ws.data.busy) return ws.close(1008);
      ws.data.busy = true;
      const { R, prologue, suite } = ws.data;
      try {
        const { payload } = R.readMessage1(u);
        // (a device the page made with the production signer resolves to its own key; any other is the fixture's)
        const rec = await core.open(payload, { aud: AUD, fleet, resolveKey: (signer) => prodKeys.get(signer?.id) ?? deviceKey.raw });
        const same = ["fleet", "aud", "session", "host", "browser_gen", "host_gen"].every((k) => rec.body[k] === prologue[k]);
        seen.push({ suite, origin: ws.data.origin, prologue, body: rec.body, signer: rec.signer.id, same });
        if (!same || (rec.body.suite ?? "chachapoly") !== suite) return ws.close(1008);
        const r2 = R.writeMessage2(core.enc(core.canonText({ host_gen: prologue.host_gen, browser_gen: prologue.browser_gen, resume_n: prologue.resume_n })));
        ws.send(r2.message);
        const s = streams({ role: "server" });
        s.handle("kernel", async (st, meta) => {
          seen.at(-1).meta = meta;
          for await (const b of st) { const t = new TextDecoder().decode(b); if (t === "bye") return st.close("done"); st.send(core.enc(`${meta.lang}: ${t}`)); }
        }, { accept: (meta) => meta?.lang === "python" || "forbidden" });
        // (a files stream: an in-memory tree; files.mode makes the host misbehave for a row; files.seen records
        //  each request as it arrives, files.ends how each stream ended on this side)
        s.handle("files", async (st) => {
          const stream = ++files.streams;
          st.closed.then((c) => files.ends.push({ stream, reason: c.reason, detail: c.detail }));
          // (an answer before any request: no id, nothing in flight on the page)
          if (files.mode === "unsolicited") await st.send(core.enc(JSON.stringify({ ok: true, result: null })));
          for await (const b of st) {
            const q = JSON.parse(new TextDecoder().decode(b));
            files.seen.push(q);
            const answer = (a) => st.send(core.enc(JSON.stringify({ id: q.id, ...a })));
            if (files.mode === "wrong-id") { await st.send(core.enc(JSON.stringify({ id: "nope", ok: true, result: null }))); continue; }
            if (files.mode === "not-json") { await st.send(Uint8Array.of(0x7b, 0xff)); continue; }
            // (the request's id, the wrong shape: ok not a boolean, ok without result, a refusal without a string error)
            const shape = { "bad-ok": { ok: "yes", result: null }, "no-result": { ok: true }, "no-error": { ok: false, error: 5 } }[files.mode];
            if (shape) { await answer(shape); continue; }
            // (well-formed JSON but for one byte that isn't UTF-8, inside a string)
            if (files.mode === "bad-utf8") { await st.send(Uint8Array.from([...core.enc(`{"id":${q.id},"ok":true,"result":"`), 0xff, ...core.enc(`"}`)])); continue; }
            const p = q.params ?? {};
            if (q.verb === "workspace.write") {
              const cur = files.tree.get(p.path);
              if (cur && p.base !== cur.revision) { await answer({ ok: false, error: "conflict", detail: cur }); continue; }
              const e = { path: p.path, kind: "file", size: p.content.text.length, mtime_ms: 1, revision: `r${++files.rev}`, text: p.content.text };
              files.tree.set(p.path, e);
              await answer({ ok: true, result: { ...e, text: undefined } });
            } else if (q.verb === "workspace.read") {
              const e = files.tree.get(p.path);
              await answer(e ? { ok: true, result: { entry: { ...e, text: undefined }, content: { text: e.text }, offset: 0, eof: true } } : { ok: false, error: "not_found" });
            } else if (q.verb === "workspace.list") {
              await answer({ ok: true, result: { entries: [...files.tree.values()].map((e) => ({ ...e, text: undefined })), cursor: null } });
            } else await answer({ ok: false, error: "bad_form" });
          }
        }, { accept: () => true });
        // (the host's receive, wrapped to record each stream close the page sends as it came on the wire: the streams
        //  core resolves a stream's closed with its reason only, and the page's detail is what F-4 checks)
        const record = (pt) => { try { const f = decodeFrame(pt); if (f.kind === "st" && f.nfrag === 1) { const v = decodeSt(f.body, "client"); if (v.op === "close") files.wire.push({ sid: ws.data.sid, stream: v.stream, reason: v.reason, detail: v.detail }); } } catch {} return pt; };
        const receive = { decrypt: (ad, ct) => record(r2.receive.decrypt(ad, ct)) };
        ws.data.link = s.attach({ cipher: { send: r2.send, receive }, sink: { write: (ct, cb) => { ws.send(ct); queueMicrotask(() => cb?.(null)); return true; }, once() {}, end: () => ws.close(1000), destroy: () => ws.close() } });
      } catch (e) { seen.push({ error: String(e?.message ?? e) }); ws.close(1008); }
    },
  },
});
const channel = { url: `ws://127.0.0.1:${hostServer.port}/fleet/v1/channel`, aud: AUD, fleet, host, hostKey: core.b64(hostKey.raw), host_gen: 3, device };

// ---- fleet-channel.ts, built alone (a page's dynamic import of it is this chunk)
const builtDevice = await Bun.build({ entrypoints: [join(here, "fleet-device.ts")], target: "browser", format: "esm" });
if (!builtDevice.success) throw new Error("fleet-device.ts didn't build: " + builtDevice.logs.join("\n"));
const deviceJs = await builtDevice.outputs[0].text();
const built = await Bun.build({ entrypoints: [join(here, "fleet-channel.ts")], target: "browser", format: "esm", minify: true });
if (!built.success) throw new Error("fleet-channel.ts didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const gz = Bun.gzipSync(new TextEncoder().encode(js)).length;
console.log(`fleet-channel.ts's chunk: ${js.length} bytes minified, ${gz} gzipped`);
ok(built.outputs.length === 1 && /x25519|chacha|gcm/i.test(js), "B-1: fleet-channel.ts builds as one chunk, @noble's Noise inside it", built.outputs.map((o) => o.path));
// (its ceiling: @noble's five modules are about 54 kB of it, the fleet core and its frozen schemas about 146 kB, and
//  the channel the rest; a rise past this is reviewed here. 256,000 since the re-pin at sagebrush-agent dcc0bebc: the
//  core grew by the repo statements, host messages' new rules and their schemas, about 8.4 kB minified)
const CEILING = 256_000;
ok(js.length <= CEILING, `B-2: the chunk is within its ceiling (${js.length} of ${CEILING} bytes minified)`, js.length);

const html = `<!doctype html><script type="module">
window.withSigner = async (c) => {
  const priv = await crypto.subtle.importKey("pkcs8", Uint8Array.from(c.device.pk8), { name: "Ed25519" }, false, ["sign"]);
  if (priv.extractable !== false) throw new Error("the test's device key must be non-extractable, as production's");
  return { ...c, device: { id: c.device.id, signer: { type: c.device.type ?? "sb.browser-session.v1", publicRaw: Uint8Array.from(c.device.pub), sign: async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", priv, m)) } } };
};
window.ready = true;</script>`;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => {
  const p = new URL(r.url).pathname;
  if (p === "/fleet-channel.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  if (p === "/fleet-device.js") return new Response(deviceJs, { headers: { "content-type": "text/javascript" } });
  return new Response(html, { headers: { "content-type": "text/html" } });
} });
const origin = `http://127.0.0.1:${site.port}`;
const B = await browser();
const page = async () => { const P = await B.tab(); const n = P.loads; await P.send("Page.navigate", { url: origin + "/" }); for (const t = Date.now(); P.loads === n && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50)); await P.until(`window.ready === true`, 10000); return P; };
// (a kernel opened, `lines` sent one by one, each answer and the close collected, in the page)
const run = (cfg, lang, lines) => `(async () => {
  const { openHostKernel } = await import("/fleet-channel.js");
  let k;
  try { k = await openHostKernel(await withSigner(${JSON.stringify(cfg)}), ${JSON.stringify(lang)}); } catch (e) { return { error: e.code ?? String(e.message ?? e) }; }
  const got = [], closed = new Promise((r) => { k.socket.onclose = (ev) => r({ code: ev.code, reason: ev.reason }); });
  for (const l of ${JSON.stringify(lines)}) {
    const answer = l === "bye" ? null : new Promise((r) => { k.socket.onmessage = (ev) => r(ev.data); });
    k.socket.send(l);
    if (answer) got.push(await answer);
  }
  return { got, close: await closed, state: k.socket.readyState };
})()`;
try {
  for (const suite of ["aesgcm", "chachapoly"]) {
    const P = await page();
    const n = seen.length;
    const r = await P.ev(run({ ...channel, suite }, "python", ["1+1", "héllo ✓", "bye"]));
    ok(JSON.stringify(r) === JSON.stringify({ got: ["python: 1+1", "python: héllo ✓"], close: { code: 1000, reason: "1000 done" }, state: 3 }),
      `E-1 (${suite}): in Chromium, openHostKernel opens a kernel on the host, text round-trips as UTF-8 in order, and the host's "done" is close 1000`, r);
    const s = seen[n];
    ok(s && s.same && s.suite === suite && (s.body.suite ?? "chachapoly") === suite && s.body.mode === "streams" && s.body.scope === "host" && !("agent" in s.body)
      && s.prologue.agent === core.HOST_SCOPE_KEY && s.signer === device.id && s.origin === origin && JSON.stringify(s.meta) === '{"lang":"python"}',
      `E-2 (${suite}): the host saw a scope-host streams record signed by the device, the suite in the query and the record, the page's Origin, and the open meta { lang } only`, s);
  }
  {
    const P = await page();
    const wrongKey = await P.ev(run({ ...channel, hostKey: core.b64(x25519GenerateNoble().raw) }, "python", ["x"]));
    const before3 = seen.length;
    ok(wrongKey.error === "refused", "E-3: a host key that isn't the host's: the host can't read message 1, and the open is refused", wrongKey);
    const otherLang = await P.ev(run(channel, "julia", ["x"]));
    ok(otherLang.error === "bad_form" && seen.length === before3, "E-3: a language no host runs is refused here, before any socket", otherLang);
    const declined = await P.ev(run(channel, "magma", ["x"]));
    ok(declined.error === "forbidden", "E-3: a kernel the host's accept hook declines is refused with its reason", declined);
    // (the production path: a key fleet-device.ts made and keeps in IndexedDB, and its deviceSigner, end to end)
    const prodId = core.newId();
    const prodPub = await P.ev(`(async () => { const fd = await import("/fleet-device.js"); const pub = await fd.makeDeviceKey(${JSON.stringify(fleet)}); return [...pub]; })()`);
    prodKeys.set(prodId, Uint8Array.from(prodPub));
    const seenBefore = seen.length;
    const prod = await P.ev(`(async () => {
      const fd = await import("/fleet-device.js"), { openHostKernel } = await import("/fleet-channel.js");
      const signer = await fd.deviceSigner(${JSON.stringify(fleet)}, "sb.browser-session.v1");
      const cfg = { ...${JSON.stringify({ ...channel, device: undefined })}, device: { id: ${JSON.stringify(prodId)}, signer } };
      let k; try { k = await openHostKernel(cfg, "python"); } catch (e) { return { error: e.code ?? String(e.message ?? e) }; }
      const answer = new Promise((r) => { k.socket.onmessage = (ev) => r(ev.data); });
      k.socket.send("hi"); const got = await answer; k.close();
      await fd.resetDevice(${JSON.stringify(fleet)});
      return { got };
    })()`);
    const prodSeen = seen.slice(seenBefore).find((x) => x.signer === prodId);
    ok(prod.got === "python: hi" && prodSeen?.same === true, "E-5: the production signer (deviceSigner over the key fleet-device.ts keeps): the host verifies its session record under that device's key, and the kernel answers", { prod, prodSeen: prodSeen ? { signer: prodSeen.signer, same: prodSeen.same } : null });
    const socketsBefore = files.sockets;
    const wrongSigner = await P.ev(run({ ...channel, device: { ...channel.device, type: "sb.device-chain.v1" } }, "python", ["x"]));
    ok(wrongSigner.error === "bad_form" && files.sockets === socketsBefore, "E-3: a device signer that isn't a session-record signer is bad_form, and no socket is opened", { wrongSigner, opened: files.sockets - socketsBefore });
    const badUrl = await P.ev(run({ ...channel, url: channel.url + "?x=1" }, "python", ["x"]));
    ok(badUrl.error === "bad_form", "E-3: a channel URL with a query of its own is bad_form before any socket", badUrl);
    // (the module's whole surface: one function, so nothing a page loads it for can hold a device key or a session)
    const seedKept = await P.ev(`(async () => { const m = await import("/fleet-channel.js"); return Object.keys(m).sort(); })()`);
    ok(JSON.stringify(seedKept) === '["HostFilesError","KERNEL_LANGS","openHostFiles","openHostKernel"]', "E-4: fleet-channel.ts exports openHostKernel, openHostFiles, HostFilesError and KERNEL_LANGS only (nothing that holds a device key or a session)", seedKept);
  }
  {
    // ---- the host's files (a remote view: sagebrush-agent's files provider protocol), from the page
    const P = await page();
    const fx = (body) => P.ev(`(async () => { const { openHostFiles } = await import("/fleet-channel.js"); const f = await openHostFiles(await withSigner(${JSON.stringify(channel)})); try { ${body} } finally { f.close(); } })()`);
    const r1 = await fx(`const w = await f.call("workspace.write", { path: "/a.txt", content: { text: "hello" } });
      const r = await f.call("workspace.read", { path: "/a.txt" }); const l = await f.call("workspace.list", { folder: "/" });
      return { w: w.revision, text: r.content.text, n: l.entries.length };`);
    ok(r1.text === "hello" && r1.n === 1 && /^r\d+$/.test(r1.w), "F-1: write, read and list on the host's files round-trip (one files stream, JSON requests answered in order)", r1);
    const r2 = await fx(`try { await f.call("workspace.write", { path: "/a.txt", content: { text: "again" } }); return null; } catch (e) { return { code: e.code, detail: e.detail?.path }; }`);
    ok(r2?.code === "conflict" && r2.detail === "/a.txt", "F-2: a host's refusal comes back as its code and detail (a write without the read revision: conflict, with the current entry)", r2);
    files.seen.length = 0;
    const r3 = await fx(`const out = await Promise.all([1, 2, 3].map((i) => f.call("workspace.read", { path: "/a.txt" }).then((r) => i + ":" + r.content.text))); return out;`);
    ok(JSON.stringify(r3) === '["1:hello","2:hello","3:hello"]' && JSON.stringify(files.seen.map((q) => q.id)) === "[1,2,3]", "F-3: calls made together are sent in order, and each gets its own reply (by id)", { r3, ids: files.seen.map((q) => q.id) });
    // (the end of the first files stream opened after `after`: waited for, up to 5 s)
    const endOf = async (after) => { for (const t = Date.now(); Date.now() - t < 5000; await new Promise((r) => setTimeout(r, 50))) { const e = files.ends.find((x) => x.stream > after); if (e) return e; } return null; };
    // (the stream close the page sent on socket `sid`, as it came on the wire: its reason and its detail)
    const wireOf = async (sid) => { for (const t = Date.now(); Date.now() - t < 5000; await new Promise((r) => setTimeout(r, 50))) { const w = files.wire.find((x) => x.sid === sid); if (w) return w; } return null; };
    for (const mode of ["wrong-id", "not-json", "bad-ok", "no-result", "no-error", "bad-utf8"]) {
      files.mode = mode;
      const before = files.streams, sid = files.sockets + 1;
      const r4 = await fx(`const a = f.call("workspace.list", { folder: "/" }).then(() => "ok", (e) => e.code); const b = f.call("workspace.list", { folder: "/" }).then(() => "ok", (e) => e.code); return [await a, await b];`);
      const end = await endOf(before), wire = await wireOf(sid);
      ok(JSON.stringify(r4) === '["protocol","protocol"]' && end?.stream === before + 1 && end.reason === "error" && wire?.reason === "error" && wire.detail === "protocol", `F-4 (${mode}): an answer that isn't the request's, or not of its shape, ends THAT stream: the page closes it { reason "error", detail "protocol" } on the wire, and the call and every waiting one fail "protocol"`, { r4, end, wire });
    }
    {
      // (an answer with nothing in flight: the call made after it fails "protocol", by that check's name)
      files.mode = "unsolicited";
      const before = files.streams, sid = files.sockets + 1;
      const r = await fx(`await new Promise((r) => setTimeout(r, 500)); return f.call("workspace.list", { folder: "/" }).then(() => "ok", (e) => e.code);`);
      const end = await endOf(before), wire = await wireOf(sid);
      ok(r === "protocol" && end?.stream === before + 1 && end.reason === "error" && wire?.reason === "error" && wire.detail === "protocol", "F-4 (unsolicited): an answer before any request ends that stream, closed { \"error\", \"protocol\" } on the wire; the next call fails \"protocol\"", { r, end, wire });
    }
    {
      // (a fault ends the session too: the host's socket closes though the page never calls close())
      files.mode = "bad-ok";
      const sid = files.sockets + 1;
      const r = await P.ev(`(async () => { const { openHostFiles } = await import("/fleet-channel.js"); const f = await openHostFiles(await withSigner(${JSON.stringify(channel)})); return f.call("workspace.list", { folder: "/" }).then(() => "ok", (e) => e.code); })()`);
      for (const t = Date.now(); !files.socketsClosed.has(sid) && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 50));
      ok(r === "protocol" && files.sockets === sid && files.socketsClosed.has(sid), "F-6: a protocol fault closes the session as well as the stream: THIS row's socket on the host closes without the page's close()", { r, sid, opened: files.sockets, closed: files.socketsClosed.has(sid) });
    }
    files.mode = null;
    const r5 = await fx(`try { await f.call("workspace.write", { path: "/big", content: { text: "x".repeat(1100 * 1024) } }); return null; } catch (e) { return e.code; }`);
    ok(r5 === "too_large", "F-5: a request over the files stream's cap is refused before it is sent", r5);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  site.stop(true);
  hostServer.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
