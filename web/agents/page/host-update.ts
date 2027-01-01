// A host's version and its updates on the page. New versions download by themselves there, signed and checked; one is
// installed only when the person says so, here or on that host (host/src/release/admin.ts: host.status, host.check,
// host.upgrade). Shown quietly: a line on the host's own page and in "Your hosts", and a small word on its heading in the
// chat list when one is ready. Never a popup.
// - An update waits for the running turns ("when idle"), or stops them ("now"), and they go on after it. While it waits no
//   other turn begins there: the host keeps what it's sent, and begins on it after (one from before it did takes nothing,
//   so a message stays in its box here). Notebooks that hold variables are waited for too, before that and for at most a
//   day: turns still begin meanwhile. What a restart would lose is always said before it's asked for. Then the host
//   restarts, and the connection drops. That's no error, so nothing here says it is: the host is "restarting", the page
//   connects again by itself, and a message meanwhile stays in its box and goes after (host-agents.ts once).
// - What came of it is what the host says when it's back: the new version, or the one before, with why.
// - An update begun elsewhere (another tab, that computer's own command line) is shown the same: the host tells every page.
import { compare, count, losses, plain, readStatus, turnsWords, versionOf, versionWords, type HostStatus } from "../../workspace/hostlink/host-update";
import { installLine, shellWord } from "../../workspace/hostlink/install-line";
import { commandLine, RELEASE } from "./host-install";
import { openLink, type HostLink } from "./host-live";
import { needsUpdate } from "./host-state";

const UNKNOWN_METHOD = -32601;
/** A host that has been away this long is no longer said to be restarting (a version that doesn't start is tried twice
 *  and then rolled back, which takes under a minute); it's still tried, for so long. */
const LATE_MS = 180_000, STOP_MS = 1_800_000;
/** While it waits for its turns, it's asked how many are left. */
const POLL_MS = 5000;
/** It's asked how it is just before an update is begun, for so long. */
const SURE_MS = 8000;

/** An update under way: asked for, waiting for the turns that run (`draining`), its connection gone (`away`), and gone for
 *  longer than a restart takes (`late`). `paused`: no turn begins there. */
type Going = { from: string; to: string; now: boolean; waiting: number; paused: boolean; step: "asked" | "draining" | "away" | "late" };
export type Updates = ReturnType<typeof follow>;
const all = new WeakMap<HostLink, Updates>();
/** The updates of the host this link reaches, followed from the first time they're asked about. */
export function updatesOf(link: HostLink): Updates {
  let u = all.get(link);
  if (!u) all.set(link, (u = follow(link)));
  return u;
}

