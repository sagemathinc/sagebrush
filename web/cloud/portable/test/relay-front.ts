// A self-hosted site behind a front with a sign-in of its own (../RUNBOOK.md, section 14), on the whole site's server over
// real connections: a small front that answers whatever comes without its cookie with a redirect to its sign-in, but for the
// few paths a host needs, as the runbook has them. Through it a real host's link (host/src/link) registers, a browser
// signed in to both opens a pipe to it, the host asks for the account's list of browsers, and a folder is saved
// (host/src/drive). Every other path stays shut; and what a host says when its own paths are shut too.
//   bun web/cloud/portable/test/relay-front.ts <run dir>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect as tcp, createServer, type Socket } from "node:net";
import { join } from "node:path";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { PortableAssets } from "../assets";
import { buildAssetManifest } from "../asset-manifest";
import { insertAccount, issueSession, SESSION } from "../auth/store";
import { Drive } from "../../../../host/src/drive/drive.ts";
import { Pace, VolumeStore } from "../../../../host/src/drive/s3.ts";
import { askSite, chainUrl } from "../../../../host/src/link/account-chain.ts";
import { dialHost } from "../../../../host/src/link/dialhost.ts";
import { loadKeys } from "../../../../host/src/link/keys.ts";
import { relayLink } from "../../../../host/src/link/relaylink.ts";
import { relayOffText } from "../../../../host/src/release/advice.ts";
import { b64u } from "../../../../host/src/relay/wire.ts";
import { freePort } from "./free-port.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: relay-front.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["assets", "data", "state", "drive", "work"]) mkdirSync(join(dir, d), { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => {
  count++;
  if (!c) failures++;
  console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail));
};
const until = async (f: () => unknown, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(20)) if (await f()) return true; return false; };
setTimeout(() => { console.log("FAIL the suite finished within 120 s"); process.exit(1); }, 120_000).unref();

// ---- the front
/** What passes without the front's sign-in, read from the runbook's own list, so that the list there is the one tried here:
 *  lines "METHOD[, METHOD] PATH" (WebSocket: a GET that upgrades; a path that ends in /* is all below it) */
const runbook = readFileSync(join(import.meta.dir, "../RUNBOOK.md"), "utf8");
const block = /### Behind a front with its own sign-in\n[\s\S]*?```text\n([\s\S]*?)```/.exec(runbook)?.[1] ?? "";
type Rule = { methods: string[]; upgrade: boolean; path: string };
const RULES: Rule[] = block.trim().split("\n").filter(Boolean).map((l) => {
  const [, how, path] = /^(WebSocket|[A-Z]+(?:, [A-Z]+)*) +(\/\S+)/.exec(l) ?? [];
  if (!path) throw new Error(`not a line of the runbook's list: ${l}`);
  return { methods: how === "WebSocket" ? ["GET"] : how.split(", "), upgrade: how === "WebSocket", path };
});
ok(RULES.map((r) => `${r.upgrade ? "WebSocket" : r.methods} ${r.path}`).join("; ") === "WebSocket /relay/v1/host; WebSocket /relay/v1/accept; POST /api/relay/v1/chain; POST /api/drive/v1/token; GET,PUT /sb-store/s3/*", "the runbook's list: these five, and no others", RULES);

