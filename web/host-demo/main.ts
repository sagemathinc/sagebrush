// DEMO ONLY (Dec 2026 walking skeleton): the page side of `sagebrush-host demo` (sagebrush-agent branch host-skeleton,
// host/demo.ts). The person types the code the host printed; this browser makes its own Ed25519 key (WebCrypto,
// non-extractable), the host's local demo authority enrolls it (this page countersigns the chain's add entry), and a
// terminal opens on the host over the real browser channel (openHostTerminal, Noise IK). The real path pairs through
// the Keys page and the fleet service instead; nothing here is that path.
import { openHostTerminal, type HostChannel } from "../workspace/fleet-channel.ts";
import { mountHostTerminal } from "../notebook/remote-terminal-view.ts";

type Paired = { port: number; fleet: string; host: string; device_id: string; chain_seq: number; host_name: string; keys: CryptoKeyPair };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (t: string, err = false) => { const s = $("status"); s.textContent = t; s.className = err ? "err" : ""; };
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// ---- this browser's pairing, in IndexedDB (a CryptoKey is stored as is; its private half can't be exported)
function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open("sagebrush-host-demo", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function kv(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<any> {
  const d = await db();
  return new Promise((ok, no) => { const r = f(d.transaction("kv", mode).objectStore("kv")); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}
const load = (): Promise<Paired | undefined> => kv("readonly", (s) => s.get("paired"));
const save = (p: Paired) => kv("readwrite", (s) => s.put(p, "paired"));
const forget = () => kv("readwrite", (s) => s.delete("paired"));

async function post(port: number, path: string, body: unknown) {
  let r: Response;
  try { r = await fetch(`http://127.0.0.1:${port + 1}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error(`No sagebrush-host demo answers on 127.0.0.1:${port}. Is it running (and is the port right)?`); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `the host said ${r.status}`);
  return j;
}

async function pair(code: string, port: number): Promise<Paired> {
  status("Pairing…");
  const keys = await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const b = await post(port, "/demo/pair/begin", { code, device_key: b64u(pub), name: "browser" });
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", keys.privateKey, unb64u(b.to_sign)));
  const c = await post(port, "/demo/pair/finish", { pending: b.pending, sig: b64u(sig) });
  const p: Paired = { port, fleet: c.fleet, host: c.host, device_id: c.device_id, chain_seq: c.chain_seq, host_name: c.host_name, keys };
  await save(p);
  return p;
}

let view: { close(): void } | null = null;
const demoStats = { outputBytes: 0 };
(globalThis as any).sagebrushHostDemo = demoStats;
async function open(p: Paired) {
  status("Connecting…");
  // (the host's current facts each time: its grant generation is part of the session record)
  const s = await post(p.port, "/demo/status", {});
  if (s.fleet !== p.fleet || s.host !== p.host) { await forget(); throw new Error("That host isn't the one this browser paired with (its demo state was reset). Pair again."); }
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", p.keys.publicKey));
  const h: HostChannel = { url: s.url, aud: s.aud, fleet: s.fleet, host: s.host, hostKey: s.hostKey, host_gen: s.host_gen, chain_seq: p.chain_seq,
    device: { id: p.device_id, signer: { type: "sb.browser-session.v1", publicRaw: pub, sign: async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", p.keys.privateKey, m)) } } };
  $("pair").hidden = true; $("forget").hidden = false;
  $("where").textContent = `on ${s.host_name} (127.0.0.1:${p.port})`;
  const el = $("term"); el.style.display = "block";
  view?.close();
  view = mountHostTerminal(el, async () => {
    const terminal = await openHostTerminal(h);
    // (every output byte this page receives, counted, so a test can check nothing was dropped: window.sagebrushHostDemo)
    const listen = terminal.listen.bind(terminal);
    terminal.listen = (on) => listen({ ...on, output: (bytes) => { demoStats.outputBytes += bytes.length; return on.output(bytes); } });
    status("Connected");
    return terminal;
  });
}

function showPair(msg = "", err = false) {
  view?.close(); view = null;
  $("term").style.display = "none"; $("pair").hidden = false; $("forget").hidden = true; $("where").textContent = "";
  status(msg, err); $<HTMLInputElement>("code").focus();
}

async function start() {
  if (!globalThis.crypto?.subtle) return showPair("This page needs WebCrypto: open it at http://127.0.0.1:<port>/ (not a file).", true);
  const q = new URLSearchParams(location.search).get("port");
  if (q) $<HTMLInputElement>("port").value = q;
  $("go").onclick = async () => {
    const code = $<HTMLInputElement>("code").value, port = Number($<HTMLInputElement>("port").value);
    if (!Number.isInteger(port) || port < 1024 || port > 65534) return status("The host port is a number like 7780.", true);
    try { await open(await pair(code, port)); } catch (e: any) { status(String(e?.message ?? e), true); }
  };
  $("code").onkeydown = (e) => { if ((e as KeyboardEvent).key === "Enter") $("go").click(); };
  $("forget").onclick = async () => { await forget(); showPair("Forgotten. Pair again with a new code."); };
  const p = await load().catch(() => undefined);
  if (!p) return showPair();
  try { await open(p); } catch (e: any) { showPair(String(e?.message ?? e), true); }
}
start();
