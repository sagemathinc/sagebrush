// The term.* verbs: the person's terminals on this host (term/terms.ts), for their paired browsers only: never a peer
// host, and no agent's tool reaches a verb. Whose terminal it is comes from the connection's device key, never params.
//   term.open {id, cols, rows} → {id, run, total, cols, rows, joined, hidden, me, age, asked, lost?, by?, cwd?, note?}   (hidden: as for term.input)
//       id "main": the shell, started or joined. Any other id is this browser's own: with cwd, a shell in that folder; with
//       signIn {agent, id, way?}, that sign-in of the host's, whose program the host works out. Its kept output follows.
//       (asked: what a program asks of its terminal in the output before this byte isn't to be answered any more: a page has,
//       or it's too long ago. lost, by: a page of this browser's was the one in use when its connection broke, and none has been
//       since: that page, which was told it is `me` when it joined, answers from the byte it has, but none before `lost`.
//       age: how long ago this run of it started, in ms)
//   term.attach {id, have, run?} → the same   (after a reconnect: the output after byte `have` of that run follows)
//   term.input {id, data (base64), src?, from?} → {typed?, hidden?}   (64 KiB a call; refused as "busy" when the program doesn't
//       read. src: this page's own name for its typing, from: the byte of it this starts at: sent again after a lost
//       answer, it's typed once; typed: how much of it has been taken; hidden: the terminal doesn't show what's typed now, as
//       when it asks for a password)
//   term.ack {id, at} → {}                    (this page has taken the output up to byte `at`: more may come)
//   term.resize {id, cols, rows, use?} → {}   (its size in this page; use: the person is using this page now. The terminal
//       has the size of the page last used)
//   term.close {id} → {}                      (this page is done with it: the shell goes on, one of its own ends)
//   term.end {id, run?, device?} → {ended}    (run: that run of it only, not one started since; device: another
//       browser's, by the fingerprint term.list gives. Neither: also a sign-in of this browser's still being opened,
//       which then never starts)
//   term.endShell {} → {ended, left}          (while everything is stopped only: the shell ends, with all that was ever started
//       in it, also what let go of it; how many ended, and how many couldn't be)
//   term.list {} → {now, terminals: [{id, run, kind, since, attached, mine, device, folder?}], inShell?}   (every one that runs
//       here; folder: a folder's shell's, to the browser it's of. inShell, while everything is stopped: how many programs there
//       are that were started in the shell, besides itself; also with the shell gone. Not there: it can't be told)
// To the pages attached: term.data {id, run, at, data (base64)}, at its end term.exit {id, run, code, why?},
// and as it changes term.pages {id, run, yours, attached}: is this page the one in use (the only one that may answer what a
// program asks of its terminal), and how many show it.
// And term.hidden {id, run, hidden} as it begins, or ceases, to ask for something it doesn't show (a password).
// A refusal is NOT_ALLOWED with data.reason: gone, limit, busy, refused or unsupported. An answer that joins, and
// term.attach's "gone", have `life`, another at each start of the host: did the shell end with the host, or by itself?
import { ERR } from "../protocol.ts";
import { absOf, fsError } from "../files/place.ts";
import { TermError, type SignIn, type Terms, type Viewer } from "../term/terms.ts";
import { int, obj, str, VerbError, type CallContext, type VerbTable } from "../verbs.ts";

export const INPUT_MAX = 64 << 10;
const bad = (why: string) => new VerbError(ERR.BAD_PARAMS, why);
const id = (p: Record<string, unknown>) => {
  const v = str(p, "id", { max: 40 });
  if (!/^[A-Za-z0-9_-]+$/.test(v)) throw bad("id: 1 to 40 letters, digits, - or _");
  return v;
};
const size = (p: Record<string, unknown>) => ({ cols: int(p, "cols", { min: 10, max: 500 }), rows: int(p, "rows", { min: 3, max: 200 }) });
/** Only the params a verb has: one it doesn't know (a program, a variable) is refused, never ignored. */
const only = (p: Record<string, unknown>, keys: string[]) => { for (const k of Object.keys(p)) if (!keys.includes(k)) throw bad(`no param ${JSON.stringify(k.slice(0, 40))} here`); return p; };
const signIn = (v: unknown): SignIn => { const s = only(obj(v), ["agent", "id", "way"]); return { agent: str(s, "agent", { max: 40 }), id: str(s, "id", { max: 64 }), ...(s.way !== undefined ? { way: str(s, "way", { max: 20 }) } : {}) }; };
const folder = (v: unknown) => { try { return absOf(v); } catch (e) { throw bad(`cwd: ${fsError(e).message}`); } };

