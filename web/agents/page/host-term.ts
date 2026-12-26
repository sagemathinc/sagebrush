// A terminal on one of the person's hosts, in the Agents page: a dock at the foot of the page, over the host's term.*
// verbs (host/src/verbs/term.ts) on its one connection (host-live.ts). Opened from a host chat's header (its shell), a
// host's own page (its shell), a folder's menu in Files (a shell there), and a sign-in's button (hooks.hostSignIn).
//
// - Hiding the dock ends nothing: what's open in it stays, and is there when it's shown again. End this shell ends one.
// - The connection dropping isn't the shell's end. What's typed meanwhile waits (up to 64 KiB) and goes in once, in order;
//   the output goes on from the byte this page has. A shell that ended meanwhile takes no typing meant for it.
// - xterm's parser is the trust boundary: its setup is every terminal's here (web/term/xterm-view.ts: no clipboard, links
//   http(s) only and on a click, a title as text), from the terminal's own chunk, loaded when one is first opened.
// - xterm answers what a program asks of a terminal (where the cursor is, its colours) as if typed. For output drawn
//   again those were answered long ago, and with the shell open in two browsers only the one in use answers (the host
//   says which: the last the person went to or typed in. The shell has that one's size too).
// - End is said to have ended the shell only once the host says so. Pressed before the shell is there, it waits for it, names
//   it, and leaves alone one that may have begun after it was pressed (another page's, say). What was typed before End and
//   hadn't gone is let go, and nothing is typed until it's answered: it was for the shell that was to end.
// - A reload ends nothing either: this browser's own terminals (a folder's shell, a sign-in) are remembered for the tab,
//   and are back in the dock when it's next opened.
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOST_TERMS, HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import type { Terminal } from "../../term/xterm-view";
import { toast } from "./dom";
import { hooks } from "./hooks";
import { linkOf, onOurs, openLink, ourHosts, type HostLink } from "./host-live";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

type Kit = Pick<typeof import("../../notebook/remote-terminal-view"), "attachXterm" | "ensureXtermCss" | "extraKeysRow" | "KEYS_CSS">;
/** the most bytes of one call, the most waiting to go, and how much output is taken before the host is told */
const CALL_MAX = 32 << 10, WAIT_MAX = 64 << 10, ACK_EVERY = 64 << 10;
/** calls of typing on their way at once: a slow link's keys go out as they're typed, not one at a time */
const AT_ONCE = 8;
const ANSWER_MS = 15_000, AGAIN_MS = [500, 1000, 2000, 4000, 8000, 15_000];
const SIZE = "sb-host-term-height";
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => (x % 36).toString(36)).join("");
/** The line icon of a terminal: a prompt. */
const icon = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("width", "15"); s.setAttribute("height", "15"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.5"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", "M3 4.5 6.5 8 3 11.5M8.5 11.5H13"); s.append(p); return s; };

/** xterm's colours, from this page's (each drawn at a readable contrast: xterm-view.ts). */
function theme() {
  const css = getComputedStyle(document.documentElement), v = (n: string) => css.getPropertyValue(n).trim();
  return { background: v("--card"), foreground: v("--ink"), cursor: v("--ink"), selectionBackground: v("--line"), red: v("--bad"), green: v("--ok"), brightBlack: v("--muted"), white: v("--muted"), brightWhite: v("--ink") };
}

let kit: Promise<Kit> | null = null;
const loadKit = () => (kit ??= import(/* @vite-ignore */ new URL("../sagebrush-remote-terminal.js", import.meta.url).href).catch((e) => { kit = null; throw e; }) as Promise<Kit>);

