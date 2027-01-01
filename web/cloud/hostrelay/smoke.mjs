// The hosted relay on a deployed site, end to end, right after a deploy (README.md here): a relay token, a host that
// registers with it, a browser paired through the page, a call, a socket that never speaks closed at its deadline, and
// the token's revoke, which ends the host.  Everything it makes is its own: a host in a temporary directory, with new
// keys, serving one verb that echoes; the token is revoked and the directory removed at the end, also when a check fails.
//
//   SMOKE_SESSION=FILE CHROME=google-chrome bun web/cloud/hostrelay/smoke.mjs         (DEV: in the short session of the
//                                                 end-to-end check's synthetic account that dev-session.mjs left in FILE;
//                                                 it pairs from the page in headless Chrome)
//   SMOKE_SITE=https://sagebrush.space SB_RELAY_TOKEN=... bun web/cloud/hostrelay/smoke.mjs --link      (any site: a
//                                                 new token (each run is a host of its own), made on the site by a person
//                                                 who is signed in there, and in
//                                                 SB_CLIENT_TOKEN another, for the client that comes without a
//                                                 session (without it, that's not checked); they open
//                                                 the pairing link it prints in a private window, signed in, press
//                                                 Pair, and close the window: the host it pairs with is gone after)
//
// The secrets come from FILE or the environment, and are never printed; DEV's sign-in token never comes here.  The pairing link of --link is shown as a host
// shows its own: it works once, for a few minutes, and only for the token's own account.
// What it can't read itself is the relay's metering, in the site's database: README.md has the query to run there before
// the check, and it prints the same one to run after, with how much more there must be.
// Exit 0 only when every check passed; what was left out is said ("not checked").
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pairingUrl } from "../../../host/src/link/pair-link.ts";
import { DEFAULTS } from "../../../host/src/defaults.ts";
import { startTransport } from "../../../host/src/transport.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, tempHome, until } from "../../../host/test/kit.mjs";
import { deviceKey } from "../../workspace/hostlink/device-key.ts";
import { openHost, pairFromLink } from "../../workspace/hostlink/hosts.ts";
import { readPairing } from "../../workspace/hostlink/pair-url.ts";

// (a session goes only to the site it was made on)
const session = process.env.SMOKE_SESSION ? JSON.parse(readFileSync(process.env.SMOKE_SESSION, "utf8")) : null;
const site = new URL(session?.site ?? process.env.SMOKE_SITE ?? "https://dev.sagebrush.space").origin;
const relay = `${site.replace(/^http/, "ws")}/relay`;
const given = process.env.SB_RELAY_TOKEN?.trim(), givenToo = process.env.SB_CLIENT_TOKEN?.trim();
const chrome = !!process.env.CHROME, asks = process.argv.includes("--link");
if (!session === !given) { console.error("set SMOKE_SESSION (dev-session.mjs's file), or SB_RELAY_TOKEN (a relay token made on the site): one of them"); process.exit(2); }

