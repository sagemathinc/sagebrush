// The agent-hosts pilot's conversation pane (ux/agents-pilot, the chat lane's part): an agent's thread as it streams
// (turns, thinking, tool calls with their output, diffs), its permission prompts (allow once, always, deny), the
// messages other agents sent it or it sent (who, from which host, by which route, with a reply), and the actions a
// person signs (approve, pause, stop, revoke, widen), each shown as the exact statement signed, signed in the page with
// a device key, and kept as a receipt in the thread and the audit trail.
//
// The shell mounts it in the space under the agent's tabs and mounts it again when another agent is chosen:
//   const pane = mountChat(el, agentId, backend);  ...  pane.dispose();
// It reads and acts only through the backend (stub.ts now, mock/ later); it renders nothing outside `el`.
import type { Mock, Agent, Message, Permissions } from "../stub";
import { turnNode, userNode } from "../../../workspace/agent-chat/view";
import type { Turn, UserEntry } from "../../../workspace/agent-chat/events";
import { CSS } from "./style";
import { deviceKey, sign, type Receipt } from "./sign";
import { timeagoHtml } from "../timeago";
import { mountReader, readerItems, READER_CSS } from "./reader";
import { makeEditor, md as renderMd, sendKeyHint, EDITOR_CSS } from "../editor";
import { questionCard, QUESTION_CSS, type Questions } from "../questions";
import { mdWithQuotes, quoteChipsHtml } from "../quote-refs";

/** The backend's surface the pane uses: the stub's (Mock), and, where the backend has them (mock/ via the shell's
 *  adapter), steering into a running turn, a message's delivery state and the page's signed ops recorded. */
export type PilotBackend = Mock & {
  /** true: send(id, text, "steer") writes into the running turn */
  supportsSteer?: boolean;
  recordSigned?(r: { op: string; subject: string; statement: string; keyId: string; sig: string }): void;
  /** questions the agent asked the person (F1), where the backend has them */
  questions?: Questions;
  /** true when sent; a string: why it wasn't (the agent can't take it now), the set left open */
  answerQuestions?(id: string): boolean | string;
  declineQuestions?(id: string): void;
};
type MsgState = { state?: "queued" | "delivered" | "acked"; waitReason?: string };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// (Markdown as Sagebrush renders it, pictures the person attached included)
// (a quote token in a message is shown as unverified: this page can't ask the CoCalc hub; quote-refs.ts)
const md = (s: string) => mdWithQuotes(renderMd, s);
const PERM_WORD: Record<Permissions, string> = { ask: "asks before every change", edits: "may edit files, asks before commands", trusted: "trusted: may edit and run" };
const WIDER: Record<Permissions, Permissions | null> = { ask: "edits", edits: "trusted", trusted: null };

// (kept across mounts, so switching agents and back keeps them: the page's own, per agent)
const queues = new Map<string, string[]>(); // messages written while the agent worked, sent when its turn ends
const receipts = new Map<string, Receipt[]>(); // what the person signed for this agent
const drafts = new Map<string, string>(); // the composer's unsent text

type Item = { key: string; t: number; sig: string; node: () => HTMLElement };

