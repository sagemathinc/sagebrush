// The notebook's Console (⋯ ▸ Console), one for both pages that show a notebook with the notebook page's toolbar:
// index.html's (#console, a scratchpad with its own interpreter in this browser) and the Agents page's notebooks
// (agents/notebook-chrome.ts: its own interpreter in this browser). As index.html's: the panel's markup and styles are
// the page's (its #console), or consolePanelMarkup()'s for a page that hasn't it, styled the same.

export type ConsoleParts = { el: HTMLElement; term: HTMLElement; plot: HTMLElement; close: HTMLElement; grip: HTMLElement; note?: HTMLElement };
/**
 * The console in `parts`: `kernel()` makes its interpreter (started here, the first time it opens), `createNotebook`
 * the component that draws its pictures and controls, `mode()` the notebook's language (the console runs in it). Returns
 * toggle(show?): open or close it (the first open loads the console's module, sagebrush-console.js, from `base`).
 */
export function consolePanel(o: {
  parts: ConsoleParts;
  kernel(): any;
  createNotebook(root: HTMLElement, opts: object): any;
  mode(): string;
  announce(text: string): void;
  status(text: string): void;
  /** (the page let go of what it showed meanwhile: no console starts) */
  gone?(): boolean;
  /** shown or hidden: the page's own (its button pressed, room below the notebook, in front of its other panels) */
  shown?(show: boolean): void;
  /** the console's interpreter and its panel, once made (the page's tools and its theme) */
  started?(kernel: any, ui: any): void;
  base?: string;
}) {
  const { el: consoleEl, term, plot } = o.parts;
  let consoleUi: any = null, consoleKernel: any = null, consoleNb: any = null;
  async function toggle(show: boolean = consoleEl.hidden === true) {
    if (o.gone?.()) return;
    consoleEl.hidden = !show;
    o.shown?.(show);
    if (!show) return;
    if (consoleUi) return consoleUi.focus();
    o.status("loading console…");
    const { openConsole } = await import(/* @vite-ignore */ new URL("sagebrush-console.js", o.base ?? location.href).href); // loaded on demand, never bundled
    // (signed out of the entry while it loaded: no console, no interpreter started)
    if (o.gone?.()) { consoleEl.hidden = true; o.shown?.(false); return; }
    if (consoleUi) return consoleUi.focus(); // (opened twice while it loaded)
    // a scratchpad: its own interpreter, apart from every notebook (and a
    // notebook component, not shown, that draws its pictures and controls)
    consoleKernel = o.kernel();
    consoleNb = o.createNotebook(document.createElement("div"), { kernel: consoleKernel });
    consoleKernel.start();
    // (in the notebook's language; its pictures and controls drawn by consoleNb)
    const kernel = consoleKernel, nb = { get mode() { return o.mode(); }, get output() { return consoleNb.output; } };
    // (exit(), quit() or Ctrl+D at an empty prompt: this session ends and a new one starts, its pictures gone too)
    const renew = () => new Promise<void>((r) => {
      nb.output.forget(plot);
      plot.replaceChildren();
      plot.hidden = true;
      const off = kernel.on("ready", () => { off(); r(); });
      kernel.restart("");
    });
    const pictures = () => { plot.hidden = false; return plot; };
    consoleUi = openConsole(term, {
      // Pictures (and @interact controls) from the console go to the panel beside it.
      run: (src: string, out: (t: string, err: boolean) => void) => new Promise((resolve) => kernel.execute(src, { mode: nb.mode, repl: true }, {
        start() {}, out, done: (_ms: number, info: any) => (info?.exited ? renew().then(() => resolve(true)) : resolve(undefined)),
        display(b: Record<string, string>) { const box = pictures(); box.replaceChildren(); nb.output.display(box, b); out(`[${b["text/plain"] ?? "picture"}: shown on the right]\n`, false); },
        interact(spec: object) { const box = pictures(); nb.output.forget(box); box.replaceChildren(); nb.output.interact(box, spec); out("[controls shown on the right]\n", false); },
        clear() {},
        stopped(message: string) { out("\n" + message.trim() + "\n", true); resolve(undefined); },
        skipped() { resolve(undefined); },
      })),
      end: renew,
      more: (src: string) => kernel.ask({ check: src }, nb.mode, false).then((m: any) => !!m.more),
      complete: (line: string) => kernel.ask({ complete: line }, nb.mode, {}).then((m: any) => [m.matches ?? [], m.prefix ?? ""]),
      interrupt: () => kernel.interrupt(),
      sage: () => o.mode() === "sage",
      version: () => kernel.version,
      announce: o.announce,
    });
    o.started?.(consoleKernel, consoleUi);
    if (!consoleKernel.ready) await new Promise<void>((r) => { const off = consoleKernel.on("ready", () => { off(); r(); }); });
    o.status(`console ready (sagebrush ${consoleKernel.version}): a scratchpad with its own interpreter`);
  }
  o.parts.close.onclick = () => void toggle(false);
  // (its height, from its grip: dragged, or the arrow keys)
  {
    const grip = o.parts.grip;
    const setH = (h: number) => {
      consoleEl.style.height = Math.max(120, Math.min(innerHeight - 60, h)) + "px";
      o.shown?.(!consoleEl.hidden);
    };
    grip.addEventListener("pointerdown", (e) => {
      grip.setPointerCapture(e.pointerId);
      grip.onpointermove = (m) => setH(innerHeight - m.clientY);
      grip.onpointerup = () => (grip.onpointermove = null);
    });
    grip.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setH(consoleEl.offsetHeight + (e.key === "ArrowUp" ? 30 : -30)); }
    });
  }
  return {
    toggle,
    get kernel() { return consoleKernel; },
    get ui() { return consoleUi; },
    /** Its interpreter ended and its panel gone (the notebook that had it closed). */
    close() { try { consoleKernel?.worker?.terminate?.(); } catch {} try { consoleNb?.destroy?.(); } catch {} consoleEl.remove(); },
  };
}

