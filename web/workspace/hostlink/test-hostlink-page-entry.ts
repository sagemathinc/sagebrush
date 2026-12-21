// The page entry for test-hostlink-page.mjs: the Agents page's hosts module (its pairing link handling and dialogs),
// after the agent link's reader (../pair-link.ts, first, as the Agents page imports it), and this browser's device key,
// with a few probes the test calls.
import { pairLink } from "../pair-link";
import "../../agents/page/hosts";
import { hooks } from "../../agents/page/hooks";
import { deviceKey } from "./device-key";

const DB = "sagebrush-host-device-v1";
const kept = () => new Promise<CryptoKeyPair | undefined>((resolve, reject) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("keys"); };
  r.onerror = () => reject(r.error);
  r.onsuccess = () => { const g = r.result.transaction("keys", "readonly").objectStore("keys").get("x25519"); g.onsuccess = () => { r.result.close(); resolve(g.result); }; g.onerror = () => reject(g.error); };
});

(window as any).t = {
  pairLink: () => pairLink(),
  deviceKey: () => deviceKey(),
  async kept() { const k = await kept(); return k ? { extractable: k.privateKey.extractable, alg: k.privateKey.algorithm.name } : null; },
  async exportPrivate(format: "pkcs8" | "jwk" | "raw") { const k = await kept(); return crypto.subtle.exportKey(format, k!.privateKey); },
  async withoutX25519() {
    const store = { k: undefined as CryptoKeyPair | undefined, get: async () => store.k, put: async (p: CryptoKeyPair) => ((store.k = p), "put" as const), clear: async () => { store.k = undefined; } };
    const real = crypto.subtle.generateKey.bind(crypto.subtle);
    (crypto.subtle as any).generateKey = async () => { throw new Error("no X25519"); };
    try { await deviceKey(store); return { message: "", kept: store.k !== undefined }; } catch (e) { return { message: (e as Error).message, kept: store.k !== undefined }; } finally { (crypto.subtle as any).generateKey = real; }
  },
};
(window as any).hooksRun = () => { for (const f of hooks.headerRender) f(undefined as any); };
(window as any).ready = true;
