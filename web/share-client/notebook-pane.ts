// Share… in a notebook's File menu, beside a chat (../agents/notebook-chrome.ts): what the dialog (notebook-share.ts) needs
// of the notebook the pane shows (../agents/notebook-artifact.ts). Both are /sagebrush-share-notebook.js, loaded when it's chosen.
import { openShareSentDb } from "../notebook/stores.js";
import type { NotebookToShare } from "../agents/notebook-artifact";
import { openShareNotebook } from "./notebook-share";

const SITE = new URL("./", import.meta.url);

export async function shareNotebook(o: NotebookToShare): Promise<void> {
  const { comp } = o, name = o.path.split("/").pop()!.replace(/\.ipynb$/i, "");
  await openShareNotebook({
    ws: o.ws, ref: o.ref, name, here: o.here,
    shown: () => comp.snapshot(),
    whole: o.whole,
    toIpynb: (doc) => o.mod.toIpynb(doc),
    stored: o.stored,
    setMeta: (x) => comp.setMeta(x),
    saved: async () => { comp.flush(); await comp.saved(); },
    history: async () => {
      comp.flush();
      await comp.saved();
      const hist = await import(new URL("sagebrush-history.js", SITE).href), p = await o.past();
      try {
        await p.catchUp();
        if (!p.own.versions().length) return null;
        const { cells, mode } = comp.snapshot();
        return await hist.publishedBundle(p.own, { name, mode, cells });
      } finally { p.close(); }
    },
    fileReads: () => comp.fileReads?.() ?? new Map(),
    importInfo: async () => { const k = o.kernel(); return k?.worker ? k.ask({ importInfo: true }, comp.mode, null) : null; },
    sentDb: () => openShareSentDb(),
    back: location.pathname + location.search + location.hash,
  });
}
