// The trial of deleting an account on DEV, with accounts made for it only: the story, for dev-delete-trial.mjs (DEV) and
// test-delete-trial.mjs (this machine). On the built page, in four browsers of its own:
//   A closes its account as a person does, while its other browser is offline; C's closing is cut (the answer never comes,
//   its browser is closed); B only watches. What is looked at:
//   - each stored object of A and C by a read link signed just before the closing (good for 10 minutes): there before, "no such
//     key" after; each of B's by its bytes, its size, its list and each folder's HEAD, before and
//     after, again and again until the end. (No link is given for a HEAD, so that A's are gone isn't seen here: the site
//     counts a folder as deleted once a listing of it is empty, which is what cloud-dev-d1-inspect.yml's count-deletions
//     asks the next day; the rehearsal looks into the bucket itself);
//   - A's share and C's: gone; B's share: the same bytes;
//   - A's offline browser comes back: refused, in words, nothing written;
//   - C is closed only once B was found the same after A, and again right before C, and C itself too: if anything of
//     either changed, nothing more is deleted.
// The sessions are given (o.sessions); it has no way to make one. Each browser is behind a loopback front that adds its
// cookie, which the browser never sees. Every line goes through `forLog` first: no id, name of an object, link or cookie.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect as netConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";

const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sha = (b) => createHash("sha256").update(b).digest("hex");
const DLG = `document.querySelector("dialog.mfk[open]")`, ACC = `document.querySelector("dialog.sbacct-dlg[open]")`, W = `window.__pageFiles.w`;
const LINE = `(() => { const n = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "My files" || x.textContent === "This browser"); const row = n?.closest(".ft-row"); return n ? { label: n.textContent, text: row?.querySelector(".ft-status")?.textContent ?? row?.querySelector(".ft-dot")?.title ?? "" } : null; })()`;
class Stop extends Error {}

