// A host's version and its updates on the page. New versions download by themselves there, signed and checked; one is
// installed only when the person says so, here or on that computer (host/src/release/admin.ts: host.status, host.check,
// host.upgrade). Shown quietly: a line on the host's own page and in "Your hosts", and a small word on its heading in the
// chat list when one is ready. Never a popup.
// - An update waits for the running turns ("when idle"), or stops them ("now"). While it waits the host takes no new
//   messages. Notebooks that hold variables are waited for too, before that and for at most a day: messages still go
//   meanwhile. What a restart would lose is always said before it's asked for. Then the host restarts, and the connection drops. That's no error, so nothing here says it is: the host is
//   "restarting", the page connects again by itself, and a message meanwhile stays in its box and goes after
//   (host-agents.ts once).
// - What came of it is what the host says when it's back: the new version, or the one before, with why.
// - An update begun elsewhere (another tab, that computer's own command line) is shown the same: the host tells every page.
import { compare, losses, plain, readStatus, turnsWords, versionOf, versionWords, type HostStatus } from "../../workspace/hostlink/host-update";
import { installLine } from "../../workspace/hostlink/install-line";
import { commandLine, RELEASE } from "./host-install";
import { openLink, type HostLink } from "./host-live";

const UNKNOWN_METHOD = -32601;
/** A host that has been away this long is no longer said to be restarting (a version that doesn't start is tried twice
 *  and then rolled back, which takes under a minute); it's still tried, for so long. */
const LATE_MS = 180_000, STOP_MS = 1_800_000;
/** While it waits for its turns, it's asked how many are left. */
const POLL_MS = 5000;