/** index.html's #console, made for a page that hasn't it (classes, not ids: a page may show several), with `title`
 *  and `note` in its head ("Console", "a fresh, ephemeral session (not the notebook's)"). */
export function consolePanelMarkup(note: string): ConsoleParts {
  styleConsole();
  const el = document.createElement("section");
  el.className = "sb-console";
  el.setAttribute("aria-label", "Console");
  el.hidden = true;
  el.innerHTML = `<div class="grip" role="separator" aria-orientation="horizontal" aria-label="Resize console" tabindex="0"></div>
  <div class="chead"><b>Console</b><span class="cnote"></span><span class="sp"></span><button type="button" aria-label="Close console">✕</button></div>
  <div class="cbody"><div class="cterm"></div><aside class="cplot" aria-label="Console output pictures" hidden></aside></div>`;
  const q = (s: string) => el.querySelector(s) as HTMLElement;
  q(".cnote").textContent = note;
  return { el, term: q(".cterm"), plot: q(".cplot"), close: q(".chead button"), grip: q(".grip"), note: q(".cnote") };
}
// (index.html's #console rules, in the notebook page's light colors)
const CSS = `
.sb-console { --c-code: var(--nb-code, #f3f2ec); --c-line: var(--nb-line, #d4d4cb); --c-cell: var(--nb-cell, #ffffff); --c-muted: var(--nb-muted, #5d645f); --c-fg: var(--nb-fg, #1f2421); --c-accent2: var(--nb-accent2, #8aa37b);
  position: fixed; left: 0; right: 0; bottom: 0; height: 38vh; min-height: 120px; display: flex; flex-direction: column; background: var(--c-code); border-top: 1px solid var(--c-line); box-shadow: 0 -4px 18px rgba(0,0,0,.12); z-index: 45; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--c-fg); }
.sb-console[hidden] { display: none; }
.sb-console .grip { height: 9px; cursor: ns-resize; flex: none; display: flex; justify-content: center; align-items: center; }
.sb-console .grip::after { content: ""; width: 40px; height: 3px; border-radius: 2px; background: var(--c-line); }
.sb-console .grip:hover, .sb-console .grip:focus-visible { background: var(--c-accent2); outline: none; }
.sb-console .chead { display: flex; gap: 10px; align-items: center; padding: 0 12px 4px; font-size: 13px; color: var(--c-muted); flex: none; }
.sb-console .chead b { color: var(--c-fg); }
.sb-console .chead .sp { flex: 1; }
.sb-console .chead button { font: inherit; padding: 1px 8px; font-size: 12px; border: 1px solid var(--c-line); background: var(--c-cell); color: var(--c-fg); border-radius: 6px; cursor: pointer; }
.sb-console .cbody { flex: 1; min-height: 0; display: flex; }
.sb-console .cterm { flex: 1; min-width: 0; min-height: 0; padding: 0 0 4px 12px; }
.sb-console .cplot { width: 45%; overflow: auto; border-left: 1px solid var(--c-line); background: var(--c-cell); }
.sb-console .cplot[hidden] { display: none; }
`;
let styled = false;
function styleConsole() {
  if (styled) return;
  styled = true;
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
}
