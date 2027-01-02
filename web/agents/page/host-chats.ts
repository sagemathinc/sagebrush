// Chats on the person's hosts (P2, the page's side): for a paired host (hosts.ts), its conversations (the host's chat.*
// verbs, through workspace/hostlink/host-chats.ts), each drawn as the page draws every chat (agent-chat/view.ts), with a
// composer that sends, steers into the running turn and stops it, the conversation's model and thinking level, and
// what the agent asked the person (ask_person: the person's next message answers it).
//
// Until the install slice (P3), this is behind the "Agent hosts (preview)" switch, as the Hosts list is: it opens from
// a host's row there, as a window of its own. Folding the host's chats into the page's chat list is a later step.
import { AGENT_NAMES, HostChats, toldWords, type AgentKind, type ChatSummary, type Models } from "../../workspace/hostlink/host-chats";
import { hostRecords, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, linkEpoch } from "../../workspace/hostlink/sign-out";
import type { HostClient } from "../../workspace/hostlink/host-client";
import { codexDefault, defaultLevel, rowOf, rows } from "./runs-on";
import { turnNode, userNode } from "../../workspace/agent-chat/view";
import { untilLetGo } from "../../workspace/agent-chat/held-key";
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { esc, toast } from "./dom";
import { render as markdown } from "../../markdown";
import { colorBlock } from "../code-color";
import { callerOf, linkOf, openLink, type HostLink, whyAway } from "./host-live";
import { updatesOf } from "./host-update";

// (redraw: the window shown now; a window opened again takes it over, so its chats stay live. The connection is the
//  host's one link (host-live.ts), shared with its files; `gen`: the link's opening these chats last caught up after)
type Live = { record: HostRecord; link: HostLink; readonly client: HostClient | null; readonly down?: string; chats: HostChats; models: Models | null; redraw: () => void; gen: number; catching: Promise<void> | null };
const live = new Map<string, Live>();
/** the person's unsent text per conversation (host id, conversation id), kept while the page is open */
const drafts = new Map<string, string>();

/** the messages given back to a conversation's box, at its start, in the order they were sent; and the boxes changed so
 *  that the window hasn't shown yet */
const given = new Map<string, string[]>(), changed = new Set<string>();
function givenBack(k: string, f: (l: string[]) => string[]) {
  const have = drafts.get(k)?.trim() ?? "", was = given.get(k) ?? [], start = was.join("\n\n");
  // (they're there as they were; else it's words of the person's own now)
  const as = was.length > 0 && (have === start || have.startsWith(`${start}\n\n`)), l = f(as ? was : []), rest = as ? have.slice(start.length).trim() : have;
  if (l.length === (as ? was : []).length) return;
  given.set(k, l); changed.add(k);
  drafts.set(k, [...l, rest].filter(Boolean).join("\n\n"));
}

/** the windows shown now, and the ones opened from them, each with its host */
const windows = new Map<HTMLDialogElement, HostRecord>();
function windowOf(d: HTMLDialogElement, host: HostRecord) {
  windows.set(d, host);
  d.addEventListener("close", () => { windows.delete(d); d.remove(); });
}
/** A host forgotten (`id`; none: every one, a sign-out), here or in another tab: its chats, the words not sent and its
 *  windows go from the page at once (taken out here, not left to the close event: a tab in the background gets that only
 *  once it's looked at). */
function forgotten(id?: string) {
  for (const h of [...live.keys()]) if (id === undefined || h === id) live.delete(h);
  for (const k of [...drafts.keys()]) if (id === undefined || k.startsWith(`${id}:`)) { drafts.delete(k); given.delete(k); changed.delete(k); }
  let shown = "";
  for (const [d, h] of [...windows]) if (id === undefined || h.id === id) { shown = h.name; windows.delete(d); d.close(); d.remove(); }
  if (shown) toast(id === undefined ? "Sign out was chosen in this browser, so its computers' chats were closed." : `${shown} was forgotten in this browser, so its chats were closed.`, 5000);
}
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => forgotten());

