// The Agents page's next UI: the bookmark icon, one and the same on everything that can be
// bookmarked: a press sets it, another takes it off, and it asks nothing. Here are the icon itself, and where it stands on
// a message, on an agent's turn and in a chat's header. The bookmarks are kept in this page's copy of what all of the
// person's agents and browsers share (page/global.ts, agents/global/marks.ts); nobody signed in: no icon.
//   - A turn has one icon, whatever it has of messages: what is kept is the message whose words are selected, else the
//     turn's last, as that has its answer. (A turn is one thing to the person; taking the icon off takes off whichever it was.)
import { PROJECT_TAG } from "../project-names";
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { isNewHostChat } from "../../workspace/hostlink/sign-out";
import { icon } from "../../workspace/icons";
import { messageLink } from "../../workspace/message-link";
import type { Thing } from "../global/marks";
import { saysAt } from "../find-message";
import { toast } from "./dom";
import { keepersNow, notKept, saidLater } from "./keeps";
import { askedAt, globalNow, onMarks, onProjects, onShut, pressedPart } from "./global";
import { hooks } from "./hooks";
import "./message-links"; // (its button beside each message is there first)
import { current } from "./session";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

/** What one icon is of: `key`, the thing's address (a message's without the part of its turn; null: it has none yet),
 *  what is kept of it, asked as it's pressed, and the chat it's in; `said`: the entry's id, if it's a message's. `last`:
 *  what is kept, once something has been looked up that takes a moment. */
type Of = { key: () => string | null; thing: () => Thing | null; last?: (t: Thing) => Promise<Thing>; chat?: () => Thread; said?: string };
/** Presses that wait for their chat to be made on its host, by the chat. */
const waiting = new Set<string>();
const each = new WeakMap<HTMLButtonElement, Of>();
/** The entry a message's address is in: a turn's, whichever of its messages it names. */
const keyOf = (to: string) => /^message:[^/]+\/[^/]+/.exec(to)?.[0] ?? to;
let on = new Map<string, string[]>();
function read() {
  on = new Map();
  for (const m of globalNow()?.marks.all() ?? []) { const k = keyOf(m.to), l = on.get(k); if (l) l.push(m.to); else on.set(k, [m.to]); }
}
function say(b: HTMLButtonElement) {
  const k = each.get(b)?.key(), is = !!k && on.has(k), t = is ? "Remove the bookmark" : "Bookmark";
  if (b.getAttribute("aria-pressed") !== String(is)) b.setAttribute("aria-pressed", String(is));
  if (b.title !== t) b.title = t;
}
/** The icon, for one thing. */
export function markButton(of: Of, cls = ""): HTMLButtonElement {
  const b = Object.assign(document.createElement("button"), { type: "button", className: `mark-b ${cls}`.trim() });
  b.setAttribute("aria-label", "Bookmark");
  b.append(icon("bookmark"));
  each.set(b, of);
  say(b);
  // (a pointer's press takes the selection away: what it says is read before)
  let pressed: Thing | null = null;
  b.onpointerdown = () => { pressed = of.thing(); };
  b.onclick = (e) => { const t = (e.detail ? pressed : null) ?? of.thing(); pressed = null; void press(of, t); };
  return b;
}
/** In a chat still being made on its host, which takes a moment after its first message: the press counts once it is, also
 *  if another chat is in view by then. (A second one meanwhile changes nothing.) A message that didn't go as it was, its
 *  words back in the box and changed there, isn't in the chat then: nothing is kept of it. */
