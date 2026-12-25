// The site page's own key for opening a fleet's hosts (device-binding-and-browser-channel-d1.md §2; Dec 12 GPU path).
// The fleet's device keys live on the signer origin (keys.sagebrush.space), which this origin can't use. So the hosts
// page makes its own key here, and one of the person's devices BINDS it on the signer origin's /fleet/#bind page (a
// "bind" entry in the device chain, signed by that device): from then on, for at most 7 days, this key signs the
// page's session records with the hosts (sb.browser-session.v1, signer kind "bound"), and nothing else.
// - The key: Ed25519, made by WebCrypto with `extractable: false`, kept in this origin's IndexedDB, one per fleet per
//   install. Its private half never leaves WebCrypto. Its signer signs sb.browser-session.v1 envelopes only.
// - The binding is never taken from the signer page's message: 'done' only says "read the chain again". What the page
//   uses is the binding the page's own VERIFIED chain holds for this key (the verifier's bindingFor), live, its root
//   device not removed.
// - Sign-out deletes the key (forgetSiteKeys): its binding can sign nothing more from this browser, and lapses.
// - The bind request: 32 random bytes per attempt, carried in the bind entry (a chain refuses a request bound twice);
//   the newest one is kept with the key, so a 'done' is checked against this page's own request.

const DB = "sagebrush-site-key-v1";
const FLEET_ID = /^[a-z2-7]{25}[aeimquy4]$/;
const TYPE = "sb.browser-session.v1";
type Rec = { keys: CryptoKeyPair; publicRaw: Uint8Array; created: number; request: Uint8Array | null };

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error ?? new Error("aborted")); });
let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("keys");
    // (sign-out deletes the database: this tab lets go at once, so the deletion isn't held up by an open page)
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = undefined; }; ok(r.result); };
    r.onerror = () => no(r.error);
  }));
}
const fleetOk = (fleet: string) => { if (typeof fleet !== "string" || !FLEET_ID.test(fleet)) throw new Error("not a fleet id"); };
const get = async (fleet: string) => (await req((await open()).transaction("keys", "readonly").objectStore("keys").get(fleet))) as Rec | undefined;
export const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** This install's site key for `fleet`, made if there is none: its public key's 32 raw bytes. */
export async function siteKey(fleet: string): Promise<Uint8Array> {
  fleetOk(fleet);
  const have = await get(fleet);
  if (have) return new Uint8Array(have.publicRaw);
  let keys: CryptoKeyPair;
  try { keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair; } catch { throw new Error("this browser can't hold a Sagebrush key"); }
  if (keys.privateKey.extractable !== false) throw new Error("this browser can't hold a Sagebrush key");
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  if (publicRaw.length !== 32) throw new Error("not an Ed25519 public key");
  const tx = (await open()).transaction("keys", "readwrite");
  const s = tx.objectStore("keys");
  // (two tabs at once: the first key stored is the one kept, and returned to both)
  const raced = (await req(s.get(fleet))) as Rec | undefined;
  if (!raced) s.add({ keys, publicRaw, created: Date.now(), request: null } satisfies Rec, fleet);
  await done(tx);
  return new Uint8Array(raced ? raced.publicRaw : publicRaw);
}

/** A fresh bind request for this key (32 random bytes), kept with it as the newest: base64url. */
async function newRequest(fleet: string): Promise<string> {
  const request = crypto.getRandomValues(new Uint8Array(32));
  const tx = (await open()).transaction("keys", "readwrite");
  const s = tx.objectStore("keys");
  const r = (await req(s.get(fleet))) as Rec | undefined;
  if (!r) { tx.abort(); throw new Error("no site key for the fleet"); }
  s.put({ ...r, request }, fleet);
  await done(tx);
  return b64u(request);
}

/** The newest bind request this page sent for its key, base64url, or null. */
export async function lastRequest(fleet: string): Promise<string | null> {
  fleetOk(fleet);
  const r = await get(fleet);
  return r?.request ? b64u(r.request) : null;
}

