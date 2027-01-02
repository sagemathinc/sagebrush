// A terminal on one of the person's hosts, in the Agents page: a panel over the page, dragged by its head and resized from
// its edges, light or dark, over the host's term.* verbs (host/src/verbs/term.ts) on its one connection (host-live.ts). Opened by the >_ beside a host chat's agent (its shell), a
// host's own page (its shell), a folder's menu in Files (a shell there), and a sign-in's button (hooks.hostSignIn), which has
// the sign-in's link and a field for its code above it (sign-in-card.ts).
//
// - Hiding the panel ends nothing: what's open in it stays, and is there when it's shown again. End this shell ends one.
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
// - A reload ends nothing either: the panel is there again with the terminal it showed, the same one on the host, and this
//   browser's own terminals (a folder's shell, a sign-in) are remembered for the tab, and are back in the panel with it.
// - Linux in this tab (the agents in the browser: linux-frame.ts) has its terminal in the same panel, as one more tab. It's
//   drawn by its own frame on another origin, which is told the look to draw itself in; its element is put in the panel
//   once and never moved (an iframe that moves loads again, and its Linux with it), and out of sight it keeps its size.
import { isDark, onTheme } from "../../workspace/theme";
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOST_TERMS, HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden } from "../../workspace/hostlink/sign-out";
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import type { Terminal } from "../../term/xterm-view";
import { toast } from "./dom";
import { hooks } from "./hooks";
import { linkOf, onOurs, openLink, ourHosts, type HostLink } from "./host-live";
import { hostAgents } from "./state";
import { factsOf, WAYS, type SignInWay } from "./host-facts";
import { asksAgain, CODE_SITES, signInCard, signInLink } from "./sign-in-card";
import { retryAfter } from "./term-retry";
import { uiNext } from "./ui-flag";

type Kit = Pick<typeof import("../../notebook/remote-terminal-view"), "attachXterm" | "predictor" | "ensureXtermCss" | "extraKeysRow" | "KEYS_CSS">;
/** the most bytes of one call, the most waiting to go, and how much output is taken before the host is told */
const CALL_MAX = 32 << 10, WAIT_MAX = 64 << 10, ACK_EVERY = 64 << 10;
/** calls of typing on their way at once: a slow link's keys go out as they're typed, not one at a time */
const AT_ONCE = 8;
const ANSWER_MS = 15_000;
const PLACE = "sb-host-term-place", LOOK = "sb-term-theme";
const MIN_W = 320, MIN_H = 160;
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => (x % 36).toString(36)).join("");
/** The line icon of a terminal: a prompt. */
const icon = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("width", "15"); s.setAttribute("height", "15"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.5"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", "M3 4.5 6.5 8 3 11.5M8.5 11.5H13"); s.append(p); return s; };

/** The terminal follows the page until the person chooses Light or Dark here or in Settings.
 *  xterm-view.ts draws each colour at a readable contrast. */
const THEMES = {
  dark: { background: "#0e1116", foreground: "#e6edf3", cursor: "#e6edf3", selectionBackground: "#3b4a5f" },
  light: { background: "#fbfbf8", foreground: "#1f2328", cursor: "#1f2328", selectionBackground: "#c8d7ee", black: "#1f2328", brightBlack: "#57606a", white: "#6e7781", brightWhite: "#8c959f", yellow: "#9a6700", brightYellow: "#7d4e00" },
};
export type TermLook = "light" | "dark" | "page";
let unsavedLook: TermLook | undefined;
export const termLook = (): TermLook => { const l = unsavedLook ?? get(LOOK); return l === "light" || l === "dark" ? l : "page"; };
const look = (): keyof typeof THEMES => { const l = termLook(); return l === "page" ? (isDark() ? "dark" : "light") : l; };
export const onTermLook = new Set<() => void>();
const redress = () => { for (const f of onTermLook) f(); };
export function setTermLook(l: TermLook) {
  try { localStorage.setItem(LOOK, l); unsavedLook = undefined; }
  catch { unsavedLook = l; }
  redress();
}
const theme = () => THEMES[look()];

/** A terminal the page has itself, in an element of its own (Linux in this tab), as the panel shows it. */
export type OwnTerminal = {
  name: string;
  /** draw yourself like this: now, and whenever the person changes it */
  look(l: { light: boolean; colors: Record<string, string> }): void;
  /** take the keyboard */
  focus(): void;
  /** whether it's what the panel shows now */
  shown?(on: boolean): void;
  /** the button beside its words was pressed */
  again?(): void;
  /** the least height it needs now, at the width it has (0: any): the panel is at least that high while it's shown, and
   *  the size that is kept stays the person's */
  least?(): number;
};
export type OwnTab = {
  /** `asked`: by the person. One that comes by itself takes neither the keyboard from where they are typing, nor the
   *  place of a host's shell they are in: its tab is marked instead */
  show(asked: boolean): void;
  /** gone from sight: back to the tab it took the place of, or the panel hidden */
  hide(): void;
  readonly shown: boolean;
  /** its least height is another now */
  placed(): void;
  /** what the panel says beside its tabs, and a button there */
  say(words: string, again?: string | null): void;
  /** out of sight for good, its tab too; its element is there still, till it's gone */
  going(): void;
  /** taken out of the panel for good, and its element with it */
  gone(): void;
};
class Own {
  readonly tab = el("button", { type: "button", className: "ht-tab" });
  readonly box: HTMLElement;
  readonly name: string;
  readonly record = null;
  readonly shell = false;
  readonly over = false;
  readonly attached = 1;
  again: string | null = null;
  words = "";
  /** it has been shown: until then its tab isn't there, nor is it gone to when another closes */
  listed = false;
  private now: string | null = null;
  readonly term: { focus(): void };
  /** the keyboard back to where it was, if a frame in it has it as it goes from sight: the browser itself does that a
   *  moment later only, and what's typed till then is the frame's */
  giveBack: (() => void) | null = null;
  constructor(its: HTMLElement, readonly o: OwnTerminal) { this.name = o.name; this.box = el("div", { className: "ht-own" }, its); this.term = { focus: () => o.focus() }; }
  fit() { const l = look(); if (this.now !== l) { this.now = l; this.o.look({ light: l === "light", colors: { ...THEMES[l] } }); } }
  drop() { this.box.remove(); this.tab.remove(); }
}

let kit: Promise<Kit> | null = null;
const loadKit = () => (kit ??= import(/* @vite-ignore */ new URL("../sagebrush-remote-terminal.js", import.meta.url).href).catch((e) => { kit = null; throw e; }) as Promise<Kit>);

