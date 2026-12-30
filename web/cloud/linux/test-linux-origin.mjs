// ci: web-sync.11 order=60 runner=bun
// The Linux origin, with a stand-in bucket and an independently signed pass.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, createHmac, randomBytes } from "node:crypto";
import worker from "./src/dev.ts";
import production from "./src/prod.ts";
import { ASSETS, FRAME_ASSETS, keyOf } from "./src/assets.ts";
import { DEPLOYMENTS } from "./deployments.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined && !c ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };

const SITE = "https://linux-dev.sagebrush.space";

// (a stand-in for the private bucket: every listed asset, with bytes of its listed size; what was asked for is recorded)
const asked = [];
const bytesOf = (size) => { const b = new Uint8Array(size); for (let i = 0; i < size; i++) b[i] = i % 251; return b; };
function bucket(over = {}) {
  const store = new Map(Object.entries(ASSETS).map(([p, a]) => [keyOf(p), a.size > 1 << 20 ? null : bytesOf(a.size)]));
  return {
    async head(key) { asked.push(["head", key]); if (key in over) return over[key]; const a = Object.entries(ASSETS).find(([p]) => keyOf(p) === key); return a ? { size: a[1].size, httpEtag: `"e-${key}"` } : null; },
    async get(key, opts) {
      asked.push(["get", key, opts?.range ?? null]);
      const a = Object.entries(ASSETS).find(([p]) => keyOf(p) === key);
      if (!a) return null;
      const all = store.get(key) ?? bytesOf(Math.min(a[1].size, 4096));
      const { offset = 0, length = all.length - offset } = opts?.range ?? {};
      return { size: a[1].size, httpEtag: `"e-${key}"`, body: new Response(all.slice(offset, offset + length)).body };
    },
  };
}
const NOW = 1795000000, KEY = randomBytes(32), RELAY_KEY = randomBytes(32);
const clock = Date.now;
Date.now = () => NOW * 1000;
const APP = "https://dev.sagebrush.space", RELAY = "wss://relay-dev.sagebrush.cloud";
const env = (over = {}) => ({ LINUX_ASSET_HMAC: KEY.toString("base64"), LINUX_ASSETS: bucket(), APP_ORIGIN: APP, RELAY_ORIGIN: RELAY, ...over });
const bindings = env();
const sign = (key, text) => createHmac("sha256", key).update(text).digest("base64url");
function signed(context, account = "disk_0-A", expires = NOW + 600) {
  return `${account}.${expires}.${sign(KEY, `${context}|${account}|${expires}`)}`;
}
const pass = signed("linux-pass-v1"), value = signed("linux-asset-v1");
const cookie = "__Host-sb_linux=" + value;
const headers = {
  "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin", "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow",
};
async function request(path, init = {}, e = bindings) {
  const r = await worker.fetch(new Request(SITE + path, init), e);
  const page = (path === "/linux/" || path === "/linux/frame") && r.status === 200;
  // (the frame's page alone is same-site, for the app page to embed it; everything else same-origin)
  const corp = path === "/linux/frame" && r.status === 200 ? "same-site" : "same-origin";
  ok(Object.entries({ ...headers, "cross-origin-resource-policy": corp }).every(([k, v]) => r.headers.get(k) === v) &&
    (page || (!r.headers.has("x-frame-options") && !r.headers.has("content-security-policy"))) &&
    (init.method !== "HEAD" || !r.body), `${init.method ?? "GET"} ${path} (${r.status}): isolation and page-only headers`);
  return r;
}
const run = (path, init = {}, e) => request(path, { ...init, headers: { cookie, ...init.headers } }, e);
const post = (p, opts = {}, e) => request("/linux/session", { method: "POST",
  headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ pass: p }), ...opts }, e);
