// Each paired host's files in the Files section (P4, the page's side), behind the next UI and the hosts preview switch:
// one location per host (workspace/hostlink/host-location.ts, over the host's one link, host-live.ts), its home folder
// at the top. Kept in step with this browser's host records: a host paired is added, one forgotten is removed (and its
// link closed); a record changed in another tab is picked up too.
import { registerLocation } from "../../workspace/locations";
import { hostRecords, HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { hostLocation } from "../../workspace/hostlink/host-location";
import { placeOf } from "../../../host/src/address";
import { dropLink, hostConn } from "./host-live";
import { uiNext } from "./ui-flag";

const preview = () => { try { return localStorage.getItem("sb-hosts-preview") === "1"; } catch { return false; } };

type Mounted = { key: string; off: () => void; close: () => void };
const mounted = new Map<string, Mounted>();
// (a record is mounted as it is: a host renamed, or paired again with new ways in, is mounted afresh)
const keyOf = (r: HostRecord) => JSON.stringify([r.name, r.key, r.relay ?? "", r.port ?? 0]);

export function syncHostFiles() {
  const now = new Map(hostRecords().map((r) => [r.id, r]));
  for (const [id, m] of mounted) {
    const r = now.get(id);
    if (r && keyOf(r) === m.key) continue;
    m.off(); m.close(); mounted.delete(id);
    if (!r) dropLink(id);
  }
  for (const [id, r] of now) {
    if (mounted.has(id)) continue;
    const loc = hostLocation(hostConn(r), { id, label: r.name, place: placeOf(r.name) });
    let off: () => void;
    try { off = registerLocation(loc); } catch (e) { console.warn("host files:", e); loc.close(); continue; }
    mounted.set(id, { key: keyOf(r), off, close: () => loc.close() });
  }
}

if (typeof window !== "undefined" && uiNext() && preview()) {
  syncHostFiles();
  window.addEventListener(HOSTS_CHANGED, syncHostFiles);
  // (another tab paired or forgot a host)
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === "sb-hosts-v1") syncHostFiles(); });
}
