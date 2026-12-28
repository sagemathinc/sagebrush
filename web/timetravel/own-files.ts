// TimeTravel of this browser's own text files: kept by the file's identity, so a rename or a move keeps it. What an agent
// here writes is known with its name, by the versions the workspace keeps around an agent's write (api.ts Version).
import type { Workspace } from "../workspace/api";
import { authorOf } from "../workspace/author";
import { formOf, lf } from "../workspace/line-ends";
import type { Earlier, Had, TextHistoryOptions } from "./text-history";

/** What a file's history is kept under in this browser's history database (api.ts dropContents lets it go with the file). */
export const fileHistoryKey = (fid: string) => `file:${fid}:text`;

type Files = Pick<Workspace, "history" | "versionById" | "pathOfFile" | "read" | "others">;
/** The last version the workspace has kept of a file so far (0: none). It keeps them for itself, and a Clear leaves them there:
 *  those up to this one are no versions of TimeTravel's any more, in any tab. */
export async function lastKept(w: Pick<Files, "history">, path: string, id: string): Promise<number> {
  return (await w.history(path)).reduce((n, v) => (v.fid === id ? Math.max(n, v.id ?? 0) : n), 0);
}
/** `tex`: for the LaTeX editor, whose text has the file's byte-order mark, and "\n" line ends (web/latex/save.ts). */
export function ownHistory(ws: () => Files | null | undefined, fid: () => string | undefined, tex = false): Pick<TextHistoryOptions, "key" | "who" | "earlier" | "had" | "mine"> {
  // (the versions an agent's writes left, in the order they were kept)
  const byAgents = async (since: number, after = 0) => {
    const w = ws(), id = fid(), at = w && id ? await w.pathOfFile(id) : null;
    if (!at?.ok) return [];
    const out: { text: string; by: Earlier["by"] }[] = [];
    for (const v of await w!.history(at.path)) {
      if (v.fid !== id || (v.id ?? 0) <= after) continue; // (another file may have taken this path since pathOfFile)
      const author = authorOf(v.author);
      if (!author || v.t <= since) continue;
      const f = formOf(await w!.versionById(at.path, v.id!).catch(() => new Uint8Array([0xff])));
      if (f) out.push({ text: tex && f.bom ? "\ufeff" + f.text : f.text, by: { author, step: v.step === "before" ? "before" : "after", at: v.t } });
    }
    return out;
  };
  return {
    key: () => { const id = fid(); return id ? fileHistoryKey(id) : null; },
    who: async (text) => { const v = (await byAgents(0)).at(-1); return v && v.by.step === "after" && v.text === lf(text) ? { author: v.by.author, step: "after" } : null; },
    earlier: byAgents,
    // (the workspace keeps every text that another was written over, and has the one that's there now. Read until none was
    //  written meanwhile, so that none is missing between the two)
    had: async (after, since) => {
      const w = ws(), id = fid();
      for (let i = 0; w && id && !w.others && i < 5; i++) {
        const at = await w.pathOfFile(id);
        if (!at.ok || at.entry.remote) return [];
        const kept = (await w.history(at.path)).filter((v) => v.fid === id), now = await w.read(at.path), then = await w.pathOfFile(id);
        // (read() has the entry and the bytes one after the other: written between the two, they aren't of one another)
        if (now.entry.kind !== "file" || now.entry.fid !== id || now.rev !== at.entry.rev || !then.ok || then.entry.rev !== now.rev) continue;
        const out: Had[] = [];
        let from = since;
        for (const v of kept) {
          const author = authorOf(v.author), step = author ? v.step === "before" ? "before" as const : "after" as const : undefined;
          // (one that was written over at `t` is there since the one before it was)
          const by = author ? { author, step, at: v.t } : { elsewhere: true as const, at: Math.max(from, since) || v.t };
          from = v.t;
          if (v.t < since || v.id! <= after) continue;
          const f = formOf(await w.versionById(at.path, v.id!).catch(() => new Uint8Array([0xff])));
          if (f) out.push({ id: v.id!, t: v.t, text: tex && f.bom ? "\ufeff" + f.text : f.text, by, ...(step === "after" ? { stays: true } : {}) });
        }
        const c = now.content, f = typeof c === "string" ? { text: lf(c), bom: false } : c instanceof Uint8Array ? formOf(c) : null, t = now.entry.updated;
        if (f) out.push({ t, text: tex && f.bom ? "\ufeff" + f.text : f.text, by: { elsewhere: true, at: t }, stays: true });
        return out;
      }
      return [];
    },
    // (not once another account has been in here since the page was opened: api.ts others)
    mine: () => !ws()?.others,
  };
}
