// The old origin also has unrelated notebook data. Never clear the whole origin.
// unkernel names every IndexedDB disk "kwdisk:" + its id (class IdbStore in the
// SDK's web.mjs, its only indexedDB.open) and keeps OPFS disks under the root
// directory "kwdisk/". A data disk's id is `${name}-${version}`: /linux/ used the
// default (kwdata-v1) and /agents used lp-claude (lp-claude-v1). The known names
// are also listed for browsers without indexedDB.databases() (Firefox < 126).
export const PREFIX = "kwdisk:";
export const DATABASES = ["kwdisk:kwdata-v1", "kwdisk:lp-claude-v1"];
export const OPFS_DIR = "kwdisk";

/** Delete every unkernel disk on this origin. A blocked delete (a tab still holds
 * the disk) rejects, so the caller retries on its next load. */
export async function deleteLinuxDisks(db = indexedDB, storage = globalThis.navigator?.storage) {
  const names = new Set(DATABASES);
  if (db.databases) for (const { name } of await db.databases()) if (typeof name === "string" && name.startsWith(PREFIX)) names.add(name);
  await Promise.all([...names].map((name) => new Promise((resolve, reject) => {
    const req = db.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = req.onblocked = () => reject(new Error("Disk cleanup incomplete"));
  })));
  if (storage?.getDirectory) {
    try {
      await (await storage.getDirectory()).removeEntry(OPFS_DIR, { recursive: true });
    } catch (e) {
      if (e?.name !== "NotFoundError") throw e;
    }
  }
}

const SEEN = "sagebrush-linux-moved-v1";
/** Every load deletes; the notice informs once, after a deletion that succeeded. */
export async function cleanup() {
  const status = document.getElementById("status");
  try {
    await deleteLinuxDisks();
  } catch {
    status.textContent = "Could not remove the old Linux disk. Close other Linux tabs and reload this page. Sign out of or revoke old CLI sessions.";
    return;
  }
  let seen = false;
  try { seen = localStorage.getItem(SEEN) === "1"; } catch {}
  if (!seen) {
    document.getElementById("notice").textContent = "Linux in a tab moved to https://linux-dev.sagebrush.space. Your old Linux disk in this browser was removed, including any Claude or Codex sign-in on it. Sign in again there, and sign out of or revoke the old CLI sessions.";
    try { localStorage.setItem(SEEN, "1"); } catch {}
  }
  status.textContent = "Old guest disks stayed on the old origin and were removed from this browser by this page.";
}