export function mountChat(el: HTMLElement, agentId: string, backend: PilotBackend, opts: { mode?: "turns" | "log"; actions?: boolean } = {}): { dispose(): void } {
  if (!document.getElementById("pc-style")) {
    const s = document.createElement("style");
    s.id = "pc-style";
    s.textContent = CSS + READER_CSS + QUESTION_CSS + EDITOR_CSS;
    document.head.append(s);
  }
  const B = backend;
  const agent = () => B.agent(agentId);
  el.classList.add("pc");
  el.innerHTML = `<div class="pc-mode"><span class="pc-small">Show</span><div class="rd-views"><button type="button" data-mode="log" title="Everything in order">Chat log</button><button type="button" data-mode="turns" title="One item per turn, like an inbox">✉ Turns</button></div></div>
    <div class="pc-qbar" hidden></div><div class="pc-qpanel" hidden></div>
    <div class="pc-reader"></div>
    <div class="pc-stream" tabindex="0" aria-live="polite"></div>
    <button class="pc-newer" hidden>↓ Latest</button>
    <div class="pc-queue" hidden></div>
    <div class="pc-acts"></div>
    <form class="pc-compose"><div class="pc-box"></div><button class="primary">Send</button><button type="button" class="pc-queue-btn" hidden>Queue</button></form>
    <div class="pc-hint"></div>`;
  const stream = el.querySelector<HTMLElement>(".pc-stream")!, newer = el.querySelector<HTMLButtonElement>(".pc-newer")!;
  const queueEl = el.querySelector<HTMLElement>(".pc-queue")!, acts = el.querySelector<HTMLElement>(".pc-acts")!;
  const form = el.querySelector<HTMLFormElement>(".pc-compose")!, sendBtn = form.querySelector("button")!;
  // (G3: Sagebrush's Markdown editor, its keys and pictures; text keeps the old textarea's value/focus surface)
  const box = makeEditor({ value: drafts.get(agentId) ?? "", placeholder: `Message ${backend.agent(agentId)?.name ?? "the agent"}…`, onChange: (v) => drafts.set(agentId, v), onSend: () => submit(), onQueue: () => submit(true) });
  form.querySelector(".pc-box")!.append(box.el);
  const text = { get value() { return box.value; }, set value(v: string) { box.value = v; }, focus: () => box.focus(), setSelectionRange: (_a: number, _b: number) => {} };
  (form as HTMLFormElement & { pcSet?: (v: string) => void }).pcSet = (v) => { box.value = v; drafts.set(agentId, v); };
  // (Quote and Reply from the selection bar: the quote goes at the end of what's being written; Reply leaves the cursor
  //  on a new line under it)
  const onQuote = (e: Event) => {
    const d = (e as CustomEvent).detail ?? {}; if (d.agent && d.agent !== agentId) return;
    const v = box.value.replace(/\s+$/, ""), next = `${v ? v + "\n\n" : ""}${d.text}\n${d.reply ? "\n" : ""}`;
    box.value = next; drafts.set(agentId, next); box.focus();
  };
  window.addEventListener("pilot:quote", onQuote);
  const hint = el.querySelector<HTMLElement>(".pc-hint")!, queueBtn = form.querySelector<HTMLButtonElement>(".pc-queue-btn")!;
  // (two views of one history, the choice kept per agent in this browser: the chat log, and Turns, an inbox of turns)
  // (only a click is remembered, so a default never sticks; the key is new since the default changed, so choices
  //  made for the old default don't linger)
  const MODE_KEY = `pilot-chat-view:${agentId}`;
  let mode: "turns" | "log" = (localStorage.getItem(MODE_KEY) as "turns" | "log") || opts.mode || "log"; // (F2: the chat log until the person chooses Turns: what most people expect)
  const readerEl = el.querySelector<HTMLElement>(".pc-reader")!;
  let reader: ReturnType<typeof mountReader> | null = null;
  const setMode = (m: "turns" | "log", chosen = false) => {
    mode = m; if (chosen) localStorage.setItem(MODE_KEY, m);
    el.querySelectorAll<HTMLElement>("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
    stream.hidden = m !== "log"; readerEl.hidden = m !== "turns"; if (m === "turns") newer.hidden = true;
    if (m === "turns" && !reader) reader = mountReader(readerEl, {
      agentId, agent, messages: () => B.messages as (Message & MsgState)[], receipts: () => receipts.get(agentId) ?? [],
      turnNode: (a, t) => turnView(a, t),
      messageNode: (a, m) => messageView(a, m), md, viewSig: () => [...expanded].join(","),
      personNode: (a, m) => personView(a, m), userNode: (u) => userNode(u, md),
      receiptNode: (id) => receiptView((receipts.get(agentId) ?? []).find((r) => r.id === id)!),
    });
    render();
    if (m === "log") stream.scrollTop = stream.scrollHeight;
  };
  el.querySelector(".pc-mode")!.addEventListener("click", (ev) => { const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-mode]"); if (b) setMode(b.dataset.mode as "turns" | "log", true); });

  // ---- the stream: entries, messages and receipts in time order; only what changed is drawn again
  const drawn = new Map<string, { sig: string; node: HTMLElement }>();
  const expanded = new Set<string>(); // message ids shown whole
  const atBottom = () => stream.scrollTop + stream.clientHeight >= stream.scrollHeight - 40;
  // (B1: away from the bottom there's always a way back to it, "New activity" when something came meanwhile)
  const showNewer = (fresh = false) => { if (atBottom()) { newer.hidden = true; newer.textContent = "↓ Latest"; return; } if (fresh) newer.textContent = "↓ New activity"; newer.hidden = false; };
  newer.onclick = () => { firstKey = null; render(); stream.scrollTop = stream.scrollHeight; showNewer(); };
  stream.addEventListener("scroll", () => showNewer());
  // (B3: a long thread draws only its last PAGE items, and more on asking; while the person reads higher up, the
  //  window holds its first item, so nothing shifts under them)
  const PAGE = 60;
  let firstKey: string | null = null;
  const more = document.createElement("button");
  more.type = "button"; more.className = "pc-more small"; more.hidden = true;
  more.onclick = () => {
    const h0 = stream.scrollHeight, t0 = stream.scrollTop, a = agent(); if (!a) return;
    const all = items(a), i = Math.max(0, all.findIndex((x) => x.key === firstKey));
    firstKey = all[Math.max(0, i - PAGE)]?.key ?? null;
    render();
    stream.scrollTop = t0 + (stream.scrollHeight - h0);
  };
  stream.append(more);

  // (the thread in its own order; a message or a receipt after the entry it came during: never between a person's
  //  message and the turn answering it, never inside a turn)
  function items(a: Agent): Item[] {
    const out: Item[] = [], extra: Item[] = [];
    for (const e of a.thread.entries) {
      if (e.kind === "user") {
        const u = e as UserEntry;
        out.push({ key: "u:" + u.id, t: u.time, sig: u.mode + (u.receipt ?? ""), node: () => userNode(u, md) });
      } else {
        const turn = e as Turn;
        const h = heads(a).get(turn.turn_id);
        out.push({ key: "t:" + turn.turn_id, t: turn.started, sig: `${turnSig(turn)}|${h?.subject ?? ""}|${h?.priority ?? ""}|${h?.waiting ?? ""}`, node: () => turnView(a, turn, h) });
      }
    }
    for (const m of B.messages) {
      if (m.to !== a.name && m.from !== a.name) continue;
      const st = (m as Message & MsgState).state ?? "";
      // (what the person wrote to this agent, when the backend carries it as a message: the person's own bubble)
      if (m.from === "you" && m.to === a.name) extra.push({ key: "m:" + m.id, t: m.t, sig: st, node: () => personView(a, m as Message & MsgState) });
      else extra.push({ key: "m:" + m.id, t: m.t, sig: (expanded.has(m.id) ? "o" : "") + st, node: () => messageView(a, m) });
    }
    for (const r of receipts.get(a.id) ?? []) extra.push({ key: "s:" + r.id, t: r.t, sig: "", node: () => receiptView(r) });
    extra.sort((x, y) => x.t - y.t);
    // (each extra goes after the last thread entry begun at or before it, and after the turn answering that entry)
    const res: Item[] = [];
    let j = 0;
    for (let i = 0; i < out.length; i++) {
      res.push(out[i]);
      const next = out[i + 1];
      if (next && next.key.startsWith("t:") && out[i].key.startsWith("u:")) continue;
      while (j < extra.length && (!next || extra[j].t < next.t)) res.push(extra[j++]);
    }
    while (j < extra.length) res.push(extra[j++]);
    return out.length ? res : extra;
  }
  // ---- questions (F1): a bar says how many wait, whatever the view; the cards sit above the chat until answered.
  //  Each card is kept while its set is unchanged, so typing in it is never interrupted.
  const qbar = el.querySelector<HTMLElement>(".pc-qbar")!, qpanel = el.querySelector<HTMLElement>(".pc-qpanel")!;
  let qShut = false;
  // (what came of the last Send, in the bar while its set is as it was then: the hint below is the composer's, redrawn)
  let qNote: { id: string; sig: string; text: string } | null = null;
  const qSig = (x: { revision: number; state: string; updated: number }) => `${x.revision}|${x.state}|${x.updated}`;
  const qCards = new Map<string, { sig: string; node: HTMLElement }>();
  qbar.addEventListener("click", (ev) => { if ((ev.target as HTMLElement).closest("button")) { qShut = !qShut; questions(); } });
  function questions() {
    const Q = B.questions; if (!Q) return;
    const a = agent(), open = Q.open(agentId), recent = Q.sets.filter((x) => x.agent === agentId && x.state !== "open" && B.now - x.updated < 10 * 60_000);
    const shown = [...open, ...recent];
    // (the bar whenever there are cards, answered ones too, so Hide and Show always have a bar to be in)
    qbar.hidden = !shown.length;
    const n = open.reduce((k, x) => k + x.questions.length, 0);
    const noted = qNote && Q.sets.find((x) => x.id === qNote!.id && qSig(x) === qNote!.sig) ? qNote.text : "";
    if (shown.length) qbar.innerHTML = `❓ ${esc(a?.name ?? "")} ${open.length ? `asks you ${n} question${n === 1 ? "" : "s"}${open.length > 1 ? ` in ${open.length} sets` : ""}${open.some((x) => x.revision > (Q.seen.get(x.id) ?? 1)) ? " · revised" : ""}` : `· questions you answered or declined`}${noted ? ` <span class="pc-qnote">· ${esc(noted)}</span>` : ""}<button class="small">${qShut ? "Show" : "Hide"}</button>`;
    qpanel.hidden = qShut || !shown.length || !a;
    if (qpanel.hidden || !a) return;
    const keep = new Set(shown.map((x) => x.id));
    for (const [k, c] of qCards) if (!keep.has(k)) { c.node.remove(); qCards.delete(k); }
    let prev: Element | null = null;
    for (const x of shown) {
      const sig = qSig(x); // (not what was seen: marking it seen must not redraw a card being typed in)
      let c = qCards.get(x.id);
      if (!c || c.sig !== sig) {
        const node = questionCard(Q, x, { agentName: a.name, timeago: timeagoHtml, md,
          onSend: (id) => {
            const r = B.answerQuestions?.(id), set = Q.sets.find((y) => y.id === id);
            if (set && (r === true || typeof r === "string")) { qNote = { id, sig: qSig(set), text: r === true ? "Answers sent." : `Not sent: ${r}` }; questions(); }
          },
          onDecline: (id) => { if (confirm("Decline these questions? The agent is told you won't answer them.")) B.declineQuestions?.(id); } });
        if (c) c.node.replaceWith(node); c = { sig, node }; qCards.set(x.id, c);
      }
      const at: Element | null = prev ? prev.nextElementSibling : qpanel.firstElementChild;
      if (at !== c.node) qpanel.insertBefore(c.node, at);
      prev = c.node;
    }
  }
  function render() {
    questions();
    const a = agent();
    if (!a) { stream.innerHTML = `<div class="pc-empty">This agent is gone.</div>`; stream.hidden = false; readerEl.hidden = true; return; }
    if (mode === "turns") { reader?.render(); controls(a); return; }
    const bottom = atBottom(), all = items(a);
    let start = firstKey ? all.findIndex((x) => x.key === firstKey) : -1;
    if (start < 0 || (bottom && all.length - start > 3 * PAGE)) start = Math.max(0, all.length - PAGE);
    firstKey = all[start]?.key ?? null;
    const list = all.slice(start);
    more.hidden = start === 0;
    more.textContent = `Show earlier (${start} more)`;
    let prev: HTMLElement = more, grew = false;
    const keep = new Set(list.map((i) => i.key));
    for (const [k, d] of drawn) if (!keep.has(k)) { d.node.remove(); drawn.delete(k); }
    for (const it of list) {
      let d = drawn.get(it.key);
      if (!d || d.sig !== it.sig) {
        const node = it.node();
        if (d) d.node.replaceWith(node);
        d = { sig: it.sig, node };
        drawn.set(it.key, d);
        grew = true;
      }
      // (in order: after the one before it)
      const want: ChildNode | null = prev.nextSibling;
      if (want !== d.node) stream.insertBefore(d.node, want);
      prev = d.node;
    }
    const empty = stream.querySelector(".pc-empty");
    if (list.length) empty?.remove();
    else if (!empty) stream.insertAdjacentHTML("beforeend", `<div class="pc-empty">No turns yet. Write to ${esc(a.name)} below.</div>`);
    if (grew && bottom) stream.scrollTop = stream.scrollHeight;
    showNewer(grew && !bottom);
    controls(a);
  }
  // (a turn's fingerprint: whatever its node shows)
  const turnSig = (t: Turn) => `${t.parts.length}|${t.state}|${t.outcome ?? ""}|${t.usage?.output_tokens ?? ""}|${Object.values(t.tools).map((x) => x.status + x.output.length).join(",")}|${Object.values(t.attention).map((x) => x.state).join(",")}|${t.parts.map((p) => (p.kind === "message" ? p.text.length : p.kind === "thinking" ? p.text.length : 0)).join(",")}`;

  // ---- a turn, with its prompts offered as Allow once / Allow always / Deny, each signed
  // (William: the log shows each turn's subject and priority too, worked out as the Turns view does; computed once per
  //  change of the thread or its messages)
  let headMemo = { key: "", map: new Map<string, { subject: string; priority: string; waiting: boolean; from: string }>() };
  function heads(a: Agent) {
    const last = a.thread.entries[a.thread.entries.length - 1], msgs = B.messages as (Message & MsgState)[];
    // (every turn not yet over, not only the last entry: a running turn can be followed by what the person wrote into
    //  it, and its "needs you" still changes)
    const live = a.thread.entries.filter((e) => e.kind === "turn" && (!(e as Turn).outcome || e === last)).map((e) => turnSig(e as Turn)).join(",");
    const key = `${a.thread.entries.length}|${msgs.length}|${live}|${msgs[0]?.state ?? ""}`;
    if (headMemo.key !== key) headMemo = { key, map: new Map(readerItems(a, msgs, receipts.get(a.id) ?? []).filter((i) => i.turn).map((i) => [i.turn!.turn_id, { subject: i.subject, priority: i.priority, waiting: i.waiting, from: i.from }])) };
    return headMemo.map;
  }
  function turnView(a: Agent, turn: Turn, h?: { subject: string; priority: string; waiting: boolean; from: string }): HTMLElement {
    const shown: Turn = { ...turn, attention: Object.fromEntries(Object.entries(turn.attention).map(([k, x]) => [k, { ...x, buttons: "three", turn_label: "Allow always", allow: "Allow once" }])) };
    const node = turnNode(a.thread, shown, {
      md,
      // (an artifact card opens the shell's viewer; without a shell, nothing)
      openArtifact: (id) => window.dispatchEvent(new CustomEvent("pilot:open-artifact", { detail: { agent: agentId, id } })),
      answer: (att, ok) => {
        const x = turn.attention[att];
        const always = ok === "turn", wider = WIDER[a.permissions];
        void approve(a, att, x?.title ?? "the request", ok === false ? "deny" : always ? "always" : "once", always ? wider : null);
      },
    });
    const tag = node.querySelector(".demo");
    if (tag) tag.textContent = `on ${B.host(a.hostId)?.name ?? "its host"}`;
    if (h) {
      const head = document.createElement("div");
      head.className = `pc-turnhead p-${h.priority}`;
      head.innerHTML = `<span class="pc-turnsubj">${esc(h.subject)}</span>${h.waiting ? `<span class="rd-tag hi">needs you</span>` : h.priority === "high" ? `<span class="rd-tag hi">for you</span>` : h.priority === "low" ? `<span class="rd-tag lo">fyi</span>` : ""}`;
      node.prepend(head);
    }
    return node;
  }

  // ---- a message between agents: who sent it, from where, by which route, and a reply
  // (one line: who, the subject (its first line) and when; a click opens the whole text and where it went; the other
  //  agent's name opens that agent's own chat, where the person can write to it)
  function messageView(a: Agent, m: Message): HTMLElement {
    const inbound = m.to === a.name, other = inbound ? m.from : m.to, ms = m as Message & MsgState;
    const peer = B.agents.find((x) => x.name === other), host = peer ? B.host(peer.hostId) : undefined;
    const first = m.text.split("\n").find((l) => l.trim()) ?? "", long = m.text.trim() !== first.trim();
    const open = expanded.has(m.id);
    const div = document.createElement("div");
    div.className = `pc-msg ${inbound ? "in" : "out"}${open ? " open" : ""}${ms.state === "queued" ? " waiting" : ""}`;
    const name = peer ? `<button type="button" class="pc-who" data-agent="${esc(peer.id)}" title="Open ${esc(other)}'s chat">${esc(other)}</button>` : `<b>${esc(other)}</b>`;
    div.innerHTML = `<div class="pc-line"><span class="pc-dir" title="${inbound ? "from" : "to"}">${inbound ? "⇠" : "⇢"}</span>${name}
        <button type="button" class="pc-subj" aria-expanded="${open}">${quoteChipsHtml(esc(first))}${long && !open ? " …" : ""}</button>${ms.state === "queued" ? `<span class="pc-state q">waiting</span>` : ""}${timeagoHtml(m.t)}</div>
      ${open ? `${long ? `<div class="pc-msg-body">${md(m.text)}</div>` : ""}<dl class="pc-meta">
        <dt>${inbound ? "From" : "To"}</dt><dd>${esc(other)}${peer ? ` · ${esc(peer.provider)} agent on ${esc(host?.name ?? "?")}` : ""}</dd>
        <dt>Route</dt><dd>${m.via === "local" ? "local bus (same host)" : "relay (across hosts)"}</dd>
        <dt>State</dt><dd>${ms.state === "queued" ? `waiting${ms.waitReason ? `: ${esc(ms.waitReason.replace(/_/g, " "))}` : ""}` : ms.state === "delivered" ? "delivered into the turn" : ms.state === "acked" ? "recorded by the host" : "sent"}</dd>
        <dt>Sent</dt><dd>${new Date(m.t).toLocaleString()} (${new Date(m.t).toISOString()})</dd>
        <dt>Id</dt><dd><code>${esc(m.id)}</code></dd></dl>` : ""}`;
    div.querySelector<HTMLButtonElement>(".pc-subj")!.addEventListener("click", () => { if (expanded.has(m.id)) expanded.delete(m.id); else expanded.add(m.id); render(); });
    div.querySelector<HTMLButtonElement>(".pc-who")?.addEventListener("click", () => window.dispatchEvent(new CustomEvent("pilot:open-agent", { detail: { id: peer!.id } })));
    return div;
  }
  function personView(a: Agent, m: Message & MsgState): HTMLElement {
    const div = document.createElement("div");
    div.className = "user sent pc-person";
    // (only while it waits: once delivered there's nothing to say)
    const tag = m.state === "queued" ? `Waiting${m.waitReason ? `: ${esc(m.waitReason.replace(/_/g, " "))}` : ""}` : "";
    div.innerHTML = `<div class="bubble board-text">${md(m.text)}</div>${tag ? `<div class="tag">${tag}</div>` : ""}`;
    return div;
  }
  function receiptView(r: Receipt): HTMLElement {
    const div = document.createElement("div");
    div.className = `pc-receipt ${r.outcome}`;
    div.innerHTML = `<span class="pc-seal">${r.outcome === "signed" ? "✔" : "✕"}</span><div><b>${esc(r.title)}</b> <span class="pc-small">${r.outcome === "signed" ? "signed by you" : "not signed"} · ${timeagoHtml(r.t)}</span>
      ${r.outcome === "signed" ? `<details><summary>What was signed</summary><pre>${esc(r.statement)}</pre><div class="pc-small">key ${esc(r.keyId)} · signature ${esc(r.sig.slice(0, 24))}… · verified ✓</div></details>` : ""}</div>`;
    return div;
  }

  // ---- signing: the statement, a device-key signature, then the act; the receipt in the thread and the audit trail
  async function signed(a: Agent, title: string, lines: string[], act: () => string | void): Promise<boolean> {
    const statement = [`${title}`, ...lines, `agent: ${a.name} (${a.provider}, ${a.model})`, `host: ${B.host(a.hostId)?.name ?? "?"}`, `at: ${new Date(B.now).toISOString()}`].join("\n");
    const r = await sign(el, title, statement, B.now);
    if (!r) return false;
    if (r.outcome === "signed") {
      const err = act();
      if (typeof err === "string") { r.outcome = "refused"; r.title = `${title}: ${err}`; }
      if (B.recordSigned) B.recordSigned({ op: title, subject: a.id, statement, keyId: r.keyId, sig: r.sig });
      else B.log("you", `signed: ${title}`, a.name, `key ${r.keyId}, sig ${r.sig.slice(0, 12)}…`);
    }
    const list = receipts.get(a.id) ?? [];
    list.push(r);
    receipts.set(a.id, list);
    render();
    return r.outcome === "signed";
  }
  async function approve(a: Agent, att: string, what: string, how: "once" | "always" | "deny", wider: Permissions | null) {
    const plain = what.replace(/`/g, "");
    if (how === "deny") return void signed(a, `Deny: ${plain}`, ["the agent is told no and goes on without it"], () => B.answer(a.id, att, false));
    if (how === "once") return void signed(a, `Allow once: ${plain}`, ["this request only; the next one asks again"], () => B.answer(a.id, att, true));
    return void signed(a, `Allow always: ${plain}`, [wider ? `permissions widen: ${PERM_WORD[a.permissions]} → ${PERM_WORD[wider]}` : "already trusted"], () => { if (wider) B.setPermissions(a.id, wider); B.answer(a.id, att, true); });
  }

  // ---- the action strip and the composer: what this agent can do now, and why not when it can't
  function controls(a: Agent) {
    const pausing = !!(a as Agent & { pauseAfter?: true }).pauseAfter;
    const dead = a.status === "stopped" || a.status === "archived", isPaused = a.status === "paused" || pausing;
    const wider = WIDER[a.permissions];
    // (the shell has no action row here: Stop is in its header while a turn runs, permissions are in Settings)
    acts.innerHTML = dead || opts.actions === false ? "" : `<span class="pc-small">${esc(PERM_WORD[a.permissions])}</span><span class="pc-sp"></span>
      <button class="small" data-pc="pause">${isPaused ? "Resume" : "Pause"}</button>
      ${wider ? `<button class="small" data-pc="widen" title="${esc(PERM_WORD[wider])}">Widen</button>` : ""}
      ${a.permissions !== "ask" ? `<button class="small" data-pc="revoke" title="Back to: ${esc(PERM_WORD.ask)}">Revoke</button>` : ""}
      <button class="small pc-danger" data-pc="stop">Stop</button>`;
    const q = queues.get(a.id) ?? [];
    queueEl.hidden = !q.length;
    queueEl.innerHTML = q.map((t, i) => `<div class="pc-q"><span class="pc-small">Queued ${i + 1}</span> ${esc(t.length > 140 ? t.slice(0, 140) + "…" : t)} <button class="small" data-unq="${i}" title="Take it out of the queue, back into the box">Remove</button></div>`).join("");
    const busy = a.status === "working" || a.status === "needs-approval" || a.status === "starting";
    form.hidden = dead;
    const steer = busy && !!B.supportsSteer && a.status === "working";
    sendBtn.textContent = steer ? "Steer now" : busy ? "Queue" : "Send";
    queueBtn.hidden = !steer;
    hint.textContent = dead ? (a.status === "archived" ? "Archived: read-only." : "Stopped: restart it to write to it.")
      : a.status === "blocked" ? `Blocked (${a.blocked}): what you write is queued until it can go on.`
      : pausing ? "Pausing: it finishes this turn, then waits; what you write is queued until you resume."
      : a.status === "paused" ? "Paused: what you write is queued and sent when you resume."
      : steer ? "It's working: Steer now writes into this turn; Queue waits for it to end."
      : busy ? `It's working: what you write now is queued and sent when this turn ends.` : sendKeyHint();
    // (the queue drains itself: the next message as soon as the agent is idle and not paused)
    if (a.status === "idle" && q.length && !isPaused) {
      const next = q.shift()!;
      queues.set(a.id, q);
      const r = B.send(a.id, next);
      if (typeof r === "string") { q.unshift(next); hint.textContent = r; }
    }
  }
  acts.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-pc]");
    const a = agent();
    if (!b || !a) return;
    const op = b.dataset.pc;
    if (op === "stop") void signed(a, "Stop the agent", ["its running turn is interrupted; it can be restarted later"], () => B.stop(a.id));
    else if (op === "pause" && a.status !== "paused" && !(a as Agent & { pauseAfter?: true }).pauseAfter) void signed(a, "Pause the agent", ["it finishes its current turn and starts no new one until resumed"], () => B.pause(a.id));
    else if (op === "pause") void signed(a, "Resume the agent", ["it takes new turns again, starting with anything queued"], () => B.resume(a.id));
    else if (op === "widen" && WIDER[a.permissions]) void signed(a, "Widen permissions", [`${PERM_WORD[a.permissions]} → ${PERM_WORD[WIDER[a.permissions]!]}`], () => B.setPermissions(a.id, WIDER[a.permissions]!));
    else if (op === "revoke") void signed(a, "Revoke permissions", [`${PERM_WORD[a.permissions]} → ${PERM_WORD.ask}`, "open requests are denied"], () => { for (const e of a.thread.entries) if (e.kind === "turn" && !e.outcome) for (const x of Object.values(e.attention)) if (x.state === "open") B.answer(a.id, x.id, false); B.setPermissions(a.id, "ask"); });
  });
  queueEl.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-unq]");
    if (!b) return;
    // (E1: a queued message removed isn't lost: it goes back into the box to edit or send, or asks when the box has text)
    const q = queues.get(agentId) ?? [], i = Number(b.dataset.unq), t = q[i];
    if (text.value.trim() && !confirm("Remove this queued message? The box has text, so it can't go back there.")) return;
    q.splice(i, 1);
    if (!text.value.trim() && t) { text.value = t; drafts.set(agentId, t); hint.textContent = "Removed from the queue: it's back in the box."; text.focus(); text.setSelectionRange(t.length, t.length); }
    render();
  });
  function submit(queue = false) {
    const a = agent(), t = text.value.trim();
    if (!a || !t) return;
    if (!queue && B.supportsSteer && a.status === "working") {
      const r = (B.send as (id: string, text: string, mode?: string) => string | void)(a.id, t, "steer");
      if (typeof r === "string") { hint.textContent = r; return; }
      text.value = ""; drafts.delete(a.id); render(); stream.scrollTop = stream.scrollHeight;
      return;
    }
    const busy = a.status === "working" || a.status === "needs-approval" || a.status === "starting" || a.status === "blocked" || a.status === "paused" || !!(a as Agent & { pauseAfter?: true }).pauseAfter;
    if (busy) {
      const q = queues.get(a.id) ?? [];
      q.push(t);
      queues.set(a.id, q);
    } else {
      const r = B.send(a.id, t);
      if (typeof r === "string") { hint.textContent = r; return; }
    }
    text.value = "";
    drafts.delete(a.id);
    render();
    stream.scrollTop = stream.scrollHeight;
  }
  form.addEventListener("submit", (ev) => { ev.preventDefault(); submit(); });
  queueBtn.addEventListener("click", () => submit(true));

  void deviceKey(); // (made once, before the first signature is asked for)
  let pending = false;
  const off = B.on(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; render(); }); });
  setMode(mode);
  return {
    dispose() {
      off();
      reader?.dispose();
      window.removeEventListener("pilot:quote", onQuote);
      el.classList.remove("pc");
      el.innerHTML = "";
    },
  };
}
