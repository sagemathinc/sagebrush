// Text of this browser's .tex files that isn't in them: the LaTeX editor keeps each edit as a draft of its own till its file
// has it (latex/drafts.ts), so one closed, or reloaded, before its save leaves the draft, which its next opening brings back.
// An export has the files only; it names these (agents/page/download-all.ts).
import { draftOf, LS_PREFIX } from "../../latex/drafts";
import type { Workspace } from "../api";

const DB = "sagebrush-tex-drafts", AGAIN_MS = 1000, OPEN_MS = 3000;

/** Each file's drafts, by its id. One the person turned down isn't text of the file. */
async function drafts(): Promise<Map<string, string[]>> {
  const by = new Map<string, string[]>();
  const add = (v: unknown) => { const fid = (v as { fid?: unknown } | null)?.fid, d = typeof fid === "string" ? draftOf(v, fid) : null; if (d && !d.down) by.set(d.fid, [...(by.get(d.fid) ?? []), d.text]); };
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(LS_PREFIX)) try { add(JSON.parse(localStorage.getItem(k) ?? "null")); } catch {}
  }
  // (the large ones: a database only a browser that had one has, never made here)
  if ((await indexedDB.databases?.().catch(() => []))?.some((d) => d.name === DB)) await new Promise<void>((done) => {
    const r = indexedDB.open(DB), late = setTimeout(done, OPEN_MS), end = () => { clearTimeout(late); done(); };
    r.onerror = end;
    r.onsuccess = () => {
      const db = r.result;
      try {
        const q = db.transaction("drafts", "readonly").objectStore("drafts").openCursor();
        q.onsuccess = () => { const c = q.result; if (c) { add(c.value); c.continue(); } else { db.close(); end(); } };
        q.onerror = () => { db.close(); end(); };
      } catch { db.close(); end(); }
    };
  });
  return by;
}

const plain = (s: string) => s.replace(/\r\n?/g, "\n");
async function differing(ws: Workspace): Promise<string[]> {
  const out: string[] = [];
  for (const [fid, texts] of await drafts()) {
    const at = await ws.pathOfFile(fid);
    if (!at.ok) continue;
    // (as the editor reads it, a mark at its start kept: latex/save.ts. One that can't be read hasn't the text either)
    const c = await ws.read(at.path).then((r) => r.content, () => null), now = plain(typeof c === "string" ? c : c instanceof Uint8Array ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(c) : "");
    if (texts.some((t) => plain(t) !== now)) out.push(at.path);
  }
  return out;
}
/** The .tex files here with typed text that isn't in them. */
export async function texNotSaved(ws: Workspace): Promise<string[]> {
  if (!(await differing(ws)).length) return [];
  // (typed in just now, in another tab say: saved within the second)
  await new Promise((r) => setTimeout(r, AGAIN_MS));
  return (await differing(ws)).sort();
}
