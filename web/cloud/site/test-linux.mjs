// ci: web-sync.11 order=50 runner=bun
// /linux/ (web/cloud/site/src/linux.ts), DEV only: Linux in a tab, for the relay's people. Its page's policy is core's page
// policy, framed by nobody, with exactly the relay's origin added to connect-src (#197), and the site-wide policy keeps
// none; the gate (relayAccess, ./src/relay-token.ts) before every page, script and asset; the asset allow list, with
// Range, from a stand-in bucket; and statically, that only the DEV entry and config have it. The session and the
// verified email are stubs (the gate's own checks are test-relay-token.mjs's).
//   bun web/cloud/site/test-linux.mjs     (core overlaid: scripts/with-core.sh, for ../csp-policy.mts)
import { readFileSync } from "node:fs";
const { handleLinux, ASSETS, keyOf, linuxPolicy } = await import("./src/linux.ts");
const { pagePolicy } = await import("../../csp-policy.mts");

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined && !c ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };

const SITE = "https://dev.sagebrush.test";
const ALICE = "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a";
const RELAY = "wss://relay-dev.sagebrush.cloud";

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
const env = (over = {}) => ({ RELAY_HMAC: "x".repeat(44), RELAY_EMAIL_DOMAIN: "example.com", LINUX_ASSETS: bucket(), ...over });
const as = (who, email = "someone@example.com") => ({ sessionOf: async () => (who ? { id: who, session: "s" } : null), emailOf: async () => email });
const get = (path, init = {}) => new Request(SITE + path, init);
const run = (path, init, e = env(), deps = as(ALICE)) => handleLinux(get(path, init), e, undefined, deps);

// ---- the page script's module is fresh: exactly ./src/linux-client.js, as gen-linux-client.mjs writes it
const { render } = await import("./gen-linux-client.mjs");
ok(readFileSync(new URL("./src/linux-client.gen.ts", import.meta.url), "utf8") === render(readFileSync(new URL("./src/linux-client.js", import.meta.url), "utf8")), "src/linux-client.gen.ts is fresh (node web/cloud/site/gen-linux-client.mjs)");

// ---- the route exists only where it's configured
ok((await run("/linuxx/")) === null && (await run("/api/linux")) === null, "another path: not this route (null)");
for (const k of ["LINUX_ASSETS", "RELAY_HMAC", "RELAY_EMAIL_DOMAIN"]) ok((await run("/linux/", {}, env({ [k]: undefined }))) === null, `${k} unset: no route (null, the site's 404)`);
let r = await run("/linux/", { method: "POST" });
ok(r?.status === 405 && r.headers.get("allow") === "GET, HEAD", "POST: 405");
r = await run("/linux");
ok(r?.status === 308 && r.headers.get("location") === "/linux/", "/linux: 308 to /linux/");
for (const p of ["/linux/x", "/linux/assets/", "/linux/assets/nope.mjs", "/linux/assets/xterm-6.0.0/../LICENSE", "/linux/assets/xterm-6.0.0--xterm.mjs", "/linux/assets/__proto__"]) {
  r = await run(p);
  ok(r?.status === 404, `${p}: 404 (not listed)`, r?.status);
}

// ---- the gate: before the page, its script and every asset
for (const p of ["/linux/", "/linux/app.js", "/linux/assets/xterm-6.0.0/xterm.mjs"]) {
  ok((await run(p, {}, env(), as(null)))?.status === 401, `${p}: signed out, 401`);
  ok((await run(p, {}, env(), as(ALICE, null)))?.status === 403, `${p}: no verified email, 403`);
  ok((await run(p, {}, env(), as(ALICE, "someone@evil-example.com")))?.status === 403, `${p}: another domain, 403`);
}
asked.length = 0;
await run("/linux/assets/xterm-6.0.0/xterm.mjs", {}, env(), as(null));
ok(asked.length === 0, "a refused asset never touches the bucket");

