// What the Console (console.ts) asks of its page, one for index.html's and for notebook-console.ts's: its commands run in
// `kernel`, an interpreter of its own, whose start may be refused, or fail: said then, and the prompt is there all the same.
import type { Host } from "./console";

export function consoleHost(o: {
  kernel: any;
  /** the notebook's language (the console runs in it) */
  mode(): string;
  /** what draws its pictures and controls (a notebook component's `output`), in `plot`, which `pictures` shows */
  output(): any;
  plot: HTMLElement;
  pictures(): HTMLElement;
  /** the page's line about it */
  status(text: string): void;
  announce(text: string): void;
}): Host & { started(): Promise<string> } {
  const { kernel, plot } = o;
  /** Its start is over: "", or why it can't run anything. */
  const started = async () => {
    const why = (await kernel.whenReady()) ? "" : String(kernel.unready ?? "Python couldn't start");
    // (closed with its page meanwhile: nothing to say)
    if (kernel.worker) o.status(why ? `console: ${why}` : `console ready (sagebrush ${kernel.version}): a scratchpad with its own interpreter`);
    return why;
  };
  // (exit(), quit() or Ctrl+D at an empty prompt: this session ends and a new one starts, its pictures gone too)
  const end = () => {
    o.output().forget(plot);
    plot.replaceChildren();
    plot.hidden = true;
    kernel.restart("");
    return started();
  };
  return {
    started,
    end,
    // Pictures (and @interact controls) from the console go to the panel beside it.
    run: (src, out) => new Promise((resolve) => kernel.execute(src, { mode: o.mode(), repl: true }, {
      start() {}, out, done: (_ms: number, info: any) => void (info?.exited ? end().then((why) => resolve({ ended: why })) : resolve()),
      display(b: Record<string, string>) { const box = o.pictures(); box.replaceChildren(); o.output().display(box, b); out(`[${b["text/plain"] ?? "picture"}: shown on the right]\n`, false); },
      interact(spec: object) { const box = o.pictures(); o.output().forget(box); box.replaceChildren(); o.output().interact(box, spec); out("[controls shown on the right]\n", false); },
      clear() {},
      stopped(message: string) { out("\n" + message.trim() + "\n", true); resolve(); },
      // (`note`: why it wasn't run)
      skipped(info?: { note?: string }) { if (info?.note) out(info.note.trim() + "\n", true); resolve(); },
    })),
    more: (src) => kernel.ask({ check: src }, o.mode(), false).then((m: any) => !!m.more),
    complete: (line) => kernel.ask({ complete: line }, o.mode(), {}).then((m: any) => [m.matches ?? [], m.prefix ?? ""]),
    interrupt: () => kernel.interrupt(),
    sage: () => o.mode() === "sage",
    version: () => kernel.version,
    announce: o.announce,
  };
}
