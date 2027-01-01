// Each paired host's files in the Files section (P4, the page's side), in the next UI:
// one location per host (workspace/hostlink/host-location.ts, over the host's one link, host-live.ts), its home folder
// at the top. Kept in step with this browser's host records: a host paired is added, one forgotten is removed (and its
// link closed); a record changed in another tab is picked up too.
// Beside them, a place for each host that this browser isn't paired with whose folder is saved in Cloud and opens with
// the account's keys (host-drive.ts savedElsewhere): its copy, read only.
import { changeRecent, forgetPlaces } from "../../workspace/files-tree";
import { registerLocation } from "../../workspace/locations";
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { hostFiles } from "../../workspace/file-cache";
import { HostFileError, hostLocation, type HostConn } from "../../workspace/hostlink/host-location";
import { placeOf } from "../../../host/src/address";
import { dropLink, hostConn, linkOf, onOurs, ourHosts } from "./host-live";
import { copyOf, dropByKeys, followDrive, keepCopies, keyedCopy, onDrive, placesAnew, savedElsewhere, sitesHosts } from "./host-drive";
import { onAccount, setAccountHere } from "./account-here";
import { uiNext } from "./ui-flag";
import { dropFilesBeside, dropTabsOf, unnameHosts } from "./home";
import { keepTexReady } from "./place-views";

type Mounted = { key: string; off: () => void; close: () => void; /** its saved copies changed */ copies?: () => void };
const mounted = new Map<string, Mounted>();
// (the hosts' files this browser read lately, kept in it so they open at once; a forgotten host's are forgotten)
const cache = hostFiles();
// (a record is mounted as it is: a host renamed, or paired again with new ways in, is mounted afresh. Not for another port
//  of its own, which the page learns from the host: the link reads that as it opens, and the files open here stay)
const keyOf = (r: HostRecord) => JSON.stringify([r.name, r.key, r.relay ?? ""]);

/** A host's files out of the page: Home's tabs of them, but those with text not saved, and what the Files panel saw. */
function forgetFilesOf(id: string) { const of = (p: string) => p === `machine:${id}`; dropTabsOf(of, false); forgetPlaces(of); }

export function syncHostFiles() {
  // (signed out, or not known yet whose they are: away, and their files' tabs stay for when they're back)
  const ours = ourHosts(), now = new Map((ours ?? []).map((r) => [r.id, r]));
  // (…and nothing kept of their files, or of a copy in Cloud, is forgotten for that)
  if (ours) { void keepCopies(new Set(now.keys())); void cache.keepOnly(new Set(now.keys())); }
  for (const [id, m] of mounted) {
    const r = now.get(id);
    if (r && keyOf(r) === m.key) continue;
    m.off(); m.close(); mounted.delete(id);
    if (!r) dropLink(id);
    if (!r && ours) forgetFilesOf(id);
  }
  // (the hosts of copies: gone with the person, and each once the host itself is here)
  if (!ours) { dropByKeys(); letGo(() => true); }
  letGo((id) => now.has(id));
  for (const [id, m] of [...saved]) if (savedPlace(m.name) !== m.place) { letGo((x) => x === id); mountSaved(id, m.name); }
  for (const [id, r] of now) {
    if (mounted.has(id)) continue;
    const loc = hostLocation(hostConn(r), { id, label: r.name, place: placeOf(r.name), cache, copy: copyOf(id) });
    let off: () => void;
    try { off = registerLocation(loc); } catch (e) { console.warn("host files:", e); loc.close(); continue; }
    // (it let this browser go: its files' names go too, those opened last among them; what's open beside a chat stays with it)
    const link = linkOf(r), gone = () => { forgetFilesOf(id); changeRecent((t) => (t.startsWith(`${placeOf(r.name)}:`) ? null : t)); };
    link.letGo.add(gone);
    const unfollow = followDrive(r);
    mounted.set(id, { key: keyOf(r), off, copies: loc.copyChanged, close: () => { link.letGo.delete(gone); unfollow(); loc.close(); } });
  }
  if (mounted.size) keepTexReady();
}

