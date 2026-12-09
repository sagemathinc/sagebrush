// DEMO ONLY (Dec 2026 walking skeleton): the page side of `sagebrush-host demo` (sagebrush-agent branch host-skeleton,
// host/demo.ts). The person types the code the host printed; this browser makes its own Ed25519 key (WebCrypto,
// non-extractable), the host's local demo authority enrolls it (this page countersigns the chain's add entry), and a
// terminal opens on the host over the real browser channel (openHostTerminal, Noise IK). The real path pairs through
// the Keys page and the fleet service instead; nothing here is that path.
import { openHostFiles, openHostKernel, openHostTerminal, type HostChannel } from "../workspace/fleet-channel.ts";
import { mountPythonCell, startKernelSession } from "./python-cell.ts";
import { mountHostTerminal } from "../notebook/remote-terminal-view.ts";
import { mountHostFiles, type HostFilesView } from "../agents/fleet/host-files.ts";

interface Paired {
  port: number;
  fleet: string;
  host: string;
  device_id: string;
  chain_seq: number;
  host_name: string;
  keys: CryptoKeyPair;
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const showStatus = (text: string, isError = false) => {
  const statusLine = element("status");
  statusLine.textContent = text;
  statusLine.className = isError ? "err" : "";
};
const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (character) => character.charCodeAt(0));

// ---- this browser's pairing, in IndexedDB (a CryptoKey is stored as is; its private half can't be exported)
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("sagebrush-host-demo", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("kv");
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
}
async function withStore(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest): Promise<any> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = operation(database.transaction("kv", mode).objectStore("kv"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const loadPairing = (): Promise<Paired | undefined> => withStore("readonly", (store) => store.get("paired"));
const savePairing = (paired: Paired) => withStore("readwrite", (store) => store.put(paired, "paired"));
const forgetPairing = () => withStore("readwrite", (store) => store.delete("paired"));

async function postToHost(port: number, path: string, body: unknown) {
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${port + 1}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(`No sagebrush-host demo answers on 127.0.0.1:${port}. Is it running (and is the port right)?`);
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? `the host said ${response.status}`);
  return answer;
}

async function pair(code: string, port: number): Promise<Paired> {
  showStatus("Pairing…");
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair;
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const begun = await postToHost(port, "/demo/pair/begin", { code, device_key: toBase64Url(publicKey), name: "browser" });
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", keys.privateKey, fromBase64Url(begun.to_sign)));
  const finished = await postToHost(port, "/demo/pair/finish", { pending: begun.pending, sig: toBase64Url(signature) });
  const paired: Paired = {
    port,
    fleet: finished.fleet,
    host: finished.host,
    device_id: finished.device_id,
    chain_seq: finished.chain_seq,
    host_name: finished.host_name,
    keys,
  };
  await savePairing(paired);
  return paired;
}

let view: { close(): void } | null = null;
let filesView: HostFilesView | null = null;
let pythonView: { destroy(): void } | null = null;
const demoStats = { outputBytes: 0 };
(globalThis as any).sagebrushHostDemo = demoStats;

async function openTerminal(paired: Paired) {
  showStatus("Connecting…");
  // (the host's current facts each time: its grant generation is part of the session record)
  const facts = await postToHost(paired.port, "/demo/status", {});
  if (facts.fleet !== paired.fleet || facts.host !== paired.host) {
    await forgetPairing();
    throw new Error("That host isn't the one this browser paired with (its demo state was reset). Pair again.");
  }
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", paired.keys.publicKey));
  const channel: HostChannel = {
    url: facts.url,
    aud: facts.aud,
    fleet: facts.fleet,
    host: facts.host,
    hostKey: facts.hostKey,
    host_gen: facts.host_gen,
    chain_seq: paired.chain_seq,
    device: {
      id: paired.device_id,
      signer: {
        type: "sb.browser-session.v1",
        publicRaw: publicKey,
        sign: async (message: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", paired.keys.privateKey, message)),
      },
    },
  };
  element("pair").hidden = true;
  element("forget").hidden = false;
  element("tabs").hidden = false;
  filesView?.destroy();
  filesView = null;
  pythonView?.destroy();
  pythonView = null;
  // (the host's files and its Python kernel, each over the same kind of channel: mounted when its tab first opens)
  const tabs = ["term", "files", "python"] as const;
  const showTab = (tab: (typeof tabs)[number]) => {
    for (const name of tabs) {
      element(name).style.display = name === tab ? "block" : "none";
      element(`tab-${name}`).setAttribute("aria-selected", String(name === tab));
    }
    if (tab === "files" && !filesView) filesView = mountHostFiles(element("files"), () => openHostFiles(channel));
    if (tab === "python" && !pythonView) {
      pythonView = mountPythonCell(element("python"), async () => {
        const kernel = await openHostKernel(channel, "python");
        return startKernelSession(kernel.socket, kernel.close);
      });
    }
  };
  for (const name of tabs) element(`tab-${name}`).onclick = () => showTab(name);
  element("where").textContent = `on ${facts.host_name} (127.0.0.1:${paired.port})`;
  const terminalElement = element("term");
  terminalElement.style.display = "block";
  view?.close();
  view = mountHostTerminal(terminalElement, async () => {
    const terminal = await openHostTerminal(channel);
    // (every output byte this page receives, counted, so a test can check nothing was dropped: window.sagebrushHostDemo)
    const listen = terminal.listen.bind(terminal);
    terminal.listen = (handlers) =>
      listen({
        ...handlers,
        output: (bytes) => {
          demoStats.outputBytes += bytes.length;
          return handlers.output(bytes);
        },
      });
    showStatus("Connected");
    return terminal;
  });
}

function showPairing(message = "", isError = false) {
  view?.close();
  view = null;
  filesView?.destroy();
  filesView = null;
  pythonView?.destroy();
  pythonView = null;
  element("python").style.display = "none";
  element("tabs").hidden = true;
  element("files").style.display = "none";
  element("term").style.display = "none";
  element("pair").hidden = false;
  element("forget").hidden = true;
  element("where").textContent = "";
  showStatus(message, isError);
  element<HTMLInputElement>("code").focus();
}

async function start() {
  if (!globalThis.crypto?.subtle) return showPairing("This page needs WebCrypto: open it at http://127.0.0.1:<port>/ (not a file).", true);
  const portFromUrl = new URLSearchParams(location.search).get("port");
  if (portFromUrl) element<HTMLInputElement>("port").value = portFromUrl;
  element("go").onclick = async () => {
    const code = element<HTMLInputElement>("code").value;
    const port = Number(element<HTMLInputElement>("port").value);
    if (!Number.isInteger(port) || port < 1024 || port > 65534) return showStatus("The host port is a number like 7780.", true);
    try {
      await openTerminal(await pair(code, port));
    } catch (error: any) {
      showStatus(String(error?.message ?? error), true);
    }
  };
  element("code").onkeydown = (event) => {
    if ((event as KeyboardEvent).key === "Enter") element("go").click();
  };
  element("forget").onclick = async () => {
    await forgetPairing();
    showPairing("Forgotten. Pair again with a new code.");
  };
  const paired = await loadPairing().catch(() => undefined);
  if (!paired) return showPairing();
  try {
    await openTerminal(paired);
  } catch (error: any) {
    showPairing(String(error?.message ?? error), true);
  }
}
start();
