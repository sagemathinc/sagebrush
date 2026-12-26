// Tests only (Bun): an account's key chain and enrollment mailbox beside core's reference server, which has no such
// routes: the server's own store (web/sync/e2e-chain.ts) over SQLite in memory, one for each account, answering
// /api/sync/v1/e2e/{chain,wrapper,keyring,enroll} as web/sync/server.ts does.  Each entry accepted becomes the chain the
// reference server checks sealed ops against; the first marks what the account synced in the clear (reference-server.ts).
import { Database } from "bun:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SyncError } from "../sync-protocol/protocol.ts";

// (the server's own module, loaded by its path and in tests only, as test-sync-e2e-start.mjs does: no page has it)
const { E2EStore, e2eAccount } = await import(join(dirname(fileURLToPath(import.meta.url)), "..", "sync", "e2e-chain.ts"));

const STATUS = { conflict: 409, forbidden: 403, deleting: 409, readonly: 409, invalid: 400, limit: 413, rate: 429, busy: 503, missing: 404 };
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

/** The routes for `ref`'s accounts: `(req, account id) => Response`, or null for any other path. */
export function chainRoutes(ref, aud = "https://dev.sagebrush.space") {
  const stores = new Map();
  const storeOf = (account) => {
    if (!stores.has(account.id)) {
      const db = new Database(":memory:");
      const sql = { exec: (q, ...args) => { const s = db.query(q), rows = s.columnNames.length ? s.all(...args) : (s.run(...args), []); return { toArray: () => rows }; } };
      stores.set(account.id, new E2EStore(sql, (f) => db.transaction(f)(), { aud, account: e2eAccount(account.hash) }));
    }
    return stores.get(account.id);
  };
  const told = async (account, store) => {
    const { state } = { state: await store.state() }, now = store.current(), signers = new Map();
    for (const id of state.devices.keys()) { const k = await store.currentSigner(id); if (k) signers.set(id, k); }
    ref.controls.setChain(account.id, { account: e2eAccount(account.hash), head: now.hash, generation: now.generation, signers });
  };
  return async (req, id) => {
    const url = new URL(req.url), p = url.pathname, m = req.method;
    if (!p.startsWith("/api/sync/v1/e2e/")) return null;
    if (!id) return json({ error: "sign in first" }, 401);
    const account = await ref.accountOf(id), store = storeOf(account);
    try {
      if (p === "/api/sync/v1/e2e/chain" && m === "GET") return json(store.chain(Number(url.searchParams.get("from") ?? 0)));
      if (p === "/api/sync/v1/e2e/chain" && m === "POST") {
        const out = await store.append({ ...(await req.json()), fresh: true }, {});
        await told(account, store);
        return json(out, 201);
      }
      if (p === "/api/sync/v1/e2e/wrapper" && m === "GET") {
        const w = store.wrapper(url.searchParams.get("kind"), url.searchParams.get("id") ?? undefined);
        if (!w) throw new SyncError("missing", "no current wrapper for that recipient");
        return json(w);
      }
      const kr = /^\/api\/sync\/v1\/e2e\/keyring\/(\d{1,15})$/.exec(p);
      if (kr && m === "GET") {
        const k = store.keyring(Number(kr[1]));
        if (!k) throw new SyncError("missing", "no keyring for that epoch");
        return json(k);
      }
      const mb = /^\/api\/sync\/v1\/e2e\/enroll\/([a-z2-7]{26})\/([1-5])$/.exec(p);
      if (mb && m === "POST") return json(store.post(mb[1], Number(mb[2]), (await req.json()).msg, Date.now()), 201);
      if (mb && m === "GET") {
        const r = store.read(mb[1], Number(mb[2]), Date.now());
        if (!r) throw new SyncError("missing", "no such message");
        return json(r);
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      if (!(e instanceof SyncError)) { console.warn("ref chain:", e); return json({ error: "busy" }, 503); }
      return json({ error: e.code, message: e.message, ...e.detail }, STATUS[e.code] ?? 400);
    }
  };
}

const J = JSON.stringify;
const shown = (label) => `[...document.querySelectorAll("button")].some((x) => x.textContent.trim() === ${J(label)} && !x.disabled)`;
const press = (label) => `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === ${J(label)} && !x.disabled); b?.click(); return !!b; })()`;
/** The Storage panel of browser `b` (a page with `ev` and `until`), opened from the Files sidebar's menu unless it is. */
export async function openStorage(b) {
  if (await b.ev(`!!document.querySelector(".sync-e2e")`)) return true;
  if (!(await b.until(`!!document.querySelector("#wssidebar .fh button[aria-label=More]")`, 15_000))) return false;
  await b.ev(`document.querySelector("#wssidebar .fh button[aria-label=More]").click()`);
  return b.until(`(() => { const x = [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "Storage…"); x?.click(); return !!x; })()`, 5000);
}
/** `b`'s workspace offered sync as a browser that synced before is (sync-pins.ts OFFER_KEY): one that never did isn't. */
export const offerSync = (b) => b.ev(`new Promise((ok) => {
  const r = indexedDB.open("sagebrush-workspace");
  // (no such database yet: not made here)
  r.onupgradeneeded = () => r.transaction.abort();
  r.onerror = () => ok(false);
  r.onsuccess = () => { const db = r.result, tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(true, "offer-sync-in-tests"); tx.oncomplete = () => { db.close(); ok(true); }; tx.onabort = () => { db.close(); ok(false); }; };
})`);
/** "Turn on sync…" pressed in `b`, as a person does it: the account's first browser saves the recovery code it is shown;
 * a later one is set up from `by` (one that has the keys), its digits typed there; one with keys is just turned on.
 * `last`, if given, is done just before the last step of a first browser (sync is turned on as its dialog closes).
 * Resolves to how ("first", "added", "on"), or null: sync isn't on. */
export async function turnOn(b, by = null, last = null, ms = 30_000) {
  const how = await turnOnSteps(b, by, last, ms);
  // (why not: what the panel and its dialogs say)
  if (!how) for (const [who, x] of [["here", b], ["the other", by]]) if (x) console.log(`turn on sync, ${who}: ` + (await x.ev(`[".sync", ".sync-e2e", "dialog[open]"].map((s) => [...document.querySelectorAll(s)].map((e) => e.textContent).join(" | ").slice(0, 400)).concat("said: " + JSON.stringify(window.e2eSaid ?? null)).join(" / ")`).catch(String)));
  return how;
}
async function turnOnSteps(b, by = null, last = null, ms = 30_000) {
  await offerSync(b);
  if (!(await openStorage(b))) return null;
  const add = "Set up this browser from another device…";
  if (!(await b.until(`${shown("Turn on sync…")} || ${shown(add)}`, 20_000))) return null;
  // (what the encryption section says meanwhile, for a failure: it may say it for a moment only)
  await b.ev(`(() => { const e = document.querySelector(".sync-e2e"), said = (window.e2eSaid = []); new MutationObserver(() => { const t = e.textContent.slice(-300); if (said.at(-1) !== t) said.push(t); }).observe(e, { childList: true, subtree: true, characterData: true }); })()`);
  let how = "on";
  if (!(await b.ev(press("Turn on sync…")))) {
    how = "added";
    if (!by || !(await openStorage(by)) || !(await by.until(shown("Approve a new device…"), 20_000))) return null;
    await b.ev(press(add));
    if (!(await b.until(`!!document.querySelector(".e2e-enroll-dialog .e2e-code")`, 15_000))) return null;
    const code = await b.ev(`document.querySelector(".e2e-enroll-dialog .e2e-code").textContent`);
    await by.ev(`(() => { const was = window.prompt; window.prompt = () => { window.prompt = was; return ${J(code)}; }; return ${press("Approve a new device…")}; })()`);
    // (six digits: shown in the new browser, typed in the other)
    const input = `document.querySelector(".e2e-enroll-dialog input[type=text]")`;
    if (!(await by.until(`!!${input}`, 20_000)) || !(await b.until(shown("They match"), 20_000))) return null;
    const digits = await b.ev(`document.querySelector(".e2e-enroll-dialog .e2e-code").textContent`);
    await by.ev(`(${input}.value = ${J(digits)}, 1)`);
    await by.ev(press("Approve"));
    if (!(await by.until(`/The digits match/.test(document.querySelector(".e2e-enroll-dialog")?.textContent ?? "")`, 20_000))) return null;
    await b.ev(press("They match"));
  }
  const on = shown("Turn off sync here"), code = `!!document.querySelector(".e2e-code-dialog")`;
  if (!(await b.until(`${on} || ${code}`, ms))) return null;
  if (await b.ev(code)) {
    how = "first";
    await b.ev(`document.querySelector(".e2e-code-dialog input[type=checkbox]").click()`);
    await last?.();
    // (its own Close: the page has others)
    await b.ev(`[...document.querySelectorAll(".e2e-code-dialog button")].find((x) => x.textContent === "Close").click()`);
  }
  return (await b.until(on, ms)) ? how : null;
}
