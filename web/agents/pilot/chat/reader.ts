// The pane's turn view (William, Nov 30: "an email-style turn based view", as in CoCalc's chat reader): the agent's
// history as an inbox, one item per turn: what started it (the person, another agent, a sensor), the agent's reply,
// and whatever came in while it ran. Newest first, with a subject and a priority each, read when opened, starred,
// archived, shown all or starred only (William, Nov 30: priority is a label, never a filter), paged with Newer and Older or the keys j/k, u, y, m, s, f.
// Read, starred and archived are the person's own, kept in this browser per agent (the product keeps them per account).
//   const r = mountReader(el, ctx);  r.render() on every change;  r.dispose()
import type { Agent, Message } from "../stub";
import type { Turn, UserEntry } from "../../../workspace/agent-chat/events";
import { timeagoHtml } from "../timeago";

type Msg = Message & { state?: "queued" | "delivered" | "acked"; waitReason?: string };
export type ReaderCtx = {
  agentId: string;
  agent(): Agent | undefined;
  messages(): Msg[];
  receipts(): { id: string; t: number; title?: string }[];
  turnNode(a: Agent, t: Turn): HTMLElement;
  messageNode(a: Agent, m: Message, open: boolean): HTMLElement;
  personNode(a: Agent, m: Msg): HTMLElement;
  userNode(u: UserEntry): HTMLElement;
  receiptNode(id: string): HTMLElement;
  md(s: string): string;
  /** what else the open item's look depends on (the messages opened in it) */
  viewSig(): string;
};
type Priority = "high" | "normal" | "low";
type Start = { kind: "user"; u: UserEntry; t: number } | { kind: "msg"; m: Msg; t: number };
type Item = { id: string; first: number; last: number; start?: Start; turn?: Turn; extra: { t: number; key: string; node: () => HTMLElement }[]; from: string; subject: string; priority: Priority; running: boolean; waiting: boolean; sig: string };
type View = "all" | "starred";
type State = { r: Record<string, number>; u: string[]; a: Record<string, number>; aw: number; ax: string[]; s: string[] };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const VIEW_KEY = "pilot-reader-view", WIDTH_KEY = "pilot-reader-list";
const load = (id: string): State => { try { return { r: {}, u: [], a: {}, aw: 0, ax: [], s: [], ...JSON.parse(localStorage.getItem(`pilot-reader:${id}`) ?? "{}") }; } catch { return { r: {}, u: [], a: {}, aw: 0, ax: [], s: [] }; } };