/** the places of copies whose host isn't paired here */
const saved = new Map<string, Mounted & { name: string; place: string }>();
function letGo(which: (id: string) => boolean) { for (const [id, m] of saved) if (which(id)) { m.off(); m.close(); saved.delete(id); } }
/** (a host this browser has no way to) */
const nowhere = (say: () => string): HostConn => ({
  online: () => false, ensure: async () => { throw new HostFileError(say(), "offline"); }, call: async () => ({ closed: { code: 1000, reason: "not paired" } }),
  onNotify: () => () => {}, onState: () => () => {}, persists: true,
});
/** The name of such a place in addresses: never one that a paired host has. */
function savedPlace(name: string): string {
  const taken = new Set((ourHosts() ?? []).map((r) => placeOf(r.name)));
  const own = placeOf(name);
  let p = own;
  for (let n = 1; taken.has(p); n++) p = `${own.slice(0, 54).replace(/-$/, "")}-copy${n > 1 ? n : ""}`;
  return p;
}
function mountSaved(id: string, name: string) {
  const place = savedPlace(name), loc = hostLocation(nowhere(() => `${name} isn't paired with this browser`), { id, label: name, place, copy: copyOf(id), copyAfterMs: 0 });
  try { saved.set(id, { key: name, name, place, off: registerLocation(loc), copies: loc.copyChanged, close: () => loc.close() }); } catch (e) { console.warn("host files:", e); loc.close(); }
}
let looking: Promise<void> | null = null, again = false;
/** Kept in step with what the site has, and what the account's keys open here. */
export function syncSaved(): Promise<void> {
  again = true;
  return (looking ??= (async () => {
    while (again) {
      again = false;
      if (!ourHosts()) return;
      const had = new Map([...mounted.keys()].map((id) => [id, keyedCopy(id)]));
      const l = await savedElsewhere().catch((e) => { console.warn("host files:", e); return null; });
      // (a paired host that's off may have been looked for in Cloud before the account's keys opened its copy: once more)
      for (const [id, m] of mounted) if (keyedCopy(id) !== (had.get(id) ?? "")) m.copies?.();
      // (not known: what's there stays)
      if (!l) return;
      const ours = ourHosts();
      if (!ours) return;
      const want = new Map<string, { id: string; name: string }>(l.filter((r) => !ours.some((x) => x.id === r.id)).map((r): [string, { id: string; name: string }] => [r.id, r]));
      letGo((id) => want.get(id)?.name !== saved.get(id)!.key);
      for (const [id, r] of want) {
        // (its place stays: what it shows is looked at anew)
        if (saved.has(id)) { saved.get(id)!.copies?.(); continue; }
        if (mounted.has(id)) continue;
        mountSaved(id, r.name);
      }
    }
  })().finally(() => { looking = null; }));
}

if (typeof window !== "undefined" && uiNext()) {
  syncHostFiles();
  placesAnew.run = syncSaved;
  onAccount.add(() => void syncSaved());
  let there = "";
  onDrive.add(() => { const now = sitesHosts(); if (now === there) return; there = now; for (const m of mounted.values()) m.copies?.(); void syncSaved(); });
  onOurs.add(() => { syncHostFiles(); void syncSaved(); });
  window.addEventListener(HOSTS_CHANGED, () => { syncHostFiles(); void syncSaved(); });
  window.addEventListener(HOSTS_FORGOTTEN, (e) => {
    // (whose this page was is over, but where it's the new account's own: that's why the hosts went)
    if ((e as CustomEvent).detail !== "other") setAccountHere(null);
    dropByKeys(); letGo(() => true);
    syncHostFiles(); const of = (p: string) => p.startsWith("machine:"); dropTabsOf(of, true); dropFilesBeside(of); forgetPlaces(of); unnameHosts();
    void syncSaved();
  });
  // (another tab paired or forgot a host)
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === "sb-hosts-v1") syncHostFiles(); });
}
