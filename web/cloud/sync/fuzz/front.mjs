// The phase-2 front (plan-sync-fuzz phase 2 r1 §1; a reviewer's and a reviewer's conditions on it): the one origin every
// device's Chrome context loads.  It serves the test page, and proxies the site's sync API and sockets UPSTREAM, to
// Miniflare or to DEV, tapping every frame both ways into the transcript.
// - Loopback only: it listens on 127.0.0.1, and refuses a request whose Host isn't its own (DNS rebinding) and a
//   socket or a write whose Origin isn't its own.
// - Sessions are server-side: each context has its own jar here, keyed by a context cookie that carries no secret;
//   an upstream Set-Cookie goes into that jar, never to the page.  A DEV session is installed with setSession (in
//   memory only: never on disk, in argv or in evidence) and dropped by revoke/close.
// - Restricted upstreams: only the sync API's paths go through; anything else is refused here and recorded.
// - Paced at the wire (pacer.mjs): a frame or request waits for its domains' tokens before it's forwarded, in order;
//   a rate/busy answer pauses its bucket.
// - Faults are the front's own (drop, delay, hold, a reset mid-batch), each labelled in the transcript.
// - Every record passes through redact.mjs BEFORE it's written.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { redactFrame, redactHttp, redactPath } from "./redact.mjs";
import { fingerprinter, identityOf } from "./op-identity.mjs";
import { dispatch } from "../../../miniflare-dispatch.mjs";

/** The sync API paths an upstream may be asked for (and, in Miniflare only, the dev sign-in).  The client's first
 * call is GET /api/share/me, the account it's signed in as (phase 2 step 1's first VM run found it refused here). */
export const ALLOWED = [/^\/api\/sync\/v1\/[A-Za-z0-9_./-]*$/];
export const ALLOWED_GET = [/^\/api\/share\/me$/];
export const DEV_SIGNIN = /^\/auth\/dev$/;

/** The pacer domains a page-to-server frame spends, by its type, each with the cost the server charges: an ops frame
 * spends account_ops by its op count (Account.ops takes list.length, up to 500); no other frame spends account_ops
 * (a reviewer PACER-P2-1). */
export function domainsOf(m, ctx, sockId) {
  const d = [];
  if (m.t === "ops") d.push(["account_ops", ctx.account, Array.isArray(m.ops) ? Math.max(1, m.ops.length) : 1]);
  else if (m.t === "batch") d.push(["batches", ctx.account]);
  else if (m.t === "pull") d.push(["pulls", ctx.id]);
  else if (m.t === "doc_claim") d.push(["claims", `${ctx.id}\u0000${m.doc}`]);
  else if (m.t === "doc_fence") d.push(["fences", `${ctx.id}\u0000${m.doc}`]);
  else if (m.t === "ticket") d.push(["ticket_session", sockId], ["ticket_account", ctx.account]);
  return d;
}

/** The front's faults: queued per kind, consumed by the next matching frame, each recorded with its label. */
export class Faults {
  constructor() { this.q = []; }
  /** kind: "drop" | "delay" | "hold" | "reset_after"; dir: "out" (page to server) | "in"; match(m): which frame */
  add({ kind, dir = "out", label, ms = 0, match = () => true, times = 1 }) {
    if (!label) throw new Error("a fault needs a label (it's recorded in the transcript)");
    const f = { kind, dir, label, ms, match, times, release: null };
    this.q.push(f);
    return f;
  }
  take(dir, m) {
    const i = this.q.findIndex((f) => f.dir === dir && f.match(m));
    if (i < 0) return null;
    const f = this.q[i];
    if (--f.times <= 0) this.q.splice(i, 1);
    return f;
  }
}

/**
 * Start the front.  upstream: { name, devSignin?: boolean, http({method, path, headers, body}) -> {status, headers,
 * body}, socket({path, headers}) -> Promise<{send(s), close(code, reason), onMessage(f), onClose(f)}> }.  pages:
 * {path: {type, body}} served by GET.  Returns { port, origin, enter(ctx), setSession, revoke, contexts, close }.
 */