export function registerTermVerbs(verbs: VerbTable, terms: Terms) {
  const viewer = (ctx: CallContext): Viewer => {
    const c = ctx.conn;
    if (!c?.paired || !c.notify || !c.onClose || !c.id) throw new VerbError(ERR.NOT_ALLOWED, "a terminal needs a paired connection");
    return { id: c.id, key: c.key, notify: (m, p) => c.notify!(m, p), onClose: (f) => c.onClose!(f) };
  };
  const reg = <T>(name: string, keys: string[], params: (p: Record<string, unknown>) => T, run: (p: T, v: Viewer) => unknown) =>
    verbs.register({
      name, peers: ["browser"], params: (raw) => params(only(obj(raw), keys)),
      handler: async (p, ctx) => {
        try { return (await run(p, viewer(ctx))) ?? {}; }
        catch (e) {
          if (e instanceof VerbError) throw e;
          if (e instanceof TermError) throw new VerbError(ERR.NOT_ALLOWED, e.message, { reason: e.reason, ...(e.life ? { life: e.life } : {}) });
          // (never the error's own words: they may name a folder or a program)
          throw new VerbError(ERR.INTERNAL, `${name} failed`);
        }
      },
    });

  reg("term.open", ["id", "cols", "rows", "cwd", "signIn"], (p) => {
    if (p.cwd !== undefined && p.signIn !== undefined) throw bad("cwd or signIn, not both");
    return { id: id(p), size: size(p), from: { ...(p.cwd !== undefined ? { cwd: folder(p.cwd) } : {}), ...(p.signIn !== undefined ? { signIn: signIn(p.signIn) } : {}) } };
  }, (p, v) => terms.open(v, p.id, p.size, p.from));
  reg("term.attach", ["id", "have", "run"], (p) => ({ id: id(p), have: int(p, "have"), run: p.run === undefined ? undefined : str(p, "run", { max: 40 }) }), (p, v) => terms.attach(v, p.id, p.have, p.run));
  reg("term.input", ["id", "data", "src", "from"], (p) => {
    const data = str(p, "data", { max: Math.ceil(INPUT_MAX / 3) * 4 }), b = Buffer.from(data, "base64");
    // (canonical base64 only: what's typed is exactly what was sent)
    if (b.toString("base64") !== data || b.length > INPUT_MAX) throw bad(`data: the bytes, base64 with its padding (at most ${INPUT_MAX >> 10} KiB)`);
    if ((p.src === undefined) !== (p.from === undefined)) throw bad("src and from go together");
    return { id: id(p), data: b, src: p.src === undefined ? undefined : str(p, "src", { max: 40 }), from: int(p, "from", { def: 0 }) };
  }, (p, v) => terms.input(v, p.id, p.data, p.src, p.from));
  reg("term.ack", ["id", "at"], (p) => ({ id: id(p), at: int(p, "at") }), (p, v) => terms.ack(v, p.id, p.at));
  reg("term.resize", ["id", "cols", "rows", "use"], (p) => {
    if (p.use !== undefined && typeof p.use !== "boolean") throw bad("use: true or false");
    return { id: id(p), size: size(p), use: p.use === true };
  }, (p, v) => terms.resize(v, p.id, p.size, p.use));
  reg("term.close", ["id"], (p) => ({ id: id(p) }), (p, v) => terms.close(v, p.id));
  reg("term.end", ["id", "run", "device"], (p) => ({ id: id(p), run: p.run === undefined ? undefined : str(p, "run", { max: 40 }), device: p.device === undefined ? undefined : str(p, "device", { max: 40 }) }), (p, v) => ({ ended: terms.endOne(v, p.id, p.device, p.run) }));
  reg("term.endShell", [], () => ({}), () => terms.endShell());
  reg("term.list", [], () => ({}), (_, v) => { let inShell: number | undefined; try { inShell = terms.inShell(); } catch {} return { now: Date.now(), terminals: terms.list(v), ...(inShell === undefined ? {} : { inShell }) }; });
}