const relay = `disk_0-A.${NOW + 600}.${sign(RELAY_KEY, "disk_0-A." + (NOW + 600))}`;
const json = JSON.stringify({ pass });
let r = await request("/linux/session");
ok(r.status === 405 && !r.headers.has("set-cookie"), "GET never creates a session");
for (const origin of [SITE + ".evil.tld", "https://dev.sagebrush.space", "null", ""]) {
  r = await post(pass, { headers: { origin, "content-type": "application/json" } });
  ok(r.status === 403 && !r.headers.has("set-cookie"), "wrong origin: 403");
}
for (const [label, p, opts] of [
  ["bad signature", pass.replace("disk", "dusk")], ["expired", signed("linux-pass-v1", "a", NOW)],
  ["too far ahead", signed("linux-pass-v1", "a", NOW + 606)], ["another version", signed("linux-pass-v2")],
  ["reserved account", signed("linux-pass-v1", "proto")], ["invalid account", signed("linux-pass-v1", "a+b")],
  ["long account", signed("linux-pass-v1", "a".repeat(65))], ["fractional expiry", signed("linux-pass-v1", "a", NOW + 1.5)],
  ["relay token", relay], ["cookie", value], ["invalid JSON", pass, { body: "{" }], ["wrong type", [pass]],
  ["wrong media type", pass, { headers: { origin: SITE, "content-type": "text/plain" } }],
  ["oversized", pass, { body: json.padEnd(1025) }],
  ["streamed oversized", pass, { body: new ReadableStream({ start(c) {
    c.enqueue(new TextEncoder().encode(json)); c.enqueue(new TextEncoder().encode(" ".repeat(1025 - json.length))); c.close();
  } }), duplex: "half" }],
]) {
  r = await post(p, opts);
  ok(r.status >= 400 && r.status < 500 && !r.headers.has("set-cookie"), `${label}: refused without a cookie`);
}
r = await post(pass, {}, { ...bindings, LINUX_ASSET_HMAC: undefined });
ok(r.status === 503 && !r.headers.has("set-cookie"), "no asset key: closed");
r = await post(pass, { body: json.padEnd(1024) });
ok(r.status === 204 && !r.body && r.headers.get("cache-control") === "no-store" &&
  r.headers.get("set-cookie") === cookie + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=600", "1024 bytes: exact cookie value, scope and attributes");
ok(value !== relay && value !== pass, "cookie is neither a relay token nor a pass");
r = await post(signed("linux-pass-v1", "b".repeat(64), NOW + 1));
ok(r.status === 204 && r.headers.get("set-cookie").endsWith("Max-Age=1"), "a pass with one second left: no extension");
// This Worker's clock 1 to 5 s behind the site's: a fresh pass and its cookie both work, and neither lives longer.
for (const behind of [1, 5]) {
  const early = signed("linux-pass-v1", "a", NOW + 600 + behind), kept = "__Host-sb_linux=" + signed("linux-asset-v1", "a", NOW + 600 + behind);
  r = await post(early);
  ok(r.status === 204 && r.headers.get("set-cookie") === kept + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=600", `clock ${behind} s behind: a fresh pass is exchanged, Max-Age still 600`);
  r = await request("/linux/assets/xterm-6.0.0/xterm.mjs", { method: "HEAD", headers: { cookie: kept } });
  ok(r.status === 200, `clock ${behind} s behind: its cookie opens the assets at once`);
}
r = await request("/linux/assets/xterm-6.0.0/xterm.mjs", { method: "HEAD", headers: { cookie: "__Host-sb_linux=" + signed("linux-asset-v1", "a", NOW + 606) } });
ok(r.status === 401, "a cookie 6 s too far ahead: refused");

const X = "/linux/assets/xterm-6.0.0/xterm.mjs", XS = ASSETS["xterm-6.0.0/xterm.mjs"].size;
// A sibling can set Domain=.sagebrush.space. Only the name/value arrive in Cookie.
const tossed = `sb_linux=${value}; Domain=.sagebrush.space; Path=/; Secure`.split(";")[0];
asked.length = 0;
for (const [label, field] of [
  ["missing", ""], ["plain name", "sb_linux=" + value], ["sibling domain", tossed],
  ["expired", "__Host-sb_linux=" + signed("linux-asset-v1", "a", NOW - 1)],
  ["pass", "__Host-sb_linux=" + pass], ["relay", "__Host-sb_linux=" + relay],
  ["duplicate", cookie + "; " + cookie], ["empty then valid", "__Host-sb_linux=; " + cookie],
  ["bare duplicate", "__Host-sb_linux; " + cookie], ["valid then bad", cookie + "; __Host-sb_linux=x"], ["bad signature", cookie.replace("disk", "dusk")],
]) {
  r = await request(X, { headers: field ? { cookie: field } : {} });
  ok(r.status === 401, `asset cookie: ${label} refused`);
}
ok((await request(X, { method: "HEAD" })).status === 401 && asked.length === 0, "no bucket reads for refusals, including HEAD");
ok((await request(X, { headers: { cookie: tossed + "; " + cookie } })).status === 200, "a plain cookie cannot shadow the host cookie");
ok((await request("/linux", { method: "POST" })).status === 405, "POST only on session");
r = await request("/linux");
ok(r.status === 308 && r.headers.get("location") === "/linux/", "canonical slash");
for (const p of ["/", "/linux/frame/", "/linux/frame.mjs", "/linuxx/", "/api/relay/token", "/linux/x", "/linux/assets/", "/linux/assets/nope.mjs", "/linux/assets/xterm-6.0.0/../LICENSE", "/linux/assets/xterm-6.0.0--xterm.mjs", "/linux/assets/__proto__"]) {
  ok((await request(p)).status === 404, `${p}: 404`);
}

// ---- the page script's module is fresh: exactly ./src/linux-client.js, as gen-linux-client.mjs writes it
const { render, OUTPUTS, withMeters } = await import("./gen-linux-client.mjs");
for (const [src, out, name] of OUTPUTS) {
  ok(readFileSync(new URL(`./src/${out}`, import.meta.url), "utf8") === render(readFileSync(new URL(`./src/${src}`, import.meta.url), "utf8"), `./${src}`, name), `src/${out} is fresh (node web/cloud/linux/gen-linux-client.mjs)`);
}

// ---- the page and its policy
r = await request("/linux/");
const html = r ? await r.text() : "";
const csp = r?.headers.get("content-security-policy") ?? "";
ok(csp === "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' https://dev.sagebrush.space wss://relay-dev.sagebrush.cloud; img-src 'self' data:; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", "exact page CSP");
ok(r.status === 200 && r.headers.get("x-frame-options") === "DENY" && r.headers.get("cache-control") === "no-store", "public page, never cached or framed");
ok(!/<style| style=|\/linux\/assets\//i.test(html) && html.includes('href="/linux/app.css"'), "external stylesheet, no early asset load");
r = await request("/linux/app.css");
ok(r.status === 200 && r.headers.get("content-type") === "text/css; charset=utf-8" && (await r.text()).includes("#term"), "public page styles");
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
ok(scripts.length === 1 && /src="\/linux\/app\.js"/.test(scripts[0][1]) && scripts[0][2].trim() === "", "one script, /linux/app.js, from this origin: nothing inline", scripts.map((s) => s[0]));
ok(!/\son[a-z]+=/i.test(html), "no inline event handlers");
ok(!/apt-get/.test(html) && /git clone …/.test(html) && /pip install …/.test(html), "the directions: git clone or pip install, and no apt-get step (commands install themselves, #1668)");
ok(/kept in this browser, on this computer, between visits/.test(html) && /<button id="erase">Erase my Linux disk<\/button>/.test(html) && !/fresh machine/.test(html), "the directions: files are kept in this browser; an erase button");
r = await request("/linux/", { method: "HEAD" });
ok(r?.status === 200 && (await r.text()) === "" && r.headers.get("content-security-policy") === csp, "HEAD /linux/: the same headers, no body");

// ---- /linux/frame: the Agents page's frame (./src/frame-client.js), framed by the app origin only
{
  r = await request("/linux/frame");
  const fhtml = await r.text(), fcsp = r.headers.get("content-security-policy") ?? "";
  ok(r.status === 200 && fcsp === `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' ${APP} wss://relay-dev.sagebrush.cloud; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors ${APP}; base-uri 'none'; form-action 'none'`, "the frame's exact CSP: framed by the app origin only; its fetches to here, the app (the relay token) and the relay", fcsp);
  ok(!r.headers.has("x-frame-options") && r.headers.get("cross-origin-resource-policy") === "same-site" && r.headers.get("cache-control") === "no-store", "the frame: no X-Frame-Options (its CSP names the one ancestor), CORP same-site (the isolated app page embeds it), never cached");
  ok(fhtml.includes(`<html lang="en" data-app="${APP}" data-relay="${RELAY}">`), "the app origin written into the page: the script's one postMessage target; and the relay's, the only one it takes from the site");
  ok((await (await request("/linux/frame", {}, env({ RELAY_BY_QUERY: "1" }))).text()).includes(`data-relay="${RELAY}" data-relay-by="query">`), "RELAY_BY_QUERY: said to the script");
  ok((await (await request("/linux/frame", {}, env({ RELAY_INSTALLS: "1" }))).text()).includes(`data-relay="${RELAY}" data-relay-installs="yes">`), "RELAY_INSTALLS: said to the script");
  const fs = [...fhtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  ok(fs.length === 1 && /src="\/linux\/frame\.js"/.test(fs[0][1]) && fs[0][2].trim() === "" && !/\son[a-z]+=| style=|<style|\/linux\/assets\//i.test(fhtml), "one script, /linux/frame.js: nothing inline, no early asset load", fs.map((s) => s[0]));
  r = await request("/linux/frame", { method: "HEAD" });
  ok(r.status === 200 && r.headers.get("content-security-policy") === fcsp && (await r.text()) === "", "HEAD /linux/frame: the same headers, no body");
  for (const bad of [undefined, "", "*", "null", `${APP}/`, `${APP}/agents/`, "http://dev.sagebrush.space", "https://*.sagebrush.space", `${APP}" onload="x`, `${APP} https://evil.example`, "javascript:alert(1)", "https://user@dev.sagebrush.space"]) {
    r = await request("/linux/frame", {}, env({ APP_ORIGIN: bad }));
    ok(r.status === 503 && !r.headers.has("content-security-policy"), `APP_ORIGIN ${JSON.stringify(bad)}: no frame (503, closed)`);
  }
  for (const bad of [undefined, "", "*", "wss://*.sagebrush.cloud", `${RELAY}/`, "https://relay-dev.sagebrush.cloud", "ws://relay-dev.sagebrush.cloud", `${RELAY} wss://evil.example`, `${RELAY}; script-src *`, `${RELAY}" x="`, "wss:", "wss://u@relay-dev.sagebrush.cloud"]) {
    r = await request("/linux/frame", {}, env({ RELAY_ORIGIN: bad }));
    const page = await request("/linux/", {}, env({ RELAY_ORIGIN: bad }));
    ok(r.status === 503 && !r.headers.has("content-security-policy") && page.status === 503, `RELAY_ORIGIN ${JSON.stringify(bad)}: no frame and no page (503, closed)`);
  }
  r = await request("/linux/frame.js");
  const fjs = await r.text();
  ok(r.status === 200 && r.headers.get("content-type") === "text/javascript; charset=utf-8" && fjs === withMeters(readFileSync(new URL("./src/frame-client.js", import.meta.url), "utf8")) && fjs.includes("class CodexMeter") && !fjs.includes("// @meters") && r.headers.get("cross-origin-resource-policy") === "same-origin", "/linux/frame.js: ./src/frame-client.js with the counting of what a turn used, exactly, same-origin only");
  r = await request("/linux/frame.css");
  ok(r.status === 200 && r.headers.get("content-type") === "text/css; charset=utf-8" && (await r.text()).includes("#term"), "the frame's styles");
  // (what the script asks for: only listed assets, the agents' rows matching what the guest checks)
  const UK3 = /const UK3 = "([^"]+)"/.exec(fjs)?.[1];
  const wants = [...fjs.matchAll(/A \+ (?:UK3 \+ )?"([^"]+)"/g)].map((m) => (m[0].includes("UK3") ? UK3 : "") + m[1]);
  ok(UK3 === "unkernel-0.3.0-261211-8c60aa6" && wants.length === 7 && wants.every((p) => Object.hasOwn(ASSETS, p)), "the frame asks only for listed assets (SDK 0.3.0, xterm and web links, Debian f690ed22, the two agents)", wants);
  const claude = ASSETS["agents/claude-2.1.354-linux-arm64.gz"], codex = ASSETS["agents/codex-0.177.4-linux-arm64.tgz"];
  ok(fjs.includes(`url: A + "agents/claude-2.1.354-linux-arm64.gz", gzip: true, name: "claude", size: ${claude.size}, unpacked: 350545480, sha256: "55193c39ec51dd1c4629b69717761f1ce4ff2fa1f119f8d9d99e5a23c27546ef"`), "Claude Code: the listed file, and the binary inside checked against Anthropic's manifest sha256 in the guest");
  ok(fjs.includes(`url: A + "agents/codex-0.177.4-linux-arm64.tgz", gzip: false, name: "codex.tgz", size: ${codex.size}`) && fjs.includes('integrity: "sha512-vjnkpPe0ZsQRgJSin3gjQ7pxkwXwjNKl6JCVna1aATurelz76ezktRGvjhkZY+T8GK/bGsjFiBgVAtOXt1nM1Q=="') && /sha512sum -c --quiet/.test(fjs), "Codex: the listed tarball, checked against npm's sha512 in the guest before it is unpacked");
  ok(!/fetch\(p\.url\)|MemoryFs/.test(fjs) && /mkfifo[\s\S]*sha256sum[\s\S]*dd if=[\s\S]*\[ "\$got" = "\$\{PROVIDED\.claude\.sha256\}" \] \|\| \{[^}]*exit 3; \}\n  chmod 755/.test(fjs), "a provided file is never held whole in the page; Claude Code is summed as it is written, and has its name only after the sum was right");
  ok(!/wisp\.pi0\.io|DEFAULT_WISP/.test(fjs) && /const NOWHERE = "wss:\/\/relay\.invalid\/";/.test(fjs) && (fjs.match(/servers:/g) ?? []).length === 1 && /servers: \[NOWHERE\]/.test(fjs), "the guest's network: an address that exists nowhere, which only the frame's own WebSocket turns into Sagebrush's relay; never a public proxy");
  // (Claude Code's install as it is, in a real shell with a home of its own, with a small file for the binary)
  {
    const home = mkdtempSync(join(tmpdir(), "sb-claude-install-")), src = join(home, "src"), sums = (b) => createHash("sha256").update(b).digest("hex");
    const good = Buffer.from("#!/bin/sh\necho 2.1.354\n#" + "x".repeat(3 << 20) + "\n"), bin = join(home, ".local/share/claude/versions");
    const text = /const claudeInstall = \(\) => (`set -eu[\s\S]*?\n`);/.exec(fjs)[1];
    const script = Function("CLAUDE_VERSION", "PROVIDED_AT", "PROVIDED", "RC_LINE", "return " + text)("2.1.354", src, { claude: { sha256: sums(good) } }, () => ":");
    const run = (script) => { const r = spawnSync("bash", ["-c", script], { env: { PATH: process.env.PATH, HOME: home, TMPDIR: home }, encoding: "utf8", timeout: 20000 }); return [r.status, r.stdout.trim(), r.stderr.trim(), existsSync(bin) ? readdirSync(bin).join() : "", readdirSync(home).filter((n) => n.startsWith("tmp.")).length]; };
    mkdirSync(join(src, "claude"), { recursive: true });
    writeFileSync(join(src, "claude/claude"), Buffer.concat([good.subarray(0, 2 << 20), Buffer.from("y"), good.subarray((2 << 20) + 1)]));
    let got = run(script);
    ok(got[0] === 3 && /didn't match Anthropic's sha256/.test(got[2]) && got[3] === "" && got[4] === 0, "one byte of Claude Code wrong: refused, and nothing of it is left", got);
    writeFileSync(join(src, "claude/claude"), good);
    // (the mounted file fails half way, as when the download stops: dd's own failure, everything after it as it is)
    const half = script.replace('dd if="$src" bs=1M iflag=nocache status=none |', '{ dd if="$src" bs=1M count=1 iflag=nocache status=none; false; } |');
    got = run(half);
    ok(half !== script && got[0] === 5 && got[3] === "" && got[4] === 0, "its download stopped half way: nothing is left that a later start could take for it", got);
    writeFileSync(join(bin, "2.1.354.part"), "left by a page that was closed");
    got = run(script);
    ok(got[0] === 0 && got[1] === "2.1.354" && got[3] === "2.1.354" && got[4] === 0 && sums(readFileSync(join(bin, "2.1.354"))) === sums(good), "the next start installs it whole, over what a closed page had left", got);
    rmSync(home, { recursive: true, force: true });
  }
  ok(/\n  sync\nfi\nln -sfn "\$d\/bin\/codex"/.test(/const codexInstall = \(\) => (`set -eu[\s\S]*?\n`);/.exec(fjs)[1]), "Codex's install is written to the disk before anybody is asked to sign in");
  // (the SDK's own names, of the very file that is served: a call of one it doesn't have, with "?.", does nothing and says nothing)
  {
    const sdk = JSON.parse(readFileSync(new URL("./sdk-surface.json", import.meta.url), "utf8")), code = fjs.replace(/^\s*\/\/.*$/gm, "");
    const asks = (of) => [...new Set([...code.matchAll(new RegExp(`(?<![\\w.$])(?:${of})\\??\\.([A-Za-z]\\w*)`, "g"))].map((m) => m[1]))].sort(), not = (of, has) => asks(of).filter((k) => !has.includes(k));
    ok(sdk.sha256 === ASSETS[`${UK3}/web.mjs`].sha256 && UK3 === `unkernel-${sdk.version}`, "sdk-surface.json is the served SDK's (else: gen-sdk-surface.mjs)", [sdk.version, sdk.sha256]);
    ok(["exec", "spawn", "mount", "addCommand", "sync", "stop"].every((k) => asks("vm").includes(k)) && !not("vm|machine", sdk.kernel).length && !not("uk", sdk.module).length && !not("pty", sdk.pty).length && !not("me\\.p|cx\\.p|mine\\.p", sdk.process).length,
      "what the frame asks of Linux, its terminals and programs is there in the SDK", [not("vm|machine", sdk.kernel), not("uk", sdk.module), not("pty", sdk.pty), not("me\\.p|cx\\.p|mine\\.p", sdk.process)]);
    ok(!/\b(vm|machine|pty|p)\??\.\w+\?\.\(/.test(code), "  ...and asked plainly, not with \"?.\"", /\b(vm|machine|pty|p)\??\.\w+\?\.\(.{20}/.exec(code)?.[0]);
  }
  ok(/gpu: false, gl: false/.test(fjs), "no virtio-gpu or GL renderer: the GPU files are never fetched");
  ok(!/lp-stub|lp-test|lp-mem|lp-cpus|localStorage\.getItem\("lp-/.test(fjs), "no test hooks in the frame (stub agents, memory and CPU switches)");
  // (ch: the relay's channel, a BroadcastChannel: this origin only; and the relay's socket's word to itself, a 0)
  const all = [...fjs.matchAll(/(\w+)\??\.postMessage\(([^;]*?)\);/g)].map((m) => [m[1], m[2]]).filter(([o, m]) => !(o === "port2" && m === "0")), tabs = all.filter(([o]) => o === "tabs").map((m) => m[1]), posts = all.filter(([o]) => o !== "ch" && o !== "tabs").map((m) => m[1]);
  ok(posts.length === 2 && posts.includes("{ hello: { v: V } }, APP") && posts.includes("m") && !/postMessage\([^)]*["']\*["']/.test(fjs), "two postMessage calls that leave the frame: hello to the parent at exactly APP, and the port's own; never \"*\"", posts);
  // (tabs: this origin's other open tabs, asked before a sign-in or a disk is deleted. What it says: numbers, names of what, why not; nothing of a file)
  ok(JSON.stringify(tabs) === JSON.stringify(["{ to: m.ask, me, got: true }", "{ to: m.ask, me, why, held }", "{ ask: id, what, disk }"]) && (fjs.match(/\btabs = /g) ?? []).length === 1 && fjs.includes('const tabs = new BroadcastChannel("sagebrush-linux-forget");'), "the word between this origin's tabs: a BroadcastChannel, three messages and no other", tabs);
  ok(all.length - posts.length - tabs.length === 6 && all.some(([o, m]) => o === "ch" && m === "{ drop: true }") && (fjs.match(/\bch = /g) ?? []).length === 2 && !/\bch = (?!(\(dials = )?new BroadcastChannel\()/.test(fjs) && /const DIAL = `sb-relay-\$\{crypto\.randomUUID\(\)\}`;/.test(fjs), "the others are the relay's channel, a BroadcastChannel of this origin under a name of this page's own", all);
  ok(/e\.source !== window\.parent \|\| e\.origin !== APP/.test(fjs) && /if \(port \|\|/.test(fjs) && /e\.ports\.length !== 1/.test(fjs), "the port: taken once, from the parent window at APP only, exactly one port");
  ok((fjs.match(/addEventListener\("message"/g) ?? []).length === 1, "one window message listener (the handshake)");
  const on = fjs.slice(fjs.indexOf("const ON = {"), fjs.indexOf("function onPort"));
  ok(on.length > 0 && !/\b(read|exec|shell|file|spawn)\b\s*:/.test(on) && !/vm\.(exec|spawn)/.test(on), "the page's messages: no file read, exec or shell among them");
}

// ---- production's Worker: the frame and its files only, each deployment with its own names
{
  const d = DEPLOYMENTS.prod, dv = DEPLOYMENTS.dev;
  const ask = (path, init, e = env({ APP_ORIGIN: d.app, RELAY_ORIGIN: d.relay })) => production.fetch(new Request(d.linux + path, init), e);
  r = await ask("/linux/frame");
  const pcsp = r.headers.get("content-security-policy") ?? "", text = await r.text();
  ok(r.status === 200 && pcsp === `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' ${d.app} ${d.relay}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors ${d.app}; base-uri 'none'; form-action 'none'`, "production's frame: its own app origin and its own relay in the policy", pcsp);
  ok(!/dev/.test(pcsp) && !/-dev\b|dev\./.test(text) && text.includes(`data-app="${d.app}" data-relay="${d.relay}"`), "  ...and nothing of DEV's in the policy or the page", text.slice(0, 200));
  ok(["worker", "bucket", "linux", "app", "relay"].every((k) => d[k] !== dv[k]), "production and DEV share no name: Worker, bucket, origins, relay");
  ok(d.relayByQuery === undefined && d.relayInstalls === undefined, "production's relay never takes the token in the address, nor reaches package servers");
  for (const p of ["/", "/linux", "/linux/", "/linux/app.js", "/linux/app.css", "/api/relay/token"]) ok((await ask(p)).status === 404, `production: ${p} isn't there (404)`);
  const got = { cookie };
  for (const p of Object.keys(ASSETS)) {
    const st = (await ask("/linux/assets/" + p, { method: "HEAD", headers: got })).status, none = (await ask("/linux/assets/" + p, { method: "HEAD" })).status;
    const frames = Object.hasOwn(FRAME_ASSETS, p);
    if (st !== (frames ? 200 : 404) || none !== (frames ? 401 : 404)) ok(false, `production: ${p}`, [st, none]);
  }
  ok(Object.keys(FRAME_ASSETS).length === 20 && !Object.keys(FRAME_ASSETS).some((p) => /0\.2\.0|agent-layer|08e8344/.test(p)), "production serves the frame's 20 files, with the cookie only, and none that only DEV's page uses");
  r = await production.fetch(new Request(d.linux + "/linux/session", { method: "POST", headers: { origin: d.linux, "content-type": "application/json" }, body: JSON.stringify({ pass }) }), env({ LINUX_ASSET_HMAC: randomBytes(32).toString("base64") }));
  ok(r.status === 401 && !r.headers.has("set-cookie"), "a pass signed with another deployment's key opens nothing");
}

// ---- without an exact relay (or app origin) in its settings, a deployment is closed: every route of it, in either Worker
{
  const d = DEPLOYMENTS.prod, dv = DEPLOYMENTS.dev, file = "/linux/assets/xterm-6.0.0/xterm.mjs", got = { cookie };
  const routes = (site) => [
    ["the frame", "/linux/frame"], ["the frame, HEAD", "/linux/frame", { method: "HEAD" }], ["its script", "/linux/frame.js"], ["its styles", "/linux/frame.css"],
    ["a session for a valid pass", "/linux/session", { method: "POST", headers: { origin: site, "content-type": "application/json" }, body: JSON.stringify({ pass }) }],
    ["a file", file, { headers: got }], ["a file, HEAD", file, { method: "HEAD", headers: got }], ["a range of it", file, { headers: { ...got, range: "bytes=0-9" } }],
    ["the page", "/linux/"], ["the page's address without its slash", "/linux"], ["its script", "/linux/app.js"], ["its styles", "/linux/app.css"], ["an address that isn't there", "/linux/x"],
  ];
  const unset = Symbol("unset");
  for (const [name, w, dep] of [["production", production, d], ["DEV", worker, dv]]) {
    const good = { APP_ORIGIN: dep.app, RELAY_ORIGIN: dep.relay };
    const ask = async (over) => {
      const e = env({ ...good, ...over }), all = [];
      for (const k of Object.keys(over)) if (over[k] === unset) delete e[k];
      asked.length = 0;
      for (const [what, path, init] of routes(dep.linux)) { const r = await w.fetch(new Request(dep.linux + path, init), e); all.push([what, r.status, r.headers.has("set-cookie"), r.headers.get("cache-control"), await r.text()]); }
      return all;
    };
    const open = await ask({});
    ok(open.slice(0, 8).map((a) => a[1]).join() === "200,200,200,200,204,200,200,206" && open[4][2] && asked.length > 0, `${name}, its settings right: the frame, a session, files (what is refused below)`, open.map((a) => a.slice(0, 3)));
    for (const [what, over] of [["RELAY_ORIGIN unset", { RELAY_ORIGIN: unset }], ...["", "not an origin", `${dep.relay}/`, `${dep.relay} wss://evil.example`, "wss://*.sagebrush.space", dep.relay.replace("wss:", "https:")].map((v) => [`RELAY_ORIGIN ${JSON.stringify(v)}`, { RELAY_ORIGIN: v }]),
      ["APP_ORIGIN unset", { APP_ORIGIN: unset }], ["APP_ORIGIN \"*\"", { APP_ORIGIN: "*" }]]) {
      const shut = await ask(over);
      ok(shut.every(([what, status, cookie, cache, body]) => status === 503 && !cookie && cache === "no-store" && body === (/HEAD/.test(what) ? "" : "unavailable\n")) && asked.length === 0, `${name}, ${what}: every route 503, no cookie, the bucket never read`, [shut.filter((a) => a[1] !== 503 || a[2]).map((a) => a.slice(0, 3)), asked]);
    }
  }
}

// ---- its script
r = await request("/linux/app.js");
const js = r ? await r.text() : "";
ok(r?.status === 200 && r.headers.get("content-type") === "text/javascript; charset=utf-8" && js === readFileSync(new URL("./src/linux-client.js", import.meta.url), "utf8"), "/linux/app.js: ./src/linux-client.js, exactly, as JavaScript");
const used = [...js.matchAll(/A \+ "([^"]+)"/g)].map((m) => m[1]);
ok(used.length === 4 && used.every((p) => Object.hasOwn(ASSETS, p)), "the script asks only for listed assets (the SDK, xterm, the Debian image)", used);
ok(!/console\.log|textContent = [^;]*token\b|window\.opener|postMessage|addEventListener\(["']message/.test(js), "no token display, opener or message channel");
{
  // (#1669: claude and codex say plainly they aren't here yet, installed as root before the console is connected)
  const notices = /const NOTICES = (`[^`]*`);/.exec(js), script = notices ? (0, eval)(notices[1]) : "";
  ok(/^for t in claude codex; do printf '#!\/bin\/sh\\n/.test(script) && script.includes("> /usr/local/bin/$t && chmod 755 /usr/local/bin/$t") && script.includes("is not available in this tab yet") && script.includes("exit 127\\n"), "claude and codex: a notice in /usr/local/bin (before the image's installers on PATH), exit 127", script);
  const at = js.indexOf('vm.exec("sh", ["-c", NOTICES], { user: "root" })');
  ok(at > 0 && at < js.indexOf("vm.output.getReader()"), "installed as root, before the console reaches the terminal");
}
{
  // (the persistent disk: the SDK's data disk, one tab at a time, saved often and on hide, and an erase before a start only)
  ok(/disks: \[\{ kind: "data", template: "bundled", mode: mine \? "persistent" : "snapshot" \}\]/.test(js), "the disk: the SDK's bundled data disk, persistent in the tab that holds it, a copy in memory in any other");
  ok(/navigator\.locks\.request\(DISK_LOCK, \{ ifAvailable: true \}/.test(js) && /held \?\?= new Promise/.test(js) && js.indexOf("const mine = await holdDisk()") < js.indexOf("uk.createKernel("), "one tab at a time: a Web Lock, asked for once (locks aren't reentrant), before the kernel opens the disk");
  ok(/setInterval\(save, 15000\)/.test(js) && /visibilityState === "hidden"\) save\(\)/.test(js) && /addEventListener\("pagehide", save\)/.test(js) && /vm\.sync\(/.test(js), "saved every 15 s, and when the tab is hidden or closed");
  const erase = js.slice(js.indexOf('$("erase")'));
  ok(/if \(started\) return say\(/.test(erase) && /\n  if \(!confirm\("[^"]+"\)\) return;\n/.test(erase) && erase.indexOf("if (!confirm(") < erase.indexOf("resetDataDisk") && erase.indexOf("holdDisk()") < erase.indexOf("resetDataDisk"), "erase: only before Linux starts, after a confirm, and only by the tab that holds the disk");
  ok(/DataDiskFormatError/.test(js) && /Erase my Linux disk/.test(js), "a disk from another version: says so, and how to start again (nothing is erased by itself)");
}

// ---- Start and Erase never overlap (the real script in a stand-in page: a lock the test grants, an SDK whose kernel start
//      and disk reset take time and record when they run)
{
  const vmod = await import("node:vm");
  function page(status = 204) {
    const auth = [], timers = [];
    const handlers = {}, els = {}, events = [];
    let grant;
    const el = (id) => (els[id] ??= { id, disabled: false, textContent: "", style: {}, addEventListener: (n, f) => (handlers[`${id}:${n}`] = f), getBoundingClientRect: () => ({ width: 800, height: 400 }), append() {}, remove() {} });
    const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
    const machine = { sync: async () => true, exec: async () => ({}), output: { getReader: () => ({ read: async () => ({ done: true }) }) }, write() {}, resize() {}, exited: new Promise(() => {}) };
    const uk = {
      checkSupport: async () => ({ ok: true, problems: [] }),
      createKernel: async () => { events.push("create-start"); await tick(); events.push("create-end"); return machine; },
      resetDataDisk: async () => { events.push("reset-start"); await tick(); events.push("reset-end"); },
    };
    let keys = null, selected = false;
    class Terminal { cols = 80; rows = 24; open() {} resize() {} onData() {} onResize() {} focus() {} write() {} attachCustomKeyEventHandler(f) { keys = f; } hasSelection() { return selected; } }
    const ctx = vmod.createContext({
      URL, console, setTimeout() {},
      WebSocket: class {
        constructor(url) {
          queueMicrotask(() => url.endsWith("?t=a.1.b") ? this.onmessage({ data: [3] }) : this.onerror());
        }
        close() {}
      },
      location: { href: SITE + "/linux/" },
      document: { getElementById: el, createElement: () => el("probe"), head: { append(css) { auth.push(css.href); css.onload(); } }, body: { append() {} }, visibilityState: "visible" },
      navigator: { locks: { request: (n, o, f) => { grant = () => f({ name: n }); return new Promise(() => {}); } }, storage: { persist: async () => true } },
      fetch: async (url, init) => {
        if (url === "/linux/session") {
          auth.push(init.method === "POST" && init.headers["content-type"] === "application/json" && init.body === JSON.stringify({ pass }) ? "session" : "unexpected");
          return { ok: status === 204, status };
        }
        auth.push(url === "https://dev.sagebrush.space/api/relay/token" && init.method === "POST" && init.credentials === "include" ? "token" : "unexpected");
        return { ok: true, status: 200, json: async () => ({ pass, token: "a.1.b", expires: 1, relay: "wss://relay-dev.sagebrush.cloud/" }) };
      },
      performance: { now: () => 0 }, setInterval(f, ms) { if (ms === 300000) timers.push(f); }, addEventListener() {}, confirm: () => true,
      __sdk: async () => { auth.push("sdk"); return uk; }, __xterm: async () => { auth.push("terminal"); return { Terminal }; },
    });
    // (the script's two dynamic imports, of the SDK and xterm, stood in for)
    vmod.runInContext(js.replaceAll("import(SDK)", "__sdk()").replaceAll("import(XTERM)", "__xterm()"), ctx);
    const click = (id) => handlers[`${id}:click`]();
    const overlap = () => { let inReset = false, inCreate = false; for (const e of events) { if (e === "reset-start") { if (inCreate) return true; inReset = true; } if (e === "reset-end") inReset = false; if (e === "create-start") { if (inReset) return true; inCreate = true; } if (e === "create-end") inCreate = false; } return false; };
    return { auth, timers, click, events, el, grant: () => grant?.(), tick, overlap, started: () => vmod.runInContext("started", ctx), keys: () => keys, select: (b) => { selected = b; } };
  }
  const probe = page();
  await probe.click("check-relay");
  const check = JSON.parse(probe.el("check").textContent);
  ok(probe.auth.join() === "token,session" && check.relay === "accepted" && check.forgedSignature === "refused", "Check the relay uses the dev token");
  const denied = page(401);
  await denied.click("start");
  ok(denied.auth.join() === "token,session" && !denied.timers.length, "no asset before a successful session");
  // Erase, then Start while Erase waits for the lock
  let p = page();
  const e1 = p.click("erase"), s1 = p.click("start");
  await p.tick(5);
  ok(p.el("start").disabled && p.el("erase").disabled, "while Erase waits for the lock: both buttons disabled");
  p.grant(); await Promise.all([e1, s1]); await p.tick(60);
  ok(p.auth.join() === "token,session,sdk", "Erase authenticates before importing the SDK");
  ok(!p.overlap() && p.events.join() === "reset-start,reset-end" && !p.started(), "Erase, then Start during it: the reset runs alone; that Start never begins", p.events);
  ok(!p.el("start").disabled && !p.el("erase").disabled, "  ...and both buttons come back after it");
  const s2 = p.click("start"); await p.tick(5); await s2; await p.tick(60);
  ok(p.events.join() === "reset-start,reset-end,create-start,create-end" && p.started() && p.el("start").disabled, "  ...a Start after it runs (the lock already held: asked for once)", p.events);
  // Start, then Erase while Start waits for the lock
  p = page();
  const s3 = p.click("start"); await p.tick(5);
  const e3 = p.click("erase"); await p.tick(5);
  p.grant(); await Promise.all([s3, e3]); await p.tick(60);
  ok(!p.overlap() && p.events.join() === "create-start,create-end" && p.started(), "Start, then Erase during it: the kernel starts alone; that Erase never touches the disk", p.events);
  await p.click("erase");
  ok(!p.events.includes("reset-start") && /Reload this page first/.test(p.el("status").textContent), "  ...and Erase while Linux runs says to reload first, touching nothing");
  ok(p.auth.join() === "token,session,sdk,/linux/assets/xterm-6.0.0/xterm.css,terminal", "Start gets a credentialed token and session before SDK, styles or xterm");
  await p.timers[0]?.();
  ok(p.timers.length === 1 && p.auth.slice(-2).join() === "token,session" && p.events.length === 2, "one five-minute refresh repeats only the token and session");
  // the terminal's copy and paste keys, as CoCalc's (connected-terminal.ts initKeyHandler): true, xterm takes the key
  // (^C to Linux); false, the browser's copy or paste
  const k = p.keys(), key = (key, o = {}) => k({ type: "keydown", key, ctrlKey: false, metaKey: false, ...o });
  ok(typeof k === "function", "the terminal has a key handler", typeof k);
  if (typeof k === "function") {
    p.select(false);
    ok(key("c", { ctrlKey: true }) === true && key("c", { metaKey: true }) === true, "  Ctrl+C (Cmd+C) with nothing selected: xterm's, ^C to Linux");
    p.select(true);
    ok(key("c", { ctrlKey: true }) === false && key("C", { ctrlKey: true }) === false && key("c", { metaKey: true }) === false, "  ...with text selected: the browser's copy, no interrupt");
    ok(key("c") === true && k({ type: "keyup", key: "c", ctrlKey: true }) === true, "  ...a plain c, and a key's keyup, are xterm's as always");
    p.select(false);
    ok(key("v", { ctrlKey: true }) === false && key("v", { metaKey: true }) === false, "  Ctrl+V (Cmd+V): the browser's paste, never a ^V");
    ok(key("V", { ctrlKey: true }) === false && key("V", { metaKey: true }) === false, "  ...with Caps Lock on (the key \"V\"): the browser's paste too");
    ok(key("d", { ctrlKey: true }) === true && key("z", { ctrlKey: true }) === true, "  other Ctrl keys (Ctrl+D, Ctrl+Z): xterm's, to Linux");
  }
}

// ---- the assets: the allow list, the bucket's keys, Range
ok(Object.keys(ASSETS).length === 28 && Object.entries(ASSETS).every(([p, a]) => /^[a-z0-9._-]+(\/[a-z0-9._-]+)*$/i.test(p) && /^[0-9a-f]{64}$/.test(a.sha256) && a.size > 0), "28 listed assets (11 for /linux/, 17 for /linux/frame), each a plain path with a size and a sha256");
ok(Object.keys(ASSETS).filter((p) => p.startsWith("unkernel-")).every((p) => p.startsWith("unkernel-0.2.0-261123-8f039c5/") || p.startsWith("unkernel-0.3.0-261211-8c60aa6/")) && ["0.2.0-261123-8f039c5", "0.3.0-261211-8c60aa6"].every((v) => Object.hasOwn(ASSETS, `unkernel-${v}/_chunks/core.mjs`) && Object.hasOwn(ASSETS, `unkernel-${v}/unkernel.wasm`)), "each SDK's own relative imports (./_chunks/core.mjs, ./unkernel.wasm) are listed beside it: two pinned versions, /linux/'s and the frame's");
ok(["0.2.0-261123-8f039c5", "0.3.0-261211-8c60aa6"].every((v) => ["LICENSE", "LICENSE-MIT"].every((f) => Object.hasOwn(ASSETS, `unkernel-${v}/${f}`))) && Object.hasOwn(ASSETS, "xterm-6.0.0/LICENSE") && Object.hasOwn(ASSETS, "xterm-addon-web-links-0.12.0/LICENSE"), "the licenses go with them (the kernel's GPL-2.0, the SDK's, xterm's and its addon's MIT)");
{
  // (the frame's SDK: every file its web build can name beside it (./_chunks/*.mjs, the wasm, the GPU files), and its
  //  Debian image as its distros.json names it)
  const U3 = "unkernel-0.3.0-261211-8c60aa6/";
  ok(["web.mjs", "_chunks/core.mjs", "_chunks/client.mjs", "_chunks/vk-host.mjs", "_chunks/vk-shader.mjs", "unkernel.wasm", "kwvk-naga.wasm", "virgl.mjs", "virgl.wasm", "distros.json"].every((f) => Object.hasOwn(ASSETS, U3 + f)), "the frame's SDK, 0.3.0-261211-8c60aa6: web.mjs and every file it names beside it");
  ok(ASSETS["debian-13.7-f690ed220a14dcec.erofs"]?.size === 77791232 && ASSETS["debian-13.7-f690ed220a14dcec.erofs"].sha256 === "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78", "its Debian image (abi 7): the size and sha256 its distros.json gives");
  // (each row's type exactly as its object was uploaded: .mjs text/javascript, .wasm application/wasm, .json
  //  application/json, LICENSE text/plain, .gz and .tgz application/gzip, .erofs application/octet-stream)
  const TYPE = (p) => /\.mjs$/.test(p) ? "text/javascript" : /\.wasm$/.test(p) ? "application/wasm" : /\.json$/.test(p) ? "application/json" : /\/LICENSE(-MIT)?$/.test(p) ? "text/plain" : /\.t?gz$/.test(p) ? "application/gzip" : /\.erofs$/.test(p) ? "application/octet-stream" : null;
  const frameRows = Object.keys(ASSETS).filter((p) => p.startsWith(U3) || p.startsWith("xterm-addon-web-links-0.12.0/") || p.startsWith("agents/") || p === "debian-13.7-f690ed220a14dcec.erofs");
  ok(frameRows.length === 17 && frameRows.every((p) => ASSETS[p].type === TYPE(p)), "the frame's 17 rows: each type exactly its R2 object's", frameRows.map((p) => [p, ASSETS[p].type]));
  ok(keyOf("agents/claude-2.1.354-linux-arm64.gz") === "agents--claude-2.1.354-linux-arm64.gz" && ASSETS["agents/claude-2.1.354-linux-arm64.gz"].type === "application/gzip", "the agents' keys in the bucket: agents--<file>");
}
ok(keyOf("unkernel-0.2.0-261123-8f039c5/_chunks/core.mjs") === "unkernel-0.2.0-261123-8f039c5--_chunks--core.mjs", "the bucket's key: the path, \"/\" as \"--\"");
ok(!Object.keys(ASSETS).some((p) => /alpine|node\.mjs|cli\.mjs|unkernel[^/]*\.tgz$/.test(p)), "no Alpine image, Node or CLI entry, nor the unkernel package itself is served");
ok(!Object.keys(ASSETS).some((p) => p.startsWith("unkernel-0.2.0") && /virgl|kwvk|vk-/.test(p)), "/linux/'s SDK has no GPU files listed");
{
  const client = readFileSync(new URL("./src/linux-client.js", import.meta.url), "utf8");
  ok(/gpu: false,/.test(client) && /gl: false,/.test(client), "the kernel gets no virtio-gpu device and no GL renderer (the page loads no virgl code)");
  ok(/memoryMiB: 2048,/.test(client), "a 2 GiB guest (unkernel#14, snapshot past 1 GiB, is fixed in this version)");
}
asked.length = 0;
r = await run(X);
let body = r ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array();
ok(r?.status === 200 && body.length === XS && r.headers.get("content-length") === String(XS) && r.headers.get("content-type") === "text/javascript; charset=utf-8" && r.headers.get("accept-ranges") === "bytes", "a whole asset: 200, its size and type, ranges accepted");
ok(r?.headers.get("cache-control") === "private, max-age=31536000, immutable" && r?.headers.get("cross-origin-resource-policy") === "same-origin" && r?.headers.get("etag") === `"e-xterm-6.0.0--xterm.mjs"`, "cached privately and for good (its name is its version), same-origin only, with the bucket's etag");
ok(asked.some(([op, k]) => op === "get" && k === "xterm-6.0.0--xterm.mjs"), "read from the bucket by its key", asked);
for (const [h, s, e] of [["bytes=0-9", 0, 9], ["bytes=100-", 100, XS - 1], ["bytes=-5", XS - 5, XS - 1], [`bytes=10-${XS + 50}`, 10, XS - 1]]) {
  r = await run(X, { headers: { range: h } });
  body = r ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array();
  ok(r?.status === 206 && r.headers.get("content-range") === `bytes ${s}-${e}/${XS}` && body.length === e - s + 1 && body[0] === s % 251, `${h}: 206, bytes ${s}-${e}`, { status: r?.status, cr: r?.headers.get("content-range"), n: body.length });
}
for (const h of [`bytes=${XS}-`, "bytes=9-3", "bytes=0-1,4-5", "bytes=-0", "bytes=-", "items=0-1", "bytes=a-b"]) {
  r = await run(X, { headers: { range: h } });
  ok(r?.status === 416 && r.headers.get("content-range") === `bytes */${XS}`, `${h}: 416`, r?.status);
}
r = await run(X, { method: "HEAD", headers: { range: "bytes=0-99" } });
ok(r?.status === 206 && (await r.text()) === "" && r.headers.get("content-length") === "100", "HEAD with a range: 206, its length, no body");
const D = "debian-13.7-08e8344aae97.erofs";
asked.length = 0;
r = await run("/linux/assets/" + D, { headers: { range: "bytes=4096-8191" } });
ok(r?.status === 206 && r.headers.get("content-range") === `bytes 4096-8191/${ASSETS[D].size}` && asked.some(([op, k, rg]) => op === "get" && k === D && rg?.offset === 4096 && rg?.length === 4096), "the Debian image, one block of it: the bucket reads only that range");
{
  // (the agent layer: exactly the reproducible build's file, read lazily one 256 KiB block at a time, only under
  //  /linux/assets/; the superseded build is not listed)
  const L = "agent-layer-c25881de02135642.ext4";
  const expected = JSON.parse(readFileSync(new URL("../site/agent-layer/expected.json", import.meta.url), "utf8"));
  ok(ASSETS[L] && expected.image === L && ASSETS[L].sha256 === expected.sha256 && ASSETS[L].size === expected.size && ASSETS[L].size === 268435456 && ASSETS[L].type === "application/octet-stream", "the agent layer is listed as the build's expected.json says: its name, sha256 and size", { listed: ASSETS[L], expected });
  asked.length = 0;
  r = await run("/linux/assets/" + L, { headers: { range: "bytes=262144-524287" } });
  ok(r?.status === 206 && r.headers.get("content-range") === `bytes 262144-524287/268435456` && r.headers.get("content-type") === "application/octet-stream" && asked.some(([op, k, rg]) => op === "get" && k === keyOf(L) && rg?.offset === 262144 && rg?.length === 262144), "the agent layer, its second 256 KiB block: 206, and the bucket reads only that range");
  for (const p of ["/linux/" + L, "/linux/assets/agent-layer-c6619ca5fedf4953.ext4", "/linux/assets/" + L + ".sha256"]) {
    r = await run(p);
    ok(r?.status === 404, `${p}: 404 (only the listed name, under /linux/assets/)`, r?.status);
  }
}
r = await run(X, {}, env({ LINUX_ASSETS: bucket({ "xterm-6.0.0--xterm.mjs": { size: XS + 1, httpEtag: "x" } }) }));
ok(r?.status === 502, "an object of another size than listed: 502, never served");
r = await run(X, {}, env({ LINUX_ASSETS: bucket({ "xterm-6.0.0--xterm.mjs": null }) }));
ok(r?.status === 502, "a listed object missing from the bucket: 502");

const changed = bucket();
const read = changed.get;
changed.get = async (...args) => ({ ...await read(...args), size: XS + 1 });
for (const headers of [{}, { range: "bytes=1-3" }]) {
  r = await run(X, { headers }, { ...bindings, LINUX_ASSETS: changed });
  ok(r.status === 502, "object size changed between HEAD and GET: never served");
}
const config = readFileSync(new URL("./cloudflare.config.ts", import.meta.url), "utf8");
// (its values, evaluated for each mode: test-copy-assets.mjs)
ok(config.includes("LINUX_ASSET_HMAC: bindings.secret()") && !/RELAY_HMAC|\bassets:/.test(config) && (config.match(/bindings\.secret\(/g) ?? []).length === 1, "one secret, the asset key: no site assets, no relay key");

Date.now = clock;
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
