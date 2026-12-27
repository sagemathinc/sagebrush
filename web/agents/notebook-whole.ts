// A notebook shown beside the chat, made whole to leave it: its .ipynb downloaded, a copy of it saved, what a failed
// close kept. Each of those is made here, from the notebook as it was when asked (`doc`), so closing the notebook
// meanwhile takes nothing out of it, with its pictures read from the workspace then (never those the page holds).
// What couldn't be put in it is said in `but`; nothing else is left out.
import { PLOTLY } from "../plotly/figure.mjs";
import { embedAttachments } from "../workspace/image-store";

export type Whole = {
  doc: any;
  /** what isn't in it, to put after "Downloaded" or the copy's name ("" when all is) */
  but: string;
};

/** A file to download: its text, or what makes it when it's asked for (`but` as above). */
export type DownloadFile = { name: string; type: string; text: string | (() => Promise<{ text: string; but: string }>) };

/** How long a Plotly figure not drawn yet is waited for. */
export const FIGURES_MS = 10_000;

// The Plotly outputs with no picture beside their data, by cell and place.
function* undrawn(doc: any): Generator<{ id: string; at: number; data: any }> {
  for (const c of doc?.cells ?? []) for (const [at, x] of (Array.isArray(c?.outputs) ? c.outputs : []).entries()) if (x?.data?.[PLOTLY] !== undefined && !x.data["image/png"]) yield { id: c.id, at, data: x.data };
}

/** Each Plotly figure's picture, which the notebook shown (`comp`) draws: put beside its data, as other programs show it.
 *  One that can't be drawn is left as it is, its data in it: how many. */
async function drawFigures(doc: any, comp: any): Promise<{ doc: any; left: number }> {
  const bare = [...undrawn(doc)];
  if (!bare.length) return { doc, left: 0 };
  const ids = new Set(bare.map((b) => b.id));
  const views = comp.cells().filter((c: any) => ids.has(c.id)).flatMap((c: any) => [...c.el.querySelectorAll("sb-plotly-output")]);
  let timer = 0;
  await Promise.race([Promise.allSettled(views.map((v: any) => v.prepareImage())), new Promise((r) => { timer = window.setTimeout(r, FIGURES_MS); })]);
  clearTimeout(timer);
  // (only the pictures are taken from what is shown now, and only of the very same figure)
  const now = new Map<string, any>((comp.snapshot().cells ?? []).map((c: any) => [c.id, c]));
  const png = new Map<any, string>();
  for (const b of bare) {
    const x = now.get(b.id)?.outputs?.[b.at]?.data;
    if (x?.["image/png"] && JSON.stringify(x[PLOTLY]) === JSON.stringify(b.data[PLOTLY])) png.set(b.data, x["image/png"]);
  }
  const cells = doc.cells.map((c: any) => (!ids.has(c.id) ? c : { ...c, outputs: c.outputs.map((x: any) => (png.has(x?.data) ? { ...x, data: { ...x.data, "image/png": png.get(x.data) } } : x)) }));
  return { doc: { ...doc, cells }, left: bare.length - png.size };
}

/** `folder`: the notebook's own pictures' (image-store.ts imageFolder of its ref; null: it has none). `comp`: the component
 *  that shows it, for a file that leaves Sagebrush (a copy in the workspace draws its figures itself). `signal`: the
 *  pictures are waited for no longer. */
export async function wholeNotebook(o: { doc: any; folder: string | null; read(path: string): Promise<Uint8Array | null>; comp?: any; signal?: AbortSignal }): Promise<Whole> {
  const { signal } = o;
  const over = signal && new Promise<null>((r) => (signal.aborted ? r(null) : signal.addEventListener("abort", () => r(null), { once: true })));
  const read = (p: string) => (over ? Promise.race([o.read(p), over]) : o.read(p));
  const pictures = embedAttachments(o.doc, o.folder, read);
  const drawn = o.comp ? await drawFigures(o.doc, o.comp) : { doc: o.doc, left: 0 };
  const { doc: withPictures, missing } = await pictures;
  signal?.throwIfAborted();
  // (pictures are in Markdown and raw cells, figures in code cells: each kind of cell from the one that filled it)
  const doc = drawn.doc === o.doc ? withPictures : { ...withPictures, cells: withPictures.cells!.map((c: any, i: number) => (c.type === "markdown" || c.type === "raw" ? c : drawn.doc.cells[i])) };
  const n = missing.length, m = drawn.left, not: string[] = [];
  if (n) not.push(n === 1 ? "one picture isn't in it: its file couldn't be read" : `${n} pictures aren't in it: their files couldn't be read`);
  if (m) not.push(m === 1 ? "one figure has only its data in it: its picture couldn't be drawn" : `${m} figures have only their data in it: their pictures couldn't be drawn`);
  return { doc, but: not.length ? `, but ${not.join("; ")}` : "" };
}
