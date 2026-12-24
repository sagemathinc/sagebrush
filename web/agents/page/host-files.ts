// Each paired host's files in the Files section (P4, the page's side), in the next UI:
// one location per host (workspace/hostlink/host-location.ts, over the host's one link, host-live.ts), its home folder
// at the top. Kept in step with this browser's host records: a host paired is added, one forgotten is removed (and its
// link closed); a record changed in another tab is picked up too.
import { forgetPlaces } from "../../workspace/files-tree";
import { registerLocation } from "../../workspace/locations";
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { fileCache } from "../../workspace/file-cache";
import { hostLocation } from "../../workspace/hostlink/host-location";
import { placeOf } from "../../../host/src/address";
import { dropLink, hostConn, onOurs, ourHosts } from "./host-live";
import { keepTexReady } from "./place-views";
import { uiNext } from "./ui-flag";
import { dropFilesBeside, dropTabsOf } from "./home";

type Mounted = { key: string; off: () => void; close: () => void };
const mounted = new Map<string, Mounted>();
// (the hosts' files this browser read lately, kept in it so they open at once; a forgotten host's are forgotten)
const cache = fileCache();
// (a record is mounted as it is: a host renamed, or paired again with new ways in, is mounted afresh)
const keyOf = (r: HostRecord) => JSON.stringify([r.name, r.key, r.relay ?? "", r.port ?? 0]);

export function syncHostFiles() {
  const now = new Map((ourHosts() ?? []).map((r) => [r.id, r]));
  void cache.keepOnly(new Set(now.keys()));
  for (const [id, m] of mounted) {
    const r = now.get(id);
    if (r && keyOf(r) === m.key) continue;
    m.off(); m.close(); mounted.delete(id);
    if (!r) { dropLink(id); dropTabsOf((p) => p === `machine:${id}`, false); forgetPlaces((p) => p === `machine:${id}`); }
  }
  for (const [id, r] of now) {
    if (mounted.has(id)) continue;
    const loc = hostLocation(hostConn(r), { id, label: r.name, place: placeOf(r.name), cache });
    let off: () => void;
    try { off = registerLocation(loc); } catch (e) { console.warn("host files:", e); loc.close(); continue; }
    mounted.set(id, { key: keyOf(r), off, close: () => loc.close() });
  }
  if (mounted.size) keepTexReady();
}

if (typeof window !== "undefined" && uiNext()) {
  syncHostFiles();
  onOurs.add(syncHostFiles);
  window.addEventListener(HOSTS_CHANGED, syncHostFiles);
  window.addEventListener(HOSTS_FORGOTTEN, () => { syncHostFiles(); const of = (p: string) => p.startsWith("machine:"); dropTabsOf(of, true); dropFilesBeside(of); forgetPlaces(of); });
  // (another tab paired or forgot a host)
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === "sb-hosts-v1") syncHostFiles(); });
}
