// Each paired host's files in the Files section (P4, the page's side), in the next UI:
// one location per host (workspace/hostlink/host-location.ts, over the host's one link, host-live.ts), its home folder
// at the top. Kept in step with this browser's host records: a host paired is added, one forgotten is removed (and its
// link closed); a record changed in another tab is picked up too.
import { forgetPlaces } from "../../workspace/files-tree";
import { registerLocation } from "../../workspace/locations";
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { hostLocation } from "../../workspace/hostlink/host-location";
import { placeOf } from "../../../host/src/address";
import { dropLink, hostConn, onOurs, ourHosts } from "./host-live";
import { copyOf, followDrive, keepCopies } from "./host-drive";
import { uiNext } from "./ui-flag";
import { dropFilesBeside, dropTabsOf, unnameHosts } from "./home";

type Mounted = { key: string; off: () => void; close: () => void };
const mounted = new Map<string, Mounted>();
// (a record is mounted as it is: a host renamed, or paired again with new ways in, is mounted afresh. Not for another port
//  of its own, which the page learns from the host: the link reads that as it opens, and the files open here stay)
const keyOf = (r: HostRecord) => JSON.stringify([r.name, r.key, r.relay ?? ""]);

export function syncHostFiles() {
  // (signed out, or not known yet whose they are: away, and their files' tabs stay for when they're back)
  const ours = ourHosts(), now = new Map((ours ?? []).map((r) => [r.id, r]));
  // (…and nothing kept of a copy in Cloud is forgotten for that)
  if (ours) void keepCopies(new Set(now.keys()));
  for (const [id, m] of mounted) {
    const r = now.get(id);
    if (r && keyOf(r) === m.key) continue;
    m.off(); m.close(); mounted.delete(id);
    if (!r) dropLink(id);
    if (!r && ours) { dropTabsOf((p) => p === `machine:${id}`, false); forgetPlaces((p) => p === `machine:${id}`); }
  }
  for (const [id, r] of now) {
    if (mounted.has(id)) continue;
    const loc = hostLocation(hostConn(r), { id, label: r.name, place: placeOf(r.name), copy: copyOf(id) });
    let off: () => void;
    try { off = registerLocation(loc); } catch (e) { console.warn("host files:", e); loc.close(); continue; }
    const unfollow = followDrive(r);
    mounted.set(id, { key: keyOf(r), off, close: () => { unfollow(); loc.close(); } });
  }
}

if (typeof window !== "undefined" && uiNext()) {
  syncHostFiles();
  onOurs.add(syncHostFiles);
  window.addEventListener(HOSTS_CHANGED, syncHostFiles);
  window.addEventListener(HOSTS_FORGOTTEN, () => { syncHostFiles(); const of = (p: string) => p.startsWith("machine:"); dropTabsOf(of, true); dropFilesBeside(of); forgetPlaces(of); unnameHosts(); });
  // (another tab paired or forgot a host)
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === "sb-hosts-v1") syncHostFiles(); });
}
