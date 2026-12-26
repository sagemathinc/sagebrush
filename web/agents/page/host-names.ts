// Handle and tags… in the ⋯ menu of a chat on a host: the name other agents there write to it by, and the tags that say
// who may (two agents with a tag in common can write to each other; host/src/messages/messages.ts). Under them, what
// holds for all that host's agents: whether they may read each other's chats, and whether their messages are held.
import { why } from "../../workspace/hostlink/host-chats";
import type { Cloner } from "./host-clone";
import { toast } from "./dom";
import { hooks } from "./hooks";
import { callerOf } from "./host-live";
import { PROJECT_TAG } from "../project-names";
import { coordinatorAfter } from "./projects";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** What was typed as tags: by commas or spaces, each once. */
export const tagsOf = (s: string) => [...new Set(s.toLowerCase().split(/[\s,]+/).map((t) => t.replace(/^[#@]+/, "")).filter(Boolean))];

async function names(A: Pick<Cloner, "of" | "dialog">, chat: string) {
  const p = A.of(chat);
  if (!p) return;
  const host = p.record.name, h = callerOf(p.link), d = A.dialog("host-chat-dlg", "Handle and tags"), body = el("div", { className: "hcs" });
  const field = (label: string, x: HTMLInputElement) => { x.setAttribute("autocapitalize", "none"); return el("label", { className: "hcs-row" }, el("span", { textContent: label }), x); };
  const tick = (words: string, small: string) => { const box = el("input", { type: "checkbox", disabled: true }), under = el("small", { textContent: small }); return { box, under, row: el("label", { className: "clq-tick" }, box, el("span", {}, words, under)) }; };
  const handle = el("input", { type: "text", maxLength: 41, placeholder: "paper-writer", spellcheck: false, disabled: true }), tags = el("input", { type: "text", maxLength: 450, placeholder: "paper, data", spellcheck: false, disabled: true });
  const reads = tick("They may read each other's chats", "Unticked, they lose the tools for it. The chats are still files on the host."), holds = tick("Hold their messages to each other", "");
  const note = el("p", { className: "clq-note" }), ok = el("button", { type: "button", className: "primary", textContent: "Save", disabled: true });
  note.setAttribute("role", "status");
  body.append(field("Handle", handle), field("Tags", tags), el("p", { className: "muted", textContent: `All agents on ${host}` }), reads.row, holds.row);
  d.append(el("p", { className: "muted", textContent: "Agents that have a tag in common can write to each other, by their handles." }), body, note,
    el("div", { className: "row" }, el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), ok));
  d.showModal();
  const [m, x] = await Promise.all([h.call("messages.list", {}), h.call("xchat.get", {})]);
  if (!d.isConnected) return;
  const now = m.result as { agents?: unknown; paused?: unknown; held?: unknown } | undefined, may = (x.result as { agents?: unknown } | undefined)?.agents;
  if (!now || typeof may !== "boolean") { note.textContent = `Not read from ${host}: ${why(now ? x : m)}.`; return; }
  const mine = (Array.isArray(now.agents) ? now.agents : []).find((a: { conversation?: unknown } | null) => a?.conversation === chat) as { handle?: unknown; tags?: unknown } | undefined;
  // (the projects it's in are chosen by their names, in Project… (projects.ts): here they stay as they are)
  const inProjects = list(mine?.tags).filter((t) => PROJECT_TAG.test(t));
  let had = typeof mine?.handle === "string" ? mine.handle : "", tagged = list(mine?.tags).filter((t) => !PROJECT_TAG.test(t)), read = may, held = now.paused === true;
  const wait = Array.isArray(now.held) ? now.held.length : 0;
  handle.value = had; tags.value = tagged.join(", ");
  reads.box.checked = read; holds.box.checked = held;
  holds.under.textContent = held && wait ? `${wait} ${wait === 1 ? "message waits" : "messages wait"} until you untick this.` : "";
  for (const i of [handle, tags, reads.box, holds.box, ok]) i.disabled = false;
  (had ? tags : handle).focus();
  ok.onclick = async () => {
    const name = handle.value.trim(), want = tagsOf(tags.value), no = (what: string, r: Parameters<typeof why>[0]) => { note.textContent = `${what}: ${why(r)}.`; ok.disabled = false; };
    ok.disabled = true; note.textContent = "";
    // (each that is saved is as it was from then on, so what's refused after it is alone tried again)
    if ((name && name !== had) || want.join() !== tagged.join()) {
      const r = await h.call("messages.set", { conversation: chat, ...(name && name !== had ? { handle: name } : {}), tags: [...inProjects, ...want] });
      if (!r.result) return no("Not saved", r);
      had = String((r.result as { agent?: { handle?: unknown } }).agent?.handle ?? name); tagged = want; handle.value = had;
      void coordinatorAfter(chat, { handle: had, tags: [...inProjects, ...want] });
    }
    if (reads.box.checked !== read) { const r = await h.call("xchat.set", { agents: reads.box.checked }); if (!r.result) return no("Not saved, reading each other's chats", r); read = reads.box.checked; }
    if (holds.box.checked !== held) {
      const r = await h.call("messages.pause", { paused: holds.box.checked });
      if (!r.result) return no("Not saved, holding their messages", r);
      held = holds.box.checked;
      const gone = Number((r.result as { discarded?: unknown }).discarded) || 0;
      if (gone) toast(`${gone} held ${gone === 1 ? "message" : "messages"} couldn't be delivered any more.`, 6000);
    }
    d.close();
  };
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.type === "text" && !e.isComposing && !ok.disabled) { e.preventDefault(); ok.click(); } });
}

export function mountNames(A: Pick<Cloner, "of" | "dialog">) {
  hooks.sideMenuItems.push({ label: "Handle and tags…", host: true, shows: (t) => !!A.of(t.id)?.link.client, run: (t) => void names(A, t.id) });
}