function follow(link: HostLink) {
  let status: HostStatus | null = null, going: Going | null = null;
  /** `old`: from before a host could say its version; `odd`: what it said can't be read */
  let kind: "" | "old" | "odd" = "", said = "", gen = 0, cancelled = false, trying = false, poll = 0;
  const told = new Set<() => void>(), over = new Set<() => void>();
  const holds = () => !!going && going.step !== "late" && going.paused && !link.dropped && !(link.client && status?.keeps);
  const tell = () => {
    for (const f of [...told]) { try { f(); } catch {} }
    if (!holds()) { const l = [...over]; over.clear(); for (const f of l) f(); }
  };

  const pollSoon = () => { clearTimeout(poll); poll = window.setTimeout(() => { if (going?.step === "draining") void ask(); }, POLL_MS); };
  /** How things are there now; false: it didn't say (what was known of it stays). */
  async function ask(tries = 3, ms?: number): Promise<boolean> {
    const c = link.client;
    if (!c) return false;
    const r = await c.call("host.status", {}, ms);
    // (the link went over to another way meanwhile: asked there)
    if (link.client !== c) return link.client ? ask(tries, ms) : false;
    if (r.result !== undefined) { took(r.result); return !!status; }
    if (r.timeout && tries > 1) return ask(tries - 1, ms);
    // (one that doesn't know the question; an update that came back as such a host is over too, as is one whose host is
    //  back and doesn't say)
    if (r.error?.code === UNKNOWN_METHOD) { kind = "old"; status = null; going = null; }
    // (still waiting there, for all it's known here)
    else if (going?.step === "draining") pollSoon();
    else going = null;
    tell();
    return false;
  }
  function took(x: unknown) {
    const s = readStatus(x), g = going;
    status = s; kind = s ? "" : "odd";
    if (s?.draining) {
      // (what came of a button pressed while it waits stays: only the wait's own change ends it)
      if (g?.step !== "draining" || g.now !== s.draining.now) said = "";
      going = { from: s.version, ...s.draining, step: "draining" };
      pollSoon();
    } else if (g && g.step !== "asked") {
      going = null;
      const there = g.step === "draining", note = s?.note?.to === g.to;
      said = !s || (there && cancelled) || (!there && note) ? ""
        : there || (s.version === g.from && s.version !== g.to) ? `The update to ${g.to} didn't go ahead.`
        : s.version !== g.to ? `It came back as ${s.version}, not ${g.to}.`
        : g.from === g.to ? "It has restarted." : `Updated from ${g.from}.`;
      cancelled = false;
    }
    tell();
  }

  /** The host is restarting: its connection opened again as soon as it's back. */
  async function again() {
    if (trying) return;
    trying = true;
    const t0 = Date.now();
    for (let wait = 700; going && !link.dropped && !link.refused && !link.client && Date.now() - t0 < STOP_MS; wait = Math.min(wait * 1.5, 5000)) {
      await new Promise((r) => setTimeout(r, wait));
      // (let go meanwhile, as another try found: not asked again)
      if (!going || link.dropped || link.refused || link.client || (await openLink(link.record, link, true))) break;
      if (going?.step === "away" && Date.now() - t0 > LATE_MS) { going = { ...going, step: "late" }; link.away = undefined; tell(); }
    }
    trying = false;
    if (going && !link.dropped && !link.client) { going = null; link.away = undefined; tell(); }
  }
  const onState = () => {
    if (link.dropped) { going = null; clearTimeout(poll); link.away = undefined; tell(); return; }
    if (link.client) {
      link.away = undefined;
      if (gen !== link.gen) { gen = link.gen; void ask(); }
      return;
    }
    if (!going) return;
    // (its connection may also just have dropped, as it waits for its turns)
    if (going.step !== "late") {
      link.down = link.away = going.paused && (going.now || !going.waiting) ? "restarting to update" : "connecting again";
      going = { ...going, paused: true, step: "away" };
    }
    tell();
    void again();
  };
  link.state.add(onState);
  let needs = needsUpdate(link);
  link.tried.add(() => { if (needs !== (needs = needsUpdate(link))) tell(); });
  link.notify.add((method, params) => { if (method === "host.status") took(params); });
  onState();

  const turnsThere = () => status?.turns ?? (going?.step === "draining" ? going.waiting : link.busy?.());
  async function call(params: { when?: "idle" | "now"; version?: string; turns?: number; rollback?: true; cancel?: true }) {
    const c = link.client;
    if (!c) return;
    // (its program is checked once more before it says yes)
    const r = await c.call("host.upgrade", params, 60_000), a = (r.result ?? {}) as Record<string, unknown>;
    // (closed: onState has seen to it. The link may be on another way by now: the answer counts all the same, and if it
    //  went with the way it was asked on, the host is asked how it is)
    if (!link.client) return;
    if (r.closed) return unsure(params.version);
    if (a.ok === true) return a;
    if (going?.step === "asked") going = null;
    // (another turn began there since it was last asked how it is: nothing was stopped, and the person decides again, on
    //  the count in its answer. Told before it's asked for the rest, which may never come: a message held back goes now)
    const n = count(a.more);
    if (n) {
      if (status) status = { ...status, turns: n };
      if (going?.step === "draining") going = { ...going, waiting: n };
      tell();
      void ask(1);
      return "more" as const;
    }
    said = r.timeout ? `${link.record.name} hasn't answered yet.` : `${params.cancel ? "Not cancelled" : "Not updated"}: ${plain(a.error ?? r.error?.message) || "it didn't say why"}.`.replace(/\.\.$/, ".");
    tell();
    // (why it said no may be in how it is now: what was ready isn't any more, say)
    await ask(1);
    if (params.version && a.ok === false && status && !going && status.ready !== params.version) { said = `Not updated: ${params.version} is no longer the version ready there.`; tell(); }
  }
  async function unsure(version?: string) {
    const from = going?.step === "asked" ? going.from : null;
    await ask();
    if (from === null || !link.client || (going && going.step !== "asked")) return;
    going = null;
    said = status && status.version === version && version !== from ? `Updated from ${from}.` : `It isn't known whether the update to ${version} began.`;
    tell();
  }
  return {
    get status() { return status; },
    get kind() { return kind; },
    get going() { return going; },
    /** what a restart would cut short there now; `turns` undefined: neither the host nor this page can tell */
    get there() { return { turns: turnsThere(), notebooks: status?.notebooks ?? 0, terminals: status?.terminals ?? 0 }; },
    get said() { return said; },
    /** what the host answers may say, and what became of an update: told each time it changes */
    told,
    link,
    ask,
    /** Asked again just before something is begun; false, and said: the host doesn't answer, so nothing is. */
    async sure(): Promise<boolean> {
      const c = link.client;
      said = "";
      if (await ask(1, SURE_MS)) return true;
      if (c && link.client && !kind) { said = `${link.record.name} didn't answer just now, so nothing was started.`; tell(); }
      return false;
    },
    /** an update holds this host's messages back here: it's away, or takes none till it's over */
    holds,
    /** …until then */
    over: (): Promise<void> => (holds() ? new Promise((r) => over.add(r)) : Promise.resolve()),
    /** the version that can be installed from here now */
    get ready() { return !going && status ? versionWords(status).ready ?? null : null; },
    async check() {
      const c = link.client;
      if (!c) return;
      said = "";
      const r = await c.call("host.check", {});
      if (r.result !== undefined) return took(r.result);
      said = r.error?.code === UNKNOWN_METHOD ? "This version looks for updates by itself, every hour." : r.closed && !link.client ? "" : `${link.record.name} didn't answer.`;
      tell();
    },
    /** `to`: the version the person was shown, and `turns` how many running ones "now" was said to stop: the host takes no
     *  other version for it, and stops no more. False: more run by then, so nothing was begun. */
    async update(now: boolean, to: string, turns?: number): Promise<boolean> {
      if (!going) {
        if (status?.ready !== to || !link.client) return true;
        said = "";
        going = { from: status.version, to, now, waiting: turnsThere() ?? 0, paused: true, step: "asked" };
        tell();
      }
      // (one going back to an older version is told so: the host turns neither into the other)
      const back = going.step === "draining" && compare(going.to, going.from) < 0;
      const a = await call({ when: now ? "now" : "idle", version: to, ...(back ? { rollback: true as const } : {}), ...(now && turns !== undefined ? { turns } : {}) });
      if (a === "more") return false;
      // (the host's own word of it, host.status, has mostly come first)
      if (a && going?.step === "asked") { going = { ...going, to: versionOf(a.to) ?? going.to, paused: now || !a.notebooks, step: "draining" }; tell(); }
      return true;
    },
    async cancel() { cancelled = true; if (!(await call({ cancel: true }))) cancelled = false; },
  };
}