/** a subject from text: its first meaningful line, markup stripped (code blocks, headings, quotes, lists, emphasis) */
export function firstLine(text: string, max = 120): string {
  let fence = false;
  for (const raw of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    if (fence) continue;
    const l = raw.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(#+|>+|[-*+]|\d+\.)\s+/, "").replace(/[`*_~]/g, "").replace(/\s+/g, " ").trim();
    if (!l || /^:robot:|^Thinking/.test(l)) continue;
    return [...l].length > max ? [...l].slice(0, max - 1).join("") + "…" : l;
  }
  return "";
}

/** the items: each turn with what started it and what came in while it ran; a message no turn answered is its own */
export function readerItems(a: Agent, msgs: Msg[], receipts: { id: string; t: number; title?: string }[]): Item[] {
  const turns = a.thread.entries.filter((e) => e.kind === "turn") as Turn[];
  const starts: Start[] = [
    ...(a.thread.entries.filter((e) => e.kind === "user") as UserEntry[]).map((u) => ({ kind: "user" as const, u, t: u.time })),
    ...msgs.filter((m) => m.to === a.name).map((m) => ({ kind: "msg" as const, m, t: m.t })),
  ].sort((x, y) => x.t - y.t);
  const used = new Set<Start>(), items: Item[] = [];
  // (one pass in time order, not a scan of everything per turn: the starts not yet taken wait on a stack, newest on
  //  top; the agent's own messages and the receipts, sorted, are found by binary search)
  const outs = msgs.filter((m) => m.from === a.name).sort((x, y) => x.t - y.t), recs = [...receipts].sort((x, y) => x.t - y.t);
  const from = <T extends { t: number }>(xs: T[], t: number) => { let lo = 0, hi = xs.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid].t < t) lo = mid + 1; else hi = mid; } return lo; };
  const waiting: Start[] = [];
  let k = 0;
  const startExtra = (s: Start): Item["extra"][number] => (s.kind === "msg" ? { t: s.t, key: `m:${s.m.id}`, node: () => msgNode(s.m) } : { t: s.t, key: `u:${s.u.id}`, node: () => ctxRef.userNode(s.u) });
  for (const [i, t] of turns.entries()) {
    const end = t.finished ?? Infinity, next = turns[i + 1]?.started ?? Infinity;
    // (what started it: the last thing that came in before it began and that no earlier turn answered)
    while (k < starts.length && starts[k].t <= t.started + 50) waiting.push(starts[k++]);
    const start = waiting.pop();
    if (start) used.add(start);
    const extra: Item["extra"] = [];
    // (what came in while it ran: the waiting ones after it began, then the rest up to its end)
    const back: Start[] = [];
    while (waiting.length && waiting[waiting.length - 1].t > t.started) { const s = waiting.pop()!; if (s.t <= end) { used.add(s); extra.push(startExtra(s)); } else back.push(s); }
    while (back.length) waiting.push(back.pop()!);
    while (k < starts.length && starts[k].t <= end) { const s = starts[k++]; used.add(s); extra.push(startExtra(s)); }
    const until = Math.min(next, end === Infinity ? Infinity : end + 1000);
    for (let j = from(outs, t.started); j < outs.length && outs[j].t < until; j++) { const m = outs[j]; extra.push({ t: m.t, key: `m:${m.id}`, node: () => ctxRef.messageNode(a, m, true) }); }
    for (let j = from(recs, t.started); j < recs.length && recs[j].t < next; j++) { const r = recs[j]; extra.push({ t: r.t, key: `s:${r.id}`, node: () => ctxRef.receiptNode(r.id) }); }
    extra.sort((x, y) => x.t - y.t);
    const meta = (t as Turn & { meta?: { subject?: string; priority?: Priority } }).meta;
    const reply = t.parts.filter((p) => p.kind === "message").map((p) => (p as { text: string }).text).reverse().map((x) => firstLine(x)).find(Boolean);
    const startText = start ? (start.kind === "user" ? start.u.text : start.m.text) : "";
    const asking = Object.values(t.attention).some((x) => x.state === "open");
    const machine = start?.kind === "msg" && start.m.from !== "you";
    const last = Math.max(t.finished ?? t.started, ...extra.map((x) => x.t));
    items.push({ id: t.turn_id, first: start?.t ?? t.started, last, start, turn: t, extra, running: !t.outcome, waiting: asking,
      from: !start ? `${a.name} (on its own)` : start.kind === "user" || start.m.from === "you" ? "You" : start.m.from,
      subject: meta?.subject || reply || firstLine(startText) || "(no text)",
      priority: asking ? "high" : meta?.priority ?? (machine ? "low" : "normal"),
      sig: `${t.parts.length}|${t.state}|${t.outcome ?? ""}|${Object.values(t.tools).map((x) => x.status + x.output.length).join(",")}|${Object.values(t.attention).map((x) => x.state).join(",")}|${t.parts.map((p) => ("text" in p ? (p as { text: string }).text.length : 0)).join(",")}|${extra.map((x) => x.key).join(",")}` });
  }
  const placed = new Set(items.flatMap((i) => i.extra.map((x) => x.key)));
  for (const m of msgs) if (m.from === a.name && !placed.has(`m:${m.id}`))
    items.push({ id: `o:${m.id}`, first: m.t, last: m.t, extra: [{ t: m.t, key: `m:${m.id}`, node: () => ctxRef.messageNode(a, m, true) }], running: false, waiting: m.state === "queued",
      from: `${a.name} to ${m.to}`, subject: firstLine(m.text) || "(no text)", priority: "low", sig: m.state ?? "" });
  for (const r of receipts) if (!placed.has(`s:${r.id}`))
    items.push({ id: `s:${r.id}`, first: r.t, last: r.t, extra: [{ t: r.t, key: `s:${r.id}`, node: () => ctxRef.receiptNode(r.id) }], running: false, waiting: false, from: "You", subject: r.title || "Signed action", priority: "normal", sig: "" });
  for (const s of starts) if (!used.has(s)) {
    const text = s.kind === "user" ? s.u.text : s.m.text, machine = s.kind === "msg" && s.m.from !== "you";
    items.push({ id: s.kind === "user" ? `u:${s.u.id}` : `m:${s.m.id}`, first: s.t, last: s.t, start: s, extra: [], running: false, waiting: s.kind === "msg" && s.m.state === "queued",
      from: s.kind === "user" || s.m.from === "you" ? "You" : s.m.from, subject: firstLine(text) || "(no text)", priority: machine ? "low" : "normal", sig: s.kind === "msg" ? s.m.state ?? "" : s.u.mode });
  }
  return items.sort((x, y) => y.last - x.last);
}
// (the item builder's nodes come from the pane: set while a reader renders)
let ctxRef: ReaderCtx;
const msgNode = (m: Msg) => { const a = ctxRef.agent()!; return m.from === "you" ? ctxRef.personNode(a, m) : ctxRef.messageNode(a, m, false); };
/** what started an item, in full: who sent it, when and how, then its text */
function startNode(m: Msg): HTMLElement {
  const a = ctxRef.agent()!;
  if (m.from === "you") return ctxRef.personNode(a, m);
  const div = document.createElement("div");
  div.className = "rd-start";
  div.innerHTML = `<div class="pc-small"><b>${esc(m.from)}</b> wrote ${timeagoHtml(m.t)} · ${m.via === "local" ? "local bus" : "relay"}${m.state === "queued" ? ` · waiting${m.waitReason ? `: ${esc(m.waitReason.replace(/_/g, " "))}` : ""}` : ""}</div><div class="rd-start-body">${ctxRef.md(m.text)}</div>`;
  return div;
}