/** After the link (re)opened: the list, each open conversation's events since, and the host's model choices. */
function catchUp(L: Live, link: HostLink): Promise<void> {
  // (one at a time: a caller that comes while one runs waits for it, so the list and the model menus are there after)
  if (L.catching) return L.catching;
  if (!link.client || L.gen === link.gen) return Promise.resolve();
  L.gen = link.gen;
  L.catching = (async () => { await L.chats.resume(); if (!L.models?.codex.models.length) L.models = (await L.chats.models()) ?? L.models; })().finally(() => {
    L.catching = null;
    // (opened again while this one ran: caught up again)
    if (link.client && L.gen !== link.gen) void catchUp(L, link);
  });
  return L.catching;
}

/** The host's connection and its chats: opened once, kept while the page is open, opened again after it drops (by
 *  whatever the person does next: Send, Stop, a choice, another chat; or by the host's files, which share it). */
async function connect(record: HostRecord, redraw: () => void): Promise<Live> {
  const link = linkOf(record);
  let l = live.get(record.id);
  // (the host forgotten and paired again in this page: its link is a new one, and so are its chats)
  if (l && l.link !== link) { live.delete(record.id); l = undefined; }
  if (!l) {
    const proxy = callerOf(link);
    const L: Live = { record, link, get client() { return link.client; }, get down() { return link.down; }, chats: null as unknown as HostChats, models: null, redraw, gen: 0, catching: null };
    L.chats = new HostChats(proxy, {
      list: () => L.redraw(), change: () => L.redraw(),
      back: (c, words) => { givenBack(`${record.id}:${c}`, (l) => [...l, words]); L.redraw(); },
      landed: (c, words) => { givenBack(`${record.id}:${c}`, (l) => l.filter((_, i) => i !== l.indexOf(words))); L.redraw(); },
      unsent: () => toast(`Your message never reached ${record.name}: it's back in its chat's box.`, 8000),
      begun: (_c, _t, _theirs, was) => toast(toldWords(record.name, was), 8000),
      old: () => toast(toldWords(record.name, "old"), 8000),
    });
    link.notify.add((method, params) => L.chats.notify(method, params));
    // (opened or closed, by these chats or by anything else using the link: drawn, and caught up if it opened)
    link.state.add(() => { if (link.dropped) { forgotten(record.id); return; } L.redraw(); void catchUp(L, link); });
    link.answers.add(() => void L.chats.recheck());
    link.busy ??= () => L.chats.chats.filter((c) => c.running).length;
    live.set(record.id, L);
    l = L;
  }
  l.redraw = redraw;
  // (it restarts to update: it's back by itself, and what waited for it goes on then)
  if (link.away) await updatesOf(link).over();
  await openLink(record, link);
  await catchUp(l, link);
  return l;
}

