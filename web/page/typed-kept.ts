// What is typed in a page that can't open this browser's files (its workspace) isn't saved, and the page asks for a
// reload.  It is kept over that reload in the tab's own sessionStorage, and made a notebook of its own by the next page
// here that has the files open: never put over the notebook it was typed in, which may have been changed meanwhile.

const KEY = "sagebrush-typed", MOST = 5;
type Kept = { page: string; doc: any };
const read = (at: Storage): Kept[] => { try { const l = JSON.parse(at.getItem(KEY) ?? "[]"); return Array.isArray(l) ? l.filter((k) => k?.doc?.cells?.length) : []; } catch { return []; } };
const write = (at: Storage, l: Kept[]) => (l.length ? at.setItem(KEY, JSON.stringify(l)) : at.removeItem(KEY));

/** `doc()`: the document shown, if something typed in it isn't saved and can't be from this page; else null.  Kept as the
 * page goes away; taken back if it is shown again as it was (the back button), its text still in it. */
export function keepTyped(at: Storage, doc: () => any) {
  const page = crypto.randomUUID(), others = () => read(at).filter((k) => k.page !== page);
  addEventListener("pagehide", () => {
    const d = doc();
    if (!d) return;
    const kept = [...others().slice(1 - MOST), { page, doc: d }];
    // (too large with its outputs: its text alone; too large even so: the browser's own question before leaving stands)
    try { write(at, kept); } catch { try { write(at, [{ page, doc: { ...d, cells: d.cells.map(({ outputs: _o, ...c }: any) => c) } }]); } catch (e) { console.warn("typed text:", e); } }
  });
  addEventListener("pageshow", (ev) => { if (ev.persisted) try { write(at, others()); } catch {} });
}

/** Each kept document given to `make`, the oldest first, and let go once that has resolved. */
export async function typedKept(at: Storage, make: (doc: any) => Promise<unknown>) {
  for (const k of read(at)) {
    await make(k.doc);
    write(at, read(at).filter((x) => x.page !== k.page));
  }
}
