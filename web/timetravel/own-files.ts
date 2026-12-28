// TimeTravel of this browser's own text files: kept by the file's identity, so a rename or a move keeps it. What an agent
// here writes is known with its name, by the versions the workspace keeps around an agent's write (api.ts Version).
import type { Workspace } from "../workspace/api";
import { authorOf } from "../workspace/author";
import { formOf, lf } from "../workspace/line-ends";
import type { Earlier, TextHistoryOptions } from "./text-history";

/** What a file's history is kept under in this browser's history database (api.ts dropContents lets it go with the file). */
export const fileHistoryKey = (fid: string) => `file:${fid}:text`;

type Files = Pick<Workspace, "history" | "versionById" | "pathOfFile" | "others">;
/** `tex`: for the LaTeX editor, whose text has the file's byte-order mark, and "\n" line ends (web/latex/save.ts). */
export function ownHistory(ws: () => Files | null | undefined, fid: () => string | undefined, tex = false): Pick<TextHistoryOptions, "key" | "who" | "earlier" | "mine"> {
  // (the versions an agent's writes left, in the order they were kept)
  const byAgents = async (since: number) => {
    const w = ws(), id = fid(), at = w && id ? await w.pathOfFile(id) : null;
    if (!at?.ok) return [];
    const out: { text: string; by: Earlier["by"] }[] = [];
    for (const v of await w!.history(at.path)) {
      if (v.fid !== id) continue; // (another file may have taken this path since pathOfFile)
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
    // (not once another account has been in here since the page was opened: api.ts others)
    mine: () => !ws()?.others,
  };
}