// (the page's Markdown, as render.ts's md: code blocks in colour up to 64k characters, remote pictures click-to-load)
const md = (src: string, lines = false) => markdown(src, { lines, remote: "click", highlight: (code, lang) => (code.length <= 65536 ? colorBlock(code, lang) : null) });
const mine = (src: string) => md(src, true);
const when = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The window of one host's chats. */
export async function openHostChats(id: string) {
  const record = hostRecords().find((r) => r.id === id);
  if (!record) { toast("That computer isn't paired with this browser."); return; }
  const d = document.createElement("dialog");
  d.className = "arts-dlg sb-hostchats";
  d.innerHTML = `<div class="hc-top"><h3>Chats on ${esc(record.name)}</h3><span class="hc-state muted small" role="status"></span><button type="button" class="hc-close ghost" aria-label="Close">✕</button></div>
    <div class="hc-body">
      <aside class="hc-side"><div class="hc-new"><select class="hc-agent" aria-label="Agent"><option value="claude">Claude Code</option><option value="codex">Codex</option></select><button type="button" class="hc-create">New chat</button></div><div class="hc-list" role="list"></div></aside>
      <section class="hc-main">
        <div class="hc-head"></div>
        <div class="hc-log" aria-live="polite"></div>
        <div class="hc-ask" hidden></div>
        <form class="hc-compose"><textarea class="hc-text" rows="3" placeholder="Message the agent on ${esc(record.name)}…"></textarea>
          <div class="hc-row"><label class="hc-steer-l" hidden><input type="checkbox" class="hc-steer" checked> Steer into the running turn</label><span class="hc-grow"></span><button type="button" class="hc-stop" hidden>Stop</button><button type="submit" class="primary hc-send">Send</button></div></form>
      </section>
    </div>`;
  document.body.append(d);
  const q = <T extends HTMLElement>(s: string) => d.querySelector(s) as T;
  const state = q<HTMLElement>(".hc-state"), list = q<HTMLElement>(".hc-list"), head = q<HTMLElement>(".hc-head"), log = q<HTMLElement>(".hc-log");
  const ask = q<HTMLElement>(".hc-ask"), text = q<HTMLTextAreaElement>(".hc-text"), steer = q<HTMLInputElement>(".hc-steer");
  let shown: string | null = null, l: Live | null = null, closed = false;
  windowOf(d, record);
  // (its host forgotten since, or signed out: nothing more is asked of it from here, not even by what was under way)
  const link = linkOf(record), at = linkEpoch(), gone = () => link.dropped || linkEpoch() !== at;
  /** the person's model and thinking choices per conversation, until the host's list says the same */
  const pending = new Map<string, { model?: string; effort?: string }>();
  /** the messages on their way (the conversation's id, the text) */
  const sending = new Set<string>();
  let queued = false;
  /** Words given back to the box shown, or gone from it: there before the next key. */
  const box = () => { if (shown && changed.delete(draftKey(shown))) text.value = drafts.get(draftKey(shown)) ?? ""; };
  const redraw = () => { if (closed) return; box(); if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (!closed) draw(); }); };
  /** The host's connection, opened again if it dropped: false (and said) when it can't be. */
  const ensure = async (): Promise<boolean> => {
    if (gone()) return false;
    l = await connect(record!, redraw);
    if (gone()) return false;
    if (!l.client) { toast(`Not connected: ${whyAway(record!.name, l.down)}`, 4000); draw(); return false; }
    return true;
  };
  const draftKey = (conv: string) => `${record!.id}:${conv}`;

  const summary = (): ChatSummary | undefined => (shown ? l?.chats.chats.find((c) => c.id === shown) : undefined);
  // (the chats' list, a chat's head and its messages are made anew as they're drawn. With a finger, the mouse or the space bar
  //  down on a button or a line that folds out there, that part alone waits till it's let go and its click is done: one made
  //  anew meanwhile would never get the click. All else, Stop, Send and the question shown, goes on as it is. A finger's
  //  click comes a little after it's up)
  let pressed: { by: number | "key"; part: HTMLElement } | null = null, held = false;
  const waits = (part: HTMLElement) => pressed?.part === part && (held = true);
  const over = new AbortController(), heard = { capture: true, signal: over.signal };
  // (this press only: the same button may be pressed again by the time it's called)
  const letGo = (was = pressed) => { if (!was || pressed !== was) return; pressed = null; if (held) { held = false; redraw(); } };
  const press = (e: Event, by: number | "key") => {
    const b = e.target instanceof Element ? e.target.closest("button, summary") : null, part = b && [list, head, log].find((x) => x.contains(b));
    letGo();
    if (part) pressed = { by, part };
  };
  const up = (by: number | "key", ms = 0) => { const was = pressed; if (was?.by === by) setTimeout(() => letGo(was), ms); };
  d.addEventListener("pointerdown", (e) => { if (e.button === 0) press(e, e.pointerId); }, heard);
  d.addEventListener("keydown", (e) => { if (e.key === " " && !e.repeat) press(e, "key"); }, heard);
  // (what the click does is drawn at once)
  d.addEventListener("click", () => letGo(), heard);
  addEventListener("pointerup", (e) => up(e.pointerId, e.pointerType === "touch" ? 400 : 0), heard);
  addEventListener("keyup", (e) => { if (e.key === " ") up("key"); }, heard);
  for (const t of ["pointercancel", "contextmenu", "dragend"]) addEventListener(t, () => letGo(), heard);
  addEventListener("blur", (e) => { if (e.target === window) letGo(); }, heard);
  function draw() {
    if (!l) return;
    box();
    const problem = shown ? l.chats.problem(shown) ?? (rest === shown ? "Loading earlier messages…" : lacking?.id === shown ? `Not all of this chat could be read: ${lacking.why}` : undefined) : undefined;
    state.textContent = l.client ? problem ?? "" : link.away ? `${record!.name} is ${link.away}…` : l.down ? `Not connected: ${whyAway(record!.name, l.down)}` : "Connecting…";
    state.classList.toggle("hc-down", !l.client);
    if (!waits(list)) drawList();
    drawChat();
  }
  function drawList() {
    const chats = [...l!.chats.chats].sort((a, b) => b.updated - a.updated);
    list.innerHTML = chats.length
      ? chats.map((c) => `<button type="button" role="listitem" class="hc-item${c.id === shown ? " on" : ""}" data-id="${esc(c.id)}"><b>${esc(c.title || "New chat")}</b><small class="muted">${esc(AGENT_NAMES[c.agent] ?? c.agent)} · ${esc(when(c.updated))}${c.running ? " · working" : ""}${c.asking ? " · needs you" : ""}</small></button>`).join("")
      : `<p class="muted small">No chats on ${esc(record!.name)} yet.</p>`;
    for (const b of list.querySelectorAll<HTMLButtonElement>(".hc-item")) b.onclick = () => show(b.dataset.id!);
  }
  function drawChat() {
    const c = summary(), t = shown ? l?.chats.thread(shown) : undefined;
    q<HTMLFormElement>(".hc-compose").hidden = !c;
    if (!c || !t) { head.innerHTML = `<p class="muted">Pick a chat, or start one.</p>`; log.replaceChildren(); ask.hidden = true; return; }
    if (!waits(head)) drawHead(c);
    if (!waits(log)) drawLog(c, t);
    // (the host says whether a turn runs, by its list or the chat's log; while it can't be asked, the thread's last turn)
    const running = l!.client ? l!.chats.runs(c.id) : t.entries.some((e) => e.kind === "turn" && e.state === "running");
    // (its questions that have ids are answered one at a time, the first one asked first; whole, once the host has said it)
    const first = l!.chats.waiting(c.id)[0], asking = first ? wholeOf(c.id, first) : l!.chats.asking(c.id);
    ask.hidden = !asking;
    if (asking) ask.innerHTML = `<b>The agent asks:</b> ${esc(asking)}<br><small class="muted">${first && running && !steer.checked ? "Your next message waits for the next turn and doesn't answer this: to answer now, tick “Steer into the running turn”." : "Your next message answers it."}</small>`;
    q<HTMLElement>(".hc-stop").hidden = !running;
    q<HTMLElement>(".hc-steer-l").hidden = !running;
  }
  function drawHead(c: ChatSummary) {
    const m = l!.models;
    const models = c.agent === "claude" ? m?.claude.models ?? [] : m?.codex.models ?? [];
    // (Claude's default is said by its version: the first)
    const named = c.agent === "claude" && models.length > 0;
    // (the person's own latest choice counts until the host's list says the same: a choice made before the host has
    //  echoed the last one is decided from what the person chose, never from an older echo)
    const pend = pending.get(c.id) ?? {};
    for (const k of ["model", "effort"] as const) if (pend[k] !== undefined && (pend[k] || undefined) === c[k]) delete pend[k];
    if (pend.model === undefined && pend.effort === undefined) pending.delete(c.id);
    const model = (pend.model ?? c.model) || (named ? models[0].slug : ""), effort = pend.effort ?? c.effort ?? "";
    const one = c.agent === "codex" ? codexDefault(m) : undefined, level = defaultLevel(m, c.agent, model || undefined);
    const levelsOf = (slug: string) => (c.agent === "claude" ? m?.claude.efforts ?? [] : models.find((x) => x.slug === (slug || one?.model))?.efforts ?? []);
    const efforts = levelsOf(model);
    const opt = (v: string, label: string, on: boolean) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(label)}</option>`;
    head.innerHTML = `<b class="hc-title">${esc(c.title || "New chat")}</b> <span class="muted small">${esc(AGENT_NAMES[c.agent] ?? c.agent)}</span><span class="hc-grow"></span>
      <select class="hc-model" aria-label="Model">${(named ? models.map((x) => ({ v: x.slug, t: x.name })) : rows(models.map((x) => ({ v: x.slug, t: x.name })), one && { v: one.model, t: one.name }, "Default model")).map((x) => opt(x.v, x.t, x.v === (named ? model : rowOf(model, one?.model)))).join("")}</select>
      ${efforts.length ? `<select class="hc-effort" aria-label="Thinking">${rows(efforts.map((e) => ({ v: e, t: e })), level ? { v: level, t: level } : undefined, "Default thinking").map((x) => opt(x.v, x.t, x.v === rowOf(effort, level))).join("")}</select>` : ""}
      <button type="button" class="ghost hc-remove" title="Remove this chat from ${esc(record!.name)} (its folder is kept aside there)">Remove</button>`;
    const sel = (cls: string, key: "model" | "effort") => {
      const s = head.querySelector(cls) as HTMLSelectElement | null;
      if (!s) return;
      s.onchange = async () => {
        const mine = pending.get(c.id) ?? {};
        const nowEffort = mine.effort ?? c.effort ?? "";
        mine[key] = s.value;
        // (another model: its thinking level goes with it in the same change, which the host takes whole: the one
        //  chosen, or the default if the new model doesn't list it)
        const change: { model?: string; effort?: string } = { [key]: s.value };
        if (key === "model") { change.effort = nowEffort && levelsOf(s.value).includes(nowEffort) ? nowEffort : ""; mine.effort = change.effort; }
        pending.set(c.id, mine);
        if (!(await ensure())) { pending.delete(c.id); draw(); return; }
        const err = await l!.chats.set(c.id, change);
        if (err) { pending.delete(c.id); toast(err, 4000); draw(); }
      };
    };
    sel(".hc-model", "model"); sel(".hc-effort", "effort");
    (head.querySelector(".hc-remove") as HTMLButtonElement).onclick = async () => {
      if (!confirm(`Remove "${c.title || "this chat"}" from ${record!.name}?`)) return;
      if (!(await ensure())) return;
      const err = await l!.chats.remove(c.id);
      if (err) toast(err, 4000); else { shown = null; draw(); }
    };
  }
  function drawLog(c: ChatSummary, t: Thread) {
    const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const hooks = { answer: () => {}, openArtifact: (aid: string) => openArtifact(t, aid), md: (s: string) => md(s), said: mine, dontGoOn: (x: Turn) => (l!.chats.mayGoOn(c.id, x) ? async () => { const no = (await ensure()) ? await l!.chats.dontGoOn(c.id, x.turn_id) : null; if (no) toast(`Not stopped: ${no}.`, 4000); draw(); } : null) };
    // (a steer shown inside the turn it went into isn't shown again on its own)
    const inline = new Set<string>();
    for (const e of t.entries) if (e.kind === "turn") for (const p of e.parts) if (p.kind === "steer") inline.add(p.id);
    const had = pressedIn();
    log.replaceChildren(...t.entries.filter((e) => !(e.kind === "user" && inline.has(e.id))).map((e) => { if (e.kind !== "user") return turnNode(t, e, hooks); const n = userNode(e as UserEntry, mine, e.doubt ? { doubt: doubtOf(e) } : {}); n.dataset.mid = e.id; return n; }));
    if (had) focusAgain(had);
    if (stick) log.scrollTop = log.scrollHeight;
  }
  const BACK = "Take back";
  /** The focus among a message's buttons, which are drawn anew: whose, and whether on Take back. */
  function pressedIn(): { mid: string; back: boolean } | null {
    const at = document.activeElement, mid = at && log.contains(at) && at.closest(".att-actions") ? at.closest<HTMLElement>("[data-mid]")?.dataset.mid : undefined;
    return mid === undefined ? null : { mid, back: at!.textContent === BACK && at!.matches("button") };
  }
  /** …the same button of that message again. Never Take back for Send again, which is away while the computer is: then it
   *  waits on that message's buttons, for the next one there. With none, the message box. */
  function focusAgain({ mid, back }: { mid: string; back: boolean }) {
    const row = [...log.querySelectorAll<HTMLElement>("[data-mid]")].find((x) => x.dataset.mid === mid)?.querySelector<HTMLElement>(".att-actions");
    // (that key, held down still, would type in the message box)
    if (!row) { untilLetGo(); text.focus(); return; }
    const b = [...row.querySelectorAll("button")].find((x) => (x.textContent === BACK) === back);
    if (!b) row.tabIndex = -1;
    (b ?? row).focus({ preventScroll: true });
  }
  /** A question's text: as the chats' list has it (which cuts a long one), until the host has been asked for it whole. */
  const wholes = new Map<string, string | null>();
  function wholeOf(conv: string, asked: { id: string; text: string }): string {
    const key = `${conv}/${asked.id}`;
    if (!wholes.has(key) && l!.client) {
      wholes.set(key, null);
      void l!.chats.questions(conv).catch(() => null).then((qs) => {
        const its = Array.isArray(qs) ? qs.find((x) => x.id === asked.id) : undefined;
        // (not told: asked again as the chat is next drawn)
        if (its) { wholes.set(key, its.text); draw(); } else wholes.delete(key);
      });
    }
    return wholes.get(key) ?? asked.text;
  }
  steer.onchange = () => draw();
  /** the chat whose earlier messages are being read, and the one where they couldn't be */
  let rest: string | null = null, lacking: { id: string; why: string } | null = null;
  // (a row whose output isn't here: asked for as it's opened, and open still when the chat is drawn with it)
  log.addEventListener("toggle", (e) => {
    const row = e.target as HTMLDetailsElement, p = row.querySelector<HTMLElement>(":scope > .left-out"), id = shown, seqs = (p?.dataset.seqs ?? "").split(",").map(Number).filter(Boolean);
    if (!row.open || !p || !id || p.dataset.going) return;
    p.dataset.going = "1";
    void ensure().then(async (ok) => (ok ? (await Promise.all(seqs.map((s) => l!.chats.fill(id, s)))).find((x) => x) ?? null : "not connected")).then((no) => {
      if (no) { delete p.dataset.going; p.textContent = `This couldn't be loaded: ${no}`; return; }
      if (shown !== id) return;
      const rows = () => [...log.querySelectorAll("details")], open = new Set(rows().flatMap((x, i) => (x.open ? [i] : [])));
      draw();
      rows().forEach((x, i) => { if (open.has(i)) x.open = true; });
    });
  }, true);
  async function show(id: string) {
    // (each conversation keeps its own unsent text)
    if (shown) drafts.set(draftKey(shown), text.value);
    shown = id;
    text.value = drafts.get(draftKey(id)) ?? "";
    draw();
    if (!(await ensure())) return;
    await l!.chats.open(id);
    draw();
    // (this window shows a chat whole: what's before its end too)
    if (l!.chats.isPart(id)) { rest = id; draw(); const no = await l!.chats.whole(id); if (rest === id) rest = null; lacking = no ? { id, why: no } : null; draw(); }
    // (its Codex was slow to say its models: asked again)
    if (summary()?.agent === "codex" && !l!.models?.codex.models.length) void l!.chats.models().then((m) => { if (m && l) { l.models = m; draw(); } }, () => {});
  }
  /** A message without an answer: taken back (its words in the box again), or sent again. */
  function doubtOf(e: UserEntry) {
    const L = l!, conv = shown!, name = record!.name, going = L.chats.goesAgain(e.id);
    return {
      host: name,
      back: () => void L.chats.takeBack(conv, e.id).then((r) => { if (r) toast(toldWords(name, r.was), 6000); }),
      going,
      ...(L.client && !going ? { again: () => void L.chats.sendAgain(conv, e.id).then((r) => { if (r && "refused" in r) toast(`Not sent again: ${r.unsure}`, 6000); }) } : {}),
    };
  }

  /** An artifact of the conversation, opened from its card: a document's text, a file's code, or where a notebook is. */
  function openArtifact(t: Thread, aid: string) {
    const a = t.artifacts.find((x) => x.id === aid);
    if (!a) return;
    if (a.left) { const L = l!; void ensure().then((ok) => (ok ? L.chats.fill(t.id, a.left!) : "not connected")).then((no) => { if (no || a.left) toast(`This file's text couldn't be loaded: ${no}`, 4000); else openArtifact(t, aid); }); return; }
    const v = document.createElement("dialog");
    v.className = "arts-dlg sb-hostart";
    const body = a.kind === "markdown" ? `<div class="hc-doc">${md(a.body)}</div>`
      : a.kind === "notebook" ? `<p class="muted">A notebook on ${esc(record!.name)}${a.path ? `: <code>${esc(a.path)}</code>` : ""}. Notebooks of your computers can't be opened here yet.</p>`
      : `<pre class="hc-code">${a.body.length <= 65536 ? colorBlock(a.body, a.lang ?? "") ?? esc(a.body) : esc(a.body)}</pre>`;
    v.innerHTML = `<div class="hc-top"><h3>${esc(a.title)}</h3>${a.path ? `<span class="muted small">${esc(a.path)}</span>` : ""}<button type="button" class="hc-close ghost" aria-label="Close">✕</button></div>${body}`;
    (v.querySelector(".hc-close") as HTMLButtonElement).onclick = () => v.close();
    windowOf(v, record!);
    document.body.append(v);
    v.showModal();
  }

  q<HTMLButtonElement>(".hc-close").onclick = () => d.close();
  d.addEventListener("close", () => { closed = true; over.abort(); });
  const fresh = q<HTMLButtonElement>(".hc-create");
  fresh.onclick = async () => {
    fresh.disabled = true; // (pressed twice: the one chat)
    try {
      if (!(await ensure())) return;
      const r = await l!.chats.create(q<HTMLSelectElement>(".hc-agent").value as AgentKind);
      if ("failed" in r) toast(r.failed, 4000); else await show(r.id);
    } finally { fresh.disabled = false; }
  };
  q<HTMLButtonElement>(".hc-stop").onclick = async () => { const id = shown, turn = id ? l?.chats.turnIn(id) : undefined; if (id && (await ensure())) { const err = await l!.chats.interrupt(id, turn); if (err) toast(err, 4000); } };
  text.addEventListener("input", () => { if (shown) drafts.set(draftKey(shown), text.value); });
  q<HTMLFormElement>(".hc-compose").onsubmit = async (ev) => {
    ev.preventDefault();
    const conv = shown, raw = text.value, msg = raw.trim();
    if (!msg || !conv) return;
    // (Enter again while it's on its way: the one message)
    const on = `${conv}:${msg}`;
    if (sending.has(on)) return;
    sending.add(on);
    const running = !q<HTMLElement>(".hc-stop").hidden, turn = running && steer.checked ? l!.chats.turnIn(conv) : undefined;
    // (a message that isn't to go into the running turn waits for the next one, and closes no question)
    const asked = running && !steer.checked ? undefined : l!.chats.waiting(conv)[0];
    const r = await (async () => {
      if (!(await ensure())) return null;
      if (!asked) return l!.chats.send(conv, msg, { steer: running && steer.checked, turn });
      const id = l!.chats.idFor(conv, msg), a = await l!.chats.answer(conv, asked.id, msg, id);
      if ("failed" in a) { l!.chats.unanswered(conv, msg, id); return a; }
      return a.state === "closed" ? { failed: "that question was answered or dismissed meanwhile" } : a;
    })().finally(() => sending.delete(on));
    if (!r) return;
    if ("failed" in r) { toast(`Not sent: ${r.failed}`, 4000); return; }
    // (cleared only if it's still what was sent: text typed meanwhile, here or in another chat, stays)
    if (drafts.get(draftKey(conv)) === raw) drafts.delete(draftKey(conv));
    if (shown === conv && text.value === raw) text.value = "";
  };
  text.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); q<HTMLFormElement>(".hc-compose").requestSubmit(); } });

  d.showModal();
  state.textContent = "Connecting…";
  l = await connect(record, redraw);
  if (gone()) return;
  if (!l.client) state.textContent = `Not connected: ${whyAway(record.name, l.down)}`;
  draw();
}
