// A turn whose agent's program (Claude Code, Codex) isn't on this host yet: it isn't an error. The turn starts, waits for the
// program's install (programs.ts; every turn waiting for it shares the one install) and then runs, with the same message.
//   - How far it is goes out as the turn's own events, so every page sees it, one opened meanwhile too: "model_prep"
//     {state: "load", text, program, step: "download"|"unpack", frac?, done?, total?}, then {state: "ready", text, ms}
//     before the agent is given anything, or {state: "failed", text}, and the turn ends as an error with no other words.
//     (A page from before `program` shows the text and the percent.)
//   - Nothing is downloaded because somebody wrote a message: the first install of a program waits for the person's yes to
//     it (programs.ts allow()), given with its size before them. Until then the turn ends as one whose install failed, its
//     messages kept: "model_prep" {state: "failed", code: "not_installed", size, text}.
//   - Interrupted, the turn ends at once; the install goes on, for the next one.
//   - Left (the host stops), it says no more: its log ends with it still waiting, and the next start takes it up again
//     (chats.ts resume).
import { agentName, type AgentKind, type AgentPrograms, type InstallError, type Progress } from "./programs.ts";
import type { Emit, Turn } from "./turn.ts";

/** Gets a turn's program ready, saying how it goes. Rejects with why, short, for the person. */
export type Prepare = (say: Emit) => Promise<void>;

/** The program isn't here, and the person hasn't been asked. */
class NotInstalled extends Error { readonly code = "not_installed"; constructor(message: string, readonly size?: number) { super(message); } }

const MB = (n: number) => Math.round(n / 1e6), SAY_MS = 500;

/** What gets `k`'s program here; null: it's here. (One that must first say its version may take a while to on a busy
 *  machine: the turn waits for it, and only when there's none is one installed.) */
export function installs(programs: Pick<AgentPrograms, "known" | "findAsync" | "install" | "allowed" | "size">, k: AgentKind): Prepare | null {
  if (programs.known(k)) return null;
  const program = agentName(k);
  return async (say) => {
    if (await programs.findAsync(k)) return;
    const size = programs.size(k);
    if (!programs.allowed(k)) throw new NotInstalled(`${program} isn't installed on this host.${size ? ` Installing it downloads ${MB(size)} MB.` : ""}`, size);
    let bytes = -1, last = "", said = 0, at: Progress | null = null, later: ReturnType<typeof setTimeout> | undefined;
    const tell = (edge = false) => {
      clearTimeout(later); later = undefined;
      // One log entry per percent or MB, whichever is finer. Keep exact first and final counts too.
      const p = at!, unit = p.total ? Math.min(1e6, p.total / 100) : 1e6;
      const now = `${p.step} ${Math.floor(p.got / unit)} ${p.total}`;
      if (now === last && (!edge || bytes === p.got)) return;
      bytes = p.got;
      last = now; said = Date.now();
      say({
        type: "model_prep", state: "load", program, step: p.step,
        text: p.step === "unpack" ? `Installing ${program}` : `Downloading ${program}${p.total ? ` (${MB(p.total)} MB)` : ""}`,
        ...(p.step === "download" ? { done: p.got, ...(p.total ? { total: p.total, frac: Math.min(1, p.got / p.total) } : {}) } : {}),
      });
    };
    return programs.install(k, (p) => {
      // Even a download faster than SAY_MS should show bytes. Send the first immediately and
      // flush the last before installation, including when the registry gave no total.
      if (at && at.step !== p.step) tell(true);
      const first = p.step === "download" && p.got > 0 && !at?.got;
      at = p;
      const wait = !first && last.startsWith(p.step) ? said + SAY_MS - Date.now() : 0;
      if (wait <= 0) tell(first); else later ??= setTimeout(() => tell(), wait);
    }).finally(() => clearTimeout(later)).catch((e: InstallError) => { throw new Error(`Couldn't install ${program}: ${e.brief ?? e.message}`); });
  };
}

/** A turn that waits, and can be left. */
export type Waiting = Turn & { readonly waiting: boolean; leave(): void };

/** The turn that waits for `ready`, then is the one `begin` starts. `again`: it was waiting when the host last stopped, so
 *  it has said that it started. `emit` answers whether the event was kept. `held`: whether it may not begin just now (the
 *  host is about to stop). `off`: just before its agent is given it, what's kept of its waiting goes (false: it can't). */
export function preparedTurn(id: string, program: string, emit: (e: Record<string, unknown>) => boolean, ready: Prepare, begin: (emit: Emit) => Turn, o: { again?: boolean; held?: () => boolean; off?: () => boolean } = {}): Waiting {
  let real: Turn | null = null, over = false, told = false, finish!: (outcome: string) => void;
  const done = new Promise<string>((r) => (finish = r));
  const say: Emit = (e) => { if (!over && !real) { told = true; emit(e); } };
  const end = (outcome: string) => { if (over || real) return; emit({ type: "turn_finished", outcome }); over = true; finish(outcome); };
  const at = Date.now();
  if (!o.again) emit({ type: "turn_started" });
  void (async () => {
    try {
      await ready(say);
      while (!over && o.held?.()) await new Promise((r) => setTimeout(r, 100));
    } catch (e) { say({ type: "model_prep", state: "failed", program, text: (e as Error).message.slice(0, 300), ...(e instanceof NotInstalled ? { code: e.code, ...(e.size ? { size: e.size } : {}) } : {}) }); return end("error"); }
    if (over) return;
    // (from this event on it counts as run, whatever happens: it and what follows are one step. Not kept, its agent is given
    //  nothing: the next start would give it again. Nothing was said of an install, nor had to be: it was here all along)
    if ((told || o.again) && !emit({ type: "model_prep", state: "ready", program, text: `Installed ${program}`, ms: Date.now() - at }) || o.off && !o.off()) {
      say({ type: "model_prep", state: "failed", program, text: `Couldn't start ${program}: this host can't write to its disk` });
      return end("error");
    }
    // (its agent's own start of the turn isn't said twice: a page takes it to mean that what was queued runs now)
    try { real = begin((e) => { if (e.type !== "turn_started") emit(e); }); }
    catch (e) { say({ type: "turn_error", code: "start", message: String((e as Error)?.message ?? e).slice(0, 2000), kind: "program" }); return end("error"); }
    void real.done.then(finish);
  })();
  return {
    id, done,
    get waiting() { return !real && !over; },
    get ended() { return real ? real.ended : over; },
    get limited() { return real?.limited ?? false; },
    canSteer: () => real?.canSteer() ?? false,
    steer: (text, read, person, ids) => real?.steer(text, read, person, ids) ?? false,
    interrupt() { if (real) real.interrupt(); else end("interrupted"); },
    leave() {
      if (real || over) return;
      // (it was still being looked for: said now, so that the next start knows its agent was given nothing)
      if (!told && !o.again) emit({ type: "model_prep", state: "load", program, step: "start", text: `Starting ${program}` });
      over = true;
    },
  };
}
