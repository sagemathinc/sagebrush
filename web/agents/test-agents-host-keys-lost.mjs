// ci: web-runner-sync.1 order=63 runner=bun chrome
// A browser that doesn't give an X25519 key back from IndexedDB (../workspace/lost-x25519.mjs makes one) keeps its hosts
// all the same, on the Agents page as a person uses it, in headless Chromium against assembled hosts:
//   HL-1  paired by a link, a chat there; after a reload connected with the key the host knows, and no new link
//   HL-2  two hosts, a key for each, both there after a reload; and in a second tab
//   HL-3  Forget this host, and a browser removed by its host: a new link pairs it with a new key
//   HL-4  Sign out, here and in another tab: no hosts, and no key is left
//   HL-5  a kept key that can't be read any more: the page says to pair it again, asks the host with no other key, and
//         leaves what's kept as it is; a new link pairs it
//   HL-6  a browser that does give its keys back: they are kept as they always were
// Each part has its own browser and hosts, and they run side by side.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-keys-lost.mjs [1 2 3 4 5 6]
import "../own-home.mjs";
import { join } from "node:path";
import { check, spawnTracked, tempHome } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { startServe } from "../test-port.mjs";
import { LOST_X25519 } from "../workspace/lost-x25519.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-host-keys-lost"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = tempHome("sb-agents-hlost-"), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
// (the kit ends the server and removes the folder, also when the suite is stopped)
const port = await startServe(() => spawnTracked("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] })).port;

const J = JSON.stringify, DB = "sagebrush-host-device-v1", DLG = `document.querySelector("dialog.sb-hosts-dlg[open]")`, PAGE = `document.querySelector("dialog.host-page-dlg[open]")`;
const head = (name) => `[...document.querySelectorAll("#threads .thost")].find((x) => x.querySelector(".thost-name").textContent.includes(${J(name)}))`;
const on = (name) => `!!${head(name)}?.querySelector(".conn.on")`;
/** in the page: \`use(store)\` in the keys' database, which isn't made for it; undefined where there is none, and only then */
const inKeys = (mode, use) => `new Promise((r, no) => {
  const q = indexedDB.open(${J(DB)}); let none = false;
  q.onupgradeneeded = (e) => { none = e.oldVersion === 0; q.transaction.abort(); }; q.onblocked = () => no(new Error("the keys' database is blocked"));
  q.onerror = (e) => { e.preventDefault(); if (none) r(undefined); else no(q.error ?? new Error("the keys' database can't be read")); };
  q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains("keys")) { db.close(); return r(undefined); } const t = db.transaction("keys", ${J(mode)}); let out; t.oncomplete = () => { db.close(); r(out); }; t.onabort = () => { db.close(); no(t.error); }; (${use})(t.objectStore("keys"), (x) => { out = x; }); };
})`;
/** What is kept, by the host's id: \`pub\`, the public key as a host writes it; \`all\`, every field, to compare (a CryptoKey by its kind). */
const KEPT = `(async () => {
  const rows = (await ${inKeys("readonly", `(s, give) => { const l = []; s.openCursor().onsuccess = (e) => { const c = e.target.result; if (!c) return give(l); l.push([String(c.key), c.value]); c.continue(); }; }`)}) ?? [];
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const out = {};
  for (const [id, v] of rows) if (/^x25519/.test(id)) {
    const say = (x) => x instanceof CryptoKey ? [x.type, x.algorithm.name, x.extractable, x.usages.join()].join(" ") : ArrayBuffer.isView(x) ? b64(x) : x;
    const pub = v?.pub ? b64(v.pub) : v?.publicKey ? b64(await crypto.subtle.exportKey("raw", v.publicKey)) : null;
    out[id] = { pub, all: v && Object.fromEntries(Object.entries(v).map(([k, x]) => [k, say(x)])) };
  }
  return out;
})()`;

/** One part, with a browser, hosts and a site of its own. */
async function part(id, { lost = true, hosts: names = ["den"] }, run) {
  const hosts = {}, errors = [];
  let B, site, who = "acct-1", said = "";
  const good = (what, is, row, more) => ok(is === true, `HL-${id}${what}: ${row}`, more);
  try {
    site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
      const u = new URL(r.url);
      if (u.pathname === "/auth/logout") { who = null; return Response.json({}); }
      if (u.pathname === "/api/share/me") return who ? Response.json({ account_id: who, name: "Ada", email: "ada@example.com" }) : Response.json({ error: "sign in first" }, { status: 401 });
      const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
      for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
      return new Response(a.body, { status: a.status, headers });
    } });
    const origin = `http://127.0.0.1:${site.port}`;
    for (const name of names) {
      const h = join(home, id, name);
      hosts[name] = startHost({ dir: join(h, ".sagebrush-host"), name, home: h, work: join(h, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
    }
    B = await browser({ plain: true });
    const tab = async () => {
      const P = await B.tab();
      if (lost) await P.send("Page.addScriptToEvaluateOnNewDocument", { source: LOST_X25519 });
      // (Forget and Sign out ask first: yes)
      B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
      P.seen = async (expr, ms = 15_000) => { try { await P.until(expr, ms); return true; } catch { said = await P.ev(`JSON.stringify([document.querySelector("#threads")?.innerText.slice(0, 200), document.querySelector("#log")?.innerText.slice(-200), document.querySelector("dialog[open]")?.innerText.slice(0, 300), document.querySelector("#toast")?.textContent])`).catch(String); return false; } };
      P.press = (expr) => P.ev(`(${expr}.click(), true)`);
      P.go = (rest = "") => P.navigate(`${origin}/agents/?ui=next&speed=20&n=${Math.random()}${rest}`);
      /** the host's link opened, and Pair pressed: what the page says then */
      P.pair = async (name) => {
        await P.go(`#${hosts[name].transport.pairing().query}`);
        await P.until(`!!${DLG}?.querySelector(".sb-yes")`);
        await P.press(`${DLG}.querySelector(".sb-yes")`);
        await P.seen(`!${DLG} || !!${DLG}.querySelector(".sb-hosts-msg").textContent`);
        const refused = await P.ev(`${DLG}?.querySelector(".sb-hosts-msg").textContent ?? null`);
        return { refused, on: refused === null && (await P.seen(on(name))) };
      };
      P.about = async (name) => { await P.press(`${head(name)}.querySelector(".thost-name")`); await P.until(`!!${PAGE}`); };
      P.kept = () => P.ev(KEPT);
      P.signOut = () => P.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), document.querySelector("dialog.sbacct-ask .sbacct-foot button:not(.sbacct-plain)")?.click(), true)`);
      errors.push(P.errors);
      return P;
    };
    const known = (name) => hosts[name].transport.sessions.list().devices.map((d) => d.key);
    await run({ tab, hosts, known, good, said: () => said, signIn: () => { who = "acct-1"; }, own: (kept, name) => Object.entries(kept).find(([, v]) => v.pub && known(name).includes(v.pub)) });
    good("", errors.flat().length === 0, "no errors on the page", errors.flat());
  } catch (e) {
    good("", false, "stopped", [said, String(e?.stack ?? e).slice(0, 600)]);
  } finally {
    for (const H of Object.values(hosts)) { try { H.stop(); } catch {} }
    await B?.close();
    site?.stop(true);
  }
}

const parts = {
  1: () => part("1", {}, async ({ tab, known, good, said, own }) => {
    const P = await tab(), first = await P.pair("den"), [key] = known("den");
    good("-pair", first.on && known("den").length === 1, "paired by its link, and connected", [first, said()]);
    if (!first.on) return;
    good("-lost", await P.ev(`window.__lostX25519.put > 0`), "(this browser did lose a key it was given)", await P.ev(`window.__lostX25519`));
    await P.seen(`/on den/.test(document.querySelector("#who").innerText)`);
    const say = async (t) => { await P.draft(t); await P.key("Enter", { modifiers: 8 }); }, there = (t) => `document.querySelector("#log").innerText.includes(${J(`stub reply to: ${t}`)})`;
    await say("first words");
    good("-chat", await P.seen(there("first words")), "a chat there is read on the page", said());
    const before = await P.kept(), chat = await P.ev(`new URLSearchParams(location.search).get("chat")`);
    await P.go(`&chat=${chat}`);
    good("-reload", (await P.seen(on("den"))) && (await P.seen(there("first words"))) && known("den").join() === key, "after a reload: connected and the chat read, with the key the host knows, and no new link", [known("den"), key, said()]);
    await say("second words");
    good("-goes-on", await P.seen(there("second words")), "…and the chat goes on there", said());
    good("-same", J(await P.kept()) === J(before) && !!own(before, "den"), "…and what is kept is as it was", [before, await P.kept()]);
  }),
  2: () => part("2", { hosts: ["den", "attic"] }, async ({ tab, known, good, said, own }) => {
    const P = await tab(), a = await P.pair("attic"), d = await P.pair("den"), keys = [...known("attic"), ...known("den")];
    good("-pair", a.on && d.on && keys.length === 2 && keys[0] !== keys[1], "two hosts: each knows this browser by a key of its own", [a, d, keys, said()]);
    if (!a.on || !d.on) return;
    const Q = await tab(); await Q.go();
    good("-tab", await Q.seen(`${on("den")} && ${on("attic")}`), "a second tab connects to both", said());
    await P.go();
    good("-reload", await P.seen(`${on("den")} && ${on("attic")}`) && J([...known("attic"), ...known("den")]) === J(keys), "both after a reload, with the same keys", [known("attic"), known("den"), keys, said()]);
    const k = await P.kept();
    good("-kept", !!own(k, "den") && !!own(k, "attic") && Object.keys(k).length === 2, "…and just those two are kept", k);
  }),
  3: () => part("3", {}, async ({ tab, hosts, known, good, said, own }) => {
    const P = await tab(), first = await P.pair("den"), [k1] = known("den");
    good("-pair", first.on, "(paired)", [first, said()]);
    if (!first.on) return;
    await P.about("den"); await P.press(`[...${PAGE}.querySelectorAll("button")].find((b) => b.textContent === "Forget this host")`);
    good("-forget", (await P.seen(`!${head("den")}`)) && known("den").length === 0 && !Object.keys(await P.kept()).length, "Forget this host: gone here with its key, and the host has let this browser go", [known("den"), await P.kept(), said()]);
    const again = await P.pair("den"), [k2] = known("den");
    good("-again", again.on && known("den").length === 1 && k2 !== k1 && !!own(await P.kept(), "den"), "a new link pairs it, with a new key", [again, k1, k2, said()]);
    const other = "B".repeat(42) + "E", S = hosts.den.transport.sessions;
    S.hello(other, { code: hosts.den.transport.pairing().code, kind: "browser" });
    await P.about("den"); S.remove(other, k2);
    good("-removed", (await P.seen(`/pair it again/.test(${PAGE}?.textContent)`, 5000)) && !(await P.ev(on("den"))), "removed at the host by another device: said at once, and what to do", await P.ev(`${PAGE}?.textContent`));
    const back = await P.pair("den"), k3 = known("den").find((k) => k !== other);
    good("-back", back.on && !!k3 && k3 !== k2 && k3 !== k1 && known("den").length === 2, "a new link brings it back, with a new key", [back, known("den"), said()]);
    await P.go();
    good("-reload", await P.seen(on("den")), "…which is there after a reload", said());
  }),
  4: () => part("4", {}, async ({ tab, known, good, said, signIn }) => {
    const P = await tab();
    let Q, last;
    for (const [what, from] of [["-here", () => P], ["-elsewhere", () => Q]]) {
      signIn();
      const p = await P.pair("den");
      good(`${what}-pair`, p.on, "(signed in, and paired)", [p, said()]);
      if (!p.on) return;
      const key = known("den").at(-1);
      if (last) good(`${what}-new`, key !== last, "…with a new key", [key, last]);
      last = key;
      Q ??= await tab(); await Q.go();
      const both = await Q.seen(on("den"));
      good(`${what}-both`, both, "(connected in the other tab too)", said());
      if (!both) return;
      await from().signOut();
      const none = `!localStorage.getItem("sb-hosts-v1")?.includes("den") && !${head("den")}`;
      const gone = (await P.seen(none)) && (await Q.seen(none)) && (await P.seen(`(async () => !Object.keys(await ${KEPT}).length)()`));
      await sleep(1000);
      good(what, gone && !Object.keys(await P.kept()).length && !Object.keys(await Q.kept()).length, what === "-here" ? "Sign out: no hosts in either tab, and no key is left" : "Sign out in the other tab: so too", [await P.kept(), said()]);
      await P.seen(`!!document.querySelector(".sbacct-in")`);
    }
  }),
  5: () => part("5", { hosts: ["den", "attic"] }, async ({ tab, hosts, known, good, said, own }) => {
    const P = await tab(), a = await P.pair("attic");
    for (const [what, how] of [
      ["-null", `null`],
      ["-changed", `(() => { const x = { ...v }, k = Object.keys(x).filter((k) => ArrayBuffer.isView(x[k])).sort((a, b) => x[b].length - x[a].length)[0]; x[k] = x[k].slice(); x[k][20] ^= 1; return x; })()`],
    ]) {
      const p = await P.pair("den"), before = known("den"), at = own(await P.kept(), "den")?.[0];
      good(`${what}-pair`, a.on && p.on && !!at, "(paired)", [a, p, said()]);
      if (!at) return;
      // (from a page of this site with no hosts in it, so that nothing has the key open)
      await P.send("Page.navigate", { url: `${await P.ev("location.origin")}/agents/build.json` }); await P.until(`location.pathname === "/agents/build.json" && document.readyState === "complete"`);
      await P.ev(inKeys("readwrite", `(s) => { s.get(${J(at)}).onsuccess = (e) => { const v = e.target.result; s.put(${how}, ${J(at)}); }; }`));
      const kept = J(await P.kept()), S = hosts.den.transport.sessions, hello = S.hello, asked = [];
      S.hello = function (key, ...r) { asked.push(key); return hello.call(this, key, ...r); };
      await P.go(); await P.until(`!!${head("den")}`); await P.about("den");
      good(`${what}-said`, (await P.seen(`/pair it again/.test(${PAGE}?.textContent)`)) && !(await P.ev(on("den"))), "a kept key that can't be read: the page says to pair it again", await P.ev(`${PAGE}?.textContent`));
      await sleep(2500);
      good(`${what}-asks-not`, !asked.length && J(known("den")) === J(before), "…and the host is asked with no other key", [asked, known("den"), before]);
      good(`${what}-stays`, J(await P.kept()) === kept, "…and what is kept is left as it is", [kept, await P.kept()]);
      good(`${what}-other`, await P.seen(on("attic")), "…while the other host is connected", said());
      const back = await P.pair("den"), now = known("den").filter((k) => !before.includes(k));
      good(`${what}-back`, back.on && now.length === 1 && own(await P.kept(), "den")?.[1].pub === now[0], "a new link pairs it, with a new key", [back, known("den"), said()]);
      good(`${what}-heard`, asked.includes(now[0]), "(…with which the host was asked: this test hears it)", asked);
      S.hello = hello;
      await P.go();
      good(`${what}-reload`, await P.seen(on("den")), "…which is there after a reload", said());
    }
  }),
  6: () => part("6", { lost: false }, async ({ tab, known, good, said, own }) => {
    const P = await tab(), p = await P.pair("den"), [key] = known("den");
    good("-pair", p.on, "(a browser that gives its keys back: paired)", [p, said()]);
    // (the row as every browser has kept it so far, written anew by this test: no part of it is this version's)
    const id = own(await P.kept(), "den")?.[0];
    await P.ev(inKeys("readwrite", `(s) => { s.get(${J(id)}).onsuccess = (e) => { const { publicKey, privateKey, made } = e.target.result; s.put({ publicKey, privateKey, made }, ${J(id)}); }; }`));
    const before = await P.kept();
    await P.go();
    good("-reload", (await P.seen(on("den"))) && known("den").join() === key, "after a reload: connected, with the same key", [known("den"), key, said()]);
    const after = await P.kept(), row = after[id]?.all;
    good("-same", J(after) === J(before) && J(Object.keys(row ?? {}).sort()) === J(["made", "privateKey", "publicKey"]) && row.privateKey === "private X25519 false deriveBits" && row.publicKey === "public X25519 true ", "…kept as it always was: the pair itself, which can't be exported", after);
  }),
};
const only = process.argv.slice(2).filter((x) => parts[x]);
// (three browsers at a time)
const wait = Object.keys(parts).filter((x) => !only.length || only.includes(x)).map((x) => parts[x]);
await Promise.all([0, 1, 2].map(async () => { for (let f; (f = wait.shift());) await f(); }));
done();
