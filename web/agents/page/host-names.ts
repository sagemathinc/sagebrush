// What holds for all the agents of a host, in its own window under Details (host-page.ts): whether they may read each other's
// chats (host/src/xchat/xchat.ts), and whether their messages to each other are held for now. (One agent's name, project and
// tags are in its own window: projects.ts.)
import { why } from "../../workspace/hostlink/host-chats";
import { toast } from "./dom";
import { callerOf, type HostLink } from "./host-live";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

type Answer = Awaited<ReturnType<ReturnType<typeof callerOf>["call"]>>;
/** The two switches, each saved as it's pressed. `read`: what the host says they are now. */
export function agentsMay(link: HostLink) {
  const host = link.record.name, h = callerOf(link), note = el("small", { className: "ha-note" });
  const tick = (words: string, small: string) => { const box = el("input", { type: "checkbox", disabled: true }), under = el("small", { textContent: small }); return { box, under, row: el("label", { className: "clq-tick" }, box, el("span", {}, words, under)) }; };
  const HOLD = "Until you untick this, none of their messages goes to another.";
  const reads = tick("They may read each other's chats", "Unticked, they lose the tools for it. The chats are still files on the host."), holds = tick("Hold their messages to each other", HOLD);
  note.setAttribute("role", "status");
  // (`changes`: how often one of them was pressed, or its answer came; `asked`: the last reading)
  let read = false, held = false, wait = 0, wants = false, changes = 0, asked = 0, saving: Promise<void> | null = null;
  const draw = (on = true) => {
    reads.box.checked = read; holds.box.checked = held;
    reads.box.disabled = holds.box.disabled = !on;
    holds.under.textContent = held && wait ? `${wait} ${wait === 1 ? "message waits" : "messages wait"} until you untick this.` : HOLD;
  };
  const change = async (x: typeof reads, what: string, run: () => ReturnType<typeof h.call>, done: (r: Record<string, unknown>) => void) => {
    reads.box.disabled = holds.box.disabled = true; note.textContent = "";
    const r = await run();
    if (r.result) done(r.result as Record<string, unknown>); else note.textContent = `Not saved, ${what}: ${why(r)}.`;
    draw();
    x.box.focus();
  };
  const save = (...a: Parameters<typeof change>) => { changes++; const p: Promise<void> = change(...a).finally(() => { changes++; if (saving === p) saving = null; }); saving = p; };
  reads.box.onchange = () => { const v = reads.box.checked; save(reads, "reading each other's chats", () => h.call("xchat.set", { agents: v }), () => (read = v)); };
  holds.box.onchange = () => {
    const v = holds.box.checked;
    save(holds, "holding their messages", () => h.call("messages.pause", { paused: v }), (r) => {
      held = v; if (!v) wait = 0;
      const gone = Number(r.discarded) || 0;
      if (gone) toast(`${gone} held ${gone === 1 ? "message" : "messages"} couldn't be delivered any more.`, 6000);
    });
  };
  return {
    el: el("dd", { className: "hp-agents" }, reads.row, holds.row, note),
    /** the keyboard there, once it can be used */
    focus: () => { wants = true; },
    async read() {
      const mine = ++asked;
      // (one that began before a change may say what was before it: read again)
      let m: Answer, x: Answer, was: number;
      do {
        await saving;
        was = changes;
        [m, x] = await Promise.all([h.call("messages.list", {}), h.call("xchat.get", {})]);
        if (mine !== asked) return;
      } while (was !== changes);
      const now = m.result as { paused?: unknown; held?: unknown } | undefined, may = (x.result as { agents?: unknown } | undefined)?.agents;
      if (!now || typeof may !== "boolean") { note.textContent = `Not read from ${host}: ${why(now ? x : m)}.`; return; }
      note.textContent = ""; read = may; held = now.paused === true; wait = Array.isArray(now.held) ? now.held.length : 0;
      draw();
      if (wants) { wants = false; reads.box.focus(); }
    },
  };
}
