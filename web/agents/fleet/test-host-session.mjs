// ci: web-runner order=604 runner=bun
// One host's channel for the notebook (host-session.ts) and this browser's site key (fleet-site-key.ts), in headless
// Chromium with real WebCrypto and IndexedDB, over a fake service source: the channel is built only from verified things,
// a host gone by the service's word is refused, and sign-out's deletion of the key isn't held up by another open tab.
//   bun web/agents/fleet/test-host-session.mjs
import { join } from "node:path";
import { browser } from "../a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const built = await Bun.build({ entrypoints: [join(here, "test-host-session-entry.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error("didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = `<!doctype html><script type="module">import "/t.js";</script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => new URL(r.url).pathname === "/t.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(html, { headers: { "content-type": "text/html" } }) });
const site = `http://127.0.0.1:${server.port}/`;
const B = await browser();
const page = async () => { const P = await B.tab(); await P.send("Page.navigate", { url: site }); await P.until(`window.ready === true`, 15000); return P; };
const code = (P, expr) => P.ev(`(async () => { try { await (${expr}); return "none"; } catch (e) { return e?.code ?? String(e?.message ?? e); } })()`);
try {
  const P = await page();
  // (the site key for each rig's fleet is made first, so the rig can bind its raw key)
  const live = `(async () => { const f0 = await t.rig(null); return f0; })()`;
  void live;
  const r = await P.ev(`(async () => {
    const R0 = await t.rig(null); const raw = await t.sk.siteKey(R0.fleet);
    // (a rig whose fleet binds this page's key: the fleet id must be the key's, so the key is made for the new fleet first)
    const fleetFirst = await t.rig(null); const key = await t.sk.siteKey(fleetFirst.fleet);
    return { ok: raw.length === 32 && key.length === 32 };
  })()`);
  ok(r.ok, "SK-0: a site key per fleet, 32 raw bytes");
  // ---- the channel, from verified things only
  const ch = await P.ev(`(async () => {
    const R = await t.bound(); window.R = R;
    const keyOf = async () => R.raw;
    const h = await t.hs.hostChannelFor(R.host, R.src, keyOf);
    const byFp = await t.hs.hostChannelFor(R.fp, R.src, keyOf);
    return { url: h.url, hostKey: h.hostKey === R.encKey, gen: h.host_gen, bound: !!h.binding && h.binding.id.length === 26, type: h.device.signer.type, fpSame: byFp.host === h.host, fpLower: (await t.hs.hostChannelFor(R.fp.toLowerCase(), R.src, keyOf)).host === h.host };
  })()`);
  ok(ch.url === "wss://pod-7780.proxy.runpod.net/fleet/v1/channel" && ch.hostKey && ch.gen === 3 && ch.bound && ch.type === "sb.browser-session.v1", "HS-1: the channel: the verified way in, the cert's enc_key, host_gen from the host-signed ack, the chain's binding, the site key's session signer", ch);
  ok(ch.fpSame && ch.fpLower, "HS-1: the card's fingerprint selects the same host (any case)", ch);
  const notAllowed = await code(P, `(async () => { const R = await t.rig(null); return t.hs.hostChannelFor(R.host, R.src, async () => new Uint8Array(32).fill(7)); })()`);
  ok(notAllowed === "not_allowed", "HS-2: no live binding of this browser's key: not_allowed, nothing opened", notAllowed);
  for (const [row, what] of [[{ revoked: true }, "revoked by the service"], [{ stopped_ms: Date.now() - 1000 }, "revoked itself at stop"], [{ expired_ms: Date.now() - 1000 }, "expired (24 h silent)"]]) {
    const c = await code(P, `(async () => { const R = await t.bound(${JSON.stringify(row)}); return t.hs.hostChannelFor(R.host, R.src, async () => R.raw); })()`);
    ok(c === "revoked", `HS-3: a host ${what}, by the service's word: refused before connecting`, c);
  }
  const nf = await code(P, `(async () => { const R = await t.rig(null); return t.hs.hostChannelFor("AAAA-BBBB-CCCC-DDDD-EEEE", R.src, async () => new Uint8Array(32)); })()`);
  ok(nf === "no_host", "HS-4: a fingerprint matching no verified host: no_host", nf);
  const bad = await code(P, `t.hs.hostChannelFor("../x", window.R.src, async () => new Uint8Array(32))`);
  ok(bad === "no_host", "HS-4: a ref that is neither an id nor a fingerprint: no_host", bad);
  // ---- the site key's signer, and sign-out with another tab holding the database
  const signs = await P.ev(`(async () => { const F = window.R.fleet; await t.sk.siteKey(F); const s = await t.sk.siteSigner(F);
    try { await s.sign(new TextEncoder().encode("sagebrush.sig.v1\\nsb.approval.v1\\nx")); return "signed"; } catch { }
    const sig = await s.sign(new TextEncoder().encode("sagebrush.sig.v1\\nsb.browser-session.v1\\nx")); return sig.length; })()`);
  ok(signs === 64, "SK-1: the site key signs sb.browser-session.v1 envelopes only", signs);
  const Q = await page();
  const before = await Q.ev(`t.sk.siteKey(${JSON.stringify(await P.ev(`window.R.fleet`))}).then((b) => [...b].join())`);
  const del = await P.ev(`new Promise((done) => { const r = indexedDB.deleteDatabase("sagebrush-site-key-v1"); r.onsuccess = () => done("deleted"); r.onblocked = () => done("blocked"); r.onerror = () => done("error"); })`);
  ok(del === "deleted", "SK-2: sign-out's deletion with a second tab holding the site-key database: that tab lets go (versionchange) and the database is deleted, not blocked", del);
  const after = await Q.ev(`t.sk.siteKey(${JSON.stringify(await P.ev(`window.R.fleet`))}).then((b) => [...b].join())`);
  ok(before !== after, "SK-2: after it, the other tab's key is gone (a new key is made, not the old one)");
} finally { B.close?.(); server.stop(true); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
