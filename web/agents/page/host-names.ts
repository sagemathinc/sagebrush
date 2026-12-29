// One agent's name for messages and its tags, in the ⋯ menu of its chat: what the other agents there write to it by, and
// who may (two agents with a tag in common can write to each other; host/src/messages/messages.ts). And what holds for all
// the agents of a host, in its own window under Details (host-page.ts): whether they may read each other's chats
// (host/src/xchat/xchat.ts), and whether their messages to each other are held for now.
import { why } from "../../workspace/hostlink/host-chats";
import { headFor } from "../dialog-head";
import { aboutChat } from "./chat-about";
import type { Cloner } from "./host-clone";
import { toast } from "./dom";
import { hooks } from "./hooks";
import { callerOf, type HostLink } from "./host-live";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** What was typed as tags: by commas or spaces, each once. */
export const tagsOf = (s: string) => [...new Set(s.toLowerCase().split(/[\s,]+/).map((t) => t.replace(/^[#@]+/, "")).filter(Boolean))];

/** What was typed in a chat's window as its link to the host's own was followed: there when it's opened again. */
const typed = new Map<string, { name: string; tags: string }>();
type Answer = Awaited<ReturnType<ReturnType<typeof callerOf>["call"]>>;
type Has = Pick<Cloner, "of" | "dialog"> & { panel(host: string, view: "agents"): void };
async function names(A: Has, chat: string) {
  const p = A.of(chat);
  if (!p) return;
  const host = p.record.name, h = callerOf(p.link), d = A.dialog("host-chat-dlg", "Name and tags"), body = el("div", { className: "hcs hcs-names" });
  headFor(d.querySelector("h3")!, "Name and tags", aboutChat(chat));
  const field = (label: string, x: HTMLInputElement) => { x.setAttribute("autocapitalize", "none"); return el("label", { className: "hcs-row" }, el("span", { textContent: label }), x); };
  const handle = el("input", { type: "text", maxLength: 41, placeholder: "made from its title", spellcheck: false, disabled: true }), tags = el("input", { type: "text", maxLength: 450, placeholder: "paper, data", spellcheck: false, disabled: true });
  const note = el("p", { className: "clq-note" }), ok = el("button", { type: "button", className: "primary", textContent: "Save", disabled: true });
  let shown = ""; // (what the host has, as it's shown here)
  note.setAttribute("role", "status");
  body.append(field("Name for messages", handle), field("Tags", tags));
  d.append(body, el("p", { className: "muted", textContent: "Agents that have a tag in common can write to each other, by these names. A name you change goes to no other agent they know, and what waits for this one still reaches it." }),
    el("p", { className: "muted hn-all" }, `What all agents on ${host} may do (read each other's chats, write to each other) is set in `, el("button", { type: "button", className: "linkish", textContent: `${host}'s own window`, onclick: () => { const now = [handle.value, tags.value]; if (!tags.disabled && now.join("\n") !== shown) typed.set(chat, { name: now[0]!, tags: now[1]! }); d.close(); A.panel(p.record.id, "agents"); } }), "."), note,
    el("div", { className: "row" }, el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), ok));
  d.showModal();
  const m = await h.call("messages.list", {});
  if (!d.isConnected) return;
  const now = m.result as { agents?: unknown; rename?: unknown } | undefined;
  if (!now) { note.textContent = `Not read from ${host}: ${why(m)}.`; return; }
  const mine = (Array.isArray(now.agents) ? now.agents : []).find((a: { conversation?: unknown } | null) => a?.conversation === chat) as { handle?: unknown; tags?: unknown } | undefined;
  const had = typeof mine?.handle === "string" ? mine.handle : "", tagged = list(mine?.tags);
  handle.value = had; tags.value = tagged.join(", "); shown = [handle.value, tags.value].join("\n");
  const was = typed.get(chat);
  typed.delete(chat);
  // (on a host from before names could change, one that's given is the chat's for good)
  const fixed = !!had && now.rename !== true;
  if (now.rename !== true) handle.placeholder = "paper-writer"; // (nor does such a host make one)
  if (was) { if (!fixed) handle.value = was.name; tags.value = was.tags; note.textContent = "What you typed here before isn't saved yet."; }
  tags.disabled = ok.disabled = false;
  handle.disabled = fixed; handle.title = fixed ? "This name never changes on this host's version" : ""; handle.style.opacity = fixed ? ".55" : "";
  (had ? tags : handle).focus();
  ok.onclick = async () => {
    const name = handle.value.trim(), renamed = !fixed && name.replace(/^@/, "").toLowerCase() !== had, want = tagsOf(tags.value);
    if (renamed || want.join() !== tagged.join()) {
      ok.disabled = true; note.textContent = "";
      const r = await h.call("messages.set", { conversation: chat, ...(renamed ? { handle: name } : {}), tags: want });
      if (!r.result) { note.textContent = `Not saved: ${why(r)}.`; ok.disabled = false; return; }
      typed.delete(chat);
    }
    d.close();
  };
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.type === "text" && !e.isComposing && !ok.disabled) { e.preventDefault(); ok.click(); } });
}

export function mountNames(A: Has) {
  hooks.sideMenuItems.push({ label: "Name and tags…", host: true, shows: (t) => !!A.of(t.id)?.link.client, run: (t) => void names(A, t.id) });
}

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
