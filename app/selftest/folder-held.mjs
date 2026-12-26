// Whether another process still holds a web view's data folder, and the wait until none does (run.mjs, two windows).
// On Windows a window's WebView2 is a process of its own, which goes on for a moment after the app has quit and holds
// its folder meanwhile: the app removes the folder at the first launch after that, so the self-test starts that launch
// only once the folder is free.
import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";

/** Why `dir` is still held: "" if it isn't.  Held: Chromium's lock file is there (it goes when its process ends), or
 *  the folder can't be renamed (Windows refuses while a file in it is open).  `dir` is as it was afterwards. */
export function heldBy(dir, { exists = existsSync, rename = renameSync } = {}) {
  if (exists(join(dir, "EBWebView", "lockfile"))) return "its web view's lock file is there";
  const aside = `${dir}-free`;
  try { rename(dir, aside); } catch (e) { return e.code === "ENOENT" ? "" : `it can't be renamed (${e.code})`; }
  // (and back; something may have opened a file in it meanwhile: tried again, for up to 5 s)
  for (let i = 0; ; i++) {
    try { rename(aside, dir); return ""; } catch (e) { if (i === 50) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
  }
}

/** Waits until none of `dirs` is held, at most `most` ms: {ms, first, last}, `first` why one was held when asked first and
 *  `last` why one still is at the end ("" for neither). */
export async function untilFree(dirs, most, { held = heldBy, now = () => performance.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const t0 = now(), ask = () => dirs.map((d) => held(d)).find(Boolean) ?? "";
  const first = ask();
  let last = first;
  while (last && now() - t0 < most) { await wait(100); last = ask(); }
  return { ms: Math.round(now() - t0), first, last };
}