type Button = { label: string; act: () => unknown; main?: boolean };
type There = Updates["there"];
/** How it's updated on that computer itself. `stop`: it runs without a service, which its installer refuses to go over;
 *  "maybe": nobody can tell. `add`: it wasn't installed, so it gets this page's options. `dir`: the folder it's in. */
type Hand = { stop?: true | "maybe"; add?: true; dir?: string; /** it doesn't know this browser yet: the one that lets it in after ("": one that uses the host) */ then?: string };
/** Whether a restart now would cut more short than it would have as the person read it. */
const more = (now: There, had: There, idle: boolean) => now.terminals > had.terminals || (!idle && (now.notebooks > had.notebooks || (now.turns ?? 0) > (had.turns ?? 0)));
/** The line about a host's version, with what can be done about it: drawn anew as that changes, for as long as it's in
 *  dialog `d`. `brief` is told its first words each time (a host's own window has a line of its own for them); there, how
 *  it's updated by hand is open, as the person came to read it. */
export function versionLine(link: HostLink, d: HTMLDialogElement, brief?: (text: string) => void): HTMLElement {
  const u = updatesOf(link), box = Object.assign(document.createElement("div"), { className: "host-ver" });
  const text = Object.assign(document.createElement("span"), { className: "host-ver-text" }), acts = Object.assign(document.createElement("span"), { className: "host-ver-acts" });
  const under = Object.assign(document.createElement("div"), { className: "host-ver-more muted" }), hand = document.createElement("details");
  text.setAttribute("role", "status");
  box.append(text, " ", acts, under, hand);
  box.tabIndex = -1;
  hand.open = !!brief;
  let asking = false, choosing = false, changed = false, shown = "", by = "", seen = false, look = 0;

  function now(): { text: string; detail?: string; words?: string; asks?: true; acts: Button[]; hand?: Hand } {
    const g = u.going, s = u.status, on = !!link.client;
    if (g) {
      choosing = false;
      const c = compare(g.to, g.from), doing = c > 0 ? "Updating to" : c < 0 ? "Going back to" : "Restarting";
      const what = c === 0 ? doing : `${doing} ${g.to}`;
      if (g.step === "late") return { text: "It hasn't come back yet", detail: "This page keeps trying to reach it. If it stays away, look at it there.", acts: [] };
      if (g.step === "away") return { text: link.away === "connecting again" ? "Connecting again…" : "Restarting…", detail: "This page connects to it again by itself.", acts: [] };
      // (said of a button pressed meanwhile: it has changed there, or the host didn't answer)
      const tail = [u.said, changed ? CHANGED : ""].filter(Boolean).map((x) => ` ${x}`).join("");
      const had = u.there, cost = losses(had), stop: Button[] = on ? [{ label: `${c > 0 ? "Update now" : c < 0 ? "Go back now" : "Restart now"} (${cost?.now ?? "stops what runs"})`, act: () => begin(g.to, had, true) }, { label: "Cancel", act: () => u.cancel() }] : [];
      if (g.step === "draining" && !g.now && !g.paused) return { text: `${what} once its notebooks are closed`, detail: `${losses({ notebooks: had.notebooks })?.there ?? "A notebook with variables"} there: restarting would lose them. It waits a day at most, and turns still begin meanwhile.${tail}`, acts: stop };
      if (g.step === "draining" && !g.now && g.waiting) return { text: `${what} once ${turnsWords(g.waiting)} ${g.waiting === 1 ? "ends" : "end"}`, detail: `${s?.keeps ? `Messages sent meanwhile go once it has ${c > 0 ? "updated" : "restarted"}. ${goOn(g.waiting)}` : "It takes no new messages until then."}${tail}`, acts: stop };
      return { text: `${what}…`, acts: [] };
    }
    if (needsUpdate(link)) return { text: "Needs an update", detail: link.no!.text, acts: [], hand: { stop: "maybe", then: link.no!.by ?? "" } };
    if (u.kind === "old") return { text: "Too old to be updated from here", acts: [], hand: { stop: "maybe" } };
    if (u.kind === "odd") return { text: "This page can't read its version", acts: [] };
    if (!s) return { text: "", acts: [] };
    const w = versionWords(s), to = w.ready, had = u.there, cost = losses(had);
    if (choosing && to && on && (cost || had.turns === undefined)) {
      const waits = had.turns !== 0 || had.notebooks;
      return {
        text: `Update to ${to}: ${cost ? `${cost.there} there` : "it can't say what's running there"}`, detail: [u.said, changed ? CHANGED : "", whenWords(had)].filter(Boolean).join(" "), asks: true,
        acts: [...(waits ? [{ label: "When idle", act: () => begin(to, had, false), main: true }] : []), { label: `Now (${cost?.now ?? "stops what runs"})`, act: () => begin(to, had, true) }, { label: "Not now", act: () => { choosing = changed = false; draw(); } }],
      };
    }
    // (nothing left there to ask about, or nothing to install any more)
    choosing = false;
    return {
      text: w.text, detail: [u.said, changed ? CHANGED : "", w.detail].filter(Boolean).join(" "), words: w.words,
      ...(w.hand ? { hand: { ...(s.service && s.installed ? {} : { stop: true as const }), ...(s.installed ? {} : { add: true as const }), ...(s.dir ? { dir: s.dir } : {}) } } : {}),
      acts: !on ? [] : to ? [{ label: "Update", act: () => begin(to) }] : w.check ? [{ label: "Check now", act: () => u.check() }] : [],
    };
  }
  /** What becomes of turns that are stopped for it. */
  const goOn = (n: number) => `If you don't wait, ${n === 1 ? "the turn is stopped and goes" : "the turns are stopped and go"} on after.`;
  /** What "When idle" waits for there, and what it doesn't. */
  function whenWords(n: There): string {
    const waits = [...(n.turns === undefined ? ["what runs there ends"] : n.turns ? [n.turns === 1 ? "the turn ends" : "the turns end"] : []), ...(n.notebooks ? [`${n.notebooks === 1 ? "the notebook is" : "the notebooks are"} closed (a day at most)`] : [])];
    return [waits.length ? `When idle: once ${waits.join(" and ")}.` : "", n.turns && u.status?.keeps ? goOn(n.turns) : "", n.terminals ? `Restarting ends ${n.terminals === 1 ? "the terminal" : "the terminals"} either way.` : ""].filter(Boolean).join(" ");
  }
  /** The version the button named, and nothing else than the person read beside it (`had`): the host is asked how things
   *  are there first. Where that's another version, or more would be cut short, or the host doesn't answer, nothing is
   *  begun and the line says how it is now. From "Update" itself (no `had`): at once when nothing would be lost, else
   *  asked: when idle, or now. */
  async function begin(to: string, had?: There, atOnce = false) {
    const during = !!u.going;
    changed = false;
    if (!(await u.sure())) return;
    if (u.going ? u.going.to !== to || u.going.step !== "draining" : during || u.ready !== to) { changed = !u.going; return; }
    const n = u.there;
    if (had ? more(n, had, !atOnce) : n.turns === undefined || losses(n)) { changed = !!had; choosing = !u.going; draw(); if (!had) acts.querySelector("button")?.focus(); return; }
    choosing = false;
    // (as many as the button said, also where fewer run by now: another begun meanwhile is no more than was agreed to)
    if (!(await u.update(atOnce, to, had?.turns ?? n.turns))) { changed = true; choosing = !u.going; }
  }
  function off() { u.told.delete(draw); clearTimeout(look); }
  function draw() {
    // (let go of once it's out of the page)
    if (box.isConnected) seen = true; else if (seen) return off();
    const m = now(), key = JSON.stringify(m);
    // (what the person is deciding on stays current)
    clearTimeout(look);
    if (m.asks) look = window.setTimeout(() => { if (!asking) void u.ask(1, SURE_MS); }, POLL_MS);
    if (key === shown) return;
    shown = key;
    brief?.(m.text);
    const at = acts.contains(document.activeElement) ? document.activeElement!.textContent : null;
    box.hidden = !m.text;
    box.classList.toggle("asks", !!m.asks);
    if (text.textContent !== m.text) text.textContent = m.text;
    under.textContent = m.detail ?? "";
    under.hidden = !m.detail;
    under.title = text.title = m.words ? `Sagebrush there says: ${plain(m.words)}` : "";
    acts.replaceChildren(...m.acts.flatMap((b, i) => {
      const e = Object.assign(document.createElement("button"), { type: "button", textContent: b.label, className: b.main ? "primary" : "" });
      // (not a double click's second one, which would press the button that came in this one's place)
      e.onclick = async (ev) => { if (asking || ev.detail > 1) return; asking = true; try { await b.act(); } finally { asking = false; draw(); } };
      return i ? [" ", e] : [e];
    }));
    // (the keyboard stays on the same button, never on another that took its place)
    if (at !== null) ([...acts.children].find((b) => b.textContent === at) as HTMLElement | undefined ?? box).focus();
    hand.hidden = !m.hand;
    const how = JSON.stringify(m.hand ?? "");
    if (by !== how) { by = how; hand.replaceChildren(Object.assign(document.createElement("summary"), { textContent: "How to update it" }), ...(m.hand ? byHand(m.hand) : [])); }
  }
  /** (over a host installed there: it keeps the options it had. One that wasn't gets this page's, and the relay it's
   *  reached through) */
  function byHand(h: Hand): HTMLElement[] {
    const say = (t: string) => Object.assign(document.createElement("p"), { className: "muted small", textContent: t }), run = h.stop === true ? "Stop it where it runs, then run" : "Run";
    const maybe = h.stop === "maybe" ? [say("If it was started by hand there, stop it first. If its folder isn't ~/.sagebrush-host, add --dir and that folder.")] : [], keeps = h.then === undefined ? "It keeps its chats, and this browser stays paired." : `It keeps its chats. Then open Sagebrush in ${h.then ? `“${h.then}”` : "a browser that uses it"} once: that lets this one in.`;
    if (!RELEASE) return [say(`${run} Sagebrush's installer (install.sh) again on that computer, from where you got it${h.dir ? `, with --dir ${shellWord(h.dir)}` : ""}. ${keeps}`), ...maybe];
    return [say(`${run} this in a terminal on that computer. ${keeps}`), commandLine(installLine(RELEASE, { dir: h.dir, ...(h.add ? { site: location.origin, relay: link.record.relay } : {}) })), ...maybe];
  }
  d.addEventListener("close", off);
  if (d.isConnected) { u.told.add(draw); draw(); }
  return box;
}
const CHANGED = "It has changed there just now: see whether it's still what you want.";