/** Send `s` to the page and report the outcome exactly once: done(true) after the send completed without error;
 *  done(false, why) when the page isn't open, the send's callback has an error, or the send throws. */
export function deliver(page, s, done) {
  let told = false;
  const tell = (ok, why) => { if (!told) { told = true; done(ok, why); } };
  if (page.readyState !== 1) return tell(false, "page closed");
  try {
    page.send(s, (err) => (err ? tell(false, "send failed") : tell(true)));
  } catch {
    tell(false, "send threw");
  }
}

export async function startFront({ upstream, pages = {}, pacer, transcript, faults = new Faults(), WebSocketServer }) {
  const contexts = new Map(); // ctx cookie value -> { id, account, jar }
  const sockets = new Set();
  let nSock = 0;
  // (every record also kept, in order and already redacted, for the step oracle: step1-oracle.mjs reads the wire
  // from here, never from a client's cached status)
  const log = [];
  let seq = 0;
  // (`mem`: in-memory identity fingerprints, op-identity.mjs, kept in this log only, never in the transcript)
  const fp = fingerprinter();
  const rec = (r, mem = {}) => { transcript.write(r); log.push({ seq: ++seq, ...r, ...mem }); return seq; };
  const server = createServer();
  const wss = new WebSocketServer({ noServer: true });
  await new Promise((res) => server.listen(0, "127.0.0.1", res));
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const hostOk = (req) => req.headers.host === `127.0.0.1:${port}`;
  const originOk = (req) => req.headers.origin === origin;
  const ctxOf = (req) => {
    const c = (req.headers.cookie ?? "").split(/;\s*/).find((x) => x.startsWith("fz_ctx="));
    return c ? contexts.get(c.slice(7)) : undefined;
  };
  const allowed = (path, method = "GET") => ALLOWED.some((re) => re.test(path.split("?")[0])) || (method === "GET" && ALLOWED_GET.some((re) => re.test(path.split("?")[0]))) || (upstream.devSignin === true && DEV_SIGNIN.test(path));
  const refuse = (res, status, why, req) => {
    rec({ t: "front.refused", status, why, method: req.method, path: redactPath(req.url) });
    res.writeHead(status, { "content-type": "text/plain" }).end(why);
  };
  const capture = (ctx, headers) => {
    const set = typeof headers?.getSetCookie === "function" ? headers.getSetCookie() : [].concat(headers?.["set-cookie"] ?? []);
    for (const c of set) {
      const kv = c.split(";")[0];
      if (kv.startsWith("__Host-sb_session=")) ctx.jar = kv;
    }
  };

  server.on("request", async (req, res) => {
    if (!hostOk(req)) return refuse(res, 421, "wrong host", req);
    const path = req.url ?? "/";
    // (a context enters by its own URL once: the cookie names it, it is no secret, and the page never sees the jar)
    const enter = path.match(/^\/__ctx\/([a-f0-9]{16})$/);
    if (enter && req.method === "GET") {
      if (!contexts.has(enter[1])) return refuse(res, 403, "unknown context", req);
      res.writeHead(302, { location: "/", "set-cookie": `fz_ctx=${enter[1]}; Path=/; HttpOnly; SameSite=Strict` }).end();
      return;
    }
    if (req.method === "GET" && pages[path]) {
      res.writeHead(200, { "content-type": pages[path].type, "cache-control": "no-store" }).end(pages[path].body);
      return;
    }
    if (req.method !== "GET" && !originOk(req)) return refuse(res, 403, "wrong origin", req);
    const ctx = ctxOf(req);
    if (!ctx) return refuse(res, 403, "no context", req);
    if (!allowed(path, req.method)) return refuse(res, 404, "not an allowed upstream path", req);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    await pacer.take([["preauth", "vm"]], "http");
    const headers = { "content-type": req.headers["content-type"] ?? "application/octet-stream", ...(ctx.jar ? { cookie: ctx.jar } : {}) };
    let r;
    try {
      r = await upstream.http({ method: req.method, path, headers, body });
    } catch (e) {
      rec({ t: "front.upstream_error", ctx: ctx.id, path: redactPath(path), error: String(e?.message ?? e).slice(0, 200) });
      return res.writeHead(502).end("upstream error");
    }
    capture(ctx, r.headers);
    if (r.status === 429) pacer.answered("preauth", "vm", { code: 429, retry_after: 60_000 });
    rec({ t: "front.http", ctx: ctx.id, ...redactHttp({ method: req.method, path, status: r.status, reqHeaders: headers, resHeaders: r.headers, reqBody: body?.length, resBody: r.body?.length }) });
    const out = {};
    for (const [k, v] of Object.entries(r.headersObject ?? {})) if (k.toLowerCase() !== "set-cookie") out[k] = v;
    res.writeHead(r.status, out).end(r.body);
  });

  server.on("upgrade", (req, sock, head) => {
    const no = (status, why) => {
      rec({ t: "front.refused", status, why, method: "UPGRADE", path: redactPath(req.url) });
      sock.end(`HTTP/1.1 ${status} ${why}\r\n\r\n`);
    };
    if (!hostOk(req)) return no(421, "wrong host");
    if (!originOk(req)) return no(403, "wrong origin");
    const ctx = ctxOf(req);
    if (!ctx) return no(403, "no context");
    if (!allowed(req.url ?? "")) return no(404, "not an allowed upstream path");
    wss.handleUpgrade(req, sock, head, (page) => bridge(ctx, req.url, page).catch((e) => {
      rec({ t: "front.upstream_error", ctx: ctx.id, error: String(e?.message ?? e).slice(0, 200) });
      page.close(1011, "upstream");
    }));
  });

  async function bridge(ctx, path, page) {
    const id = `s${++nSock}`;
    const pending = new Map(); // req -> { domains, release }
    const entry = { id, page, up: null };
    // (the page's listeners first: a frame it sends the moment it opens waits in the chain for the upstream, never lost)
    let up;
    const ready = (async () => {
      await pacer.take([["preauth", "vm"]], "upgrade");
      up = entry.up = await upstream.socket({ path, headers: { ...(ctx.jar ? { cookie: ctx.jar } : {}) } });
      sockets.add(entry);
      rec({ t: "front.socket", ctx: ctx.id, sock: id, path: redactPath(path) });
      wireUp();
    })();
    let chain = ready;
    page.on("message", (data) => {
      // (in order: each frame waits for its tokens and its faults before the next is forwarded)
      chain = chain.then(async () => {
        const s = String(data);
        let m = null;
        try { m = JSON.parse(s); } catch {}
        const f = m ? faults.take("out", m) : null;
        // (the fault is recorded BEFORE the frame it matched, and bound to that frame's identity: its req and, for ops,
        // its dseqs, so the oracle finds exactly this frame, never another, a reviewer ORACLE-P2-2a)
        if (f) rec({ t: "fault", kind: f.kind, label: f.label, dir: "out", ctx: ctx.id, sock: id, frame: m && m.t, ...(m && m.req !== undefined ? { req: m.req } : {}), ...(m && Array.isArray(m.ops) ? { dseqs: m.ops.map((o) => o?.dseq) } : {}) });
        if (f?.kind === "drop") return;
        if (f?.kind === "delay") await new Promise((r) => setTimeout(r, f.ms));
        if (f?.kind === "hold") await new Promise((r) => (f.release = r));
        if (m) {
          const doms = domainsOf(m, ctx, id);
          await pacer.take(doms, m.t);
          const release = m.t === "pull" ? await pacer.slot("pulls", ctx.id) : null;
          if (m.req !== undefined) pending.set(m.req, { domains: doms, release });
        }
        rec({ t: "frame", dir: "out", ctx: ctx.id, sock: id, m: redactFrame(s) }, identityOf(fp, m, "out"));
        up.send(s);
        // (a reset mid-batch: the frame went, the socket is dropped before its answer can come back)
        if (f?.kind === "reset_after") { page.terminate?.() ?? page.close(); up.close(1006, "fault reset"); }
      });
    });
    const end = (who, code) => {
      if (!sockets.delete(entry)) return;
      for (const p of pending.values()) p.release?.();
      rec({ t: "front.close", ctx: ctx.id, sock: id, by: who, code });
      try { page.close(); } catch {}
      try { up?.close(1000, "closed"); } catch {}
    };
    function wireUp() {
    up.onMessage((s) => {
      let m = null;
      try { m = JSON.parse(s); } catch {}
      const f = m ? faults.take("in", m) : null;
      if (f) rec({ t: "fault", kind: f.kind, label: f.label, dir: "in", ctx: ctx.id, sock: id, frame: m && m.t });
      const p = m && m.req !== undefined ? pending.get(m.req) : undefined;
      if (p) {
        pending.delete(m.req);
        p.release?.();
        // (a rate or busy answer pauses the domains its own request spent: an ops answer pauses account_ops, a batch
        // answer batches, a ticket both ticket buckets; a reviewer PACER-P2-1: never a positional guess)
        if (m.t === "error" && (m.code === "rate" || m.code === "busy"))
          for (const [dom, scope] of p.domains) pacer.answered(dom, scope, { code: m.code, retry_after: m.detail?.retry_after ?? 1000 });
      }
      // (delivery is AFFIRMATIVE, a reviewer D4-DELIVERY-PENDING on r4: an inbound frame is recorded on arrival, still
      // pending, and later gets exactly one outcome record naming it: front.delivered once page.send has completed
      // without error, or front.undelivered when it's dropped, the page side is closed (as after a reset_after), or
      // the send fails or throws.  Until its front.delivered, the oracle takes it as not delivered)
      const lost = f?.kind === "drop" || page.readyState !== 1;
      const at = rec({ t: "frame", dir: "in", ctx: ctx.id, sock: id, m: redactFrame(s), ...(lost ? { undelivered: true } : {}) }, identityOf(fp, m, "in"));
      const outcome = (ok, why) => rec(ok ? { t: "front.delivered", ctx: ctx.id, sock: id, frame_seq: at } : { t: "front.undelivered", ctx: ctx.id, sock: id, frame_seq: at, why });
      if (lost) return outcome(false, f?.kind === "drop" ? "dropped" : "page closed");
      const go = () => deliver(page, s, outcome);
      f?.kind === "delay" ? setTimeout(go, f.ms) : go();
    });
    up.onClose((code) => end("upstream", code));
    }
    page.on("close", (code) => (up ? end("page", code) : ready.then(() => end("page", code), () => {})));
    await ready;
  }

  return {
    port, origin,
    /** a new context for an account: its entry URL (open it once in the Chrome context) */
    enter(account) {
      const id = randomBytes(8).toString("hex");
      contexts.set(id, { id, account, jar: "" });
      return { id, url: `${origin}/__ctx/${id}` };
    },
    /** install a session for a context, in memory only (DEV: delivered by the reviewed channel) */
    setSession(id, cookie) {
      const c = contexts.get(id);
      if (!c) throw new Error("unknown context");
      if (!/^__Host-sb_session=[^;\s]+$/.test(cookie)) throw new Error("not a session cookie");
      c.jar = cookie;
    },
    /** drop every session the front holds (every run outcome, and before close) */
    revoke() { for (const c of contexts.values()) c.jar = ""; },
    hasSession: (id) => !!contexts.get(id)?.jar,
    faults,
    log,
    /** the log's next sequence number: a mark (e.g. "before the restart") the oracle can compare against */
    mark: () => seq + 1,
    async close() {
      this.revoke();
      for (const s of [...sockets]) { try { s.page.close(); } catch {} try { s.up.close(1000, "front closed"); } catch {} }
      wss.close();
      await new Promise((r) => server.close(r));
    },
  };
}