/** `folder`: from the host's home folder, as Files has it ("/proj"). */
type What = { folder?: string; signIn?: { agent: string; id: string } };
type Joined = { run: string; total: number; joined: boolean; asked?: number; lost?: number; by?: string; me?: string; age?: number; cwd?: string; note?: string };
/** This tab's own terminals on its hosts (never the shell: every page finds that one), so that a reload finds them again. */
type Kept = { host: string; id: string; name: string; what: What };
const kept = (): Kept[] => { try { const l = JSON.parse(sessionStorage.getItem(HOST_TERMS) ?? "[]"); return Array.isArray(l) ? l.filter((x) => typeof x?.host === "string" && typeof x.id === "string" && typeof x.name === "string" && x.what && typeof x.what === "object") : []; } catch { return []; } };
const keep = (f: (l: Kept[]) => Kept[]) => { try { const l = f(kept()); if (l.length) sessionStorage.setItem(HOST_TERMS, JSON.stringify(l)); else sessionStorage.removeItem(HOST_TERMS); } catch {} };
const same = (a: What, b: What) => a.folder === b.folder && a.signIn?.agent === b.signIn?.agent && a.signIn?.id === b.signIn?.id;
/** What xterm says by itself (an answer to what a program asked, the focus come or gone), not typed by the person. */
const byItself = (d: Uint8Array) => /^\x1b(\[(\?|>)?[\d;]*[cnRty]|\[\?[\d;]+\$y|\[[IO]|[\]P][^\r\n\x03\x07\x1b]*(\x07|\x1b\\))$/.test(d.length > 512 ? "" : String.fromCharCode(...d));
const reasonOf = (r: Reply) => (r.error?.data as { reason?: string } | undefined)?.reason;

/** One terminal of a host's, as this page has it. */
class Session {
  readonly tab = el("button", { type: "button", className: "ht-tab" });
  readonly box = el("div", { className: "ht-body" });
  term: Terminal | null = null;
  over = false;
  /** can it be started again (a shell that ended), or tried again (one that couldn't be opened) */
  again: string | null = null;
  words = "connecting…";
  /** the words say what came of an End: they're shown beside what else there is to say */
  outcome = false;
  /** set once a part of what was typed is refused or let go: said until the person goes on (goOn), and nothing typed
   *  meanwhile is sent, for the rest of a line without its beginning would be another command */
  held = "";
  private view: ReturnType<Kit["attachXterm"]> | null = null;
  private id: string;
  private run = "";
  private have = 0;
  private acked = 0;
  private replayTo = 0;
  /** is this page the one in use, as the host said; asked to be, and not told yet; how many pages show it */
  private yours = false;
  private asked = false;
  attached = 1;
  /** what xterm is drawing and has yet to, a piece each: may what it asks be answered (Session.output) */
  private drawing: boolean[] = [];
  private client: HostClient | null = null;
  // (this page's typing: `queue` holds the bytes from `at` on that the host hasn't said it took; `sent`: up to where
  //  they're on their way now; `far`: up to where any ever were, so the host may have taken them)
  private src = rid();
  private queue = new Uint8Array(0);
  private at = 0;
  private sent = 0;
  private far = 0;
  private calls = 0;
  private hold: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  /** the person has just opened it, or pressed for it to be tried again */
  private pressed: boolean;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private opening = false;
  /** an open went out; and its answer was lost: a shell may have started, and may be over by the next */
  private sentOpen = false;
  private unsure = false;
  /** End was pressed, and hasn't been answered: when, whether the shell was still to come then, and whether something typed
   *  was let go for it */
  private ending: { at: number; early: boolean; typed: boolean } | null = null;
  /** …and the connection broke before the answer came */
  private endLost = false;
  /** what the host calls this page, until its connection breaks: were it the one in use then, it's named so when it's back */
  private me: string | undefined;
  /** it's over for this page, and may still run on the host: Open again looks for that same one */
  private maybe = false;
  /** the output from its first byte on is expected here: a part that isn't sent was skipped */
  private whole = false;
  /** some of the output never came, and the person hasn't typed since */
  skipped = false;
  private off: () => void;
  /** `back`: one of this tab's own from before a reload: joined while the host has it, also ended, for the last of its
   *  output; else opened anew, or, with `quiet`, just gone. */
  constructor(readonly record: HostRecord, private link: HostLink, readonly what: What, readonly name: string, private changed: () => void, private done?: () => void, private back?: string, private quiet?: () => void) {
    this.pressed = !quiet;
    this.id = what.folder !== undefined || what.signIn ? back ?? `t${rid()}` : "main";
    if (!this.shell) keep((l) => [...l.filter((x) => x.id !== this.id), { host: record.id, id: this.id, name, what }]);
    const note = (m: string, p: unknown) => this.told(m, p as Record<string, unknown>), state = () => this.linkChanged();
    link.notify.add(note); link.state.add(state);
    this.off = () => { link.notify.delete(note); link.state.delete(state); };
  }
  get shell() { return this.id === "main"; }
  get key() { return this.id; }
  get signIn() { return !!this.what.signIn; }

  mount(k: Kit) {
    this.view = k.attachXterm(this.box, {
      onTitle: (t) => { this.tab.title = t; },
      input: (d) => this.type(typeof d === "string" ? new TextEncoder().encode(d) : d),
      replaying: () => this.drawing[0] === false,
      onResize: () => this.sized(false),
    });
    this.term = this.view.term;
    this.term.textarea?.addEventListener("focus", () => this.sized(true));
    const keys = k.extraKeysRow("ht-keys", (d) => this.type(new TextEncoder().encode(d)), () => this.term?.focus());
    if (keys) this.box.after(keys);
    this.linkChanged();
  }
  private focused() { return document.hasFocus() && !!this.term?.textarea && document.activeElement === this.term.textarea; }
  private size() { const t = this.term!; return { cols: Math.max(10, Math.min(500, t.cols)), rows: Math.max(3, Math.min(200, t.rows)) }; }
  /** Tell the host its size here; `use`: the person is in it now, so it's this page's. */
  private sized(use: boolean) {
    if (!this.run || !this.term || this.over || !this.client) return;
    if (use && !this.yours) this.asked = true;
    this.call("term.resize", { ...this.size(), ...(use ? { use } : {}) });
  }
  say(words: string, outcome = false) { if (this.words !== words || this.outcome !== outcome) { this.words = words; this.outcome = outcome; this.changed(); } }
  /** A call whose answer nobody waits for. */
  private call(m: string, p: Record<string, unknown>) { if (this.client && this.run && !this.over) void this.client.call(m, { id: this.id, ...p }, ANSWER_MS); }

  // ---- the connection
  private linkChanged() {
    if (this.over || !this.term) return;
    const c = this.link.client;
    if (c === this.client && c) return;
    // (moved to another way in while it was being opened, or ended: nothing broke, and the one it moved from still brings the
    //  answer)
    if (((this.opening && !this.run) || this.ending) && this.client && !this.link.dropped && this.link.left.has(this.client)) return;
    this.client = null; this.sent = this.at; this.calls = 0; this.yours = this.asked = false;
    // (which shell what's typed was for isn't known then: it's not kept for the next)
    if (!this.run && this.sentOpen) { this.unsure = true; this.lose("the connection broke before the terminal was open"); }
    if (this.ending && !this.link.dropped) {
      const { typed } = this.ending;
      this.ending = null;
      // (it wasn't here yet: it isn't opened again to end it)
      if (!this.run) { this.maybe = true; this.end(`The connection broke before the shell was ended: it may still be running on ${this.record.name}.`, "Open again"); return; }
      this.endLost = true;
      this.lose("you had pressed End", typed);
    }
    if (c) { this.client = c; this.pressed = false; void this.join(c); return; }
    if (this.link.dropped) { this.end(`${this.record.name} was forgotten in this browser.`, null); return; }
    this.away();
  }
  private away() {
    this.gone();
    clearTimeout(this.retry);
    // (by itself it tries no way in that the browser would ask the person about: only as they open it)
    const quiet = !this.pressed;
    this.pressed = false;
    this.retry = setTimeout(() => { if (!this.over && !this.link.client) void openLink(this.record, this.link, quiet).then((up) => { if (!up) this.away(); }); }, this.tries ? AGAIN_MS[Math.min(this.tries, AGAIN_MS.length) - 1] : 0);
    this.tries++;
  }
  private gone() { const waits = this.queue.length > 0; this.say(this.endLost ? `reconnecting… the shell may still be running${waits ? ", and what you typed goes to it then" : ""}` : waits ? "reconnecting… what you typed goes when it's back" : "reconnecting…", this.endLost); }
  private async join(c: HostClient) {
    if (this.opening) return;
    this.opening = true;
    let r = this.run ? await c.call("term.attach", { id: this.id, have: this.have, run: this.run }, ANSWER_MS)
      : this.back ? await c.call("term.attach", { id: this.id, have: 0 }, ANSWER_MS) : await this.start(c, this.size());
    if (!this.run && this.back && !this.quiet && !this.over && !this.ending && reasonOf(r) === "gone") { this.back = undefined; r = await this.start(c, this.size()); }
    this.opening = false;
    if (this.over) return;
    if (this.client !== c) { if (this.link.client) { this.client = null; this.linkChanged(); } return; }
    const moved = this.link.client !== c, on = () => { this.client = null; this.early = []; this.linkChanged(); };
    if (moved && !r.result && !r.error) { on(); return; }
    if (r.closed) return; // (the link says so itself)
    if (r.timeout) { this.stuck(c); return; }
    if (r.error && this.quiet && !this.run) { this.quiet(); return; }
    if (r.error) {
      if (r.error.code === -32601) this.end(`${this.record.name} runs an older version, without a terminal. On that computer run: sagebrush-host upgrade`, "Try again");
      else if ((this.run || this.ending) && reasonOf(r) === "gone") this.end(this.signIn ? "The sign-in ended while this page was away." : "The shell ended while this page was away.", this.signIn ? null : "New shell");
      else this.end(r.error.message, "Try again");
      return;
    }
    const j = r.result as Joined;
    this.tries = 0;
    this.whole = !j.joined || (j.run === this.run && (this.whole || this.have > 0)) || this.unsure;
    const other = this.endLost && j.run !== this.run, mine = this.me !== undefined && j.by === this.me;
    if (j.run !== this.run) this.begin(j.run);
    // (End pressed before it was open: ended first, on the way it was opened, which stays till that's answered)
    if (moved && !this.ending) { on(); return; }
    // (what's asked in the output before this has been answered, or won't be. A host from before it said so: all there is)
    this.replayTo = Math.max(this.replayTo, !j.joined ? 0 : mine && j.lost !== undefined ? Math.max(this.have, j.lost) : j.asked ?? j.total);
    this.me = j.me;
    this.say(j.note ?? (other ? "The shell you pressed End on has ended: this is another one." : this.endLost ? "The shell wasn't ended: it's still running." : ""), other || this.endLost);
    this.endLost = false;
    // (the shell of the host's is everybody's: was this one there when End was pressed? Its age is by the host's own clock,
    //  so it began at least that long before now. One that may be newer than End isn't ended)
    if (this.ending?.early) {
      if (j.joined && !(j.age !== undefined && Date.now() - j.age <= this.ending.at)) this.notEnded("This shell may have started after you pressed End, so it goes on. Press End again to end it.");
      else void this.endNow(c);
    }
    if (moved) { if (!this.ending) on(); return; }
    for (const [m, p] of this.early.splice(0)) this.told(m, p);
    this.sized(this.focused());
    this.pump();
  }
  private async start(c: HostClient, size: { cols: number; rows: number }): Promise<Reply> {
    const { folder, signIn } = this.what, o = { id: this.id, ...size };
    if (folder === undefined) { this.sentOpen = true; return c.call("term.open", { ...o, ...(signIn ? { signIn } : {}) }, ANSWER_MS); }
    const h = await c.call("fs.home", {}, ANSWER_MS), home = (h.result as { home?: unknown } | undefined)?.home;
    // (closed meanwhile: none is opened)
    if (this.over) return h;
    if (typeof home !== "string") return h.result ? { error: { code: 0, message: "The host didn't say where its home folder is." } } : h;
    this.sentOpen = true;
    return c.call("term.open", { ...o, cwd: home.replace(/\/+$/, "") + folder }, ANSWER_MS);
  }
  /** Another run of it than this page had: nothing of the last one's screen or typing carries over. */
  private begin(run: string) {
    if (this.run) { this.term!.reset(); this.lose("this is another shell than it was for"); }
    this.run = run; this.have = this.acked = this.replayTo = 0; this.unsure = this.endLost = this.skipped = false; this.me = undefined;
  }
  /** What's waiting to go is let go, and said if there was any (`rest`: also some that isn't in the queue any more). What was
   *  on its way and never answered may have run: that isn't said to be not typed. `none`: the host said it took none of it. */
  private lose(why: string, rest = false, none = false) {
    const way = none ? 0 : Math.max(0, Math.min(this.queue.length, this.far - this.at));
    rest ||= this.queue.length > way;
    this.queue = new Uint8Array(0); this.src = rid(); this.at = this.sent = this.far = this.calls = 0;
    if (way) { this.held = `What you typed last may have run${rest ? ", and what came after it wasn't typed" : ""}. What you type now isn't typed until you press Type again.`; this.changed(); }
    else if (rest) this.refuse(why);
  }
  private refuse(why: string) { this.held = `Not typed: ${why}. Nor is what you type now, until you press Type again.`; this.changed(); }
  /** The person has seen that a part wasn't typed. */
  goOn() { this.held = ""; this.changed(); }
  /** No answer in time: the connection may be dead without knowing it, so it's made anew. */
  private stuck(c: HostClient) { if (this.link.client === c) { this.say("no answer: reconnecting…"); c.close(4408, "no answer"); } }

  // ---- its output
  private early: [string, Record<string, unknown>][] = [];
  private told(m: string, p: Record<string, unknown>) {
    if (p?.id !== this.id || this.over) return;
    if (!m.startsWith("term.")) return;
    // (told before the answer that says which run it is)
    if (p.run !== this.run) { if (this.opening && this.early.length < 64) this.early.push([m, p]); return; }
    if (m === "term.data") this.output(p);
    else if (m === "term.pages") {
      this.yours = p.yours === true; this.asked = false;
      if (this.attached !== p.attached) { this.attached = Number(p.attached) || 1; this.changed(); }
    } else if (m === "term.exit") {
      const code = p.code as number, why = typeof p.why === "string" ? p.why : "";
      if (this.signIn) this.end(why ? `The sign-in ended: ${why}.` : code === 0 ? "Signed in. You can close this." : `The sign-in ended without signing in (${code}).`, null);
      else this.end(why ? `The shell ended: ${why}.` : `The shell ended${code ? ` (${code})` : ""}.`, "New shell");
    }
  }
  private output(p: Record<string, unknown>) {
    let b = unb64(p.data as string), at = p.at as number;
    if (at + b.length <= this.have) return;
    if (at < this.have) { b = b.subarray(this.have - at); at = this.have; }
    // (a part this page never got: a flood's middle, or more than the host keeps. What was half drawn is given up)
    if (at > this.have && (this.have || this.whole)) { this.skipped = true; this.changed(); this.term!.write("\x18\x1b[0m\r\n\x1b[2m[some output was skipped]\x1b[0m\r\n"); }
    // (joined afresh, and the host doesn't keep its beginning any more)
    else if (at > this.have) this.term!.write("\x1b[2m[earlier output isn't kept]\x1b[0m\r\n");
    this.have = at + b.length;
    const end = this.have, run = this.run;
    // (a piece may begin with what isn't to be answered any more, and go on with what is)
    const old = Math.min(b.length, Math.max(0, this.replayTo - at));
    if (old && old < b.length) { this.drawing.push(false); this.term!.write(b.subarray(0, old), () => { this.drawing.shift(); }); b = b.subarray(old); at += old; }
    this.drawing.push(this.yours && at >= this.replayTo);
    this.term!.write(b, () => {
      this.drawing.shift();
      if (run === this.run && end - this.acked >= ACK_EVERY) { this.acked = end; this.call("term.ack", { at: end }); }
    });
  }

  // ---- what's typed
  type(d: Uint8Array) {
    if (this.over || !d.length) return;
    const own = !byItself(d);
    if (this.ending) { if (own) this.ending.typed = true; return; }
    if (own && this.skipped) { this.skipped = false; this.changed(); }
    if (this.held && own) {
      // (Ctrl+C gives the line up, whatever of it has arrived: that goes on too, without the mouse)
      if (d.length !== 1 || d[0] !== 3 || !this.run || !this.client) return;
      this.goOn();
    }
    if (this.unsure) { if (own) this.refuse("the terminal isn't open yet"); return; }
    // (typed here: this is the page in use now. That the terminal lost the focus, told to a program that asked, isn't typing)
    if (this.run && this.client && !this.yours) { if (d.length === 3 && d[0] === 27 && d[1] === 91 && d[2] === 79) return; if (!this.asked) this.sized(true); }
    if (this.queue.length + d.length > WAIT_MAX && (this.queue.length || !this.client)) { if (own) this.refuse("too much is waiting to go already"); return; }
    const q = new Uint8Array(this.queue.length + d.length);
    q.set(this.queue); q.set(d, this.queue.length);
    this.queue = q;
    if (!this.client) this.gone();
    this.pump();
  }
  private pump() {
    const c = this.client, src = this.src;
    if (!c || !this.run || this.opening || this.ending || this.hold !== undefined) return;
    while (this.calls < AT_ONCE && this.sent < this.at + this.queue.length) {
      const from = this.sent, d = this.queue.slice(from - this.at, from - this.at + CALL_MAX);
      this.sent += d.length; this.far = Math.max(this.far, this.sent); this.calls++;
      void c.call("term.input", { id: this.id, src, from, data: b64(d) }, ANSWER_MS).then((r) => {
        if (this.client !== c || this.src !== src || this.over) return; // (sent again once it's joined again, and typed once)
        this.calls--;
        const typed = (r.result as { typed?: number } | undefined)?.typed;
        if (typed !== undefined) {
          if (typed > this.at) { this.queue = this.queue.slice(typed - this.at); this.at = typed; this.sent = Math.max(this.sent, typed); }
          if (this.words.startsWith("The program isn't")) this.say("");
          this.pump();
        } else if (r.timeout) this.stuck(c);
        else if (reasonOf(r) === "busy") {
          this.sent = this.at;
          this.say("The program isn't reading what you type.");
          this.hold ??= setTimeout(() => { this.hold = undefined; this.sent = this.at; this.pump(); }, 500);
        } else if (r.error && !r.closed && reasonOf(r) !== "gone") this.lose(reasonOf(r) === "late" ? "the connection was held up for too long" : r.error.message, false, true);
        // (gone: its end is told by itself, after its last output)
      });
    }
  }

  // ---- its end
  private end(words: string, again: string | null) {
    if (this.over) return;
    this.over = true; this.again = again;
    if (!this.maybe) this.forget();
    clearTimeout(this.retry); clearTimeout(this.hold);
    this.say(words);
    this.changed();
    try { this.done?.(); } catch {}
    this.done = undefined;
  }
  private forget() { keep((l) => l.filter((x) => x.id !== this.id)); }
  /** End it on the host. */
  async stop() {
    const c = this.client;
    if (this.over || this.ending) return;
    if (!c) { toast(`${this.record.name} isn't connected: the shell goes on there.`, 4000); return; }
    // (the host hasn't been asked for it yet, and won't be)
    if (!this.run && !this.sentOpen && !this.back) { this.end("Ended.", "New shell"); return; }
    // (what never left is let go; what's on its way may be answered yet)
    const way = Math.max(0, this.far - this.at);
    this.ending = { at: Date.now(), early: !this.run, typed: this.queue.length > way };
    this.queue = this.queue.slice(0, way);
    if (this.run) await this.endNow(c); else this.say("ending…");
  }
  /** It goes on: `words` say why. What was typed for it before End, or since, isn't. */
  private notEnded(words: string) {
    const typed = this.ending?.typed;
    this.ending = null;
    this.say(words, true);
    this.lose("you had pressed End", typed);
  }
  /** End the run this page has, and say what came of it; not before the host has answered. */
  private async endNow(c: HostClient) {
    this.say("ending…");
    const run = this.run;
    const r = await c.call("term.end", { id: this.id, run }, ANSWER_MS);
    // (broken off meanwhile: linkChanged says so; no answer in time: the connection is made anew, which comes to the same)
    if (this.over || this.client !== c || r.closed) return;
    // (gone over to another way in meanwhile, and not ended: how it is there says what came of it)
    if (this.link.client !== c && !(r.result as { ended?: boolean } | undefined)?.ended) { this.client = null; this.linkChanged(); return; }
    if (r.timeout) { this.stuck(c); return; }
    if (!r.result) this.notEnded(`The shell wasn't ended: ${reasonOf(r) === "late" ? "the connection was held up for too long" : r.error?.message ?? "no answer"}.`);
    else if ((r.result as { ended?: boolean }).ended) this.end("Ended.", "New shell");
    // (it was over already, which it's told by itself)
    else this.notEnded("");
  }
  /** can its end be told to the host now? */
  get reached() { return !!this.client; }
  /** Taken out of the page: one of this browser's own ends on the host (the shell goes on), unless another page still
   *  shows it; `stop`: it ends whoever shows it. Told also while it's being opened: then it never starts. */
  drop(stop = false) {
    const c = this.client;
    if (!this.over && c) void c.call(stop ? "term.end" : "term.close", { id: this.id, ...(stop && this.run ? { run: this.run } : {}) }, ANSWER_MS).then((r) => { if (stop && !r.result) toast(`${this.record.name} didn't answer: the sign-in may go on there, 10 minutes at most.`, 5000); });
    this.over = true;
    this.forget();
    clearTimeout(this.retry); clearTimeout(this.hold);
    this.off();
    try { this.done?.(); } catch {}
    this.view?.observer.disconnect();
    this.view?.term.dispose();
    this.box.nextElementSibling?.classList.contains("ht-keys") && this.box.nextElementSibling.remove();
    this.box.remove(); this.tab.remove();
  }
  /** Another in its place, once this one is out of the page; the same one of the host's, if that may still run. */
  restart(changed = this.changed) { return new Session(this.record, linkOf(this.record), this.what, this.name, changed, undefined, this.maybe && !this.shell ? this.id : undefined); }
  fit() { if (this.term) { this.term.options.theme = theme(); try { this.view!.fit.fit(); } catch {} } }
}

// ---- the dock: the terminals open in this page, one shown
const CSS = `
#host-term { flex: none; display: flex; flex-direction: column; position: relative; min-height: 120px; max-height: 85vh; background: var(--card); border-top: 1px solid var(--line); }
#host-term[hidden] { display: none; }
#host-term.full { position: fixed; inset: 0; height: auto !important; max-height: none; z-index: 40; }
#host-term .ht-grip { position: absolute; left: 0; right: 0; top: -4px; height: 8px; cursor: row-resize; touch-action: none; }
#host-term.full .ht-grip { display: none; }
#host-term .ht-head { display: flex; align-items: center; gap: 4px; padding: 3px 8px; font-size: 13px; color: var(--muted); min-width: 0; }
#host-term .ht-tabs { display: flex; gap: 2px; min-width: 0; overflow-x: auto; }
#host-term button { font: inherit; background: none; border: 0; color: inherit; padding: 3px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
#host-term button:hover, #host-term button:focus-visible { background: var(--line); color: var(--ink); }
#host-term .ht-tab[aria-selected=true] { color: var(--ink); }
#host-term .ht-say { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#host-term .ht-body { flex: 1; min-height: 0; padding: 0 0 4px 10px; }
#host-term .ht-body[hidden], #host-term .ht-body[hidden] + .ht-keys { display: none; }
#host-term .ht-menu { position: absolute; right: 8px; top: 32px; z-index: 5; display: flex; flex-direction: column; min-width: 180px; padding: 4px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 8px 28px #0000002a; }
#host-term .ht-menu button { text-align: left; }
.top-tools .ht-open:not([hidden]) { display: inline-flex; align-items: center; }`;

let dock: ReturnType<typeof makeDock> | null = null;
function makeDock() {
  document.head.append(el("style", { textContent: CSS }));
  const sessions: Session[] = [];
  let shown: Session | null = null, k: Kit | null = null, hidden = 0;
  const tabs = el("div", { className: "ht-tabs", role: "tablist" }), say = el("span", { className: "ht-say", role: "status" });
  const again = el("button", { type: "button", className: "ht-again", hidden: true }), more = el("button", { type: "button", className: "ht-more", textContent: "⋯", title: "More" }), hide = el("button", { type: "button", className: "ht-hide", textContent: "✕", title: "Hide the terminal (its shell goes on)" });
  more.setAttribute("aria-label", "More for this terminal"); more.setAttribute("aria-haspopup", "menu"); hide.setAttribute("aria-label", "Hide the terminal");
  const grip = el("div", { className: "ht-grip" });
  const root = el("section", { id: "host-term", hidden: true }, grip, el("div", { className: "ht-head" }, tabs, say, again, more, hide));
  root.setAttribute("aria-label", "Terminal");
  document.body.append(root);
  const height = (px?: number) => { if (px !== undefined) { try { localStorage.setItem(SIZE, String(px)); } catch {} } let h = px ?? 0; if (!h) try { h = Number(localStorage.getItem(SIZE)) || 0; } catch {} root.style.height = `${Math.max(120, Math.min(innerHeight * 0.85, h || innerHeight * 0.38))}px`; };
  height();
  grip.onpointerdown = (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const bottom = root.getBoundingClientRect().bottom, move = (ev: PointerEvent) => height(Math.round(bottom - ev.clientY));
    grip.addEventListener("pointermove", move);
    grip.addEventListener("lostpointercapture", () => grip.removeEventListener("pointermove", move), { once: true });
  };
  const draw = () => {
    for (const s of sessions) {
      const on = s === shown;
      if (s.tab.textContent !== s.name) s.tab.textContent = s.name;
      s.tab.setAttribute("role", "tab"); s.tab.setAttribute("aria-selected", String(on)); s.box.hidden = !on;
    }
    const held = !!shown?.held && !shown.over;
    say.textContent = !shown ? "" : shown.over ? shown.words
      : [held && !shown.outcome ? "" : shown.words, shown.held, shown.skipped ? "Some output was skipped." : ""].filter(Boolean).join(" ") || (shown.attached > 1 ? `Open in ${shown.attached} windows` : ""); say.title = say.textContent;
    again.hidden = !held && !shown?.again; again.textContent = held ? "Type again" : shown?.again ?? "";
  };
  const show = (s: Session) => { shown = s; draw(); s.fit(); s.term?.focus(); };
  const hideIt = () => {
    root.hidden = true; root.classList.remove("full"); hidden++;
    // (one that's over has nothing more to show)
    for (const s of sessions.filter((x) => x.over)) remove(s);
  };
  const remove = (s: Session, stop = false) => {
    s.drop(stop); sessions.splice(sessions.indexOf(s), 1);
    if (shown === s) { shown = null; if (sessions.length && !root.hidden) show(sessions.at(-1)!); else if (!sessions.length) hideIt(); }
    draw();
  };
  const put = (s: Session, at = sessions.length, front = true) => { sessions.splice(at, 0, s); tabs.insertBefore(s.tab, tabs.children[at] ?? null); s.tab.onclick = () => show(s); root.append(s.box); s.box.hidden = !front; s.mount(k!); if (front) show(s); else draw(); };
  hide.onclick = hideIt;
  again.onclick = () => { const s = shown; if (!s) return; if (s.held && !s.over) { s.goOn(); s.term?.focus(); return; } const at = sessions.indexOf(s), n = (s.drop(), s.restart()); sessions.splice(at, 1); shown = null; put(n, at); };
  more.onclick = () => {
    const was = root.querySelector(".ht-menu");
    if (was) { was.remove(); return; }
    const s = shown, item = (label: string, run: () => void) => { const b = el("button", { type: "button", textContent: label }); b.setAttribute("role", "menuitem"); b.onclick = () => { close(); run(); }; return b; };
    const m = el("div", { className: "ht-menu", role: "menu" });
    const out = (e: Event) => { if (!m.contains(e.target as Node) && e.target !== more) close(); };
    const close = () => { m.remove(); removeEventListener("pointerdown", out, true); };
    m.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); more.focus(); } };
    m.append(item(root.classList.contains("full") ? "Leave full screen" : "Full screen", () => { root.classList.toggle("full"); if (shown) show(shown); }));
    if (s && !s.over) m.append(s.signIn ? item("Stop the sign-in", () => { if (!s.reached) toast(`${s.record.name} isn't connected: the sign-in goes on there, 10 minutes at most.`, 5000); remove(s, true); }) : item("End this shell", () => { if (confirm(`End this shell on ${s.record.name}? What runs in it stops.`)) void s.stop(); }));
    if (s?.over) m.append(item("Close this one", () => remove(s)));
    root.append(m);
    addEventListener("pointerdown", out, true);
    (m.firstElementChild as HTMLElement).focus();
  };
  addEventListener("resize", () => height());
  // (the page's colours changed: the terminals follow)
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { for (const s of sessions) s.fit(); });
  return {
    async open(record: HostRecord, what: What, name: string, done?: () => void) {
      root.hidden = false; height();
      // (the shell, here already: shown; pressed while it's shown: hidden)
      const link = linkOf(record), main = what.folder === undefined && !what.signIn;
      const had = main ? sessions.find((s) => s.shell && s.record.id === record.id && !s.over) : undefined;
      if (had) { show(had); return; }
      say.textContent = "Loading…";
      const at = hidden;
      try { k = await loadKit(); } catch (e) { say.textContent = `The terminal didn't load: ${String((e as Error)?.message ?? e).slice(0, 200)}`; try { done?.(); } catch {} return; }
      // (hidden while it loaded: it stays so, and nothing is opened)
      if (hidden !== at) { try { done?.(); } catch {} return; }
      k.ensureXtermCss();
      if (!document.getElementById("ht-keys-css")) document.head.append(el("style", { id: "ht-keys-css", textContent: k.KEYS_CSS(".ht-keys") }));
      // (opened twice while it loaded)
      const now = main ? sessions.find((s) => s.shell && s.record.id === record.id) : undefined;
      if (now && !now.over) { show(now); return; }
      if (now) { remove(now); root.hidden = false; }
      const two = (ourHosts()?.length ?? 1) > 1;
      // (from before a reload: this same one, and the others of this tab's on that host beside it)
      const mine = kept().filter((x) => x.host === record.id && !sessions.some((s) => s.key === x.id)), back = main ? undefined : mine.find((x) => same(x.what, what));
      for (const x of mine) if (x !== back) { const s: Session = new Session(record, link, x.what, x.name, draw, undefined, x.id, () => remove(s)); put(s, undefined, false); }
      put(new Session(record, link, what, two && main ? record.name : name, draw, done, back?.id));
    },
    shows: (id: string) => !root.hidden && !!shown && shown.shell && shown.record.id === id,
    hide: hideIt,
    // (a host forgotten, or signed out here: what it showed goes from the page)
    gone: () => { const now = new Set((ourHosts() ?? []).map((r) => r.id)); for (const s of [...sessions]) if (!now.has(s.record.id)) remove(s); },
  };
}
const theDock = () => (dock ??= makeDock());