async function made(of: Of, chat: Thread): Promise<Thing | null> {
  const it = `${chat.id} ${of.said ?? ""}`, thing = () => (isNewHostChat(nowId(chat.id)) ? null : of.said ? of.thing() : chatThing(chat));
  if (waiting.has(it)) return null;
  waiting.add(it);
  try {
    for (let i = 0; i < 300; i++) {
      const t = thing();
      if (t && of.said && !hostAgents?.thread(nowId(chat.id))?.entries.some((e) => entryId(e) === of.said)) { toast("The message you bookmarked was changed before it was sent, so it isn't bookmarked.", 5000); return null; }
      if (t) return t;
      if (i === 5) toast("It's bookmarked once the chat is made, if this page stays open.", 4000);
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally { waiting.delete(it); }
  toast("This chat isn't made yet, so it isn't bookmarked. Try again later.", 5000);
  return null;
}
async function press(of: Of, thing: Thing | null) {
  const at = askedAt(); // (made() waits: signed out meanwhile, it isn't the next account's)
  let key = of.key();
  if ((!key || !thing) && of.chat) { thing = await made(of, of.chat()); key = thing && keyOf(thing.to); }
  if (!key || !thing) { if (!of.chat) toast("It can't be bookmarked yet. Try again in a moment.", 4000); return; }
  if (of.last && !on.has(key)) thing = await of.last(thing);
  const p = await pressedPart(at);
  if (!p) { toast("Bookmarks can't be kept here now.", 4000); return; }
  read();
  const was = on.get(key), r = was ? await Promise.all(was.map((to) => p.marks.remove(to))).then((l) => l.find((x) => "why" in x) ?? l[0]) : await p.marks.set(thing);
  if ("why" in r) toast(`It wasn't ${was ? "taken off" : "kept"}: ${r.why}.`, 5000);
  else if (!was) void saidKept();
  marksChanged();
}
let told = false, later = false;
/** A bookmark was made: said, once in this page, where it isn't kept as the person may think. */
export async function saidKept() {
  if (told) return;
  const no = notKept(await keepersNow("mark"), "bookmarks");
  if (told || later && !no) return;
  if (!later) { later = true; saidLater("mark", "bookmarks", (words) => { told = true; toast(words, 12_000); }); }
  if (!no) return;
  told = true;
  toast(`Bookmarked. ${no}`, 12_000);
}
/** Every icon made here as the bookmarks now are (the list of them draws its own: bookmarks/view.ts). */
export function marksChanged() {
  read();
  for (const b of document.querySelectorAll<HTMLButtonElement>(".mark-b")) if (each.has(b)) say(b);
}

// ---- of a chat, and what's said in it
const nowId = (id: string) => hostAgents?.nowId(id) ?? id;
const entryId = (e: UserEntry | Turn) => (e.kind === "turn" ? e.turn_id : e.id);
/** Where a chat is: its host, its project, its title. */
function about(chat: Thread): Pick<Thing, "where" | "project" | "host" | "title"> {
  const id = nowId(chat.id), h = hostAgents?.about(id), a = hostAgents?.agentIn(id), project = a ? a.tags.find((t) => PROJECT_TAG.test(t)) : chat.project;
  return { title: a?.title ?? chat.title, ...(a ? { where: a.host } : {}), ...(h ? { host: h.host } : {}), ...(project && PROJECT_TAG.test(project) ? { project } : {}) };
}
const agentOf = (chat: Thread, e?: Turn) => (e?.agent ?? hostAgents?.about(nowId(chat.id))?.agent ?? "Claude").replace(/ in browser$/, "");

/** What is kept of a chat: its title, and what was asked in it first. */
export function chatThing(t: Thread): Thing | null {
  const id = nowId(t.id), first = hostAgents?.isPart(id) ? undefined : t.entries.find((e): e is UserEntry => e.kind === "user" && !e.marker); // (not here)
  return isNewHostChat(id) ? null : { kind: "chat", to: id, who: agentOf(t), ...about(t), ...(first?.text.trim() ? { lines: first.text } : {}) };
}

/** The icon beside a message's Copy (after it, as Copy link is). */
function onMessage(node: HTMLElement, chat: Thread, e: UserEntry | Turn) {
  const selected = (): number | undefined => {
    const s = getSelection(), at = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0).startContainer : null, el = at instanceof Element ? at : at?.parentElement;
    const p = el && node.contains(el) ? el.closest<HTMLElement>("[data-part]") : null;
    return p ? Number(p.dataset.part) : undefined;
  };
  const link = (part?: string) => (isNewHostChat(nowId(chat.id)) ? null : messageLink(nowId(chat.id), entryId(e), part));
  const b = markButton({
    chat: () => chat, said: entryId(e),
    key: () => link(),
    thing() {
      if (e.kind === "user") { const to = link(); return to ? { kind: "message", to, lines: e.text, who: "You", ...about(chat) } : null; }
      const i = selected(), says = (n: number) => { const p = e.parts[n]; return p?.kind === "message" && saysAt({ entry: e, part: n }).trim() ? p.id : undefined; };
      const part = i !== undefined && says(i) !== undefined ? i : e.parts.findLastIndex((_, n) => says(n) !== undefined);
      const to = part < 0 ? link() : link(says(part));
      return to ? { kind: "message", to, lines: part < 0 ? "" : saysAt({ entry: e, part }), who: agentOf(chat, e), ...about(chat) } : null;
    },
  }, "copy-msg mark-msg");
  const copy = [...node.children].find((c) => c.matches(".link-msg")) ?? [...node.children].find((c) => c.matches(".copy-msg:not(.remember-msg)"));
  if (copy) copy.after(b); else node.append(b);
}

if (typeof window !== "undefined" && uiNext()) {
  hooks.entryNode.push((node, thread, e) => {
    if (e.kind === "user") { if (!e.marker && node.matches(".user")) onMessage(node, thread, e); return; }
    onMessage(node, thread, e);
    for (const el of node.querySelectorAll<HTMLElement>(".inline-steer[data-steer]")) {
      const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === el.dataset.steer);
      if (u) onMessage(el, thread, u);
    }
  });
  hooks.start.push(({ headerTools }) => {
    const b = markButton({
      chat: current,
      key: () => (isNewHostChat(nowId(current().id)) ? null : nowId(current().id)),
      thing: () => chatThing(current()),
    }, "mark-chat");
    headerTools.prepend(b);
    // (nothing said yet: nothing to come back to. Its room is kept, so nothing beside it moves as the first message is sent)
    const draw = () => { b.classList.toggle("mark-none", !current().entries.length); say(b); };
    hooks.headerRender.push(draw);
    hooks.threadRender.push(draw);
    draw();
  });
  onMarks.add(marksChanged);
  onProjects.add(marksChanged);
  onShut.add(marksChanged);
}