const FRONT = "front_session=yes";
let lets = true;
const seen: { line: string; rule: Rule | null; cookie: boolean }[] = [];
const back = freePort(), port = freePort(), origin = `http://127.0.0.1:${port}`;
function ruleOf(method: string, target: string, upgrade: boolean): Rule | null {
  const raw = target.split("?")[0];
  // (compared as the server behind reads it: a path written another way, with .. in it, is none of these)
  let path: string; try { path = new URL(target, origin).pathname; } catch { return null; }
  if (path !== raw) return null;
  return RULES.find((r) => r.methods.includes(method) && r.upgrade === upgrade && (r.path.endsWith("/*") ? path.startsWith(r.path.slice(0, -1)) : path === r.path)) ?? null;
}
// (one request a connection, so each is looked at)
const front = createServer((c: Socket) => {
  let head = Buffer.alloc(0);
  c.on("error", () => {});
  const first = (d: Buffer) => {
    head = Buffer.concat([head, d]);
    const end = head.indexOf("\r\n\r\n");
    if (end < 0) return;
    c.off("data", first);
    c.pause();
    const [line, ...lines] = head.subarray(0, end).toString("latin1").split("\r\n"), [method, target] = line.split(" ");
    const value = (n: string) => lines.find((l) => l.toLowerCase().startsWith(n + ":"))?.slice(n.length + 1).trim() ?? "";
    const upgrade = value("upgrade").toLowerCase() === "websocket", rule = ruleOf(method, target, upgrade), cookie = value("cookie").includes(FRONT);
    seen.push({ line: `${method} ${target}`, rule, cookie });
    if (!cookie && !(lets && rule)) { c.end("HTTP/1.1 302 Found\r\nLocation: https://sign-in.example.org/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return; }
    const kept = lines.filter((l) => !/^x-forwarded-for:/i.test(l) && (upgrade || !/^connection:/i.test(l)));
    const s = tcp(back, "127.0.0.1", () => {
      s.write([line, ...kept, `X-Forwarded-For: ${c.remoteAddress}`, ...(upgrade ? [] : ["Connection: close"])].join("\r\n") + "\r\n\r\n", "latin1");
      s.write(head.subarray(end + 4));
      // (the answer says so too, or the client would send its next one on this connection)
      if (!upgrade) s.once("data", (d: Buffer) => { const n = d.indexOf("\r\n") + 2; c.write(d.subarray(0, n)); c.write("Connection: close\r\n"); c.write(d.subarray(n)); s.pipe(c); });
      else s.pipe(c);
      c.pipe(s);
    });
    s.on("error", () => c.destroy()); c.on("close", () => s.destroy());
  };
  c.on("data", first);
});
await new Promise<void>((r) => front.listen(port, "127.0.0.1", () => r()));

// ---- the site behind it
writeFileSync(join(dir, "assets/index.html"), "<h1>home</h1>");
writeFileSync(join(dir, "assets/404.html"), "<p>404</p>");
const assets = new PortableAssets(join(dir, "assets"), await buildAssetManifest(join(dir, "assets")));
const key = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
const s = await startSyncServer({
  port: back, dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")),
  auth: { mode: "builtin", origin }, trustedProxy: "127.0.0.1",
  site: { origin, filesOrigin: "http://files.localhost:1", assets, engines: new PortableDiskBucket(join(dir, "engines")), filesPort: 0, dailyHourUtc: 24 },
  vars: { SESSION_KEY: "front", SYNC_URL_KEY: "u", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }),
    // (so that the site has lists of an account's browsers at all; this account's has none)
    CLOUD_VOLUMES: "1", CLOUD_ACCOUNTS: crypto.randomUUID() },
  relay: { accounts: "*" }, drives: { accounts: "*", store_key: key(), admin_key: key() },
});
const account_id = insertAccount(s.d1.db, { email: "ann@example.org", role: "user", actor: "host", v: null });
const { credential_generation } = s.d1.db.query("SELECT credential_generation FROM selfhost_accounts WHERE account_id = ?").get(account_id) as { credential_generation: number };
const site = `${SESSION}=${(issueSession(s.d1.db, { account_id, credential_generation }) as { token: string }).token}`, both = `${FRONT}; ${site}`;
const at = (p: string, init: RequestInit = {}) => fetch(origin + p, { redirect: "manual", ...init });
const post = (p: string, body: unknown, cookie = both) => at(p, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
/** The status of a request whose target is sent as it's written here */
const raw = (method: string, target: string, more: string[] = []) => new Promise<number>((resolve) => {
  let text = "";
  const c = tcp(port, "127.0.0.1", () => c.write([`${method} ${target} HTTP/1.1`, `Host: 127.0.0.1:${port}`, "Content-Length: 0", ...more].join("\r\n") + "\r\n\r\n"));
  const over = () => { c.destroy(); resolve(Number(/^HTTP\/1\.1 (\d+)/.exec(text)?.[1] ?? 0)); };
  c.on("data", (d) => { text += d.toString("latin1"); if (text.includes("\r\n")) over(); });
  c.on("close", over); c.on("error", over);
});
const UPGRADE = ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=="];
ok((await at("/")).status === 302 && (await at("/", { headers: { cookie: both } })).status === 200, "the site's page: the front's sign-in first, then the site");
const t = (await (await post("/api/relay/v1/tokens", { label: "box" })).json()) as { token: string }, t2 = (await (await post("/api/relay/v1/tokens", { label: "other box" })).json()) as { token: string };

// ---- a host's link, and a browser
const relay = `ws://127.0.0.1:${port}/relay`, keys = loadKeys(join(dir, "host")), lines: string[] = [];
const linkOf = (log: string[]) => relayLink({ relay, keys, token: t.token, log: (l) => log.push(l), accept: (r) => ({ message: (m) => r.send(m as Uint8Array), closed() {} }) });
let link = linkOf(lines);
ok(await until(() => link.up, 5000), "a real host's link registers through the front, without a cookie", lines);
/** A browser's socket to the host: what comes back for a byte sent, or null when it was refused */
const browser = (cookie: string) => new Promise<number | null>((resolve) => {
  const ws = new WebSocket(`${relay}/v1/connect?host=${keys.id}`, { headers: { origin, cookie } } as never);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => { ws.send(JSON.stringify({ t: "connect" })); ws.send(new Uint8Array([7])); };
  ws.onmessage = (e) => { if (typeof e.data !== "string") { resolve(new Uint8Array(e.data as ArrayBuffer)[0]); ws.close(); } };
  ws.onclose = () => resolve(null); ws.onerror = () => {};
});
ok((await browser(both)) === 7, "a browser signed in to the front and to the site: its pipe opens, and the host answers");
ok((await browser(site)) === null && (await browser(FRONT)) === null, "…signed in to only one of the two: none");
const said = await askSite(chainUrl(relay)!, t.token, undefined, 10_000);
ok("unknown" in said || "none" in said, "the host asks for the account's list of browsers, and the site itself answers", said);
{
  const other = loadKeys(join(dir, "host2")), r = await dialHost({ relay: { url: relay, token: t2.token }, keys: other, to: { id: keys.id, key: b64u(keys.noise.raw) }, onNote() {}, openMs: 3000 });
  ok("failed" in r && seen.some((x) => x.line.startsWith("GET /relay/v1/connect") && !x.cookie && !x.rule), "one of the person's computers calls another: that is /connect, which stays behind the front", "failed" in r ? r.failed : "connected");
}

// ---- a folder saved
const HOST = "a".repeat(26), work = join(dir, "work");
writeFileSync(join(work, "notes.txt"), "what the host saves\n");
const made = (await (await post("/api/drive/v1/hosts", { host: HOST })).json()) as { volume: string; grant: string };
const saved: string[] = [];
const D = new Drive({ dir: join(dir, "drive"), host: HOST, home: dir, log: (l) => saved.push(l), times: { quiet: 200, gap: 100, start: 200, retry: 300, retryMost: 600 } });
{
  // (its own way to the store, in a place of another computer's: access for its grant, then an object written, read and listed)
  const its = (await (await post("/api/drive/v1/hosts", { host: "b".repeat(26) })).json()) as { volume: string; grant: string };
  const got = await D["credsFrom"](origin, its.grant, its.volume), creds = "creds" in got ? got.creds : null;
  const store = new VolumeStore({ volume: its.volume, creds: async () => creds!, pace: new Pace(0) }), bytes = new TextEncoder().encode("an object");
  const back = creds && (await store.create("repo/keys/front", bytes)) ? [new TextDecoder().decode((await store.get("repo/keys/front"))?.body), (await store.names("repo/keys/")).length] : null;
  ok(back?.join() === "an object,1", "a host gets its access through the front, and writes, reads and lists in the store", back ?? got);
}
D.on({ folder: work, site: origin, volume: made.volume, grant: made.grant, git: false, skip: [], rate: 0 });
ok(await until(() => D.status().saved?.files === 1), "a host saves its folder through the front", { status: D.status(), log: saved.slice(-5) });

// ---- the list is what a host needs: all of it, and nothing beside it
ok(RULES.every((r) => r.methods.every((m) => seen.some((x) => !x.cookie && x.rule === r && x.line.startsWith(m + " ")))), "every path and method of the list was asked for by the host", RULES.filter((r) => !seen.some((x) => !x.cookie && x.rule === r)));

// ---- what stays shut
{
  const shut: [string, string, string[]?][] = [
    ["GET", "/"], ["GET", "/api/share/me"], ["POST", "/auth/login"], ["GET", "/relay/v1/host"], ["GET", "/relay/v1/host/", UPGRADE], ["GET", `/relay/v1/connect?host=${keys.id}`, UPGRADE], ["GET", "/relay/v1/", UPGRADE],
    ["GET", "/api/relay/v1/chain"], ["POST", "/api/relay/v1/chain/"], ["POST", "/api/relay/v1/tokens"], ["GET", "/api/relay/v1/tokens"], ["POST", "/api/relay/v1/keys"],
    ["GET", "/api/drive/v1/token"], ["GET", "/api/drive/v1/hosts"], ["POST", "/api/drive/v1/hosts/delete"], ["POST", "/api/drive/v1/held"],
    ["DELETE", "/sb-store/s3/sb/x"], ["POST", "/sb-store/s3/sb?delete"], ["GET", "/sb-store/s3"], ["POST", "/sb-store/v1/tokens"], ["GET", "/sb-store/v1/usage"],
    ["GET", "/sb-store/s3/../../api/share/me"], ["GET", "/sb-store/s3/%2e%2e/%2E%2E/api/share/me"], ["GET", "/sb-store/s3/..\\..\\api/share/me"],
  ];
  const open: string[] = [];
  for (const [m, p, more] of shut) { const r = await raw(m, p, more); if (r !== 302) open.push(`${m} ${p}: ${r}`); }
  ok(open.length === 0, `${shut.length} others, by path, by method or written another way: the front's sign-in`, open);
  // (so it has to be the front that looks at the path as the server does)
  ok((await raw("GET", "/sb-store/s3/../../api/share/me", [`Cookie: ${both}`])) === 200, "(the server behind reads such a path as the one it leads to)");
  // (what passes is asked for its own token all the same)
  const own = [(await at("/api/relay/v1/chain", { method: "POST", body: "{}" })).status, (await at("/api/drive/v1/token", { method: "POST", body: "{}" })).status, (await at(`/sb-store/s3/sb/vols/${made.volume}/HEAD`)).status, (await at(`/sb-store/s3/sb/vols/${made.volume}/x`, { method: "PUT", body: "x" })).status];
  ok(own.join() === "401,401,403,403", "a path that passes: without the computer's own token the site refuses it", own);
}

// ---- the host's own paths shut as well
{
  link.stop(); D.off();
  lets = false;
  const log: string[] = [];
  link = linkOf(log);
  ok((await until(() => link.off, 5000)) && !link.up && link.off?.down === true, "the host's paths shut too: its link isn't up, and it knows that it's the relay that doesn't answer", { off: link.off, state: link.state });
  const text = relayOffText({ link: "", relay: true, port: undefined, off: { at: relay, why: link.off?.why ?? "", token: false, down: true } }, dir);
  ok(text === `The relay at ${relay} can't be reached. The link works once it can be.`, "…which its pairing link says", text);
  const a = await askSite(chainUrl(relay)!, t.token, undefined, 5000);
  ok("silent" in a && a.silent === "the site can't be reached" && !a.fault, "…and the site \"can't be reached\", not that its token is refused", a);
  lets = true;
  ok(await until(() => link.up, 10_000), "opened again: the host registers by itself", log);
  link.stop();
}
await s.drives?.stop();
s.server.stop(true); s.filesServer?.stop(true); front.close();
console.log(failures ? `relay-front: ${failures} of ${count} failed` : `relay-front: all ${count} passed`);
process.exit(failures ? 1 : 0);
