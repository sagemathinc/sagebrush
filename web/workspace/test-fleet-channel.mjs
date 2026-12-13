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
const term = { streams: 0, mode: null, controls: [], script: [], scriptWait: null, scriptClose: null, meta: null, ends: [], ctrl: [], data: [] };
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
        // (a terminal stream, as sagebrush-agent's terminal-provider.mjs: tagged messages; it opens with a "✓" split
        //  across two data messages, answers each data message with "<its length>;", records each control, and on
        //  "exit\r" sends the exit control and ends "done". term.mode "badtag" opens with a tag no host sends)
        s.handle("terminal", async (st, meta) => {
          const n = ++term.streams;
          term.meta = meta;
          st.closed.then((c) => term.ends.push({ stream: n, reason: c.reason }));
          const ctrl = (o) => st.send(Uint8Array.from([1, ...core.enc(typeof o === "string" ? o : JSON.stringify(o))]));
          // ("noread": the host takes nothing the page sends, so the page's sends wait on credit)
          if (term.mode === "noread") return void (await st.closed);
          // ("script": term.script's messages ([tag, text]) in order, reading nothing the page sends, then "done")
          if (term.mode === "script") {
            for (const [tag, text] of term.script) await st.send(Uint8Array.from([tag, ...core.enc(text)]));
            await new Promise((r) => setTimeout(r, term.scriptWait ?? 200));
            try { st.close(term.scriptClose ?? "done"); } catch {}
            return;
          }
          if (term.mode === "badtag") await st.send(Uint8Array.of(7, 1));
          // ("controls": these controls, in order, as the host's first messages,
          //  then "done", as the provider ends after its exit)
          if (term.mode === "controls") { for (const c of term.controls) await ctrl(c); await new Promise((r) => setTimeout(r, 200)); try { st.close("done"); } catch {} return; }
          // ("burst": three data messages at once, for the page's credit)
          if (term.mode === "burst") { for (const c of ["a", "b", "c"]) await st.send(Uint8Array.from([0, ...core.enc(c)])); return void (await st.closed); }
          if (term.mode !== "quiet") {
            await st.send(Uint8Array.of(0, 0xe2, 0x9c));
            await st.send(Uint8Array.of(0, 0x93));
          }
          for await (const b of st) {
            const body = b.subarray(1);
            if (b[0] === 1) { term.ctrl.push(new TextDecoder().decode(body)); continue; }
            term.data.push(body.length);
            if (new TextDecoder().decode(body) === "exit\r") {
              await ctrl({ t: "exit", code: 0, signal: null });
              return st.close("done");
            }
            if (term.mode !== "quiet") await st.send(Uint8Array.from([0, ...core.enc(`${body.length};`)]));
          }
        }, { accept: () => term.mode === "refuse" ? "limit" : true });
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
    ok(JSON.stringify(seedKept) === '["HostFilesError","KERNEL_LANGS","openHostFiles","openHostKernel","openHostTerminal"]', "E-4: fleet-channel.ts exports openHostKernel, openHostFiles, openHostTerminal, HostFilesError and KERNEL_LANGS only (nothing that holds a device key or a session)", seedKept);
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
  {
    // ---- a shell on the host (sagebrush-agent's terminal provider protocol), from the page
    const P = await page();
    const tx = (body) => P.ev(`(async () => {
      const { openHostTerminal } = await import("/fleet-channel.js");
      const t = await openHostTerminal(await withSigner(${JSON.stringify(channel)}));
      const out = [], got = { exit: null };
      const ended = new Promise((r) => t.listen({ output: (b) => { out.push(...b); }, exit: (e) => { got.exit = e; }, end: r }));
      ${body}
      const end = await Promise.race([ended, new Promise((r) => setTimeout(() => r("no end"), 5000))]);
      return { out: new TextDecoder().decode(new Uint8Array(out)), exit: got.exit, end };
    })()`);
    const r1 = await tx(`t.resize(80.4, 5000); t.input("hi"); t.input(new Uint8Array(70000).fill(97)); t.input("exit\\r");`);
    ok(JSON.stringify(r1) === JSON.stringify({ out: "✓2;65536;4464;", exit: { code: 0, signal: null }, end: { reason: "done" } }),
      "T-1: openHostTerminal: output's bytes in order, a character split across two messages whole; input in order, cut at 64 KiB a message; the exit, then the end \"done\"", r1);
    ok(JSON.stringify(term.ctrl) === '["{\\"t\\":\\"resize\\",\\"cols\\":80,\\"rows\\":1000}"]' && JSON.stringify(term.data) === "[2,65536,4464,5]" && JSON.stringify(term.meta) === "{}",
      "T-2: the host saw the open meta {}, one resize control as the provider takes it (whole numbers, held to 1..1000), and the data messages", { ctrl: term.ctrl, data: term.data, meta: term.meta });
    const endOf = async (after) => { for (const t = Date.now(); Date.now() - t < 5000; await new Promise((r) => setTimeout(r, 50))) { const e = term.ends.find((x) => x.stream > after); if (e) return e; } return null; };
    const wireOf = async (sid) => { for (const t = Date.now(); Date.now() - t < 5000; await new Promise((r) => setTimeout(r, 50))) { const w = files.wire.find((x) => x.sid === sid); if (w) return w; } return null; };
    {
      term.mode = "badtag";
      const before = term.streams, sid = files.sockets + 1;
      const r = await tx(``);
      const end = await endOf(before), wire = await wireOf(sid);
      for (const t = Date.now(); !files.socketsClosed.has(sid) && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 50));
      ok(r.out === "" && r.exit === null && r.end?.reason === "error" && r.end.detail === "protocol" && end?.reason === "error" && wire?.reason === "error" && wire.detail === "protocol" && files.socketsClosed.has(sid),
        "T-3: a message from the host with a tag no host sends ends the terminal: closed { \"error\", \"protocol\" } on the wire, no output after it, the end reported, and the session closed", { r, end, wire, closed: files.socketsClosed.has(sid) });
      term.mode = null;
    }
    {
      const before = term.streams, sid = files.sockets + 1;
      const r = await tx(`await new Promise((r) => setTimeout(r, 300)); t.close();`);
      const end = await endOf(before);
      for (const t = Date.now(); !files.socketsClosed.has(sid) && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 50));
      ok(r.out === "✓" && r.exit === null && r.end?.reason === "cancel" && end?.reason === "cancel" && files.socketsClosed.has(sid),
        "T-4: the page's close() ends the terminal (\"cancel\" on the host, which ends the shell) and the session", { r, end, closed: files.socketsClosed.has(sid) });
    }
    // (the rows below: TESTS r1 on #6735, each named for the change it catches)
    {
      // (3 MiB typed over the session, in 64 KiB pieces the host takes: what waited is let go as it's sent, so the 1 MiB
      //  ceiling is never reached, and the host gets every byte)
      term.mode = "quiet";
      term.data.length = 0;
      const r = await tx(`for (let i = 0; i < 48; i++) { t.input(new Uint8Array(65536).fill(98)); await new Promise((r) => setTimeout(r, 5)); } t.input("exit\\r");`);
      const total = term.data.reduce((a, b) => a + b, 0);
      ok(r.end?.reason === "done" && total === 48 * 65536 + 5, "T-5: input sent is let go of: 3 MiB typed over a session, taken by the host, never ends it \"backlog\", and the host gets every byte", { end: r.end, total });
    }
    {
      // (the host takes nothing: past 1 MiB waiting in the page, the terminal ends "error", "backlog")
      term.mode = "noread";
      const sid = files.sockets + 1;
      const r = await tx(`for (let i = 0; i < 40; i++) t.input(new Uint8Array(65536).fill(99));`);
      const wire = await wireOf(sid);
      ok(r.end?.reason === "error" && r.end.detail === "backlog" && wire?.reason === "error" && wire.detail === "backlog", "T-6: more than 1 MiB of input the host hasn't taken ends the terminal: closed { \"error\", \"backlog\" } on the wire", { end: r.end, wire });
    }
    {
      // (credit: the next message from the host reaches output only once the last output's promise has settled)
      term.mode = "burst";
      const r = await P.ev(`(async () => {
        const { openHostTerminal } = await import("/fleet-channel.js");
        const t = await openHostTerminal(await withSigner(${JSON.stringify(channel)}));
        const seen = []; let release;
        const gate = new Promise((r) => { release = r; });
        t.listen({ output: (b) => { seen.push(new TextDecoder().decode(b)); if (seen.length === 1) return gate; } });
        await new Promise((r) => setTimeout(r, 400));
        const held = seen.slice();
        release();
        await new Promise((r) => setTimeout(r, 400));
        t.close();
        return { held, all: seen };
      })()`);
      ok(JSON.stringify(r) === JSON.stringify({ held: ["a"], all: ["a", "b", "c"] }), "T-7: output is read from the host one message at a time: the next only once the page's promise for the last has settled", r);
    }
    // (Codex round 2 on #6735: the host's last output and its exit are never lost, and a fault is never reported as a
    //  clean end)
    const held = (body, holdMs) => P.ev(`(async () => {
      const { openHostTerminal } = await import("/fleet-channel.js");
      const t = await openHostTerminal(await withSigner(${JSON.stringify(channel)}));
      const seen = []; let release, exit = null;
      const gate = new Promise((r) => { release = r; });
      const ended = new Promise((r) => t.listen({ output: (b) => { seen.push(new TextDecoder().decode(b)); if (seen.length === 1) return gate; }, exit: (e) => { exit = e; }, end: r }));
      ${body}
      await new Promise((r) => setTimeout(r, ${holdMs}));
      release();
      const end = await Promise.race([ended, new Promise((r) => setTimeout(() => r("no end"), 8000))]);
      return { seen, exit, end };
    })()`, {}, holdMs + 20_000);
    const exit0 = JSON.stringify({ t: "exit", code: 0, signal: null });
    {
      // (384 KiB of input waiting on a host that reads none, while the first output is held: the host then sends its
      //  last output, its exit and "done"; all of it arrives, in order)
      term.mode = "script";
      term.script = [[0, "first"], [0, "last"], [1, exit0]];
      const r = await held(`t.input(new Uint8Array(384 * 1024).fill(97));`, 600);
      ok(JSON.stringify(r) === JSON.stringify({ seen: ["first", "last"], exit: { code: 0, signal: null }, end: { reason: "done" } }),
        "T-12: input waiting to be sent never costs the shell's last output or its exit: first, last, the exit, then \"done\"", r);
    }
    {
      // (a malformed control queued behind held output, then "done": the end is the fault, not "done")
      term.mode = "script";
      term.script = [[0, "first"], [1, "{"]];
      const r = await held(``, 600);
      ok(r.end?.reason === "error" && r.end.detail === "protocol" && r.exit === null, "T-13: a malformed control is a protocol error even when the host then closes \"done\"", r);
      // (data after the exit: a protocol error, and the data never reaches output)
      term.script = [[0, "first"], [1, exit0], [0, "late"]];
      const r2 = await held(``, 600);
      ok(r2.end?.reason === "error" && r2.end.detail === "protocol" && JSON.stringify(r2.seen) === '["first"]', "T-13: data after the exit is a protocol error, never output", r2);
    }
    {
      // (output this page holds past the stream's expiry (30 s): the end is "error", "expired", never a clean "done")
      term.mode = "script";
      term.script = [[0, "first"], [0, "last"], [1, exit0]];
      term.scriptWait = 200;
      const r = await held(``, 31_500);
      ok(r.end?.reason === "error" && r.end.detail === "expired" && r.exit === null, "T-14: output held past the stream's expiry is reported as an error (\"expired\"), not as \"done\"", r);
      term.scriptWait = null;
    }
    {
      // (TESTS on #6735: an exit followed by an error close is not reported: only a clean end carries the exit)
      term.mode = "script";
      // (the exit alone, read at once, before the host's error close)
      term.script = [[1, exit0]];
      term.scriptClose = "error";
      const r = await held(``, 300);
      ok(r.exit === null && r.end?.reason === "error", "T-15: an exit the host then follows with an error close is not reported as the shell's exit", r);
      term.scriptClose = null;
    }
    term.mode = null;
    {
      // (after the page's close(), nothing more reaches output, even messages the host had already sent)
      term.mode = "burst";
      const r = await P.ev(`(async () => {
        const { openHostTerminal } = await import("/fleet-channel.js");
        const t = await openHostTerminal(await withSigner(${JSON.stringify(channel)}));
        const seen = []; let release;
        const gate = new Promise((r) => { release = r; });
        t.listen({ output: (b) => { seen.push(new TextDecoder().decode(b)); if (seen.length === 1) return gate; } });
        await new Promise((r) => setTimeout(r, 400));
        t.close();
        release();
        await new Promise((r) => setTimeout(r, 400));
        return seen;
      })()`);
      ok(JSON.stringify(r) === '["a"]', "T-7: after the page's close(), no more output is delivered, not even what the host had sent before it", r);
    }
    {
      // (the host's controls: one exit of exactly its shape; anything else ends the terminal "error", "protocol")
      term.mode = "controls";
      const shapes = {
        "a second exit": [{ t: "exit", code: 0, signal: null }, { t: "exit", code: 0, signal: null }],
        "a code that isn't whole": [{ t: "exit", code: 1.5, signal: null }],
        "a signal over 32 characters": [{ t: "exit", code: null, signal: "S".repeat(33) }],
        "a signal that isn't a string": [{ t: "exit", code: null, signal: 7 }],
        "a control that isn't an exit": [{ t: "resize", cols: 1, rows: 1 }],
        "a control that isn't JSON": ["{"],
      };
      for (const [name, controls] of Object.entries(shapes)) {
        term.controls = controls;
        const sid = files.sockets + 1;
        const r = await tx(``);
        const wire = await wireOf(sid);
        ok(r.end?.reason === "error" && wire?.reason === "error" && wire.detail === "protocol", `T-8 (${name}): ends the terminal, closed { "error", "protocol" } on the wire`, { r, wire });
      }
      term.controls = [{ t: "exit", code: null, signal: "SIGKILL" }];
      const sig = await tx(``);
      ok(JSON.stringify(sig.exit) === '{"code":null,"signal":"SIGKILL"}', "T-8: an exit by a signal is passed on as it came", sig);
    }
    {
      term.mode = null;
      term.ctrl.length = 0;
      const r = await tx(`t.resize(0, NaN); t.resize(-5, Infinity); let twice = null; try { t.listen({ output() {} }); } catch (e) { twice = e.message; } t.input("exit\\r"); await new Promise((r) => setTimeout(r, 300)); globalThis.__twice = twice;`);
      const twice = await P.ev(`globalThis.__twice`);
      ok(JSON.stringify(term.ctrl) === JSON.stringify(['{"t":"resize","cols":1,"rows":1}', '{"t":"resize","cols":1,"rows":1}']) && r.end?.reason === "done",
        "T-9: a resize is sent as whole numbers held to 1..1000, whatever it was given (0, NaN, negative, Infinity)", { ctrl: term.ctrl, end: r.end });
      ok(twice === "listen once", "T-9: a second listen() is refused", twice);
    }
    {
      // (after the end, input goes nowhere and throws nothing)
      term.mode = null;
      term.data.length = 0;
      const r = await tx(`t.input("exit\\r"); await new Promise((r) => setTimeout(r, 300)); let threw = null; try { t.input("late"); t.resize(10, 10); } catch (e) { threw = String(e); } await new Promise((r) => setTimeout(r, 200)); globalThis.__threw = threw;`);
      ok(r.end?.reason === "done" && JSON.stringify(term.data) === "[5]" && (await P.ev(`globalThis.__threw`)) === null, "T-10: input after the end sends nothing and throws nothing", { end: r.end, data: term.data });
    }
    {
      // (the host refuses the terminal stream: the open rejects with the reason, and the session it made is closed)
      term.mode = "refuse";
      const sid = files.sockets + 1;
      const r = await P.ev(`(async () => { const { openHostTerminal } = await import("/fleet-channel.js"); try { await openHostTerminal(await withSigner(${JSON.stringify(channel)})); return "opened"; } catch (e) { return e.code ?? String(e); } })()`);
      for (const t = Date.now(); !files.socketsClosed.has(sid) && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 50));
      ok(r === "limit" && files.socketsClosed.has(sid), "T-11: a terminal the host refuses (its limit) rejects with that reason, and the session is closed", { r, closed: files.socketsClosed.has(sid) });
      term.mode = null;
    }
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