/** The host's shell: opened, or joined as it was left. */
export const openHostShell = (record: HostRecord) => void theDock().open(record, {}, `Terminal on ${record.name}`);
/** A shell in a folder of the host's (`place`: its Files location). */
export function openShellIn(place: string, path: string) {
  const r = ourHosts()?.find((x) => `machine:${x.id}` === place);
  if (r) void theDock().open(r, { folder: path }, path.split("/").filter(Boolean).at(-1) ?? "/");
}

if (typeof window !== "undefined" && uiNext()) {
  hooks.hostSignIn = (host, which, done) => {
    // (pressed in the host's page, a dialog in front of all else: the terminal would open behind it)
    for (const d of document.querySelectorAll<HTMLDialogElement>("dialog.host-page-dlg[open]")) d.close();
    void theDock().open(host, { signIn: which }, `Sign in: ${which.id}`, done);
  };
  // (in a host chat's header: its host's shell, shown or hidden)
  hooks.start.push(({ headerTools }) => {
    const b = el("button", { type: "button", className: "ghost ht-open", hidden: true }, icon());
    let of: HostRecord | undefined;
    hooks.headerRender.push((t) => {
      const h = hostAgents?.hosts().find((x) => x.chats.some((c) => c.id === t.id));
      of = h && ourHosts()?.find((r) => r.id === h.id);
      b.hidden = !of;
      b.title = of ? `Terminal on ${of.name}` : ""; b.setAttribute("aria-label", b.title);
    });
    b.onclick = () => { if (!of) return; if (dock?.shows(of.id)) dock.hide(); else openHostShell(of); };
    headerTools.append(b);
  });
  // (as the page starts it may not know yet whose the hosts are: nothing is forgotten for that)
  const gone = () => { const now = ourHosts(); if (now) keep((l) => l.filter((x) => now.some((r) => r.id === x.host))); dock?.gone(); };
  for (const e of [HOSTS_CHANGED, HOSTS_FORGOTTEN]) window.addEventListener(e, gone);
  onOurs.add(gone);
  // (in another tab too)
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) gone(); });
}