/** `folder`: from the host's home folder, as Files has it ("/proj"). */
type What = { folder?: string; signIn?: { agent: string; id: string; /** chosen in place of its usual one */ way?: string } };
type Joined = { run: string; total: number; joined: boolean; hidden?: boolean; asked?: number; lost?: number; by?: string; me?: string; age?: number; cwd?: string; note?: string; life?: string };
/** This tab's own terminals on its hosts (never the shell: every page finds that one), so that a reload finds them again. */
type Kept = { host: string; id: string; name: string; what: What };
const kept = (): Kept[] => { try { const l = JSON.parse(sessionStorage.getItem(HOST_TERMS) ?? "[]"); return Array.isArray(l) ? l.filter((x) => typeof x?.host === "string" && typeof x.id === "string" && typeof x.name === "string" && x.what && typeof x.what === "object") : []; } catch { return []; } };
const keep = (f: (l: Kept[]) => Kept[]) => { try { const u = upNow(), l: unknown[] = f(kept()); if (u) l.push(u); if (l.length) sessionStorage.setItem(HOST_TERMS, JSON.stringify(l)); else sessionStorage.removeItem(HOST_TERMS); } catch {} };
/** …and the one the panel shows, there again after a reload: marked in the same list. */
type Up = { host: string; up: string; full?: boolean };
const inTab = (): any[] => { try { const l = JSON.parse(sessionStorage.getItem(HOST_TERMS) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
const upNow = (): Up | undefined => inTab().find((x) => typeof x?.up === "string" && typeof x.host === "string");
function keepUp(u: Up | null) { const l = inTab().filter((x) => !x?.up); try { if (u || l.length) sessionStorage.setItem(HOST_TERMS, JSON.stringify(u ? [...l, u] : l)); else sessionStorage.removeItem(HOST_TERMS); } catch {} }
const same = (a: What, b: What) => a.folder === b.folder && a.signIn?.agent === b.signIn?.agent && a.signIn?.id === b.signIn?.id;
/** What xterm says by itself (an answer to what a program asked, the focus come or gone), not typed by the person. */
const byItself = (d: Uint8Array) => /^\x1b(\[(\?|>)?[\d;]*[cnRty]|\[\?[\d;]+\$y|\[[IO]|[\]P][^\r\n\x03\x07\x1b]*(\x07|\x1b\\))$/.test(d.length > 512 ? "" : String.fromCharCode(...d));
const reasonOf = (r: Reply) => (r.error?.data as { reason?: string } | undefined)?.reason;
const lifeOf = (r: Reply) => (r.error?.data as { life?: string } | undefined)?.life;
/** why a shell ended, as the host says it when it stops itself (host/src/term/terms.ts, stop) */
const STOPPING = "the host is stopping", NEW_ONE = "Sagebrush restarted: this is a new shell.", OTHER = "The shell ended: this is another one.";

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
  /** what's typed far from the host, shown before its echo is here (web/term/predict.ts) */
  private ahead: ReturnType<Kit["predictor"]> | null = null;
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
  /** The last run is gone. End is for the replacement now, just like the first opening. */
  private reopening = false;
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
  /** the host's start its shell is of; the shell ended with it (an update, a restart): a new one is opened once it's back;
   *  and that this is a new one is said until the person types */
  private life: string | undefined;
  private cutOff = false;
  private anew = "";
  get showingNewShell() { return !!this.anew && this.words === this.anew; }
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
  /** Asked for again: opened anew if the host has it no more, and `done` told too as it's over. */
  goesOn(done?: () => void) { this.quiet = undefined; const f = this.done; if (done) this.done = f ? () => { try { f(); } catch {} done(); } : done; }
  get shell() { return this.id === "main"; }
  get key() { return this.id; }
  get signIn() { return !!this.what.signIn; }
  /** the button and the field above a sign-in that asks for a code; what it has printed, until it asks */
  private card: ReturnType<typeof signInCard> | null = null;
  private printed: { text: string; dec: TextDecoder } | null = null;
  /** …and after a code was given, whether it asks for another (asksAgain: none of the text is kept) */
  private asks: ReturnType<typeof asksAgain> | null = null;
  private watchFor() { this.asks = null; this.printed = this.card ? { text: "", dec: new TextDecoder() } : null; this.card?.clear(); }
  private read(b: Uint8Array) {
    const p = this.printed, how = this.asks?.(b);
    if (how) { this.asks = null; this.card!.again(how); }
    if (!p) return;
    p.text = (p.text + p.dec.decode(b, { stream: true })).slice(-20_000);
    const url = signInLink(p.text, CODE_SITES[this.what.signIn!.agent]);
    // (it has asked for the code: what it printed is let go of, with a link or without, and what it prints from here on, where the
    //  code may be, is kept no more. Until then it was in this page's memory only, at most 20,000 characters)
    if (url !== undefined) this.printed = null;
    if (url) this.card!.ready(url, this.otherWays());
  }
  /** What the panel does as the person chooses another way to sign in. */
  onWay?: (way: string) => void;
  private otherWays() {
    const s = this.what.signIn!, its = factsOf(this.link).program(s.agent as "claude" | "codex")?.ways ?? [], now = s.way ?? its[0];
    return { ways: its.filter((w) => w !== now).map((way) => ({ way, label: WAYS[way as SignInWay] })), go: (way: string) => this.onWay?.(way) };
  }
  /** The same sign-in begun anew in another way, for once this one is out of the page (and ended there: one that goes on could
   *  still sign in as somebody else). Who waits for its end waits for the new one's. */
  inWay(way: string) { const done = this.done; this.done = undefined; return new Session(this.record, linkOf(this.record), { signIn: { ...this.what.signIn!, way } }, this.name, this.changed, done); }
  /** The card's code, to the sign-in that asked for it and to nothing after it: it never waits for a connection. */
  private giveCode(code: string): string {
    if (this.held) return "Not sent: press Type again first.";
    if (!this.client || !this.run || this.opening || this.ending || this.over || this.unsure) return `Not sent: ${this.record.name} isn't connected now. Send it again once it is.`;
    this.asks = asksAgain();
    this.type(new TextEncoder().encode(`${code}\r`));
    return "";
  }

  mount(k: Kit) {
    this.view = k.attachXterm(this.box, {
      onTitle: (t) => { this.tab.title = t; },
      input: (d) => this.type(typeof d === "string" ? new TextEncoder().encode(d) : d),
      replaying: () => this.drawing[0] === false,
      onResize: () => this.sized(false),
    });
    this.term = this.view.term;
    if (this.what.signIn && CODE_SITES[this.what.signIn.agent]) { this.card = signInCard("Claude Code", (code) => this.giveCode(code)); this.box.before(this.card.box); }
    this.ahead = k.predictor(this.term, { rtt: () => this.client?.trip?.ms });
    this.term.textarea?.addEventListener("focus", () => this.sized(true));
    const keys = k.extraKeysRow("ht-keys", (d) => this.type(new TextEncoder().encode(d)), () => this.term?.focus(), {
      above: this.box,
      // (what can't go now stays in the field: also while the shell isn't reached, for it may be another one by then)
      paste: (t) => {
        if (!this.term || this.over || this.ending || this.held || this.unsure) return false;
        const away = !this.client || !this.run || this.opening || this.cutOff;
        if (away || this.full(new TextEncoder().encode(t).length)) { toast(away ? `Not pasted: ${this.record.name} isn't connected now. The text is in the field.` : "Not pasted: too much is waiting to go already. The text is in the field.", 4000); return false; }
        this.term.paste(t);
        return true;
      },
    });
    if (keys) { this.box.after(keys); this.closePaste = () => !!keys.closePaste?.(); }
    this.linkChanged();
  }
  /** the field for pasting (term/xterm-view.ts), emptied and closed; true: there was something for this shell */
  closePaste = () => false;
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
    if (((this.opening && (!this.run || this.reopening)) || this.ending) && this.client && !this.link.dropped && this.link.left.has(this.client)) return;
    this.client = null; this.sent = this.at; this.calls = 0; this.yours = this.asked = false;
    // (which shell what's typed was for isn't known then: it's not kept for the next)
    if (!this.run && this.sentOpen) { this.unsure = true; this.lose("the connection broke before the terminal was open"); }
    if (this.ending && !this.link.dropped) {
      const { typed } = this.ending;
      this.ending = null;
      // (it wasn't here yet: it isn't opened again to end it)
      if (!this.run || this.reopening) { this.maybe = true; this.end(`The connection broke before the shell was ended: it may still be running on ${this.record.name}.`, "Open again"); return; }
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
    this.retry = setTimeout(() => { if (!this.over && !this.link.client) void openLink(this.record, this.link, quiet).then((up) => { if (!up) this.away(); }); }, retryAfter(this.tries, this.cutOff));
    this.tries++;
  }
  private gone() {
    if (this.cutOff) { this.say("restarting…"); return; }
    const waits = this.queue.length > 0; this.say(this.endLost ? `reconnecting… the shell may still be running${waits ? ", and what you typed goes to it then" : ""}` : waits ? "reconnecting… what you typed goes when it's back" : "reconnecting…", this.endLost);
  }
  private async join(c: HostClient) {
    if (this.opening) return;
    this.opening = true;
    let r = this.run ? await c.call("term.attach", { id: this.id, have: this.have, run: this.run }, ANSWER_MS)
      : this.back ? await c.call("term.attach", { id: this.id, have: 0 }, ANSWER_MS) : await this.start(c, this.size());
    if (!this.run && this.back && !this.quiet && !this.over && !this.ending && reasonOf(r) === "gone") { this.back = undefined; r = await this.start(c, this.size()); }
    // (the host was started again, and its shells ended with it: a new one, for the same folder. One End was pressed on isn't)
    if (this.run && !this.signIn && !this.over && !this.ending && !this.endLost && reasonOf(r) === "gone") {
      const life = lifeOf(r);
      if (this.cutOff ||= !!life && !!this.life && life !== this.life) {
        this.reopening = true;
        this.back = undefined;
        this.sentOpen = false;
        r = await this.start(c, this.size());
      }
    }
    this.opening = false;
    if (this.over) return;
    if (this.client !== c) { if (this.link.client) { this.client = null; this.linkChanged(); } return; }
    const moved = this.link.client !== c, on = () => { this.client = null; this.early = []; this.linkChanged(); };
    if (moved && !r.result && !r.error) { on(); return; }
    if (r.closed) return; // (the link says so itself)
    if (r.timeout) { this.stuck(c); return; }
    // (one that runs there, and couldn't be joined just now: it's not ended for that, nor another begun)
    if (r.error && (this.run || this.back) && r.error.code !== -32601 && reasonOf(r) !== "gone") {
      this.say(`${r.error.message}: trying again…`);
      clearTimeout(this.retry);
      this.retry = setTimeout(() => { if (!this.over && this.client === c) void this.join(c); }, retryAfter(++this.tries, false));
      return;
    }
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
    // (also one that another window opened first, or opened since the last ended: what's typed goes to it from now on)
    this.reopening = false;
    this.anew = !this.run || this.endLost ? "" : j.run === this.run ? this.anew
      : this.cutOff || (!!j.life && !!this.life && j.life !== this.life) ? NEW_ONE : OTHER;
    this.cutOff = false; this.life = j.life;
    if (j.run !== this.run) this.begin(j.run);
    // (End pressed before it was open: ended first, on the way it was opened, which stays till that's answered)
    if (moved && !this.ending) { on(); return; }
    // (what's asked in the output before this has been answered, or won't be. A host from before it said so: all there is)
    this.replayTo = Math.max(this.replayTo, !j.joined ? 0 : mine && j.lost !== undefined ? Math.max(this.have, j.lost) : j.asked ?? j.total);
    this.ahead?.hide(j.hidden);
    this.me = j.me;
    this.say(j.note ?? (this.anew ? this.anew : other ? "The shell you pressed End on has ended: this is another one." : this.endLost ? "The shell wasn't ended: it's still running." : ""), other || this.endLost);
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
    if (typeof home !== "string") return h.result ? { error: { code: 0, message: "That computer didn't say where its home folder is." } } : h;
    this.sentOpen = true;
    return c.call("term.open", { ...o, cwd: home.replace(/\/+$/, "") + folder }, ANSWER_MS);
  }
  /** Another run of it than this page had: nothing of the last one's screen or typing carries over. */
  private begin(run: string) {
    if (this.run) { this.term!.reset(); this.lose("this is another shell than it was for", this.closePaste()); }
    this.watchFor();
    this.run = run; this.have = this.acked = this.replayTo = 0; this.unsure = this.endLost = this.skipped = false; this.me = undefined;
  }
  /** What's waiting to go is let go, and said if there was any (`rest`: also some that isn't in the queue any more). What was
   *  on its way and never answered may have run: that isn't said to be not typed. `none`: the host said it took none of it. */
  private lose(why: string, rest = false, none = false) {
    const way = none ? 0 : Math.max(0, Math.min(this.queue.length, this.far - this.at));
    rest ||= this.queue.length > way;
    this.queue = new Uint8Array(0); this.src = rid(); this.at = this.sent = this.far = this.calls = 0;
    this.ahead?.clear();
    this.card?.open();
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
    else if (m === "term.hidden") this.ahead?.hide(p.hidden === true);
    else if (m === "term.pages") {
      this.yours = p.yours === true; this.asked = false;
      if (this.attached !== p.attached) { this.attached = Number(p.attached) || 1; this.changed(); }
    } else if (m === "term.exit") {
      const code = p.code as number, why = typeof p.why === "string" ? p.why : "";
      if (why === STOPPING && !this.signIn && !this.ending) { this.cutOff = true; this.gone(); return; }
      if (this.signIn) this.end(why ? `The sign-in ended: ${why}.` : code === 0 ? "Signed in. You can close this." : `The sign-in ended without signing in (${code}).`, why || code === 0 ? null : "Try again");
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
    this.read(b);
    const end = this.have, run = this.run;
    // (a piece may begin with what isn't to be answered any more, and go on with what is)
    const old = Math.min(b.length, Math.max(0, this.replayTo - at));
    if (old && old < b.length) { this.drawing.push(false); this.term!.write(b.subarray(0, old), () => { this.drawing.shift(); }); b = b.subarray(old); at += old; }
    this.drawing.push(this.yours && at >= this.replayTo);
    this.term!.write(b, () => {
      this.drawing.shift();
      if (run === this.run) this.ahead?.wrote();
      if (run === this.run && end - this.acked >= ACK_EVERY) { this.acked = end; this.call("term.ack", { at: end }); }
    });
  }

  // ---- what's typed
  /** Would so many bytes more be too much to wait? */
  private full(n: number) { return this.queue.length + n > WAIT_MAX && (this.queue.length > 0 || !this.client); }
  type(d: Uint8Array) {
    if (this.over || !d.length) return;
    const own = !byItself(d);
    if (this.ending) { if (own) this.ending.typed = true; return; }
    if (own && this.skipped) { this.skipped = false; this.changed(); }
    if (own && this.anew) { if (this.words === this.anew) this.say(""); this.anew = ""; }
    if (this.held && own) {
      // (Ctrl+C gives the line up, whatever of it has arrived: that goes on too, without the mouse)
      if (d.length !== 1 || d[0] !== 3 || !this.run || !this.client) return;
      this.goOn();
    }
    if (this.unsure) { if (own) this.refuse("the terminal isn't open yet"); return; }
    // (typed here: this is the page in use now. That the terminal lost the focus, told to a program that asked, isn't typing)
    if (this.run && this.client && !this.yours) { if (d.length === 3 && d[0] === 27 && d[1] === 91 && d[2] === 79) return; if (!this.asked) this.sized(true); }
    if (this.full(d.length)) { if (own) this.refuse("too much is waiting to go already"); return; }
    const q = new Uint8Array(this.queue.length + d.length);
    q.set(this.queue); q.set(d, this.queue.length);
    this.queue = q;
    if (this.client && this.run) this.ahead?.typed(new TextDecoder().decode(d), this.at + q.length);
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
        const { typed, hidden } = (r.result ?? {}) as { typed?: number; hidden?: boolean };
        if (typed !== undefined) {
          this.ahead?.taken(typed);
          if (hidden) this.ahead?.hide(true);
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
    this.closePaste();
    this.card?.clear(); this.printed = this.asks = null;
    this.ahead?.clear();
    if (!this.maybe) this.forget();
    clearTimeout(this.retry); clearTimeout(this.hold);
    this.say(words);
    this.changed();
    try { this.done?.(); } catch {}
    this.doneOnce = this.done; this.done = undefined;
  }
  /** who was told as it ended: told again of the one tried in its place */
  private doneOnce: (() => void) | undefined;
  private forget() { keep((l) => l.filter((x) => x.id !== this.id)); }
  /** End it on the host. */
  async stop() {
    const c = this.client;
    if (this.over || this.ending) return;
    if (!c) { toast(`${this.record.name} isn't connected: the shell goes on there.`, 4000); return; }
    // (the host hasn't been asked for it yet, and won't be)
    const early = !this.run || this.reopening;
    if (early && !this.sentOpen && !this.back) { this.end("Ended.", "New shell"); return; }
    // (what never left is let go; what's on its way may be answered yet)
    const way = Math.max(0, this.far - this.at);
    this.ending = { at: Date.now(), early, typed: this.queue.length > way };
    this.queue = this.queue.slice(0, way);
    if (early) this.say("ending…"); else await this.endNow(c);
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
  /** `back`: only out of sight, to be joined again: it stays in the list, and its host is told nothing. */
  drop(stop = false, back = false) {
    const c = back ? null : this.client;
    if (!this.over && c) void c.call(stop ? "term.end" : "term.close", { id: this.id, ...(stop && this.run ? { run: this.run } : {}) }, ANSWER_MS).then((r) => { if (stop && !r.result) toast(`${this.record.name} didn't answer: the sign-in may go on there, 10 minutes at most.`, 5000); });
    this.over = true;
    this.closePaste();
    if (!back) this.forget();
    clearTimeout(this.retry); clearTimeout(this.hold);
    this.off();
    try { this.done?.(); } catch {}
    this.view?.observer.disconnect();
    this.ahead?.dispose();
    this.view?.term.dispose();
    this.box.nextElementSibling?.classList.contains("ht-keys") && this.box.nextElementSibling.remove();
    this.card?.box.remove();
    this.box.remove(); this.tab.remove();
  }
  /** Another in its place, once this one is out of the page; the same one of the host's, if that may still run. */
  restart(changed = this.changed) { return new Session(this.record, linkOf(this.record), this.what, this.name, changed, this.doneOnce, this.maybe && !this.shell ? this.id : undefined); }
  fit() { if (this.term) { this.term.options.theme = theme(); try { this.view!.fit.fit(); } catch {} } }
}

// ---- the dock: the terminals open in this page, one shown
const CSS = `
#host-term { container: terminal / size; --t-bg: #0e1116; --t-head: #1b212b; --t-ink: #e6edf3; --t-muted: #9aa7b4; --t-line: #303a47; position: fixed; z-index: 40; display: flex; flex-direction: column; box-sizing: border-box; background: var(--t-bg); color: var(--t-ink); border: 1px solid var(--t-line); border-radius: 12px; box-shadow: 0 12px 40px #00000059; overflow: hidden; }
#host-term.light { --t-bg: #fbfbf8; --t-head: #eceee9; --t-ink: #1f2328; --t-muted: #57606a; --t-line: #cfd4cb; }
#host-term[hidden] { display: none; }
/* (a file that fills the window: the terminal is there as it was, its size too, once that's smaller again) */
body.fullscreen #host-term { visibility: hidden; }
#host-term.keeps[hidden] { display: flex; visibility: hidden; }
#host-term.full { left: 8px !important; top: 8px !important; width: calc(100vw - 16px) !important; height: calc(100vh - 16px) !important; }
#host-term .ht-grip { position: absolute; z-index: 6; touch-action: none; }
#host-term .ht-n, #host-term .ht-s { left: 10px; right: 10px; height: 6px; cursor: ns-resize; } #host-term .ht-n { top: 0; } #host-term .ht-s { bottom: 0; }
#host-term .ht-w, #host-term .ht-e { top: 10px; bottom: 10px; width: 6px; cursor: ew-resize; } #host-term .ht-w { left: 0; } #host-term .ht-e { right: 0; }
#host-term .ht-nw, #host-term .ht-ne, #host-term .ht-sw, #host-term .ht-se { width: 14px; height: 14px; }
#host-term .ht-nw { left: 0; top: 0; cursor: nwse-resize; } #host-term .ht-se { right: 0; bottom: 0; cursor: nwse-resize; }
#host-term .ht-ne { right: 0; top: 0; cursor: nesw-resize; } #host-term .ht-sw { left: 0; bottom: 0; cursor: nesw-resize; }
#host-term.full .ht-grip { display: none; }
#host-term .ht-head { flex: none; display: flex; align-items: center; gap: 4px; padding: 5px 8px 5px 10px; font-size: 13px; background: var(--t-head); color: var(--t-muted); min-width: 0; cursor: move; touch-action: none; user-select: none; }
#host-term.full .ht-head { cursor: default; }
#host-term .ht-tabs { display: flex; gap: 2px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
#host-term button { font: inherit; background: none; border: 0; color: inherit; padding: 4px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
#host-term button:hover, #host-term button:focus-visible { background: var(--t-line); color: var(--t-ink); }
#host-term .ht-tab[aria-selected=true] { color: var(--t-ink); font-weight: 600; }
#host-term .ht-say { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@container terminal (width > 640px) { #host-term .ht-say.paired { min-width: 35cqw; } }
#host-term .ht-stage { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }
#host-term .ht-own { position: absolute; inset: 0; } #host-term .ht-own[hidden] { display: block; visibility: hidden; }
#host-term .ht-tab.asks::after { content: ""; display: inline-block; width: 7px; height: 7px; margin-left: 6px; border-radius: 50%; background: #d97757; }
#host-term .ht-body { flex: 1; min-height: 0; padding: 6px 4px 6px 10px; }
#host-term .ht-body[hidden], #host-term .ht-body[hidden] + .ht-keys { display: none; }
#host-term .ht-signin { flex: none; max-height: 70%; overflow: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px; border-bottom: 1px solid var(--t-line); font-size: 14px; }
#host-term .ht-signin[hidden], #host-term .ht-go[hidden], #host-term .ht-signin:has(+ .ht-body[hidden]) { display: none; }
#host-term .ht-go, #host-term .ht-give { min-height: 40px; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; padding: 0 14px; border-radius: 8px; border: 1px solid var(--t-line); font-weight: 600; text-decoration: none; }
#host-term .ht-go { background: var(--t-ink); color: var(--t-bg); }
#host-term .ht-code { flex: 1 1 240px; display: flex; gap: 8px; min-width: 0; }
#host-term .ht-code input { flex: 1; min-width: 0; min-height: 40px; box-sizing: border-box; padding: 0 10px; font: inherit; font-size: 16px; color: inherit; background: transparent; border: 1px solid var(--t-muted); border-radius: 8px; }
#host-term .ht-hint { flex: 1 0 100%; margin: 0; color: var(--t-muted); }
#host-term .ht-ways { flex: 1 0 100%; margin: 0; color: var(--t-muted); } #host-term .ht-ways[hidden] { display: none; }
#host-term .ht-way { min-height: 40px; padding: 4px 6px; border: 0; background: none; color: var(--t-ink); font: inherit; text-decoration: underline; cursor: pointer; }
#host-term .ht-keys { background: var(--t-head); border-color: var(--t-line); }
#host-term .ht-menu { position: absolute; right: 8px; top: 36px; z-index: 7; display: flex; flex-direction: column; min-width: 180px; padding: 4px; background: var(--t-head); border: 1px solid var(--t-line); border-radius: 10px; box-shadow: 0 8px 28px #0000004a; }
#host-term .ht-menu button { text-align: left; }
/* (a narrow terminal, in a wide window too: what it says has a line of its own under the tabs, whole, and scrolls if it's
   long, so the shell keeps its room. With two computers what it says of them comes and goes: its line is kept, so the
   shell never moves) */
@container terminal (max-width: 640px) { #host-term .ht-go { flex: 1 0 100%; } #host-term .ht-head { flex-wrap: wrap; justify-content: flex-end; } #host-term .ht-tabs { flex: 1; } #host-term .ht-say { order: 2; flex: 1 0 100%; white-space: normal; overflow-wrap: anywhere; overflow: auto; max-height: min(7em, 25cqh); padding-bottom: 2px; } #host-term .ht-say.paired { min-height: calc(1lh + 2px); } #host-term .ht-say:empty:not(.paired) { display: none; } }
@container terminal (max-width: 460px) { #host-term .ht-tabs { order: 1; flex-basis: 100%; } #host-term .ht-tab:only-child { overflow: hidden; text-overflow: ellipsis; } }`;
/** The buttons that open it, there before it is. */
const OPEN_CSS = `.ht-open:not([hidden]), body.ui-next #lp-term-btn { display: inline-flex; align-items: center; margin-left: 6px; }
body.chat-on-host #lp-term-btn { display: none !important; }`;

/** the host of the chat the page shows */
let chatHost: HostRecord | undefined;
let dock: ReturnType<typeof makeDock> | null = null;
/** the one shown before a reload, till it's shown again, or something else is */
let wanted = typeof window !== "undefined" && uiNext() ? upNow() : undefined;
function makeDock() {
  document.head.append(el("style", { textContent: CSS }));
  const sessions: (Session | Own)[] = [];
  let shown: Session | Own | null = null, k: Kit | null = null, hidden = 0;
  const tabs = el("div", { className: "ht-tabs", role: "tablist" }), say = el("span", { className: "ht-say", role: "status" });
  const again = el("button", { type: "button", className: "ht-again", hidden: true }), more = el("button", { type: "button", className: "ht-more", textContent: "⋯", title: "More" }), hide = el("button", { type: "button", className: "ht-hide", textContent: "✕", title: "Hide the terminal (its shell goes on)" });
  more.setAttribute("aria-label", "More for this terminal"); more.setAttribute("aria-haspopup", "menu"); hide.setAttribute("aria-label", "Hide the terminal");
  const look2 = el("button", { type: "button", className: "ht-look" }), whole = el("button", { type: "button", className: "ht-full" });
  const grips = ["n", "s", "w", "e", "nw", "ne", "sw", "se"].map((k) => { const g = el("div", { className: `ht-grip ht-${k}` }); g.dataset.edge = k; return g; });
  const head = el("div", { className: "ht-head", title: "Drag to move" }, tabs, say, again, look2, whole, more, hide);
  const stage = el("div", { className: "ht-stage" });
  const root = el("section", { id: "host-term", hidden: true }, head, stage, ...grips);
  root.setAttribute("aria-label", "Terminal");
  document.body.append(root);
  // ---- its place and size, kept in this browser; always wholly on the screen, however small the window is now
  type Box = { x: number; y: number; w: number; h: number };
  const box = (): Box => { const r = root.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const first = (): Box => { const w = Math.min(760, innerWidth - 24), h = Math.min(480, innerHeight - 90); return { x: innerWidth - w - 12, y: 60, w, h }; };
  const place = (b?: Box, save = false) => {
    if (!b) { try { const k = JSON.parse(get(PLACE) ?? "null"); if (k && [k.x, k.y, k.w, k.h].every(Number.isFinite)) b = k as Box; } catch {} }
    b ??= first();
    const w = Math.max(Math.min(MIN_W, innerWidth), Math.min(b.w, innerWidth));
    root.style.width = `${w}px`;
    const its = !root.hidden && shown instanceof Own ? shown.o.least?.() ?? 0 : 0, least = its && its + root.offsetHeight - stage.offsetHeight;
    const h = Math.max(Math.min(Math.max(MIN_H, least), innerHeight), Math.min(b.h, innerHeight));
    const x = Math.max(0, Math.min(b.x, innerWidth - w)), y = Math.max(0, Math.min(b.y, innerHeight - h));
    Object.assign(root.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    if (save) set(PLACE, JSON.stringify({ x, y, w, h }));
  };
  place();
  /** Follow the pointer from `e` until it's let go. */
  const drag = (on: HTMLElement, e: PointerEvent, to: (dx: number, dy: number, was: Box) => Box) => {
    if (e.button || root.classList.contains("full")) return;
    e.preventDefault(); on.setPointerCapture(e.pointerId);
    const was = box(), x0 = e.clientX, y0 = e.clientY, move = (ev: PointerEvent) => place(to(ev.clientX - x0, ev.clientY - y0, was));
    on.addEventListener("pointermove", move);
    on.addEventListener("lostpointercapture", () => { on.removeEventListener("pointermove", move); place(box(), true); shown?.term?.focus(); }, { once: true });
  };
  head.onpointerdown = (e) => { if (!(e.target as Element).closest("button")) drag(head, e, (dx, dy, b) => ({ ...b, x: b.x + dx, y: b.y + dy })); };
  head.ondblclick = (e) => { if (!(e.target as Element).closest("button")) fullOr(); };
  for (const g of grips) g.onpointerdown = (e) => drag(g, e, (dx, dy, b) => {
    const k = g.dataset.edge!, n = { ...b };
    if (k.includes("e")) n.w = Math.max(MIN_W, b.w + dx);
    if (k.includes("s")) n.h = Math.max(MIN_H, b.h + dy);
    if (k.includes("w")) { n.w = Math.max(MIN_W, b.w - dx); n.x = b.x + b.w - n.w; }
    if (k.includes("n")) { n.h = Math.max(MIN_H, b.h - dy); n.y = b.y + b.h - n.h; }
    return n;
  });
  const dress = () => {
    const l = look() === "light", f = root.classList.contains("full");
    root.classList.toggle("light", l);
    look2.textContent = l ? "Dark" : "Light"; look2.title = `Draw the terminal ${l ? "dark" : "light"}`;
    whole.textContent = f ? "Smaller" : "Full screen"; whole.title = f ? "Back to its panel" : "Fill the window";
    for (const s of sessions) s.fit();
  };
  onTermLook.add(dress); onTheme(dress);
  const fullOr = () => { root.classList.toggle("full"); dress(); if (shown) show(shown); };
  look2.onclick = () => { setTermLook(look() === "light" ? "dark" : "light"); shown?.term?.focus(); };
  whole.onclick = fullOr;
  /** …something else is shown in the chat's place */
  const covered = () => document.body.matches(".file-main, .board-on, .marks-on");
  /** What the panel says beside its tabs; and with a chat of another host beside the shell, whose each is. */
  const status = () => {
    if (!shown) return;
    const its = shown instanceof Session ? shown : null, held = !!its?.held && !its.over;
    const viewers = its && its.attached > 1 ? `Open in ${its.attached} windows` : "";
    const words = !its ? shown.words : its.over ? its.words
      : [held && !its.outcome ? "" : its.words, its.held, its.skipped ? "Some output was skipped." : "", its.showingNewShell ? viewers : ""].filter(Boolean).join(" ") || viewers;
    const hosts = its && !its.over ? ourHosts() ?? [] : [], named = (r?: HostRecord) => r && hosts.find((h) => h.id === r.id)?.name;
    const here = named(its?.record), chat = its && chatHost?.id !== its.record.id && !covered() ? named(chatHost) : undefined;
    const text = here && chat ? [words, `On ${here}. This chat is on ${chat}.`].filter(Boolean).join(" ") : words;
    say.classList.toggle("paired", hosts.length > 1);
    if (say.textContent !== text) say.textContent = text;
    say.title = text;
  };
  // (home, the board and bookmarks come over a chat, and go, with its header as it was)
  let behind = covered();
  new MutationObserver(() => { if (behind !== covered()) { behind = !behind; status(); } }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  const draw = () => {
    for (const s of sessions) {
      const on = s === shown;
      if (s.tab.textContent !== s.name) s.tab.textContent = s.name;
      s.tab.setAttribute("role", "tab"); s.tab.setAttribute("aria-selected", String(on)); s.box.hidden = !on;
      if (s instanceof Session && (!on || root.hidden)) s.closePaste();
      if (s instanceof Own) { const up = on && !root.hidden; s.tab.hidden = !s.listed; if (!up) s.giveBack?.(); s.box.toggleAttribute("inert", !up); if (up) s.tab.classList.remove("asks"); s.o.shown?.(up); }
    }
    // (nothing to choose for the page's own; its room is kept)
    more.style.visibility = shown instanceof Own ? "hidden" : "";
    const its = shown instanceof Session ? shown : null, held = !!its?.held && !its.over;
    if (shown) status(); else say.title = say.textContent = "";
    { const u = its && !its.over && !root.hidden ? { host: its.record.id, up: its.key, ...(root.classList.contains("full") ? { full: true } : {}) } : null; if (u || !wanted) keepUp(u); }
    again.hidden = !held && !shown?.again; again.textContent = held ? "Type again" : shown?.again ?? "";
  };
  const show = (s: Session | Own, focus = true) => { shown = s; if (s instanceof Own) s.listed = true; draw(); if (!root.hidden) place(); s.tab.scrollIntoView({ block: "nearest", inline: "nearest" }); s.fit(); if (focus) s.term?.focus(); };
  const hideIt = () => {
    wanted = undefined;
    root.hidden = true; root.classList.remove("full"); dress(); hidden++;
    // (one that's over has nothing more to show)
    for (const s of sessions.filter((x) => x.over)) remove(s);
    draw();
  };
  /** `asked`: by the person, here: the keyboard goes to the one shown in its place. Else it stays where it is: what they go
   *  on typing, for the one that's gone say, isn't another shell's. */
  const remove = (s: Session | Own, stop = false, asked = false, back = false) => {
    if (s instanceof Own) s.drop(); else s.drop(stop, back);
    sessions.splice(sessions.indexOf(s), 1);
    const next = sessions.findLast((x) => !(x instanceof Own) || x.listed);
    if (shown === s) { shown = null; if (next && !root.hidden) show(next, asked); else if (!next) hideIt(); }
    draw();
  };
  const otherWay = (s: Session, way: string) => {
    if (s.over) return;
    if (!s.reached) { toast(`${s.record.name} isn't connected now. Try again once it is.`, 4000); return; }
    const at = sessions.indexOf(s), n = s.inWay(way);
    s.drop(true); sessions.splice(at, 1); shown = null; put(n, at);
  };
  const put = (s: Session, at = sessions.length, front = true, focus = true) => { s.onWay = (way) => otherWay(s, way); sessions.splice(at, 0, s); tabs.insertBefore(s.tab, tabs.children[at] ?? null); s.tab.onclick = () => show(s); stage.append(s.box); s.box.hidden = !front; s.mount(k!); if (front) show(s, focus); else draw(); };
  hide.onclick = hideIt;
  again.onclick = () => { const s = shown; if (s instanceof Own) { s.o.again?.(); s.term.focus(); return; } if (!s) return; if (s.held && !s.over) { s.goOn(); s.term?.focus(); return; } const at = sessions.indexOf(s), n = (s.drop(), s.restart()); sessions.splice(at, 1); shown = null; put(n, at); };
  more.onclick = () => {
    const was = root.querySelector(".ht-menu");
    if (was) { was.remove(); return; }
    const s = shown instanceof Own ? null : shown, item = (label: string, run: () => void) => { const b = el("button", { type: "button", textContent: label }); b.setAttribute("role", "menuitem"); b.onclick = () => { close(); run(); }; return b; };
    const m = el("div", { className: "ht-menu", role: "menu" });
    const out = (e: Event) => { if (!m.contains(e.target as Node) && e.target !== more) close(); };
    const close = () => { m.remove(); removeEventListener("pointerdown", out, true); };
    m.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); more.focus(); } };
    if (s && !s.over) m.append(s.signIn ? item("Stop the sign-in", () => { if (!s.reached) toast(`${s.record.name} isn't connected: the sign-in goes on there, 10 minutes at most.`, 5000); remove(s, true, true); }) : item("End this shell", () => { if (confirm(`End this shell on ${s.record.name}? What runs in it stops.`)) void s.stop(); }));
    if (s?.over) m.append(item("Close this one", () => remove(s, false, true)));
    root.append(m);
    addEventListener("pointerdown", out, true);
    (m.firstElementChild as HTMLElement | null)?.focus();
  };
  addEventListener("resize", () => { if (!root.hidden) place(); });
  dress();
  return {
    /** `id`: that one of this browser's, which runs already; gone meanwhile, nothing is opened in its place. `was`: as the
     *  page had it before a reload: the keyboard stays where it is */
    async open(record: HostRecord, what: What, name: string, done?: () => void, id?: string, was?: Up) {
      root.hidden = false; place();
      if (!was) wanted = undefined;
      else if (was.full) { root.classList.add("full"); dress(); }
      // (the shell, here already: shown; pressed while it's shown: hidden. A sign-in that still runs, back by itself after a
      //  reload say: that one goes on, never a second for the same)
      const link = linkOf(record), main = what.folder === undefined && !what.signIn;
      const is = (s: Session | Own) => s.record?.id === record.id && (id ? s instanceof Session && s.key === id : main ? s.shell : !!what.signIn && s instanceof Session && !s.over && same(s.what, what));
      const had = sessions.find((s) => is(s) && !s.over);
      if (had) { if (had instanceof Session && had.signIn) had.goesOn(done); show(had); return; }
      say.textContent = "Loading…";
      const at = hidden, from = document.activeElement;
      // (its script may take a while: the person may be typing elsewhere by then, and an Enter there isn't for a shell)
      const free = () => { const a = document.activeElement; return !a || a === document.body || a === from || root.contains(a); };
      try { k = await loadKit(); } catch (e) { wanted = undefined; say.textContent = `The terminal didn't load: ${String((e as Error)?.message ?? e).slice(0, 200)}`; try { done?.(); } catch {} return; }
      // (hidden while it loaded: it stays so, and nothing is opened)
      if (hidden !== at) { try { done?.(); } catch {} return; }
      // (…or its host forgotten, signed out in another tab say: neither its name nor a terminal of it comes)
      // (…or it's only out of sight for now: shown again with its host)
      if (link.dropped) { const w = hostsHidden() ? wanted : undefined; hideIt(); if (w) keepUp(wanted = w); try { done?.(); } catch {} return; }
      k.ensureXtermCss();
      if (!document.getElementById("ht-keys-css")) document.head.append(el("style", { id: "ht-keys-css", textContent: k.KEYS_CSS(".ht-keys") }));
      // (opened twice while it loaded)
      const now = sessions.find(is);
      if (now && !now.over) { if (now instanceof Session && now.signIn) now.goesOn(done); show(now, free()); return; }
      if (now) { remove(now); root.hidden = false; }
      const two = (ourHosts()?.length ?? 1) > 1;
      // (from before a reload: this same one, and the others of this tab's on that host beside it)
      const mine = kept().filter((x) => x.host === record.id && !sessions.some((s) => s instanceof Session && s.key === x.id)), back = main ? undefined : mine.find((x) => (id ? x.id === id : same(x.what, what)));
      for (const x of mine) if (x !== back) { const s: Session = new Session(record, link, x.what, x.name, draw, undefined, x.id, () => remove(s)); put(s, undefined, false); }
      const it: Session = new Session(record, link, back?.what ?? what, two && main ? record.name : back?.name ?? name, draw, done, id ?? back?.id, id ? () => { remove(it); toast("That terminal has ended.", 4000); } : undefined);
      wanted = undefined;
      put(it, undefined, true, !was && free());
    },
    status,
    shows: (id: string) => !root.hidden && !!shown && shown.shell && shown.record?.id === id,
    hide: hideIt,
    // (a host forgotten, or signed out here: what it showed goes from the page)
    /** Nobody is signed in here, or it isn't certain who is: out of sight and let go of, and the one that was shown is again
     *  once that's known. Only a sign-out ends that. */
    away: () => { const w = upNow() ?? wanted; for (const s of [...sessions]) if (s instanceof Session) remove(s, false, false, true); if (w) keepUp(wanted = w); },
    gone: () => { const now = new Set((ourHosts() ?? []).map((r) => r.id)); for (const s of [...sessions]) if (s.record && !now.has(s.record.id)) remove(s); },
    own(its: HTMLElement, o: OwnTerminal): OwnTab {
      const s = new Own(its, o);
      /** what it took the place of, coming by itself: a tab, or a panel that was hidden */
      let before: Session | Own | null = null;
      sessions.unshift(s); tabs.prepend(s.tab);
      s.tab.onclick = () => { before = null; show(s); };
      root.classList.add("keeps");
      // (a frame can take the keyboard whenever it likes, also hidden or inert: no browser stops it. Out of sight it's
      //  given back at once, or what's typed for a host's shell, a password say, would be Linux's)
      let last: HTMLElement | null = null;
      const giveBack = s.giveBack = () => {
        const a = document.activeElement as HTMLElement | null;
        if (!a || !s.box.contains(a) || (!root.hidden && shown === s)) return;
        last?.focus({ preventScroll: true });
        if (document.activeElement === a) a.blur();
      };
      const off = new AbortController();
      addEventListener("focusin", (e) => { if (e.target instanceof HTMLElement && !s.box.contains(e.target)) last = e.target; }, { capture: true, signal: off.signal });
      // (after the browser has handed it over, not as it does: then the field has the focus and the frame still gets the keys)
      addEventListener("blur", () => setTimeout(giveBack), { signal: off.signal });
      stage.append(s.box);
      s.fit(); draw();
      return {
        show(asked) {
          const a = document.activeElement, up = !root.hidden;
          if (up && shown === s) { if (asked) { before = null; s.term.focus(); } return; }
          if (!asked && up && shown && root.contains(a)) { s.listed = true; draw(); s.tab.classList.add("asks"); return; }
          before = !asked && up ? shown : null;
          if (!up) { root.hidden = false; place(); }
          show(s, asked || !a || a === document.body || root.contains(a));
        },
        hide() { s.tab.classList.remove("asks"); if (root.hidden || shown !== s) return; const b = before; before = null; if (b && sessions.includes(b)) show(b, false); else hideIt(); },
        get shown() { return !root.hidden && shown === s; },
        placed() { if (!root.hidden && shown === s) place(); },
        say(words, again = null) { if (s.words === words && s.again === again) return; s.words = words; s.again = again; draw(); },
        going() { this.hide(); s.listed = false; s.tab.onclick = null; draw(); s.box.inert = true; s.box.style.visibility = "hidden"; },
        gone() { if (!sessions.includes(s)) return; off.abort(); remove(s); root.classList.toggle("keeps", sessions.some((x) => x instanceof Own)); },
      };
    },
  };
}
const theDock = () => (dock ??= makeDock());
/** A terminal of the page's own, put in the panel: out of sight until it's shown. */
export const ownTerminal = (its: HTMLElement, o: OwnTerminal): OwnTab => theDock().own(its, o);
/** What its button looks like. */
export { icon as terminalIcon };

/** The host's shell: opened, or joined as it was left. */
export const openHostShell = (record: HostRecord) => void theDock().open(record, {}, `Terminal on ${record.name}`);
/** One that runs on the host, of this browser's own: shown here. `folder`: as Files has it ("/proj"). */
export const openHostTerminal = (record: HostRecord, id: string, folder: string) => void theDock().open(record, { folder }, folder.split("/").filter(Boolean).at(-1) ?? "/", undefined, id);
/** A shell in a folder of the host's (`place`: its Files location). */
export function openShellIn(place: string, path: string) {
  const r = ourHosts()?.find((x) => `machine:${x.id}` === place);
  if (r) void theDock().open(r, { folder: path }, path.split("/").filter(Boolean).at(-1) ?? "/");
}

if (typeof window !== "undefined" && uiNext()) {
  document.head.append(el("style", { textContent: OPEN_CSS }));
  hooks.hostSignIn = (host, which, done) => {
    // (pressed in the host's page, a dialog in front of all else: the terminal would open behind it)
    for (const d of document.querySelectorAll<HTMLDialogElement>("dialog.host-page-dlg[open]")) d.close();
    void theDock().open(host, { signIn: which }, `Sign in to ${which.agent === "claude" ? "Claude Code" : "Codex"}${which.id === "default" ? "" : `: ${which.id}`}`, done);
  };
  // (in a host chat's header: its host's shell, shown or hidden)
  hooks.start.push(() => {
    const b = el("button", { type: "button", className: "ghost ht-open", hidden: true }, icon());
    let of: HostRecord | undefined;
    hooks.headerRender.push((t) => {
      const h = hostAgents?.hosts().find((x) => x.chats.some((c) => c.id === t.id));
      of = chatHost = h && ourHosts()?.find((r) => r.id === h.id);
      dock?.status();
      b.hidden = !of;
      // (the in-browser agents' own terminal isn't this chat's)
      document.body.classList.toggle("chat-on-host", !!of);
      b.title = of ? `Terminal on ${of.name}` : ""; b.setAttribute("aria-label", b.title);
    });
    b.onclick = () => { if (!of) return; if (dock?.shows(of.id)) dock.hide(); else openHostShell(of); };
    (document.getElementById("who") ?? document.body).after(b);
  });
  // (a reload: the one that was open is again, if it still runs there; never another in its place)
  let asked = false, away = false;
  const again = () => {
    const w = wanted, l = w && !asked && ourHosts();
    if (!w || !l) return;
    asked = true;
    const r = l.find((x) => x.id === w.host), its = kept().find((x) => x.host === w.host && x.id === w.up);
    if (!r || (w.up !== "main" && !its)) { wanted = undefined; keepUp(null); return; }
    void theDock().open(r, its?.what ?? {}, its?.name ?? `Terminal on ${r.name}`, undefined, w.up, w);
  };
  hooks.start.push(again); window.addEventListener(HOSTS_FORGOTTEN, () => { wanted = undefined; keepUp(null); });
  // (as the page starts it may not know yet whose the hosts are: nothing is forgotten for that)
  const gone = () => {
    const now = ourHosts();
    if (!now) { if (hostsHidden()) { away = true; dock?.away(); } return; }
    if (away) away = asked = false;
    keep((l) => l.filter((x) => now.some((r) => r.id === x.host))); dock?.gone();
    again();
  };
  for (const e of [HOSTS_CHANGED, HOSTS_FORGOTTEN]) window.addEventListener(e, gone);
  onOurs.add(gone);
  // (in another tab too)
  window.addEventListener("storage", (e) => {
    if (e.key === null || e.key === LOOK) { unsavedLook = undefined; redress(); }
    if (e.key === null || e.key === HOSTS_KEY) gone();
  });
}