/** An update under way: asked for, waiting for the turns that run (`draining`), its connection gone (`away`), and gone for
 *  longer than a restart takes (`late`). `paused`: the host takes no messages. */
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
  const holds = () => !!going && going.step !== "late" && going.paused && !link.dropped;
  const tell = () => {
    for (const f of [...told]) { try { f(); } catch {} }
    if (!holds()) { const l = [...over]; over.clear(); for (const f of l) f(); }
  };

  async function ask(tries = 3): Promise<void> {
    const c = link.client;
    if (!c) return;
    const r = await c.call("host.status", {});
    if (link.client !== c) return;
    if (r.result !== undefined) return took(r.result);
    if (r.timeout && tries > 1) return ask(tries - 1);
    // (one that doesn't know the question; an update that came back as such a host is over too, as is one whose host is
    //  back and doesn't say)
    if (r.error?.code === UNKNOWN_METHOD) { kind = "old"; status = null; }
    going = null;
    tell();
  }
  function took(x: unknown) {
    const s = readStatus(x), g = going;
    status = s; kind = s ? "" : "odd";
    if (s?.draining) {
      going = { from: s.version, ...s.draining, step: "draining" };
      said = "";
      clearTimeout(poll);
      poll = window.setTimeout(() => { if (going?.step === "draining") void ask(); }, POLL_MS);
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
    for (let wait = 700; going && !link.dropped && !link.client && Date.now() - t0 < STOP_MS; wait = Math.min(wait * 1.5, 5000)) {
      await new Promise((r) => setTimeout(r, wait));
      if (!going || link.dropped || link.client || (await openLink(link.record, link))) break;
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
  link.notify.add((method, params) => { if (method === "host.status") took(params); });
  onState();

  async function call(params: { when?: "idle" | "now"; cancel?: true }) {
    const c = link.client;
    if (!c) return;
    // (its program is checked once more before it says yes)
    const r = await c.call("host.upgrade", params, 60_000), a = (r.result ?? {}) as Record<string, unknown>;
    if (r.closed || link.client !== c) return;
    if (a.ok === true) return a;
    if (going?.step === "asked") going = null;
    said = r.timeout ? "The host hasn't answered yet." : `${params.cancel ? "Not cancelled" : "Not updated"}: ${plain(a.error ?? r.error?.message) || "the host didn't say why"}.`.replace(/\.\.$/, ".");
    if (r.timeout) void ask(1);
    tell();
  }
  return {
    get status() { return status; },
    get kind() { return kind; },
    get going() { return going; },
    get said() { return said; },
    /** what the host answers may say, and what became of an update: told each time it changes */
    told,
    link,
    ask,
    /** an update holds this host's messages back: it takes none till it's over */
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
      said = r.error?.code === UNKNOWN_METHOD ? "This version looks for updates by itself, every hour." : r.closed ? "" : "The host didn't answer.";
      tell();
    },
    async update(now: boolean) {
      if (!going) {
        const to = status?.ready;
        if (!to || !link.client) return;
        said = "";
        going = { from: status!.version, to, now, waiting: status!.turns ?? 0, paused: true, step: "asked" };
        tell();
      }
      const a = await call({ when: now ? "now" : "idle" });
      // (the host's own word of it, host.status, has mostly come first)
      if (a && going?.step === "asked") { going = { ...going, to: versionOf(a.to) ?? going.to, paused: now || !a.notebooks, step: "draining" }; tell(); }
    },
    async cancel() { cancelled = true; if (!(await call({ cancel: true }))) cancelled = false; },
  };
}

type Button = { label: string; act: () => unknown; main?: boolean };
/** The line about a host's version, with what can be done about it: drawn anew as that changes, for as long as it's in the
 *  page. `turns`: how many run there, for a host that doesn't say. */
export function versionLine(link: HostLink, turns: () => number = () => 0): HTMLElement {
  const u = updatesOf(link), box = Object.assign(document.createElement("div"), { className: "host-ver" });
  const text = Object.assign(document.createElement("span"), { className: "host-ver-text" }), acts = Object.assign(document.createElement("span"), { className: "host-ver-acts" });
  const more = Object.assign(document.createElement("div"), { className: "host-ver-more muted" }), hand = document.createElement("details");
  text.setAttribute("role", "status");
  box.append(text, " ", acts, more, hand);
  box.tabIndex = -1;
  let asking = false, choosing = false, shown = "", by = "", seen = false;

  function now(): { text: string; detail?: string; words?: string; asks?: true; acts: Button[]; hand?: "keep" | "new" } {
    const g = u.going, s = u.status, on = !!link.client;
    if (g) {
      choosing = false;
      const c = compare(g.to, g.from), doing = c > 0 ? "Updating to" : c < 0 ? "Going back to" : "Restarting";
      const what = c === 0 ? doing : `${doing} ${g.to}`;
      if (g.step === "late") return { text: "It hasn't come back yet", detail: "This page keeps trying to reach it. If it stays away, look at it on that computer.", acts: [] };
      if (g.step === "away") return { text: link.away === "connecting again" ? "Connecting again…" : "Restarting…", detail: "This page connects to it again by itself.", acts: [] };
      const cost = losses({ turns: s?.turns ?? g.waiting, notebooks: s?.notebooks, terminals: s?.terminals });
      if (g.step === "draining" && !g.now && !g.paused) return { text: `${what} once its notebooks are closed`, detail: `${losses({ notebooks: s?.notebooks })?.there ?? "A notebook with variables"} there: restarting would lose them. It waits a day at most, and takes messages meanwhile.`, acts: on ? [{ label: cost ? `Now (${cost.now})` : "Now", act: () => u.update(true) }, { label: "Cancel", act: () => u.cancel() }] : [] };
      if (g.step === "draining" && !g.now && g.waiting) return { text: `${what} once ${turnsWords(g.waiting)} ${g.waiting === 1 ? "ends" : "end"}`, detail: "It takes no new messages until then.", acts: on ? [{ label: `Now (${cost?.now ?? "stops them"})`, act: () => u.update(true) }, { label: "Cancel", act: () => u.cancel() }] : [] };
      return { text: `${what}…`, acts: [] };
    }
    if (u.kind === "old") return { text: "Too old to be updated from here", acts: [], hand: "keep" };
    if (u.kind === "odd") return { text: "This page can't read its version", acts: [] };
    if (!s) return { text: "", acts: [] };
    const w = versionWords(s), detail = [u.said, w.detail].filter(Boolean).join(" ");
    if (choosing && w.ready && on) {
      const cost = costs();
      if (cost) return { text: `${cost.there} there`, detail: whenWords(s), asks: true, acts: [...((s.turns ?? turns()) || s.notebooks ? [{ label: "When idle", act: () => { choosing = false; return u.update(false); }, main: true }] : []), { label: `Now (${cost.now})`, act: () => { choosing = false; return u.update(true); } }, { label: "Not now", act: () => { choosing = false; draw(); } }] };
      choosing = false;
    }
    return {
      text: w.text, detail, words: w.words, ...(w.hand ? { hand: s.installed ? "keep" as const : "new" as const } : {}),
      acts: !on ? [] : w.ready ? [{ label: "Update", act: begin }] : w.check ? [{ label: "Check now", act: () => u.check() }] : [],
    };
  }
  const costs = () => losses({ turns: u.status?.turns ?? turns(), notebooks: u.status?.notebooks, terminals: u.status?.terminals });
  /** What "When idle" waits for there, and what it doesn't. */
  function whenWords(s: HostStatus): string {
    const t = s.turns ?? turns(), waits = [...(t ? [`${t === 1 ? "the turn ends" : "the turns end"}`] : []), ...(s.notebooks ? [`${s.notebooks === 1 ? "the notebook is" : "the notebooks are"} closed (a day at most)`] : [])];
    return [waits.length ? `When idle: once ${waits.join(" and ")}.` : "", s.terminals ? `Restarting ends ${s.terminals === 1 ? "the terminal" : "the terminals"} either way.` : ""].filter(Boolean).join(" ");
  }
  /** At once when nothing would be lost there, as it is now; else asked: when idle, or now. */
  async function begin() {
    await u.ask();
    if (!u.ready) return;
    if (costs()) { choosing = true; draw(); acts.querySelector("button")?.focus(); }
    else await u.update(false);
  }
  function draw() {
    // (let go of once it's out of the page)
    if (box.isConnected) seen = true; else if (seen) { u.told.delete(draw); return; }
    const m = now(), key = JSON.stringify(m);
    if (key === shown) return;
    shown = key;
    const at = acts.contains(document.activeElement) ? document.activeElement!.textContent : null;
    box.hidden = !m.text;
    box.classList.toggle("asks", !!m.asks);
    if (text.textContent !== m.text) text.textContent = m.text;
    more.textContent = m.detail ?? "";
    more.hidden = !m.detail;
    more.title = text.title = m.words ? `The host says: ${plain(m.words)}` : "";
    acts.replaceChildren(...m.acts.flatMap((b, i) => {
      const e = Object.assign(document.createElement("button"), { type: "button", textContent: b.label, className: b.main ? "primary" : "" });
      // (not a double click's second one, which would press the button that came in this one's place)
      e.onclick = async (ev) => { if (asking || ev.detail > 1) return; asking = true; try { await b.act(); } finally { asking = false; draw(); } };
      return i ? [" ", e] : [e];
    }));
    // (the keyboard stays on the same button, never on another that took its place)
    if (at !== null) ([...acts.children].find((b) => b.textContent === at) as HTMLElement | undefined ?? box).focus();
    hand.hidden = !m.hand;
    if (by !== (m.hand ?? "")) {
      by = m.hand ?? "";
      const say = (t: string) => Object.assign(document.createElement("p"), { className: "muted small", textContent: t });
      // (over a host installed there: it keeps the options it had. One that wasn't gets this page's, and the relay it's
      //  reached through)
      hand.replaceChildren(Object.assign(document.createElement("summary"), { textContent: "How to update it" }),
        ...(!by ? [] : RELEASE ? [say(`${by === "new" ? "Stop it where it runs, then run" : "Run"} this in a terminal on that computer. It keeps its chats, and this browser stays paired.`), commandLine(installLine(RELEASE, by === "new" ? { site: location.origin, relay: link.record.relay } : {}))]
          : [say(`${by === "new" ? "Stop it where it runs, then run" : "Run"} the host's installer (install.sh) again on that computer, from where you got it. It keeps its chats, and this browser stays paired.`)]));
    }
  }
  u.told.add(draw);
  draw();
  return box;
}
