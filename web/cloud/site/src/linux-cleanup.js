// The old origin also has unrelated notebook data. Never clear the whole origin.
// Release gate: pin these from the MIT web.mjs or _chunks/core.mjs of
// unkernel-0.2.0-261123-8f039c5 before enabling deletion. Never guess a prefix.
export const DATABASES = [];
export const PREFIX = "";

export async function deleteLinuxDisks(db = indexedDB) {
  if (!DATABASES.length) throw new Error("No verified disk names");
  const names = new Set(DATABASES);
  if (PREFIX && db.databases) {
    for (const { name } of await db.databases()) if (name?.startsWith(PREFIX)) names.add(name);
  }
  await Promise.all([...names].map((name) => new Promise((resolve, reject) => {
    const req = db.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = req.onblocked = () => reject(new Error("Disk cleanup incomplete"));
  })));
}

const SEEN = "sagebrush-linux-moved-v1";
export async function cleanup() {
  const status = document.getElementById("status");
  let seen = false;
  try { seen = localStorage.getItem(SEEN) === "1"; } catch {}
  if (!seen) {
    try {
      await deleteLinuxDisks();
    } catch {
      status.textContent = "Could not remove the old Linux disk. Close other Linux tabs and reload this page. Sign out of or revoke old CLI sessions.";
      return;
    }
    document.getElementById("notice").textContent = "Linux in a tab moved to https://linux-dev.sagebrush.space. Your old Linux disk in this browser was removed, including any Claude or Codex sign-in on it. Sign in again there, and sign out of or revoke the old CLI sessions.";
    try { localStorage.setItem(SEEN, "1"); } catch {}
  }
  status.textContent = "Old guest disks stayed on the old origin and were removed from this browser by this page.";
}