const { ok, done } = check("hostrelay-smoke");
const left = (what) => console.log(`not checked: ${what}`);
const ask = (path, o = {}) => fetch(site + path, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...o, headers: { origin: site, ...o.headers } });
const post = (path, body, cookie) => ask(path, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
/** A relay socket opened, `first` said if given, and how the relay ended it: {code, ms} (null: still open after `most` ms).
 *  `ms` is when its close arrived (the socket is closing), not when the connection under it was gone, which can be 10 s
 *  later: Miniflare leaves that to the client's own time limit */
const ended = (path, first, most) => new Promise((r) => {
  const t0 = Date.now(), ws = new WebSocket(relay + path), t = setTimeout(() => { stop(); r(null); ws.close(); }, most + 12_000);
  let opened = false, at = null;
  const seen = () => { if (ws.readyState >= WebSocket.CLOSING) at ??= Date.now() - t0; }, poll = setInterval(seen, 20);
  const stop = () => { clearInterval(poll); clearTimeout(t); };
  ws.onopen = () => { opened = true; if (first) ws.send(JSON.stringify(first)); };
  ws.onclose = (e) => { seen(); stop(); r({ code: opened ? e.code : "never opened", ms: at }); };
});
const nobody = () => [...crypto.getRandomValues(new Uint8Array(26))].map((b) => "abcdefghijklmnopqrstuvwxyz234567"[b & 31]).join("");

const cookie = session?.cookie ?? null;
let H = null, made = [], B = null, pipes = 0, account = null;
try {
  // ---- the routes are there, and closed to who isn't signed in
  const out = await ask("/api/relay/v1/tokens");
  if (out.status === 404) throw new Error("the relay isn't bound on this site (404)");
  ok(out.status === 401, "tokens, signed out: 401", out.status);
  const stranger = await ended(`/v1/connect?host=${nobody()}`, { t: "connect", token: "sbr_" + "x".repeat(43) }, 15_000);
  ok(stranger?.code === 4403, "a client with no token of this site's: 4403", stranger);
  // (they wait on their own while the rest goes on: one host and one client that open a socket and never speak)
  const deadline = DEFAULTS.relay.registerMs;
  const silent = Promise.all(["host", "connect"].map(async (leg) => ({ leg, end: await ended(`/v1/${leg}?host=${nobody()}`, null, deadline + 20_000) })));

  // ---- a relay token for the host, and one for a client: a token is one host's alone
  let token = given, theirs = givenToo;
  if (cookie) {
    account = (await (await ask("/api/share/me", { headers: { cookie } })).json().catch(() => ({}))).account_id ?? null;
    if (!ok(/^[0-9a-f-]{36}$/.test(account ?? ""), "the session is an account's")) throw new Error("no session");
    for (const label of ["smoke test", "smoke test client"]) {
      const t = await post("/api/relay/v1/tokens", { label }, cookie), b = await t.json().catch(() => ({}));
      if (b.error === "fresh_auth_required") throw new Error("the session's sign-in is older than 15 minutes: open /auth/login?reauth=1 on the site, and take that session");
      if (t.status === 503) throw new Error(`the site's relay tables aren't as they should be: are migrations 0023 and 0031 applied? (503 ${b.error})`);
      if (b.id) made.push(b.id);
      if (made.length === 1) token = b.token; else theirs = b.token;
      if (!ok(t.status === 200 && /^sbr_/.test(b.token ?? "") && !!b.id, made.length === 1 ? "a relay token made on the site" : "…and one for a client", { status: t.status, error: b.error })) throw new Error("no token");
    }
  } else left("making a token (this one was given)");

  // ---- a host, reached through the relay alone
  const verbs = new VerbTable();
  verbs.register({ name: "chat.echo", params: (r) => r, handler: (p) => ({ said: p?.text }) });
  H = startTransport({ stateDir: join(tempHome("sb-smoke-"), "state"), verbs, host: { name: "relay smoke test" }, relay: { url: relay, token }, log: () => {} });
  if (!ok(await until(() => H.link.up, 30_000), "a host registers at the relay with it")) throw new Error("no host");

  const bare = await ended(`/v1/connect?host=${H.keys.id}`, { t: "connect", token }, 15_000);
  ok(bare?.code === 4403, "the host's token without the host's signature admits no client (4403)", bare);

  // ---- a client with a token pairs from the host's link, by the page's own code, and calls it
  const memStore = () => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async () => { k = undefined; } }; };
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  const link = () => pairingUrl(site, H.pairing().query);
  const read = readPairing(link()), opts = { device: await deviceKey(memStore()), relays: [relay], storage, token: async () => theirs, name: "smoke test client" };
  ok(read.pairing?.relay === relay, "the pairing link names this site's relay", read.pairing?.relay ?? read);
  const p = theirs ? await pairFromLink(read.pairing, opts) : null;
  if (p) pipes++; else left("a client with a token of its own (SB_CLIENT_TOKEN has none)");
  if (p && ok(p.ok === true, "a client pairs through it", p.message)) {
    const o = await openHost(p.record, opts);
    pipes++;
    const said = "client" in o ? await o.client.call("chat.echo", { text: "through the relay" }) : o;
    ok(said.result?.said === "through the relay", "a call is answered, by the device's key alone", said.error ?? said.failed);
    if ("client" in o) o.client.close();
  }

  // ---- a browser pairs from the page itself, admitted by its session
  const before = H.sessions.list().devices.length, paired = (ms) => until(() => H.sessions.list().devices.length > before, ms);
  if (cookie && chrome) {
    const { browser } = await import("../../agents/a14-cases.mjs");
    B = await browser({ args: (process.env.SMOKE_CHROME_ARGS ?? "").split(" ").filter(Boolean) });
    const P = await B.tab(), DLG = `document.querySelector("dialog.sb-hosts-dlg[open]")`, at = cookie.indexOf("=");
    await P.send("Network.enable");
    await P.send("Network.setCookie", { name: cookie.slice(0, at), value: cookie.slice(at + 1), url: site + "/", path: "/", secure: true, httpOnly: true, sameSite: "Lax" });
    await P.send("Page.navigate", { url: link() });
    await P.until(`!!${DLG}`, 45_000).catch(() => {});
    const text = await P.ev(`${DLG}?.textContent ?? ""`);
    if (ok(text.includes(`through the relay ${relay}`), "the Agents page takes the link and asks, naming the relay", text.slice(0, 200))) {
      await P.ev(`${DLG}.querySelector(".sb-yes").click()`);
      ok(await paired(30_000), "Pair pressed: the browser is paired, through its session alone", await P.ev(`${DLG}?.querySelector(".sb-hosts-msg")?.textContent ?? "the dialog closed"`));
      ok(await P.until(`!${DLG}?.querySelector(".sb-yes")`, 15_000).then(() => true, () => false), "…and the page says so (its question is gone)");
      pipes++;
    }
  } else if (asks) {
    console.log(`\nOpen this link in a private window, signed in on ${site} with the token's account, and press Pair:\n\n  ${link()}\n\nClose that window afterwards. (Paired in your usual browser instead, it keeps a host that is gone after this check:\nunder Hosts on that page, press Forget beside "relay smoke test".)\n`);
    ok(await paired(4 * 60_000), "a browser paired from the page");
    pipes++;
  } else left("pairing from the page (needs CHROME with SMOKE_SESSION, or --link and a person)");

  // ---- the sockets that never spoke: closed at the relay's deadline by its alarm, not later (which only the real
  // platform can show: README.md)
  for (const { leg, end } of await silent)
    ok(end?.code === 4408 && end.ms >= deadline - 1000 && end.ms <= deadline + 5000, `a silent ${leg} socket is closed at its deadline (4408 after ${deadline / 1000} s)`, end ?? "still open");

  // ---- the token revoked: its host is gone at once
  if (made.length) {
    const [its, clients] = made, r = await post("/api/relay/v1/tokens/revoke", { id: its }, cookie);
    if (ok(r.status === 200, "the token is revoked", r.status)) made = [clients];
    ok(await until(() => !H.link.up, 15_000), "…and its host's registration ends at once");
    const again = await ended(`/v1/connect?host=${H.keys.id}`, { t: "connect", token }, 15_000);
    ok(again?.code === 4403, "…and the token admits no client (4403)", again);
  } else left("revoking the token (yours is as you made it: revoke it on the site when you're done)");

  // (all the account's days together, so neither an earlier run's count nor midnight UTC matters: what counts is how much
  // the same query's answer has grown since before the run)
  const who = account ? `'${account}'` : "(SELECT account_id FROM relay_tokens WHERE id = '<the token\'s id>')";
  console.log(`\nthe metering, in the site's database: since before this run, pipes has grown by ${pipes} at least, and both byte counts have grown\n  SELECT COALESCE(SUM(pipes), 0) AS pipes, COALESCE(SUM(bytes_up), 0) AS bytes_up, COALESCE(SUM(bytes_down), 0) AS bytes_down FROM relay_usage WHERE account_id = ${who}\n`);
} catch (e) {
  // (a browser's error can name the page's address, which has the pairing link's code)
  ok(false, "the check ran to its end", String(e?.message ?? e).replace(/#\S*/g, "#…"));
} finally {
  for (const id of made) { const r = await post("/api/relay/v1/tokens/revoke", { id }, cookie).catch(() => null); if (r?.status !== 200) console.log(`LEFT BEHIND: the relay token ${id} (its id) isn't revoked`); }
  await B?.close().catch(() => {});
  H?.stop?.();
}
done();
