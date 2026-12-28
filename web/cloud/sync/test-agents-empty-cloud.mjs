// ci: web-sync.12 order=145 chrome
// A second browser of an account that has nothing in Cloud yet, on the Agents page (the built page in two headless Chromiums
// with their own sessions, against the real /api/cloud/v1 and key chain in Miniflare): it isn't asked for the six digits, and
// says where what is made there is; once the first browser has stored a file, it is asked, as ever. The site saying "empty"
// wrongly, unreadably or not at all makes no keys and no drive.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-agents-empty-cloud.mjs
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { hashOf } from "./test-chain.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../..", "dist"), A = "a9f2a9f2-0011-4a9f-8a9f-a9f2a9f2a911", J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
if (!existsSync(join(DIST, "agents", "agents.js"))) { console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first"); process.exit(1); }
const DLG = `document.querySelector("dialog.mfk[open]")`, NOTE = `(document.querySelector("#side-files-body .ft-notice")?.textContent ?? "")`, W = `window.__pageFiles.w`;
const EMPTY = "Nothing is in Cloud yet. What you make here is only in this browser until you approve it.";

const h = await startCloud({ accounts: [A], cloud: true, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
const browsers = [], origins = [];
try {
  const open = async (before = "") => {
    const o = await deviceOrigin({ target: h.url, cookie: await h.signIn(A), files: DIST }), b = await device(), P = await b.tab();
    origins.push(o); browsers.push(b);
    await P.send("Page.enable", {});
    if (before) await P.send("Page.addScriptToEvaluateOnNewDocument", { source: before });
    P.load = async () => { const n = P.loads; await P.send("Page.navigate", { url: o.origin + "/agents/?ui=next&chat&speed=20" }); for (let t = 0; t < 150 && P.loads === n; t++) await sleep(100); await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000); };
    await P.load();
    return P;
  };
  const title = (P) => P.ev(`${DLG}?.querySelector("h3")?.textContent ?? ""`);
  const press = (P, label) => P.until(`(() => { const b = [...(${DLG}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${J(label)}); b?.click(); return !!b; })()`, 30000);
  const front = (P) => P.ev(`(document.dispatchEvent(new Event("visibilitychange")), true)`);
  const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"), reg = ns.get(ns.idFromName("own:" + hashOf(A)));
  /** what the server has: the account's keys and drives */
  const server = async (P) => ({ keys: await P.ev(`fetch("/api/sync/v1/e2e/chain?from=0").then((r) => r.json()).then((c) => c.entries.length)`), drives: (await reg.volumeRows({ owner: hashOf(A) })).length });

  const a = await open();
  await a.until(`${DLG}?.querySelector("h3")?.textContent === "Your recovery sheet"`, 60000);
  await press(a, "Later");
  await a.until(`!${DLG}`, 60000); await sleep(3000);
  const s0 = await server(a);

  const b = await open();
  await b.until(`${NOTE}.includes(${J(EMPTY)})`, 40000).catch(() => {});
  await sleep(2500);
  ok((await b.ev(NOTE)).includes(EMPTY) && (await title(b)) === "" && (await title(a)) === "", "nothing in Cloud yet: a second browser asks for no digits, and says that what is made there is only there", { note: await b.ev(NOTE), b: await title(b), a: await title(a) });
  await b.ev(`${W}.putFile("/only-here.txt", new TextEncoder().encode("made in the second")).then(() => true)`);
  await b.load(); await b.until(`${NOTE}.includes(${J(EMPTY)})`, 40000).catch(() => {});
  ok(J(await server(b)) === J(s0) && s0.keys === 1 && (await b.ev(`${W}.read("/only-here.txt").then((r) => new TextDecoder().decode(r.content))`)) === "made in the second" && (await title(b)) === "", "loaded again: the same, its file is kept, and it has made no keys and no drive", { s0, now: await server(b), note: await b.ev(NOTE) });

  await a.ev(`${W}.putFile("/first.txt", new TextEncoder().encode("from the first")).then(() => true)`);
  for (let i = 0; i < 300 && (await reg.neverStored({ owner: hashOf(A) })); i++) await sleep(100);
  await front(b);
  ok(await b.until(`${DLG}?.querySelector("h3")?.textContent === "Approve this browser"`, 15000).then(() => true, () => false), "the first browser stores a file: as the second is looked at again, it is asked for the digits", { note: await b.ev(NOTE) });
  await press(b, "Cancel").catch(() => {});

  // (what the site says is only that: wrong, or no answer to be read)
  const s1 = await server(a);
  for (const [what, answer, shown] of [["says wrongly that there is nothing", `new Response('{"empty":true}')`, ""], ["gives an answer that can't be read", `new Response("<p>")`, "Approve this browser"], ["is an older one", `new Response('{"challenge":"x","expires_ms":1}')`, "Approve this browser"], ["fails", `new Response("", { status: 503 })`, "Approve this browser"]]) {
    const c = await open(`{ const f = window.fetch; window.fetch = (u, o) => (String(u?.url ?? u).endsWith("/token?empty") ? (window.askedEmpty = true, Promise.resolve(${answer})) : f(u, o)); }`);
    await c.until(shown ? `${DLG}?.querySelector("h3")?.textContent === ${J(shown)}` : `${NOTE}.includes(${J(EMPTY)})`, 40000).catch(() => {}); await sleep(1000);
    const t = await title(c), at = await server(a);
    ok(await c.ev("window.askedEmpty === true") && t === shown && J(at) === J(s1), `the site ${what}: ${shown ? "the digits, as ever" : "no digits"}; no keys and no drive made`, { t, at, s1, note: await c.ev(NOTE) });
    await browsers.pop().close?.();
  }
  ok(!a.errors.length && !b.errors.length, "no page exceptions", [...a.errors, ...b.errors].slice(0, 3));
} catch (e) { ok(false, "the test ran to its end: " + (e?.stack ?? e)); } finally {
  for (const b of browsers) await b.close?.().catch(() => {});
  for (const o of origins) await o.close?.();
  await h.stop();
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
