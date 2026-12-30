// The kernel.* verbs: notebooks run on this host (kernels/kernels.ts), for the person's paired browsers only, never an
// agent (it has no tool for it) or another host.
//   kernel.start {id, path}      -> {id, path}         (`id`: the page's name for it; `path`: an absolute .ipynb or .tex path)
//   kernel.send {id, m, seq?}    -> {}                 (a message for the interpreter, queued in the order of the calls;
//                                                       seq: the page's number for it, so one sent again is taken once)
//   kernel.interrupt {id, upTo}  -> {}                 (KeyboardInterrupt in the runs up to `upTo`)
//   kernel.attach {id, have}     -> {id, n, seq, runs, lost?} (after a dropped connection: the messages after `have` come first;
//                                                       runs: the numbers of the runs that haven't ended)
//   kernel.stop {id, any?}       -> {stopped}          (by any connection of its device; any: true, the person's own word
//                                                       for one that another of their browsers started)
//   kernel.list {}               -> {kernels: [{id, path, running, started, mine, open}]} (every one of this host's)
//   kernel.install {start?}      -> {version, size, got, state, error?} (the sagebrush program, where there is none: begun
//                                                       with start: true, the person's yes; without, how it goes)
// To the connections a kernel is with, and no other:
//   kernel.msg {id, n, m}        the interpreter's message, numbered from 1 ({id, n, dropped: bytes}: one too large to send)
//   kernel.exit {id, why}        it ended, or didn't start
// A refusal is NOT_ALLOWED with data.reason (KernelError's), or a FILE error for the path, as the fs.* verbs'.
import { FsError, fsError } from "../files/place.ts";
import { KernelError, type Kernels, type Page } from "../kernels/kernels.ts";
import { ERR } from "../protocol.ts";
import { int, obj, str, VerbError, type CallContext, type VerbTable } from "../verbs.ts";

const idOf = (p: Record<string, unknown>) => {
  if (typeof p.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(p.id)) throw new VerbError(ERR.BAD_PARAMS, "id: 1 to 40 letters, digits, _ or -");
  return p.id;
};

export function registerKernelVerbs(verbs: VerbTable, kernels: Kernels) {
  const pages = new Map<string, Page>();
  const pageOf = (ctx: CallContext): Page => {
    const c = ctx.conn;
    if (!c?.id || !c.notify || !c.onClose) throw new VerbError(ERR.NOT_ALLOWED, "a kernel needs a connection that can be told of its messages");
    const id = c.id;
    let p = pages.get(id);
    if (!p) {
      p = { id, device: c.key, notify: (m, x) => c.notify!(m, x) };
      pages.set(id, p);
      c.onClose(() => { pages.delete(id); kernels.closed(id); });
    }
    return p;
  };
  const reg = <T extends object>(name: string, params: (p: Record<string, unknown>) => T, run: (page: Page, p: T) => unknown) =>
    verbs.register({
      name, peers: ["browser"], params: (raw) => params(obj(raw)),
      handler: (p, ctx) => {
        const page = pageOf(ctx);
        try { return run(page, p); }
        catch (e) {
          if (e instanceof KernelError) throw new VerbError(ERR.NOT_ALLOWED, e.message, { reason: e.reason, ...e.more });
          if (e instanceof FsError || typeof (e as NodeJS.ErrnoException)?.code === "string") { const f = fsError(e); throw new VerbError(ERR.FILE, f.message, { reason: f.reason }); }
          throw e;
        }
      },
    });
  reg("kernel.start", (p) => ({ id: idOf(p), path: str(p, "path") }), (page, p) => kernels.start(page, p.id, p.path));
  reg("kernel.send", (p) => ({ id: idOf(p), m: obj(p.m), seq: p.seq === undefined ? undefined : int(p, "seq", { min: 1 }) }), (page, p) => kernels.send(page, p.id, p.m, p.seq));
  reg("kernel.interrupt", (p) => ({ id: idOf(p), upTo: int(p, "upTo") }), (page, p) => kernels.interrupt(page, p.id, p.upTo));
  reg("kernel.attach", (p) => ({ id: idOf(p), have: int(p, "have") }), (page, p) => kernels.attach(page, p.id, p.have));
  const yes = (p: Record<string, unknown>, name: string) => { if (p[name] !== undefined && typeof p[name] !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${name}: true or false`); return p[name] === true; };
  reg("kernel.stop", (p) => ({ id: idOf(p), any: yes(p, "any") }), (page, p) => kernels.stop(page, p.id, p.any));
  reg("kernel.list", () => ({}), (page) => kernels.list(page));
  reg("kernel.install", (p) => ({ start: yes(p, "start") }), (_page, p) => kernels.install(p.start));
}