/** The signer for this key: sb.browser-session.v1 envelopes only (the host channel's DeviceSigner shape). */
export async function siteSigner(fleet: string): Promise<{ type: typeof TYPE; publicRaw: Uint8Array; sign(msg: Uint8Array): Promise<Uint8Array> }> {
  fleetOk(fleet);
  const r = await get(fleet);
  if (!r) throw new Error("no site key for the fleet");
  const prefix = new TextEncoder().encode(`sagebrush.sig.v1\n${TYPE}\n`), publicRaw = new Uint8Array(r.publicRaw), priv = r.keys.privateKey;
  return Object.freeze({
    type: TYPE,
    publicRaw: new Uint8Array(publicRaw),
    sign: async (msg: Uint8Array) => {
      if (!ArrayBuffer.isView(msg) || (msg as ArrayBufferView & { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT !== 1 || Object.prototype.toString.call(msg) === "[object DataView]") throw new Error(`this key signs ${TYPE} envelopes only`);
      const m = new Uint8Array(msg.buffer, msg.byteOffset, msg.byteLength).slice();
      if (m.length <= prefix.length || prefix.some((b, i) => m[i] !== b)) throw new Error(`this key signs ${TYPE} envelopes only`);
      // (still the stored key: after sign-out deleted it, a signer handed out before signs nothing)
      const now = await get(fleet);
      if (!now || now.publicRaw.length !== 32 || now.publicRaw.some((b, i) => b !== publicRaw[i])) throw new Error("this browser's key for the fleet changed");
      return new Uint8Array(await crypto.subtle.sign("Ed25519", priv, m));
    },
  });
}

/** Sign-out: every site key in this browser deleted (their bindings can sign nothing more from here). */
export async function forgetSiteKeys(): Promise<void> {
  const tx = (await open()).transaction("keys", "readwrite");
  tx.objectStore("keys").clear();
  await done(tx);
}

/** The signer origin for this site (the keys Worker's /fleet/ page), by exact site origin; null elsewhere. */
export const SIGNER_ORIGIN: Readonly<Record<string, string>> = Object.freeze({ "https://sagebrush.space": "https://keys.sagebrush.space", "https://dev.sagebrush.space": "https://keys-dev.sagebrush.space" });

/** `request`: this attempt's own. On a refusal it is there only once the request was sent: from then on the keys page may
 *  have signed the binding and posted it, whatever ended the attempt here, so only the chain says whether it holds. */
export type BindAnswer = { done: { binding: string; notAfterMs: number }; request: string } | { refused: string; request?: string };
const BIND_MS = 10 * 60_000;

/**
 * Ask a device to bind this page's key: opens the signer origin's /fleet/#bind (call from a click: it is a popup),
 * waits for its 'ready', sends { fleet, key, request } to exactly that origin, and resolves with its answer. Every
 * message is read only from exactly the signer origin and exactly the popup's window, with exactly its keys. The answer
 * is NOT proof: the caller reads its chain again and uses only what bindingFor finds there.
 */
/** The same-origin channel the fleet page announces a new binding on (the notebook page, cross-origin isolated, can't
 *  hold the keys page's popup itself: it opens the fleet page, which does, and listens here). Carries the fleet id only. */
export const BIND_CHANNEL = "sagebrush-site-bind";
const loopback = (h: string) => h === "localhost" || h === "127.0.0.1";

export function requestBind(fleet: string, opts: { win?: Window; timeoutMs?: number; signerOrigin?: string } = {}): Promise<BindAnswer> {
  try { fleetOk(fleet); } catch (e) { return Promise.reject(e); }
  const w = opts.win ?? window;
  // (a test's stand-in signer: honoured only when this page itself is on loopback, never on the site)
  const signer = opts.signerOrigin !== undefined && loopback(w.location.hostname) ? opts.signerOrigin : SIGNER_ORIGIN[w.location.origin];
  if (!signer) return Promise.resolve({ refused: "no_signer" });
  // (opened first, synchronously in the click, before any await: a popup blocker allows only that)
  // (a window of its own per attempt: a name reused would only change the hash of a page that already answered)
  const pop = w.open(`${signer}/fleet/#bind`, `sagebrush-bind-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, "popup,width=560,height=720");
  if (!pop) return Promise.resolve({ refused: "popup_blocked" });
  // (the listener is on before anything is awaited: a keys page quick to say 'ready' is never missed. The request goes
  //  once both its 'ready' and this browser's key and fresh request are in hand)
  return new Promise<BindAnswer>((resolve) => {
    let ready = false, sent = false, done = false, mine: { key: string; request: string } | null = null;
    const send = () => {
      if (sent || !ready || !mine || done) return;
      sent = true;
      pop.postMessage({ type: "sagebrush.bind.request", fleet, key: mine.key, request: mine.request }, signer);
    };
    // (once it has answered, the keys page's window is closed from here: it holds nothing more for this attempt)
    const refuse = (refused: string) => finish(sent && mine ? { refused, request: mine.request } : { refused });
    const finish = (a: BindAnswer) => { if (done) return; done = true; w.removeEventListener("message", on); clearInterval(poll); clearTimeout(timer); try { pop.close(); } catch { /* (gone) */ } resolve(a); };
    const on = (ev: MessageEvent) => {
      if (ev.origin !== signer || ev.source !== pop) return;
      const d = ev.data as Record<string, unknown> | null;
      if (!d || typeof d !== "object") return;
      const keys = Object.keys(d).sort().join();
      if (d.type === "sagebrush.bind.ready" && keys === "type") { ready = true; send(); }
      else if (d.type === "sagebrush.bind.done" && keys === "binding,fleet,not_after_ms,type" && sent && mine) {
        if (d.fleet !== fleet || typeof d.binding !== "string" || !Number.isSafeInteger(d.not_after_ms)) return;
        finish({ done: { binding: d.binding, notAfterMs: d.not_after_ms as number }, request: mine.request });
      } else if (d.type === "sagebrush.bind.refused" && keys === "reason,type" && sent) {
        refuse(typeof d.reason === "string" && /^[a-z_]{1,40}$/.test(d.reason) ? d.reason : "refused");
      }
    };
    w.addEventListener("message", on);
    const poll = setInterval(() => { if (pop.closed) refuse("closed"); }, 500);
    const timer = setTimeout(() => { try { pop.close(); } catch { /* (gone) */ } refuse("timeout"); }, opts.timeoutMs ?? BIND_MS);
    (async () => ({ key: b64u(await siteKey(fleet)), request: await newRequest(fleet) }))()
      .then((m) => { mine = m; send(); }, () => { try { pop.close(); } catch { /* (gone) */ } finish({ refused: "storage" }); });
  });
}