/** Hosts a network upstream may have in F3a: loopback only (a local test server).  DEV and PROD stay unreachable
 *  until F3b (a reviewer's items 2-5: pinned origins, the shared sanitizer, the fz_ctx split, revocation) is CLEAR and
 *  merged, and there's no flag here to get around it: F3b adds its own, reviewed path (the coordinator, Oct 27). */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** `base` as a URL, or a throw unless it's a plain http(s) loopback origin: no other host, no credentials, no path. */
export function loopbackOrigin(base) {
  let u;
  try { u = new URL(base); } catch { throw new Error("upstream: not a URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`upstream: ${u.protocol} isn't http(s)`);
  if (u.username || u.password) throw new Error("upstream: credentials in the URL");
  if (!LOOPBACK_HOSTS.has(u.hostname)) throw new Error(`upstream: ${u.hostname} isn't loopback (DEV and PROD need F3b)`);
  if (u.pathname !== "/" || u.search || u.hash) throw new Error("upstream: an origin only, no path, query or fragment");
  return u;
}

/** An upstream over the network: in F3a a loopback test server only (loopbackOrigin); fetch for HTTP, ws for
 *  sockets; only `base`'s origin. */
export function networkUpstream(base, { WebSocket, name = "network" }) {
  const u = loopbackOrigin(base);
  const wsBase = (u.protocol === "https:" ? "wss://" : "ws://") + u.host;
  return {
    name, devSignin: false,
    async http({ method, path, headers, body }) {
      const r = await fetch(u.origin + path, { method, headers: { ...headers, origin: u.origin }, body, redirect: "manual" });
      const b = Buffer.from(await r.arrayBuffer());
      const headersObject = {};
      r.headers.forEach((v, k) => { if (k !== "set-cookie") headersObject[k] = v; });
      return { status: r.status, headers: r.headers, headersObject, body: b };
    },
    socket({ path, headers }) {
      return new Promise((res, rej) => {
        const ws = new WebSocket(wsBase + path, { headers: { ...headers, origin: u.origin } });
        ws.once("error", rej);
        ws.once("open", () => res({
          send: (s) => ws.send(s),
          close: (code, reason) => { try { ws.close(code === 1006 ? 1000 : code, reason); } catch {} },
          onMessage: (f) => ws.on("message", (d) => f(String(d))),
          onClose: (f) => ws.on("close", (code) => f(code)),
        }));
      });
    },
  };
}

/** An upstream over phase 1's Miniflare world (world.mjs boot): the same worker, seams on; sockets by Miniflare's dispatch. */
export function miniflareUpstream(world, site) {
  return {
    name: "miniflare", devSignin: false,
    async http({ method, path, headers, body }) {
      const r = await dispatch(world.mf, site + path, { method, headers: { ...headers, origin: site }, body, redirect: "manual" });
      const b = Buffer.from(await r.arrayBuffer());
      const headersObject = {};
      r.headers.forEach((v, k) => { if (k !== "set-cookie") headersObject[k] = v; });
      return { status: r.status, headers: r.headers, headersObject, body: b };
    },
    async socket({ path, headers }) {
      const r = await dispatch(world.mf, site + path, { headers: { ...headers, origin: site, upgrade: "websocket" } });
      if (r.status !== 101 || !r.webSocket) throw new Error(`upstream refused the socket: ${r.status}`);
      const ws = r.webSocket;
      ws.accept();
      return {
        send: (s) => ws.send(s),
        close: (code, reason) => { try { ws.close(code === 1006 ? 1000 : code, reason); } catch {} },
        onMessage: (f) => ws.addEventListener("message", (e) => f(String(e.data))),
        onClose: (f) => ws.addEventListener("close", (e) => f(e.code)),
      };
    },
  };
}