// ---- the page and its policy
r = await run("/linux/");
const html = r ? await r.text() : "";
const csp = r?.headers.get("content-security-policy") ?? "";
const dir = (p) => Object.fromEntries(p.split(";").map((d) => d.trim()).filter(Boolean).map((d) => [d.split(/\s+/)[0], d]));
const mine = dir(csp), core = dir(pagePolicy([], "'none'"));
ok(r?.status === 200 && r.headers.get("content-type") === "text/html; charset=utf-8" && r.headers.get("cache-control") === "no-store", "/linux/: 200, HTML, never cached");
ok(mine["connect-src"] === "connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:* wss://relay-dev.sagebrush.cloud", "its connect-src: core's page policy's, plus exactly the relay's origin", mine["connect-src"]);
ok(Object.keys(mine).length === Object.keys(core).length && Object.entries(core).every(([k, v]) => k === "connect-src" || mine[k] === v), "every other directive: exactly core's page policy (framed by nobody)", csp);
ok(csp === linuxPolicy() && (csp.match(/wss:/g) ?? []).length === 1, "the policy is linuxPolicy(), one wss: source only");
ok(!pagePolicy().includes(RELAY) && !pagePolicy([], "'none'").includes("wss:"), "the site-wide page policy (static pages, production) has no relay and no wss:");
ok(r?.headers.get("cross-origin-opener-policy") === "same-origin" && r?.headers.get("cross-origin-embedder-policy") === "require-corp", "cross-origin isolated (COOP same-origin, COEP require-corp)");
ok(r?.headers.get("x-frame-options") === "DENY" && r?.headers.get("x-robots-tag") === "noindex, nofollow", "never framed, never indexed");
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
ok(scripts.length === 1 && /src="\/linux\/app\.js"/.test(scripts[0][1]) && scripts[0][2].trim() === "", "one script, /linux/app.js, from this origin: nothing inline", scripts.map((s) => s[0]));
ok(!/\son[a-z]+=/i.test(html), "no inline event handlers");
ok(!/apt-get/.test(html) && /git clone https:\/\/github\.com\/…/.test(html) && /pip install …/.test(html), "the directions: git clone or pip install, and no apt-get step (commands install themselves, #1668)");
ok(/kept in this browser, on this computer, between visits/.test(html) && /<button id="erase">Erase my Linux disk<\/button>/.test(html) && !/fresh machine/.test(html), "the directions: files are kept in this browser; an erase button");
r = await run("/linux/", { method: "HEAD" });
ok(r?.status === 200 && (await r.text()) === "" && r.headers.get("content-security-policy") === csp, "HEAD /linux/: the same headers, no body");