/** A line for a public log: whatever could be an id, a stored object's name, a link, an address or a cookie taken out */
export const forLog = (l) => String(l).replace(/[a-z]+:\/\/[^\s"'<>)\]]+/gi, "[link]").replace(/__Host-[^\s"]+/g, "[cookie]").replace(/[^\s"'<>(]+@[^\s"'<>)]+/g, "[address]")
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]").replace(/(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{12,}(?![A-Za-z0-9_-])/g, "[id]").replace(/(?<![A-Za-z0-9])(?:[A-Za-z0-9_-]{26,}|[a-z2-7]{12})(?![A-Za-z0-9])/g, "[id]");

/** A browser's own origin on this computer: every request goes to the site as that browser, with its session, kept here. */
export async function front(site, who) {
  const t = new URL(site), tls = t.protocol === "https:", port = Number(t.port || (tls ? 443 : 80));
  const st = { cookie: "", offline: false, cutAt: null, log: [], put: new Map(), auth: null, vids: new Set() };
  const headers = (req) => { const h = { ...req.headers, host: t.host, origin: t.origin }; delete h.cookie; delete h.referer; if (st.cookie) h.cookie = st.cookie; return h; };
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (st.offline) return req.socket.destroy();
    if (path.startsWith("/auth/")) { req.resume(); return res.writeHead(403).end(); }
    const m = /^\/api\/cloud\/v1\/volumes\/([a-z2-7]{26})(?:\/(.*))?$/.exec(path);
    if (m) st.vids.add(m[1]);
    if (path.startsWith("/api/cloud/v1/") && req.headers.authorization) st.auth = { authorization: req.headers.authorization, ...(req.headers["x-sagebrush-account"] ? { "x-sagebrush-account": req.headers["x-sagebrush-account"] } : {}) };
    const entry = { at: Date.now(), method: req.method, path, status: 0 };
    if (path.startsWith("/api/")) st.log.push(entry);
    const up = (tls ? httpsRequest : httpRequest)({ host: t.hostname, port, method: req.method, path: req.url, headers: headers(req), ...(tls ? { servername: t.hostname } : {}) }, (r) => {
      if (entry.cut) { r.resume(); return req.socket.destroy(); }
      entry.status = r.statusCode;
      const o = /^pushes\/[a-z2-7]{26}\/objects\/([0-9a-f]{64})$/.exec(m?.[2] ?? "");
      if (o && r.statusCode < 300) { if (!st.put.has(m[1])) st.put.set(m[1], new Map()); st.put.get(m[1]).set(o[1], Number(req.headers["content-length"])); }
      const h = { ...r.headers };
      // (the session ended by the site: this browser has none any more, as it would have done with its cookie)
      if ([].concat(h["set-cookie"] ?? []).some((c) => /^__Host-sb_session=;/.test(c))) st.cookie = "";
      delete h["set-cookie"];
      res.writeHead(r.statusCode, h);
      r.pipe(res);
      r.on("error", () => res.destroy());
    });
    up.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
    res.on("close", () => { if (!res.writableFinished) up.destroy(); });
    if (st.cutAt === path && req.method === "POST") { st.cutAt = null; entry.cut = true; up.on("finish", () => setTimeout(() => { req.socket.destroy(); up.destroy(); }, 30)); }
    req.pipe(up);
  });
  const all = new Set();
  server.on("upgrade", (req, s, head) => {
    if (st.offline) return s.destroy();
    const go = () => { up.write([`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headers(req)).map(([k, v]) => `${k}: ${v}`), "", ""].join("\r\n")); if (head?.length) up.write(head); up.pipe(s); s.pipe(up); };
    const up = tls ? tlsConnect({ host: t.hostname, port, servername: t.hostname, ALPNProtocols: ["http/1.1"] }, go) : netConnect(port, t.hostname, go);
    const end = () => { all.delete(end); s.destroy(); up.destroy(); };
    all.add(end);
    for (const x of [s, up]) { x.on("close", end); x.on("error", end); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return Object.assign(st, { who, origin: `http://127.0.0.1:${server.address().port}`,
    hangUp() { for (const e of [...all]) e(); },
    goOffline() { st.offline = true; this.hangUp(); server.closeAllConnections(); },
    close: () => new Promise((r) => { for (const e of [...all]) e(); server.closeAllConnections(); server.close(r); }) });
}

/**
 * o: site, page, say(line), device (trial-browser.mjs's), large (bytes); ids: {A, B, C}; sessions: {A, A2, B, C}, a cookie each;
 *    store(url, init): fetches a signed read link; wait: { gone, all, every } in ms; until: a Date (ms) the watch lasts to;
 *    between(ms): what passes the time; later(x): what the rehearsal does at the end; closed(name): said before an account is closed;
 *    folder(name, vid): of a second folder made.
 * Ends no session. The result: { count, bad }.
 */
export async function run(o) {
  const { site } = o, say = (l) => (o.say ?? console.log)(forLog(l)), store = o.store ?? ((u, i) => fetch(u, i)), between = o.between ?? sleep;
  const result = { count: 0, bad: [] }, state = { accounts: {} }, fronts = [], browsers = [];
  const ok = (c, what, more) => { result.count++; say(`${new Date().toISOString().slice(11, 19)} ${c ? "ok  " : "FAIL"} ${what}${!c && more !== undefined ? "  " + J(more).slice(0, 600) : ""}`); if (!c) result.bad.push(what); return c; };
  const need = (c, what, more) => { if (!ok(c, what, more)) throw new Stop(what); };
  const note = (what) => say(`         ${what}`);

  // ---- requests of this process's own
  const call = (path, { cookie, method = "GET", json, body, headers = {} } = {}) => fetch(site + path, { method, redirect: "manual", signal: AbortSignal.timeout(120_000), headers: { origin: site, ...(cookie ? { cookie } : {}), ...(json !== undefined ? { "content-type": "application/json" } : {}), ...headers }, ...(json !== undefined ? { body: J(json) } : body ? { body } : {}) });

  // ---- a person at the page
  const browser = async (p, cookie = o.sessions[p.name]) => {
    const f = await front(site, p.name), B = await o.device();
    fronts.push(f); browsers.push(B);
    f.cookie = cookie;
    const P = await B.tab();
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    await P.send("Page.enable", {});
    await P.send("Page.navigate", { url: f.origin + o.page + "?ui=next&chat&speed=20" });
    await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 60_000);
    return { p, f, B, P };
  };
  const seen = async ({ P }) => P.ev(`({ line: ${LINE}, files: (document.querySelector("#side-files-body")?.innerText ?? "").slice(0, 300), note: [...document.querySelectorAll("#side-files-body .ft-notice")].map((x) => x.innerText).join(" | "), dialog: ${DLG}?.innerText ?? null, closing: ${ACC} ? { said: ${ACC}.querySelector("[role=status]")?.textContent, buttons: [...${ACC}.querySelectorAll("button")].map((b) => b.textContent + (b.disabled ? " (off)" : "")) } : null })`).catch((e) => String(e.message));
  const until = (b, x, ms, what) => b.P.until(x, ms).catch(async (e) => { throw new Error(`${b.p.name}: ${what}: ${J(await seen(b))}: ${e.message}`); });
  const title = (b, t) => until(b, `${DLG}?.querySelector("h3")?.textContent === ${J(t)} && !!${DLG}.querySelector("h3 + div")?.innerText.trim()`, 60_000, `no window "${t}"`);
  const press = (b, label, at = DLG) => until(b, `(() => { const x = [...(${at}?.querySelectorAll("button") ?? [])].find((x) => x.textContent === ${J(label)} && !x.disabled); x?.click(); return !!x; })()`, 60_000, `no button "${label}"`);
  const type = (b, v, at = DLG) => b.P.ev(`(() => { const i = ${at}.querySelector("input:not([type=checkbox])"); i.value = ${J(v)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const saved = (b, ms = 120_000) => until(b, `(${LINE})?.label === "My files" && /saved/.test((${LINE}).text)`, ms, "My files isn't saved");
  /** My files set up in the account's first browser, its recovery code "saved" */
  const setUp = async (b) => {
    await title(b, "Your recovery sheet");
    const end = await b.P.ev(`${DLG}.querySelector("pre").textContent.slice(-4)`);
    await press(b, "I saved it");
    await title(b, "Is it there?");
    await type(b, end);
    await press(b, "Go on");
    await saved(b);
  };
  const put = (b, path, text) => b.P.ev(`${W}.putFile(${J(path)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
  // (random bytes made in the page, so that they can't be packed smaller; their hash is what is compared)
  const putLarge = (b, path, n) => b.P.ev(`(async () => { const u = new Uint8Array(${n}); for (let i = 0; i < u.length; i += 65536) crypto.getRandomValues(u.subarray(i, Math.min(i + 65536, u.length))); await ${W}.putFile(${J(path)}, u); return [...new Uint8Array(await crypto.subtle.digest("SHA-256", u))].map((x) => x.toString(16).padStart(2, "0")).join(""); })()`);
  const hashes = (b) => b.P.ev(`(async () => { const out = {}; for (const e of await ${W}.list("/", { recursive: true })) if (e.kind === "file" && !e.trashed) { const r = await ${W}.read(e.path); out[e.path] = [...new Uint8Array(await crypto.subtle.digest("SHA-256", r.content))].map((x) => x.toString(16).padStart(2, "0")).join("") + " " + r.content.length; } return out; })()`);
  const files = async (b, p, large) => {
    await b.P.ev(`${W}.mkdir("/work").then(() => true, () => true)`);
    await put(b, "/one.txt", `the first version of ${p.name}'s file\n`);
    await put(b, "/work/two.txt", `${p.name}'s second file\n`);
    await put(b, "/work/three.csv", "a,b\n1,2\n");
    await saved(b);
    await put(b, "/one.txt", `the second version of ${p.name}'s file\n`);
    if (large) await putLarge(b, "/work/large.bin", large);
    await sleep(3000);
    await saved(b, 300_000);
  };

  // ---- a second synced folder, made as the site's volume check makes one, with the browser's own right to the drive
  const cloud = (b, method, path, json, body) => call("/api/cloud/v1/" + path, { cookie: b.f.cookie, method, headers: b.f.auth ?? {}, json, body });
  /** …with a right that is good now. It lasts 15 minutes, and a page with nothing to do doesn't ask for its next one: refused,
   *  the page is woken (its line for others' changes is cut, which it makes anew), and it's asked once more with the one the
   *  page has then. Refused again, it is refused */
  const asked = async (b, ...args) => {
    const used = b.f.auth?.authorization, r = await cloud(b, ...args);
    if (r.status !== 401) return r;
    await r.body?.cancel();
    b.f.hangUp();
    for (const end = Date.now() + 120_000; Date.now() < end && b.f.auth?.authorization === used; await sleep(1000)) await b.P.ev(`(window.dispatchEvent(new Event("online")), true)`);
    await saved(b);
    return cloud(b, ...args);
  };
  const folder = async (b) => {
    const made = await cloud(b, "POST", "volumes", { sealed_meta: "trial", config: Buffer.from("trial folder").toString("base64"), key_commitment: "trial" }), { vid } = await made.json();
    need(made.status === 201 && /^[a-z2-7]{26}$/.test(vid), `${b.p.name}: a second synced folder: ${made.status}`);
    for (const base of [0, 1]) {
      const push = await (await cloud(b, "POST", `volumes/${vid}/pushes`, { base_generation: base })).json(), snap = randomBytes(2048), pack = randomBytes(300 << 10);
      for (const x of [snap, pack]) {
        const r = await cloud(b, "PUT", `volumes/${vid}/pushes/${push.push_id}/objects/${sha(x)}`, undefined, x);
        await r.body?.cancel();
        need(r.status < 300, `${b.p.name}: …an object of it: ${r.status}`);
        if (!b.f.put.has(vid)) b.f.put.set(vid, new Map());
        b.f.put.get(vid).set(sha(x), x.length);
      }
      const c = await cloud(b, "POST", `volumes/${vid}/commit`, { push_id: push.push_id, base_generation: base, snapshot: sha(snap), index: [], packs: [sha(pack)], locator: null, declared_bytes: pack.length });
      await c.body?.cancel();
      need(c.status === 200, `${b.p.name}: …version ${base + 1} of it: ${c.status}`);
    }
    b.f.vids.add(vid);
    o.folder?.(b.p.name, vid);
    return vid;
  };
  const share = async (b) => {
    const list = [["x.csv", "a,b\n3,4\n"], ["notes.txt", `shared by ${b.p.name}, made up ${randomUUID()}\n`]].map(([path, t]) => ({ path, bytes: Buffer.from(t) }));
    for (const f of list) { const r = await call(`/api/share/blob/${sha(f.bytes)}`, { cookie: b.f.cookie, method: "PUT", body: f.bytes }); await r.body?.cancel(); need(r.status < 300, `${b.p.name}: a shared file: ${r.status}`); }
    const r = await call("/api/share/first-upload", { cookie: b.f.cookie, method: "POST", json: { title: `Trial ${b.p.name}`, license: "MIT", files: list.map((f) => ({ path: f.path, sha256: sha(f.bytes), size: f.bytes.length })), attempt: randomBytes(16).toString("hex") } }), j = await r.json();
    need(r.status < 300 && /^[a-z2-7]{12}$/.test(j.collection), `${b.p.name}: a share: ${r.status}`);
    return { id: j.collection, files: list.map((f) => sha(f.bytes)) };
  };
  /** what anybody sees of a share: its list, and its files from where they are served */
  const shown = async (s) => {
    const r = await call(`/api/share/c/${s.id}`), text = await r.text(), at = (() => { try { return JSON.parse(text).files_origin; } catch { return null; } })() ?? s.at;
    s.at ??= at;
    const out = { list: r.status, hash: sha(text) };
    if (at) out.files = await Promise.all(s.files.map(async (f) => { const x = await fetch(`${at}/c/${s.id}/${f}?${randomBytes(4).toString("hex")}`, { signal: AbortSignal.timeout(30_000) }); return `${x.status} ${x.ok ? sha(Buffer.from(await x.arrayBuffer())) : (await x.body?.cancel(), "")}`.trim(); }));
    return out;
  };

  // ---- everything an account has stored in the cloud drive's bucket, by signed read links
  /** An answer that says what is there: asked again while the site is busy; anything but a whole answer stops the trial */
  const listed = async (b, path, good) => {
    for (let i = 0; ; i++) {
      const r = await asked(b, "GET", path), j = await r.json().catch(() => null);
      if (r.status === 200 && j && good(j)) return j;
      if (i >= 4 || (r.status !== 429 && r.status < 500)) throw new Stop(`${b.p.name}: ${path.split("/").pop()} of a folder: ${r.status}`);
      await sleep(500 * 2 ** i);
    }
  };
  /** The objects of `vids`: { key: {size, link} }, each asked of the store itself. `whole`: with the hash of its bytes. Leaves b.heads. */
  const stored = async (b, whole = false) => {
    const out = {}, heads = (b.heads = {});
    for (const vid of b.f.vids) {
      const [head, ks] = [await listed(b, `volumes/${vid}/head`, (j) => Number.isInteger(j.generation)), await listed(b, `volumes/${vid}/keys`, (j) => Array.isArray(j.keys))];
      heads[vid] = head;
      const names = new Set([...(b.f.put.get(vid)?.keys() ?? []), head.snapshot, ...(head.index ?? []).map((x) => x.name ?? x)].filter((x) => /^[0-9a-f]{64}$/.test(x ?? "")));
      const want = [{ kind: "config" }, ...ks.keys.map((id) => ({ kind: "keys", id: id.id ?? id })), ...[...names].flatMap((id) => ["data", "index", "snapshots"].map((kind) => ({ kind, id })))];
      const urls = [];
      for (let i = 0; i < want.length; i += 100) {
        const r = await asked(b, "POST", `volumes/${vid}/read-urls`, { objects: want.slice(i, i + 100) }), j = await r.json();
        if (r.status !== 200) throw new Error(`${b.p.name}: read links: ${r.status} ${j.error?.code}`);
        urls.push(...j.urls);
      }
      for (let i = 0; i < urls.length; i += 12)
        await Promise.all(urls.slice(i, i + 12).map(async (u) => {
          const a = await ask(u.url, whole);
          if (a.status === 404) return;
          if (a.status !== 200) throw new Error(`${b.p.name}: a read link says ${a.status}`);
          out[`${vid}/${u.kind}${u.id ? "/" + u.id : ""}`] = { size: a.size, ...(whole ? { sha256: a.sha256 } : {}), link: u.url };
        }));
    }
    return out;
  };
  const ask = async (url, whole = false) => {
    for (let i = 0; ; i++) {
      const r = await store(url, { headers: whole ? {} : { range: "bytes=0-0" }, signal: AbortSignal.timeout(60_000) });
      if (r.status === 404) { const t = await r.text(); return { status: /NoSuchKey/.test(t) ? 404 : 499 }; }
      if (r.status >= 500 || r.status === 429) { await r.body?.cancel(); if (i < 4) { await sleep(500 * 2 ** i); continue; } }
      if (r.status !== 200 && r.status !== 206) { await r.body?.cancel(); return { status: r.status }; }
      const bytes = Buffer.from(await r.arrayBuffer()), of = /\/(\d+)$/.exec(r.headers.get("content-range") ?? "");
      return { status: 200, size: of ? Number(of[1]) : bytes.length, sha256: sha(bytes) };
    }
  };
  const plain = (s) => J(Object.fromEntries(Object.entries(s).sort().map(([k, v]) => [k, [v.size, v.sha256]])));
  /** An account's, as `stored` found it last: its objects and its folders' HEADs, as one text */
  const asIs = (s, x = b) => plain(s) + J(Object.entries(x.heads).sort());
  const sum = (s) => `${Object.keys(s).length} objects, ${Object.values(s).reduce((n, x) => n + x.size, 0)} bytes`;
  /** How many of `s` are still there, by links signed before; a link that says anything else but yes or no such key fails */
  const left = async (s) => { let n = 0; const odd = {}; const l = Object.values(s); for (let i = 0; i < l.length; i += 12) await Promise.all(l.slice(i, i + 12).map(async (x) => { const { status } = await ask(x.link); if (status === 200) n++; else if (status !== 404) odd[status] = (odd[status] ?? 0) + 1; })); return { n, odd }; };

  const none = (n) => !n.n && !Object.keys(n.odd).length;
  /** Whether all of `s` goes, looked at from now on */
  const goes = async (s, t0, whose) => {
    let n;
    const end = Date.now() + (o.wait?.gone ?? 8 * 60_000);
    while (!none((n = await left(s))) && Date.now() < end) await sleep(o.wait?.every ?? 5000);
    ok(none(n), `all ${Object.keys(s).length} stored objects of ${whose} that a link reads are gone, ${Math.round((Date.now() - t0) / 1000)} s after its closing`, n);
  };
  const unshown = async (name) => { const v = await shown(state.accounts[name].share); ok([404, 410].includes(v.list) && v.files?.length && v.files.every((x) => /^(404|410)$/.test(x)), `${name}'s share isn't shown any more: ${J([v.list, v.files])}`); };
  const person = (name) => { const p = { name, id: o.ids[name] }; state.accounts[name] = {}; return p; };
  const A = person("A"), B = person("B"), C = person("C");
  let b, before, fine = true;
  /** B is what it was: its list, every byte, its files on the page, its share */
  const bSame = async (when) => {
    const now = await stored(b, true), s = await shown(state.accounts.B.share), f = J(await hashes(b)), line = await b.P.ev(LINE);
    const all = asIs(now) === before.stored, same = all && J(s) === before.share && f === before.files && /saved/.test(line?.text ?? "");
    if (!same) fine = false;
    return ok(same, `B is the same to the byte ${when}: ${sum(now)}, its versions, its files and its share`, same ? undefined : { stored: all, share: s, files: f === before.files, line });
  };
  /** On the page: the account's menu, Delete account…, the phrase, the button */
  const closeOnPage = async (x) => {
    // (a window that stands over the page is answered first, as a person has to)
    await x.P.ev(`([...(${DLG}?.querySelectorAll("button") ?? [])].find((b) => /^(Cancel|Close)$/.test(b.textContent))?.click(), true)`); await sleep(500);
    await until(x, `(() => { document.querySelector("#acctslot .sbacct-btn")?.click(); const i = [...document.querySelectorAll("#acctslot .sbacct-menu button, .sbacct-menu button")].find((i) => i.textContent === "Delete account…" && !i.hidden); i?.click(); return !!i; })()`, 30_000, "no Delete account… in the menu");
    await until(x, `!!${ACC}?.querySelector("input")`, 20_000, "no window to delete the account in");
    await type(x, "delete my account", ACC);
    // (all that its window says, and when: seen from inside the page)
    await x.P.ev(`(window.__acc = [], setInterval(() => { const d = ${ACC}, v = d ? d.querySelector("[role=status]")?.textContent ?? "" : null; if (window.__acc.at(-1)?.[1] !== v) window.__acc.push([Math.round(performance.now()), v]); }, 5), true)`);
    await press(x, "Delete account", ACC);
  };
  const told = (x) => x.P.ev(`window.__acc ?? []`).catch(() => []);
  /** Whether `re` was said, and was still there two seconds later (a person has to be able to read it) */
  const reads = async (x, re, what) => {
    let l = [];
    for (const end = Date.now() + 40_000; Date.now() < end && !(l = await told(x)).some((y) => re.test(y[1] ?? "")); await sleep(200));
    await sleep(2500);
    const now = (await told(x)).at(-1)?.[1] ?? null;
    ok(l.some((y) => re.test(y[1] ?? "")), what + `: ${J(l.find((y) => re.test(y[1] ?? ""))?.[1]?.slice(0, 100) ?? null)}`, l);
    ok(re.test(now ?? ""), "…and it stays on the screen to be read", (await told(x)).slice(-3));
  };
  try {
    // ---- before: does the site offer it at all?
    {
      const cookie = o.sessions.A, r = await call("/api/share/me", { cookie }), me = await r.json().catch(() => ({}));
      need(r.status === 200 && me.account_id === A.id && me.delete_account === true, "the site offers to delete an account (its switch is on)", { status: r.status, offered: me.delete_account ?? false });
    }
    const [a, , c] = await Promise.all([A, B, C].map(async (p) => { const x = await browser(p); if (p === B) b = x; await setUp(x); await files(x, p, p === C ? 0 : o.large ?? 40 << 20); return x; }));
    for (const x of [a, b, c]) {
      if (x !== c) await folder(x);
      const s = (state.accounts[x.p.name].share = await share(x)), v = await shown(s);
      need(v.list === 200 && v.files?.length && v.files.every((f, i) => f === `200 ${s.files[i]}`), `${x.p.name}'s share is shown to anybody`, v);
    }
    // (B and C are compared later with what they are now: nothing of theirs may be on its way still)
    const settles = async (x) => { for (let i = 0; i < 5; i++) { const was = asIs(await stored(x), x); await sleep(3000); if (asIs(await stored(x), x) === was) return; } throw new Stop(`${x.p.name}'s files don't settle`); };
    await Promise.all([settles(b), settles(c)]);
    // (A's other browser, signed in and not added to the account's: where the person closes it from)
    const a2 = await browser(A, o.sessions.A2);
    const sb = await stored(b, true);
    before = { stored: asIs(sb), share: J(await shown(state.accounts.B.share)), files: J(await hashes(b)) };
    const signed = Date.now(), sa = await stored(a);
    let sc = await stored(c);
    const wasC = asIs(sc, c), shareC = J(await shown(state.accounts.C.share));
    const parts = (s) => Object.keys(s).filter((k) => k.includes("/data/")).length;
    ok(parts(sa) >= 4 && Object.keys(sa).length >= 10, `A has ${sum(sa)} stored, ${parts(sa)} of them data, in ${a.f.vids.size} folders`); note(`B has ${sum(sb)}; C has ${sum(sc)}`);
    need((await left(sa)).n === Object.keys(sa).length, "each of A's is there by its link (so that \"gone\" can be told)");

    // ---- A closes its account on the page, while its first browser is offline with something typed
    a.f.goOffline();
    const typed = `typed while offline, ${randomUUID()}`;
    await put(a, "/written-offline.txt", typed + "\n");
    const t0 = Date.now(), logged = a.f.log.length;
    await o.closed?.("A");
    await closeOnPage(a2);
    await reads(a2, /^Your account is closed\./, "A closed its account on the page, which says so");
    await goes(sa, t0, "A");
    await unshown("A");
    await bSame("after A closed");
    if (!fine) throw new Stop("B changed: nothing more is deleted");

    // ---- A's first browser comes back
    const settled = async (x) => { let last = "", at = Date.now(); for (const end = Date.now() + (o.wait?.back ?? 90_000); Date.now() < end; await sleep(500)) { const s = await x.P.ev(`document.querySelector("#side-files-body")?.innerText ?? ""`).catch(() => ""); if (s !== last) { last = s; at = Date.now(); } else if (s && Date.now() - at > 8000 && a.f.log.length > mark && !/offline/i.test((await seen(x)).line?.text ?? "")) break; } return seen(x); };
    let mark = a.f.log.length;
    a.f.offline = false;
    await a.P.ev(`(window.dispatchEvent(new Event("online")), true)`); // (what a browser says when its network is back)
    let said = await settled(a);
    ok(a.f.log.length > mark && a.f.log.slice(mark).some((x) => x.path.startsWith("/api/cloud/") && [401, 403, 404, 410].includes(x.status)), `A's offline browser came back, asked for its files, and was refused: ${J([...new Set(a.f.log.slice(mark).map((x) => x.status))])}`);
    const wrote = () => a.f.log.slice(logged).filter((x) => x.method !== "GET" && x.path.startsWith("/api/") && x.status >= 200 && x.status < 300);
    ok(!wrote().length, `…of its ${a.f.log.length - logged} requests none wrote anything`, wrote().slice(0, 5));
    ok(/sign|account/i.test(J(said)), `…and it says why in words: ${J(said).slice(0, 400)}`);
    // (the file as that browser has it now: signed out, the page shows none, so its entry is looked up, and its bytes by that)
    const kept = async () => { const r = await a.P.ev(`(async () => {
      const got = (q) => new Promise((y) => { q.onsuccess = () => y(q.result); q.onerror = () => y(null); }), found = [];
      for (const { name } of await indexedDB.databases()) {
        const d = await got(indexedDB.open(name));
        if (!d) continue;
        try {
          if (!d.objectStoreNames.contains("entries")) continue;
          const at = (s) => d.transaction(s).objectStore(s), e = await got(at("entries").get("/written-offline.txt"));
          if (!e) continue;
          const v = (await got(at("fileBytes").get(e.fid))) ?? e.content, u = v instanceof Blob ? await v.arrayBuffer() : v?.bytes ?? v;
          found.push(typeof u === "string" ? u : u ? new TextDecoder().decode(u) : "no bytes: " + Object.keys(e).join());
        } finally { d.close(); }
      }
      return found; })()`); return ok(r.length === 1 && r[0] === typed + "\n", "…what was typed offline is still that browser's file, just as it was typed", r); };
    await kept();
    mark = a.f.log.length;
    await a.P.send("Page.reload", {});
    said = await settled(a);
    // (a link is good for 10 minutes: later than that it says nothing)
    const again = Date.now() - signed < 9 * 60_000 ? await left(sa) : null;
    if (!again) note("A's stored objects aren't looked at again: their links are too old by now");
    ok(!wrote().length && (!again || none(again)), `…nor after a reload: ${J(said).slice(0, 300)}`, { wrote: wrote().slice(0, 5), again });
    await kept();

    // ---- C: cut in the middle. The answer never comes, and its browser is closed
    if (!(await bSame("right before C closes"))) throw new Stop("B changed: nothing more is deleted");
    // (another account as B is: closing A took nothing of it. And its links signed anew: those from before may be too old by
    //  the time C's are to be gone)
    sc = await stored(c);
    if (!ok(asIs(sc, c) === wasC && J(await shown(state.accounts.C.share)) === shareC, `C is what it was before A closed: ${sum(sc)}, its versions and its share`)) throw new Stop("C changed: nothing more is deleted");
    c.f.cutAt = "/api/share/delete-account";
    await o.closed?.("C");
    const t1 = Date.now();
    await closeOnPage(c);
    for (const end = Date.now() + 40_000; Date.now() < end && !(await told(c)).some((y) => y[1] && y[1] !== "Deleting your account…"); await sleep(200));
    note(`C's closing cut; the page says: ${J((await told(c)).map((y) => y[1]).filter(Boolean))}`);
    ok(c.f.log.some((x) => x.cut && !x.status), "C's request was cut before its answer");
    await sleep(3000);
    const me = await call("/api/share/me", { cookie: c.f.cookie });
    await me.body?.cancel();
    if (me.status === 200) { note("nothing was begun by the request that was cut: C is still open, so it asks once more, and closes the page at once"); await c.P.ev(`(${ACC}?.close(), true)`); await closeOnPage(c); await sleep(300); }
    else note(`it was begun all the same: C is signed out (${me.status})`);
    await c.B.close();
    await goes(sc, t1, "C");
    await unshown("C");
    await bSame("after C closed");

    // ---- until the daily job has been
    while (fine && Date.now() < (o.until ?? 0)) { await between(Math.min(o.wait?.watch ?? 10 * 60_000, Math.max(0, o.until - Date.now()))); await bSame("later"); }
    if (o.later) { await o.later({ A, B, C, sa, sb, sc }); await bSame("at the end"); }
  } catch (e) {
    result.bad.push(e instanceof Stop ? `stopped: ${e.message}` : `broke: ${e.message}`);
    say("STOPPED " + (e instanceof Stop ? e.message : e.stack));
  } finally {
    for (const x of browsers) await x.close().catch(() => {});
    for (const f of fronts) await f.close().catch(() => {});
  }
  say(result.bad.length ? `${result.bad.length} WRONG:\n  ${result.bad.join("\n  ")}` : `all ${result.count} as expected`);
  return result;
}