export function mountReader(host: HTMLElement, ctx: ReaderCtx) {
  ctxRef = ctx;
  let st = load(ctx.agentId), view: View = localStorage.getItem(VIEW_KEY) === "starred" ? "starred" : "all", showArchived = false;
  const parts = new Map<string, { sig: string; node: HTMLElement }>(); // the open item's drawn parts
  let sel: string | null = null, held: string | null = null, detailSig = "", listHtml = "", narrowOpen = false, full = false, items: Item[] = [];
  const save = () => localStorage.setItem(`pilot-reader:${ctx.agentId}`, JSON.stringify(st));
  host.classList.add("rd");
  host.innerHTML = `<div class="rd-bar"><span class="rd-unread"></span><button class="small" data-rd="allread">Mark all read</button><button class="small" data-rd="archiveall">Archive all</button>
      <div class="rd-views"></div><label class="rd-check"><input type="checkbox" data-rd="showarch"> Show archived</label><button class="small" data-rd="about" title="About this view (?)">?</button></div>
    <div class="rd-main"><div class="rd-list" tabindex="0"></div><div class="rd-split" title="Drag to resize"></div><div class="rd-detail" tabindex="0"></div></div>`;
  const listEl = host.querySelector<HTMLElement>(".rd-list")!, detail = host.querySelector<HTMLElement>(".rd-detail")!;
  const w = localStorage.getItem(WIDTH_KEY); if (w) host.style.setProperty("--rdlist", `${w}px`);

  const isRead = (i: Item) => !st.u.includes(i.id) && st.r[i.id] === i.last;
  const isArch = (i: Item) => st.a[i.id] === i.last || (i.last <= st.aw && !st.ax.includes(i.id) && !i.running);
  const starred = (i: Item) => st.s.includes(i.id);
  const visible = () => items.filter((i) => (view === "starred" ? starred(i) : showArchived || !isArch(i)));
  const markRead = (i: Item) => { if (isRead(i) || document.visibilityState !== "visible") return; st.r[i.id] = i.last; st.u = st.u.filter((x) => x !== i.id); save(); };
  const open = (id: string | null) => { sel = id; held = null; narrowOpen = !!id; const i = items.find((x) => x.id === id); if (i) markRead(i); render(); detail.focus({ preventScroll: true }); listEl.querySelector(`[data-rd-id="${CSS.escape(id ?? "")}"]`)?.scrollIntoView({ block: "nearest" }); };
  const step = (d: number) => { const v = visible(), k = v.findIndex((x) => x.id === sel); const n = v[k < 0 ? 0 : Math.max(0, Math.min(v.length - 1, k + d))]; if (n) open(n.id); };
  const toggleArchive = (i: Item) => {
    const v = visible(), k = v.findIndex((x) => x.id === i.id);
    if (isArch(i)) { delete st.a[i.id]; if (i.last <= st.aw && !st.ax.includes(i.id)) st.ax.push(i.id); }
    else { st.a[i.id] = i.last; st.ax = st.ax.filter((x) => x !== i.id); }
    save();
    // (the open item archived: the next older one opens, or the newer one)
    if (!showArchived && view !== "starred" && sel === i.id && isArch(i)) { const n = v[k + 1] ?? v[k - 1]; sel = n?.id ?? null; if (n) markRead(n); }
    render();
  };
  const act = (what: string) => {
    const i = items.find((x) => x.id === sel);
    if (what === "newer") step(-1); else if (what === "older") step(1);
    else if (what === "star" && i) { st.s = starred(i) ? st.s.filter((x) => x !== i.id) : [...st.s, i.id]; save(); render(); }
    else if (what === "archive" && i) toggleArchive(i);
    else if (what === "unread" && i) { held = i.id; delete st.r[i.id]; if (!st.u.includes(i.id)) st.u.push(i.id); save(); render(); }
    else if (what === "full") { full = !full; host.classList.toggle("rd-full", full); render(); }
    else if (what === "back") { narrowOpen = false; render(); }
    else if (what === "nextunread") { const v = visible(), k = v.findIndex((x) => x.id === sel); const n = [...v.slice(k + 1), ...v.slice(0, k + 1)].find((x) => !isRead(x)); if (n) open(n.id); }
    else if (what === "allread") { for (const x of items) st.r[x.id] = x.last; st.u = []; save(); render(); }
    else if (what === "archiveall") {
      const n = items.filter((x) => !isArch(x)).length;
      if (!n || !confirm(`Archive all ${n} items? A clean slate: a new reply brings an item back, and running turns stay.`)) return;
      st.aw = Math.max(...items.map((x) => x.last)); st.a = {}; st.ax = []; for (const x of items) if (!x.running) st.r[x.id] = x.last; save();
      if (!showArchived && view !== "starred") sel = null;
      render();
    }
    else if (what === "about") about();
  };
  host.addEventListener("click", (ev) => {
    const t = ev.target as HTMLElement, row = t.closest<HTMLElement>("[data-rd-id]");
    if (row && !t.closest("button")) return open(row.dataset.rdId!);
    const v = t.closest<HTMLElement>("[data-rd-view]");
    if (v) { view = v.dataset.rdView as View; localStorage.setItem(VIEW_KEY, view); return render(); }
    const b = t.closest<HTMLElement>("[data-rd]"); if (b && b.dataset.rd !== "showarch") act(b.dataset.rd!);
  });
  host.addEventListener("change", (ev) => { const t = ev.target as HTMLInputElement; if (t.dataset.rd === "showarch") { showArchived = t.checked; render(); } });
  // (keys, as in CoCalc's reader; not while typing, not with a modifier, only while this view is on screen)
  const onKey = (ev: KeyboardEvent) => {
    if (!host.isConnected || !host.getClientRects().length || ev.ctrlKey || ev.metaKey || ev.altKey || /INPUT|TEXTAREA|SELECT/.test((ev.target as HTMLElement).tagName) || document.querySelector("dialog[open]")) return;
    const k = ev.key, map: Record<string, string> = { j: "older", ArrowDown: "older", k: "newer", ArrowUp: "newer", u: "nextunread", y: "archive", m: "unread", s: "star", f: "full", "?": "about" };
    if (k === "Escape" && full) { act("full"); ev.preventDefault(); return; }
    if (k === "Escape" && host.querySelector(".rd-about")) { host.querySelector(".rd-about")!.remove(); return; }
    const what = map[k]; if (!what) return;
    // (the arrow keys scroll the open turn when it has focus; j and k always page)
    ev.preventDefault(); ev.stopPropagation(); act(what);
  };
  document.addEventListener("keydown", onKey, true);
  // (the list is as wide as the person drags it; below 700 px the pane shows the list or the open turn, not both)
  const split = host.querySelector<HTMLElement>(".rd-split")!;
  split.addEventListener("pointerdown", (ev) => {
    ev.preventDefault(); split.setPointerCapture(ev.pointerId);
    const left = host.querySelector(".rd-main")!.getBoundingClientRect().left;
    const move = (e: PointerEvent) => { const px = Math.round(Math.max(220, Math.min(700, e.clientX - left))); host.style.setProperty("--rdlist", `${px}px`); localStorage.setItem(WIDTH_KEY, String(px)); };
    split.addEventListener("pointermove", move);
    split.addEventListener("pointerup", () => split.removeEventListener("pointermove", move), { once: true });
  });
  const ro = new ResizeObserver(() => { const n = host.clientWidth < 700; if (n !== host.classList.contains("rd-narrow")) { host.classList.toggle("rd-narrow", n); render(); } });
  ro.observe(host);

  function about() {
    host.querySelector(".rd-about")?.remove();
    const d = document.createElement("div");
    d.className = "rd-about";
    d.innerHTML = `<div class="rd-about-card"><h4>Turns</h4>
      <p>The agent's history as an inbox: each thing that started a turn (you, another agent, a sensor), with the agent's reply and whatever came in while it ran, is one item, newest at the top.</p>
      <p><b>All</b> shows the items not archived; tick Show archived to include those. <b>Starred</b> shows the starred ones, archived or not. Labels: "needs you" when the agent waits for your answer, "for you" for high priority (it said it needs you), "fyi" for low priority (another agent, a sensor or a schedule started it). The agent can set its own subject and priority.</p>
      <p>Unread items are bold. Opening one reads it; a new reply makes it unread again. Archive clears it from the inbox until something new comes; Archive all is a clean slate, except running turns.</p>
      <table class="rd-keys">${[["j or ↓", "older"], ["k or ↑", "newer"], ["u", "next unread"], ["y", "archive or unarchive"], ["m", "mark unread"], ["s", "star"], ["f", "full screen (Esc leaves)"], ["?", "this"]].map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join("")}</table>
      <div class="rd-row"><button class="small" data-rd-close>Close</button></div></div>`;
    d.addEventListener("click", (ev) => { if (ev.target === d || (ev.target as HTMLElement).closest("[data-rd-close]")) d.remove(); });
    host.append(d);
  }

  function render() {
    ctxRef = ctx;
    const a = ctx.agent(); if (!a) return;
    items = readerItems(a, ctx.messages(), ctx.receipts());
    const narrow = host.classList.contains("rd-narrow");
    // (the open item is read as soon as it shows, and again when a new reply comes while it's open; not after Mark unread)
    const open0 = items.find((x) => x.id === sel);
    if (open0 && held !== open0.id && (!narrow || narrowOpen)) markRead(open0);
    const v = visible(), cur = items.find((x) => x.id === sel);
    if (!cur && !narrow && v.length) { sel = (v.find((x) => !isRead(x)) ?? v[0]).id; const n = items.find((x) => x.id === sel)!; markRead(n); }
    const unreadN = items.filter((i) => !isRead(i) && !isArch(i)).length, archUnread = items.filter((i) => !isRead(i) && isArch(i)).length;
    host.querySelector(".rd-unread")!.textContent = unreadN ? `${unreadN} unread${archUnread ? ` (${archUnread} archived)` : ""}` : "No unread messages";
    const views: [View, string][] = [["all", `All${unreadN ? ` (${unreadN} unread)` : ""}`], ["starred", `Starred${st.s.length ? ` (${st.s.length})` : ""}`]];
    const vh = views.map(([k, l]) => `<button type="button" data-rd-view="${k}" class="${view === k ? "on" : ""}">${l}</button>`).join("");
    const ve = host.querySelector(".rd-views")!; if (ve.innerHTML !== vh) ve.innerHTML = vh;
    host.classList.toggle("rd-detail-open", narrow && narrowOpen && !!cur);
    // ---- the list (only redrawn when it changed; new items at the top don't move what the person is looking at)
    const shown = v.slice(0, 300);
    const html = shown.map((i) => {
      const unread = !isRead(i);
      return `<div class="rd-item ${unread ? "unread" : ""} ${i.id === sel ? "sel" : ""} ${isArch(i) ? "arch" : ""} p-${i.priority}" data-rd-id="${esc(i.id)}">
        <div class="rd-l1">${unread ? `<span class="rd-dot"></span>` : ""}<span class="rd-from">${esc(i.from)}</span>${starred(i) ? `<span class="rd-star">★</span>` : ""}${i.waiting ? `<span class="rd-tag hi">${i.turn ? "needs you" : "waiting"}</span>` : i.priority === "high" ? `<span class="rd-tag hi">for you</span>` : i.priority === "low" ? `<span class="rd-tag lo">fyi</span>` : ""}${i.running && !i.waiting ? `<span class="rd-tag run">working…</span>` : ""}<span class="rd-sp"></span>${timeagoHtml(i.last)}</div>
        <div class="rd-subj">${esc(i.subject)}</div></div>`;
    }).join("") + (v.length > shown.length ? `<div class="rd-more">and ${v.length - shown.length} older</div>` : "")
      || `<div class="rd-empty">${view === "starred" ? "No starred items. Star one with s." : items.length ? "Every item is archived. Tick Show archived to see them." : "No turns yet."}</div>`;
    if (html !== listHtml) {
      const top = listEl.scrollTop, h0 = listEl.scrollHeight;
      listEl.innerHTML = html; listHtml = html;
      if (top > 0) listEl.scrollTop = top + (listEl.scrollHeight - h0);
    }
    // ---- the open item: its toolbar, subject and parts each redrawn only when they changed, so a streaming turn
    //  replaces the turn alone (as the log does), never the message that started it or the toolbar
    const i = items.find((x) => x.id === sel);
    if (!i) { if (detailSig !== "none") { detailSig = "none"; parts.clear(); delete detail.dataset.id; detail.innerHTML = `<div class="rd-empty">${items.length ? "Choose an item." : ""}</div>`; } return; }
    const k = v.findIndex((x) => x.id === i.id);
    if (detail.dataset.id !== i.id) {
      detail.dataset.id = i.id; parts.clear(); detailSig = "";
      detail.innerHTML = `<div class="rd-tools"></div><h2 class="rd-h"></h2><div class="rd-body"></div>`;
      detail.scrollTop = 0;
    }
    const tools = `${narrow ? `<button class="small" data-rd="back">← List</button>` : ""}<button class="small" data-rd="newer" ${k <= 0 ? "disabled" : ""}>Newer</button><button class="small" data-rd="older" ${k < 0 || k >= v.length - 1 ? "disabled" : ""}>Older</button>
      <button class="small" data-rd="star">${starred(i) ? "★ Unstar" : "☆ Star"}</button><button class="small" data-rd="archive">${isArch(i) ? "Move to inbox" : "Archive"}</button><button class="small" data-rd="unread">Mark unread</button>
      <button class="small" data-rd="full">${full ? "Exit full screen" : "Full screen"}</button>${full && k >= 0 ? `<span class="rd-count">${k + 1} of ${v.length}</span>` : ""}`;
    const toolsEl = detail.querySelector<HTMLElement>(".rd-tools")!, h = detail.querySelector<HTMLElement>(".rd-h")!;
    if (detailSig !== tools) { toolsEl.innerHTML = tools; detailSig = tools; }
    if (h.textContent !== i.subject) h.textContent = i.subject;
    const t = i.turn, vs = ctx.viewSig();
    const want: [string, string, () => HTMLElement][] = [];
    if (i.start) { const st0 = i.start; want.push(["start", st0.kind === "user" ? st0.u.mode : `${st0.m.state ?? ""}${st0.m.waitReason ?? ""}`, () => (st0.kind === "user" ? ctx.userNode(st0.u) : startNode(st0.m))]); }
    if (t) want.push(["turn", `${t.parts.length}|${t.state}|${t.outcome ?? ""}|${t.usage?.output_tokens ?? ""}|${Object.values(t.tools).map((x) => x.status + x.output.length).join(",")}|${Object.values(t.attention).map((x) => x.state).join(",")}|${t.parts.map((p) => ("text" in p ? (p as { text: string }).text.length : 0)).join(",")}`, () => ctx.turnNode(a, t)]);
    for (const x of i.extra) want.push([x.key, vs, x.node]);
    const body = detail.querySelector<HTMLElement>(".rd-body")!, keep = new Set(want.map((w) => w[0]));
    for (const [key, d] of parts) if (!keep.has(key)) { d.node.remove(); parts.delete(key); }
    let prev: Element | null = null;
    for (const [key, sig, make] of want) {
      let d = parts.get(key);
      if (!d || d.sig !== sig) { const node = make(); if (d) d.node.replaceWith(node); d = { sig, node }; parts.set(key, d); }
      const at: Element | null = prev ? prev.nextElementSibling : body.firstElementChild;
      if (at !== d.node) body.insertBefore(d.node, at);
      prev = d.node;
    }
  }
  return {
    render,
    dispose() { document.removeEventListener("keydown", onKey, true); ro.disconnect(); host.classList.remove("rd", "rd-full", "rd-narrow", "rd-detail-open"); host.innerHTML = ""; },
  };
}