// ---- its script
r = await run("/linux/app.js");
const js = r ? await r.text() : "";
ok(r?.status === 200 && r.headers.get("content-type") === "text/javascript; charset=utf-8" && js === readFileSync(new URL("./src/linux-client.js", import.meta.url), "utf8"), "/linux/app.js: ./src/linux-client.js, exactly, as JavaScript");
const used = [...js.matchAll(/A \+ "([^"]+)"/g)].map((m) => m[1]);
ok(used.length === 3 && used.every((p) => Object.hasOwn(ASSETS, p)), "the script asks only for listed assets (the SDK, xterm, the Debian image)", used);
ok(/fetch\("\/api\/relay\/token", \{ method: "POST" \}\)/.test(js) && !/console\.log|textContent = [^;]*token\b/.test(js.replace(/\$\("check"\)\.textContent = JSON\.stringify\(out\)/, "")), "it takes its token from POST /api/relay/token, and never shows it");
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
  function page() {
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
      URL, console, setTimeout, location: { href: "https://example.test/linux/" },
      document: { getElementById: el, createElement: () => el("probe"), body: { append() {} }, visibilityState: "visible" },
      navigator: { locks: { request: (n, o, f) => { grant = () => f({ name: n }); return new Promise(() => {}); } }, storage: { persist: async () => true } },
      fetch: async () => ({ ok: true, status: 200, json: async () => ({ token: "a.1.b", expires: 1, relay: "wss://example.test/" }) }),
      performance: { now: () => 0 }, setInterval() {}, addEventListener() {}, confirm: () => true,
      __sdk: async () => uk, __xterm: async () => ({ Terminal }),
    });
    // (the script's two dynamic imports, of the SDK and xterm, stood in for)
    vmod.runInContext(js.replaceAll("import(SDK)", "__sdk()").replaceAll("import(XTERM)", "__xterm()"), ctx);
    const click = (id) => handlers[`${id}:click`]();
    const overlap = () => { let inReset = false, inCreate = false; for (const e of events) { if (e === "reset-start") { if (inCreate) return true; inReset = true; } if (e === "reset-end") inReset = false; if (e === "create-start") { if (inReset) return true; inCreate = true; } if (e === "create-end") inCreate = false; } return false; };
    return { click, events, el, grant: () => grant?.(), tick, overlap, started: () => vmod.runInContext("started", ctx), keys: () => keys, select: (b) => { selected = b; } };
  }
  // Erase, then Start while Erase waits for the lock
  let p = page();
  const e1 = p.click("erase"), s1 = p.click("start");
  await p.tick(5);
  ok(p.el("start").disabled && p.el("erase").disabled, "while Erase waits for the lock: both buttons disabled");
  p.grant(); await Promise.all([e1, s1]); await p.tick(60);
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
ok(Object.keys(ASSETS).length === 11 && Object.entries(ASSETS).every(([p, a]) => /^[a-z0-9._-]+(\/[a-z0-9._-]+)*$/i.test(p) && /^[0-9a-f]{64}$/.test(a.sha256) && a.size > 0), "11 listed assets (the agent layer the 11th), each a plain path with a size and a sha256");
ok(Object.keys(ASSETS).filter((p) => p.startsWith("unkernel-")).every((p) => p.startsWith("unkernel-0.2.0-261123-8f039c5/")) && Object.hasOwn(ASSETS, "unkernel-0.2.0-261123-8f039c5/_chunks/core.mjs") && Object.hasOwn(ASSETS, "unkernel-0.2.0-261123-8f039c5/unkernel.wasm"), "the SDK's own relative imports (./_chunks/core.mjs, ./unkernel.wasm) are listed beside it, one pinned version");
ok(["LICENSE", "LICENSE-MIT"].every((f) => Object.hasOwn(ASSETS, `unkernel-0.2.0-261123-8f039c5/${f}`)) && Object.hasOwn(ASSETS, "xterm-6.0.0/LICENSE"), "the licenses go with them (the kernel's GPL-2.0, the SDK's and xterm's MIT)");
ok(keyOf("unkernel-0.2.0-261123-8f039c5/_chunks/core.mjs") === "unkernel-0.2.0-261123-8f039c5--_chunks--core.mjs", "the bucket's key: the path, \"/\" as \"--\"");
ok(!Object.keys(ASSETS).some((p) => /virgl|alpine|node\.mjs|cli\.mjs|\.tgz$/.test(p)), "no GPU renderer (virgl), Alpine image, Node or CLI entry, nor the package itself is served");
{
  const client = readFileSync(new URL("./src/linux-client.js", import.meta.url), "utf8");
  ok(/gpu: false,/.test(client) && /gl: false,/.test(client), "the kernel gets no virtio-gpu device and no GL renderer (the page loads no virgl code)");
  ok(/memoryMiB: 2048,/.test(client), "a 2 GiB guest (unkernel#14, snapshot past 1 GiB, is fixed in this version)");
}
const X = "/linux/assets/xterm-6.0.0/xterm.mjs", XS = ASSETS["xterm-6.0.0/xterm.mjs"].size;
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
  const expected = JSON.parse(readFileSync(new URL("./agent-layer/expected.json", import.meta.url), "utf8"));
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

// ---- only DEV has it
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
ok(/handleLinux\(request/.test(src("./src/dev.ts")), "the DEV entry (src/dev.ts) answers /linux/");
for (const p of ["./src/index.ts", "./src/prod.ts"]) ok(!/linux/i.test(src(p)), `${p.slice(6)} never imports it (production has no route)`);
const config = src("./cloudflare.config.ts");
const prodAt = config.search(/\n\s+: \{\n/), prodPart = config.slice(prodAt);
ok(prodAt > config.indexOf("LINUX_ASSETS") && /LINUX_ASSETS: bindings\.r2\(\{ name: "sagebrush-linux-dev" \}\)/.test(config), "the DEV config binds LINUX_ASSETS to the private bucket sagebrush-linux-dev");
ok(!/LINUX_ASSETS|sagebrush-linux/.test(prodPart), "the production config binds no LINUX_ASSETS");

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
