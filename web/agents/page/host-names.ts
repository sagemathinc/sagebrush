// What holds for all the agents of a host, in its own window under Details (host-page.ts): whether they may read each other's
// chats (host/src/xchat/xchat.ts), whether their messages to each other are held for now, and how many messages it takes in a
// day from each other computer. (One agent's name, project and
// tags are in its own window: projects.ts.)
import { why } from "../../workspace/hostlink/host-chats";
import { toast } from "./dom";
import { callerOf, type HostLink } from "./host-live";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

type Answer = Awaited<ReturnType<ReturnType<typeof callerOf>["call"]>>;
/** any number of them */
const ANY = -1;
const DAYS = [ANY, 1000, 10_000, 50_000, 100_000], num = (n: number) => (n === ANY ? "Any number" : n.toLocaleString("en"));
/** The switches, each saved as it's pressed. `read`: what the host says they are now. */
export function agentsMay(link: HostLink) {
  const host = link.record.name, h = callerOf(link), note = el("small", { className: "ha-note" });
  const tick = (words: string, small: string) => { const box = el("input", { type: "checkbox", disabled: true }), under = el("small", { textContent: small }); return { box, under, row: el("label", { className: "clq-tick" }, box, el("span", {}, words, under)) }; };
  const HOLD = "Until you untick this, none of their messages goes to another.";
  const reads = tick("They may read each other's chats", "Unticked, they lose the tools for it. The chats are still files on that computer."), holds = tick("Hold their messages to each other", HOLD);
  // (a host from before it could be set doesn't say it: no row)
  const day = el("select", { disabled: true, ariaLabel: "Messages a day from each other computer" }), full = el("small"), days = el("label", { className: "clq-tick" }, el("span", {}, "Messages a day from each other computer ", day, full));
  note.setAttribute("role", "status");
  // (`changes`: how often one of them was pressed, or its answer came; `asked`: the last reading)
  let most = 0, near = "", read = false, held = false, wait = 0, changes = 0, asked = 0, saving: Promise<void> | null = null;
  const draw = (on = true) => {
    reads.box.checked = read; holds.box.checked = held;
    reads.box.disabled = holds.box.disabled = day.disabled = !on;
    if (!most) days.remove(); else if (!days.parentNode) holds.row.after(days);
    day.replaceChildren(...[...new Set([...DAYS, ...(most ? [most] : [])])].sort((a, b) => a - b).map((n) => el("option", { value: String(n), textContent: num(n), selected: n === most })));
    full.textContent = near;
    holds.under.textContent = held && wait ? `${wait} ${wait === 1 ? "message waits" : "messages wait"} until you untick this.` : HOLD;
  };
  const change = async (x: { box: HTMLElement }, what: string, run: () => ReturnType<typeof h.call>, done: (r: Record<string, unknown>) => void) => {
    reads.box.disabled = holds.box.disabled = day.disabled = true; note.textContent = "";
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
  day.onchange = () => { const v = Number(day.value); save({ box: day }, "messages a day", () => h.call("messages.limit", { day: v === ANY ? null : v }), () => { most = v; near = ""; }); };
  return {
    el: el("dd", { className: "hp-agents" }, reads.row, holds.row, note),
    /** its switches, to go to */
    reads: reads.box, holds: holds.box, day,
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
      const now = m.result as { paused?: unknown; held?: unknown; day?: unknown; taken?: unknown } | undefined, may = (x.result as { agents?: unknown } | undefined)?.agents;
      if (!now || typeof may !== "boolean") { note.textContent = `Not read from ${host}: ${why(now ? x : m)}.`; return; }
      note.textContent = ""; read = may; held = now.paused === true; wait = Array.isArray(now.held) ? now.held.length : 0;
      most = now.day === null ? ANY : Number.isSafeInteger(now.day) && (now.day as number) > 0 ? now.day as number : 0;
      const all = (Array.isArray(now.taken) ? now.taken as { place?: unknown; sent?: unknown; slow?: unknown }[] : []).filter((x) => typeof x?.place === "string");
      const by = all.filter((x) => most > 0 && Number.isSafeInteger(x.sent) && (x.sent as number) >= most * 0.8), slow = all.filter((x) => Number.isSafeInteger(x.slow));
      near = most ? [...by.map((x) => `${num(x.sent as number)} came from ${x.place} in the last 24 hours.`), ...slow.map((x) => `Those from ${x.place} have come slower since ${new Date(x.slow as number).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}: there are more than 300 a minute.`)].join(" ") : "";
      draw();
    },
  };
}
