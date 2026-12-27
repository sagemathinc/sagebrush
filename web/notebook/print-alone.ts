// Printing a notebook that is one part of a page (a pane beside a chat), as its own page prints it: itself alone, light,
// its name on top and as the PDF's. `shown`: what is printed now, or null where it isn't shown: the page prints as it is.
// Ctrl+P and the page's own Print are one: both ask here as the browser begins (beforeprint), and only then is anything on
// the page changed, till it's over (afterprint).
export type Printed = { root: HTMLElement; name: string; line: string };

const CSS = `#sb-printhead { display: none; }
@media print {
  @page { margin: 14mm 12mm; }
  html.sb-printing:root:root { --bg: #fff; --ink: #111; --fg: #111; --muted: #555; --line: #ccc; --card: #fff; --cell: #fff; --code: #f4f4f1; --edbg: #f8f8f6; --accent: #4a6b49; --accent2: #8aa37b; --err: #b3261e;
    --hk: #8a3b8f; --hb: #2a6fb0; --hs: #975200; --hn: #0b7a52; --hc: #5f665f; --hd: #7f5800; --hf: #2350a8; color-scheme: light; }
  html.sb-printing * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html.sb-printing body :not(.sb-printin, .sb-printed, .sb-printed *, #sb-printhead, #sb-printhead *) { display: none !important; }
  html.sb-printing, html.sb-printing body, html.sb-printing .sb-printin, html.sb-printing .sb-printed { display: block !important; position: static !important; float: none !important; width: auto !important; min-width: 0 !important; max-width: none !important;
    height: auto !important; min-height: 0 !important; max-height: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; transform: none !important; contain: none !important; background: #fff !important; box-shadow: none !important; }
  html.sb-printing body { font-size: 13px; }
  html.sb-printing #sb-printhead { display: block; margin: 0 0 10px; border-bottom: 1px solid var(--line); }
  html.sb-printing #sb-printhead h1 { font-size: 20px; margin: 0; }
  html.sb-printing #sb-printhead p { margin: 2px 0 8px; color: var(--muted); font-size: 11px; }
  html.sb-printing .sb-printed a { color: inherit; }
  /* (an output wider than the page: all of it, smaller (fit), its cells broken where even that isn't enough) */
  html.sb-printing .sb-printed :is(.html-out, .md-out, .latex-out) { contain: none; overflow: visible; }
  html.sb-printing .sb-printed .sb-printfit { zoom: var(--sb-printfit); }
  html.sb-printing .sb-printed .sb-printfit :is(td, th) { white-space: normal !important; overflow-wrap: anywhere; }
}`;

/** What an output has on paper, in CSS pixels: a portrait A4 or Letter page less its margins and the cells' numbers. */
const PAPER = 620;
/** Outputs that are wider than that made to fit; returns how to undo it. */
function fit(root: HTMLElement): () => void {
  const undo: (() => void)[] = [];
  for (const e of root.querySelectorAll<HTMLElement>(".html-out, .md-out, .latex-out")) {
    const was = e.style.cssText;
    e.style.cssText = `${was};width:${PAPER}px !important;max-width:none !important;overflow:auto !important`;
    const wide = e.scrollWidth;
    e.style.cssText = was;
    if (wide <= PAPER + 1) continue;
    e.classList.add("sb-printfit");
    e.style.setProperty("--sb-printfit", String(Math.max(0.4, PAPER / wide)));
    undo.push(() => { e.classList.remove("sb-printfit"); e.style.cssText = was; });
  }
  return () => undo.forEach((f) => f());
}

/** Prints what `shown` says alone, from now until `signal`. */
export function printAlone(shown: () => Printed | null, signal: AbortSignal): void {
  let undo: (() => void) | null = null;
  const over = () => { undo?.(); undo = null; };
  addEventListener("beforeprint", () => {
    over();
    const p = shown(), html = document.documentElement;
    // (another notebook of the page has it already)
    if (!p || !p.root.isConnected || html.classList.contains("sb-printing")) return;
    if (!document.getElementById("sb-printcss")) document.head.append(Object.assign(document.createElement("style"), { id: "sb-printcss", textContent: CSS }));
    const head = Object.assign(document.createElement("div"), { id: "sb-printhead" }), title = document.title, on: Element[] = [];
    head.append(Object.assign(document.createElement("h1"), { textContent: p.name }), Object.assign(document.createElement("p"), { textContent: p.line }));
    for (let e = p.root.parentElement; e && e !== document.body; e = e.parentElement) { e.classList.add("sb-printin"); on.push(e); }
    p.root.classList.add("sb-printed");
    p.root.before(head);
    const unfit = fit(p.root);
    html.classList.add("sb-printing");
    document.title = p.name;
    undo = () => {
      unfit();
      html.classList.remove("sb-printing");
      p.root.classList.remove("sb-printed");
      for (const e of on) e.classList.remove("sb-printin");
      head.remove();
      if (document.title === p.name) document.title = title;
    };
  }, { signal });
  addEventListener("afterprint", over, { signal });
  signal.addEventListener("abort", over);
}