export const READER_CSS = `
.rd { display: flex; flex-direction: column; min-height: 0; flex: 1; background: #fff; }
.rd-bar { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 6px 12px; border-bottom: 1px solid var(--line, #e2dfd6); font-size: 13px; }
.rd-unread { color: var(--muted, #6b6458); margin-right: auto; }
.rd-views { display: flex; border: 1px solid var(--line, #e2dfd6); border-radius: 8px; overflow: hidden; }
.rd-views button { border: 0; border-radius: 0; padding: 3px 9px; background: none; font-size: 13px; }
.rd-views button.on { background: var(--acc, #2f5d50); color: #fff; }
.rd-check { display: inline-flex; align-items: center; gap: 4px; color: var(--muted, #6b6458); }
.rd-main { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--rdlist, 320px) 5px minmax(0, 1fr); }
.rd-list { overflow-y: auto; overflow-x: hidden; outline: none; }
.rd-split { background: var(--line, #e2dfd6); cursor: col-resize; touch-action: none; }
.rd-split:hover { background: var(--acc, #2f5d50); }
.rd-item { padding: 8px 12px; border-bottom: 1px solid #f0eee8; cursor: pointer; border-left: 3px solid transparent; }
.rd-item:hover { background: #f7f6f2; }
.rd-item.sel { background: #e8f1ec; }
.rd-item.p-high { border-left-color: #c77700; }
.rd-item.p-low .rd-subj, .rd-item.p-low .rd-from { color: #7d776c; }
.rd-item.arch { opacity: .6; }
.rd-item.unread .rd-from, .rd-item.unread .rd-subj { font-weight: 600; color: #1f1d1a; }
.rd-l1 { display: flex; align-items: center; gap: 6px; font-size: 13px; min-width: 0; }
.rd-l1 time.ta { font-size: 12px; color: var(--muted, #6b6458); flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rd-from { flex: 0 1 auto; min-width: 2.5em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rd-sp { flex: 1; }
.rd-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--acc, #2f5d50); flex: none; }
.rd-star { color: #d99a00; }
.rd-tag { font-size: 11px; border-radius: 8px; padding: 0 6px; flex: none; }
.rd-tag.hi { background: #fff1cc; color: #9a5b00; }
.rd-tag.lo { color: #7d776c; }
.rd-tag.run { background: #e3ecf9; color: #2b5aa0; }
.rd-subj { font-size: 13px; color: #3c3830; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
.rd-more, .rd-empty { color: var(--muted, #6b6458); padding: 14px 12px; font-size: 13px; }
.rd-detail { overflow: auto; padding: 8px 16px 16px; outline: none; min-width: 0; }
.rd-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; position: sticky; top: -8px; background: #fff; padding: 6px 0; z-index: 2; }
.rd-tools button:disabled { opacity: .45; }
.rd-count { font-size: 12px; color: var(--muted, #6b6458); }
.rd-start { border-left: 3px solid #6a5acd; background: #fbfaf7; border-radius: 8px; padding: 6px 12px; margin: 0 0 10px; }
.rd-start-body p { margin: 4px 0; }
.rd-h { font-size: 18px; margin: 6px 0 10px; line-height: 1.3; }
.rd-narrow .rd-main { grid-template-columns: minmax(0, 1fr); }
.rd-narrow .rd-split, .rd-narrow .rd-detail { display: none; }
.rd-narrow.rd-detail-open .rd-list { display: none; }
.rd-narrow.rd-detail-open .rd-detail { display: block; }
.rd-full { position: fixed; inset: 0; z-index: 60; }
.rd-about { position: absolute; inset: 0; background: rgba(31,29,26,.35); display: flex; align-items: center; justify-content: center; z-index: 8; }
.rd-about-card { background: #fff; border-radius: 12px; padding: 14px 18px; max-width: 520px; font-size: 13px; box-shadow: 0 6px 24px rgba(0,0,0,.2); }
.rd-about-card h4 { margin: 0 0 6px; font-size: 15px; }
.rd-keys td { padding: 2px 10px 2px 0; }
.rd-keys kbd { font: 12px ui-monospace, monospace; background: #f0eee8; border-radius: 4px; padding: 1px 5px; }
.rd-row { display: flex; justify-content: flex-end; margin-top: 8px; }
.pc-reader { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.pc-reader[hidden], .pc-stream[hidden] { display: none !important; }
.pc-mode { display: flex; align-items: center; gap: 8px; padding: 4px 12px; border-bottom: 1px solid var(--line, #e2dfd6); font-size: 12px; }
.pc-mode .rd-views button { font-size: 12px; padding: 2px 9px; }
`;
