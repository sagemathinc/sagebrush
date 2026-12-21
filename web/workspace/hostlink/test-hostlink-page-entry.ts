// The page entry for test-hostlink-page.mjs: the Agents page's hosts module (its pairing link handling and dialogs),
// after the agent link's reader (../pair-link.ts, first, as the Agents page imports it), and this browser's device key,
// with a few probes the test calls. The account menu (../account.ts), whose Sign out forgets this browser's hosts
// (sign-out.ts), in the bar where the page has it.
import { pairLink } from "../pair-link";
import "../../agents/page/hosts";
import { hooks } from "../../agents/page/hooks";
import { mountAccount } from "../account";
import { deviceKey, resetDeviceKey } from "./device-key";
import type { HostClient } from "./host-client";
import { hostRecords, keepHost, openHost, type HostRecord } from "./hosts";
import { forgetHosts, linkEpoch } from "./sign-out";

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
// (this tab's open host links, and how each ended)
const links: { client: HostClient; ended: { code: number; reason: string } | null }[] = [];
(window as any).h = {
  records: () => hostRecords(),
  plant: (r: HostRecord) => keepHost(r),
  epoch: () => linkEpoch(),
  forget: () => forgetHosts(),
  resetKey: () => resetDeviceKey(),
  async open(r?: HostRecord) {
    const o = await openHost(r ?? hostRecords()[0], { relays: [] });
    if ("failed" in o) return { failed: o.failed };
    const l = { client: o.client, ended: null as { code: number; reason: string } | null };
    void o.client.closed.then((c) => { l.ended = c; });
    links.push(l);
    return { open: links.length };
  },
  ended: () => links.map((l) => l.ended),
  publicKey: () => deviceKey().then((d) => [...d.publicRaw].join(",")),
  hasDeviceDb: () => indexedDB.databases().then((d) => d.some((x) => x.name === DB)),
};
const slot = document.getElementById("acct");
if (slot) mountAccount(slot);
(window as any).hooksRun = () => { for (const f of hooks.headerRender) f(undefined as any); };
(window as any).ready = true;
