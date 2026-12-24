// A terminal on one of the person's hosts, in the Agents page: a panel over the page, dragged by its head and resized from
// its edges, light or dark, over the host's term.* verbs (host/src/verbs/term.ts) on its one connection (host-live.ts). Opened by the >_ beside a host chat's agent (its shell), a
// host's own page (its shell), a folder's menu in Files (a shell there), and a sign-in's button (hooks.hostSignIn).
//
// - Hiding the panel ends nothing: what's open in it stays, and is there when it's shown again. End this shell ends one.
// - The connection dropping isn't the shell's end. What's typed meanwhile waits (up to 64 KiB) and goes in once, in order;
//   the output goes on from the byte this page has. A shell that ended meanwhile takes no typing meant for it.
// - xterm's parser is the trust boundary: its setup is every terminal's here (web/term/xterm-view.ts: no clipboard, links
//   http(s) only and on a click, a title as text), from the terminal's own chunk, loaded when one is first opened.
// - xterm answers what a program asks of a terminal (where the cursor is, its colours) as if typed. For output drawn
//   again those were answered long ago, and with the shell open in two browsers only the one in use answers (the host
//   says which: the last the person went to or typed in. The shell has that one's size too).
// - A reload ends nothing either: this browser's own terminals (a folder's shell, a sign-in) are remembered for the tab,
//   and are back in the panel when it's next opened.
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOST_TERMS, HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import type { Terminal } from "../../term/xterm-view";
import { toast } from "./dom";
import { hooks } from "./hooks";
import { linkOf, openLink, ourHosts, type HostLink } from "./host-live";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

type Kit = Pick<typeof import("../../notebook/remote-terminal-view"), "attachXterm" | "ensureXtermCss" | "extraKeysRow" | "KEYS_CSS">;
/** the most bytes of one call, the most waiting to go, and how much output is taken before the host is told */
const CALL_MAX = 32 << 10, WAIT_MAX = 64 << 10, ACK_EVERY = 64 << 10;
/** calls of typing on their way at once: a slow link's keys go out as they're typed, not one at a time */
const AT_ONCE = 8;
const ANSWER_MS = 15_000, AGAIN_MS = [500, 1000, 2000, 4000, 8000, 15_000];
const PLACE = "sb-host-term-place", LOOK = "sb-term-theme";
const MIN_W = 320, MIN_H = 160;
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => (x % 36).toString(36)).join("");
/** The line icon of a terminal: a prompt. */
const icon = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("width", "15"); s.setAttribute("height", "15"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.5"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", "M3 4.5 6.5 8 3 11.5M8.5 11.5H13"); s.append(p); return s; };

/** The terminal's own look, light or dark, whatever the page's: dark until the person says otherwise (each colour is
 *  drawn at a readable contrast: xterm-view.ts). */
const THEMES = {
  dark: { background: "#0e1116", foreground: "#e6edf3", cursor: "#e6edf3", selectionBackground: "#3b4a5f" },
  light: { background: "#fbfbf8", foreground: "#1f2328", cursor: "#1f2328", selectionBackground: "#c8d7ee", black: "#1f2328", brightBlack: "#57606a", white: "#6e7781", brightWhite: "#8c959f", yellow: "#9a6700", brightYellow: "#7d4e00" },
};
const look = (): keyof typeof THEMES => (get(LOOK) === "light" ? "light" : "dark");
const theme = () => THEMES[look()];

let kit: Promise<Kit> | null = null;
const loadKit = () => (kit ??= import(/* @vite-ignore */ new URL("../sagebrush-remote-terminal.js", import.meta.url).href).catch((e) => { kit = null; throw e; }) as Promise<Kit>);

/** `folder`: from the host's home folder, as Files has it ("/proj"). */
type What = { folder?: string; signIn?: { agent: string; id: string } };
type Joined = { run: string; total: number; joined: boolean; cwd?: string; note?: string };
/** This tab's own terminals on its hosts (never the shell: every page finds that one), so that a reload finds them again. */
type Kept = { host: string; id: string; name: string; what: What };
const kept = (): Kept[] => { try { const l = JSON.parse(sessionStorage.getItem(HOST_TERMS) ?? "[]"); return Array.isArray(l) ? l.filter((x) => typeof x?.host === "string" && typeof x.id === "string" && typeof x.name === "string" && x.what && typeof x.what === "object") : []; } catch { return []; } };
const keep = (f: (l: Kept[]) => Kept[]) => { try { const l = f(kept()); if (l.length) sessionStorage.setItem(HOST_TERMS, JSON.stringify(l)); else sessionStorage.removeItem(HOST_TERMS); } catch {} };
const same = (a: What, b: What) => a.folder === b.folder && a.signIn?.agent === b.signIn?.agent && a.signIn?.id === b.signIn?.id;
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
  //  they're on their way now)
  private src = rid();
  private queue = new Uint8Array(0);
  private at = 0;
  private sent = 0;
  private calls = 0;
  private hold: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private opening = false;
  /** an open went out; and its answer was lost: a shell may have started, and may be over by the next */
  private sentOpen = false;
  private unsure = false;
  private off: () => void;
  /** `back`: one of this tab's own from before a reload: joined while the host has it, also ended, for the last of its
   *  output; else opened anew, or, with `quiet`, just gone. */
  constructor(readonly record: HostRecord, private link: HostLink, readonly what: What, readonly name: string, private changed: () => void, private done?: () => void, private back?: string, private quiet?: () => void) {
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
  say(words: string) { if (this.words !== words) { this.words = words; this.changed(); } }
  /** A call whose answer nobody waits for. */
  private call(m: string, p: Record<string, unknown>) { if (this.client && this.run && !this.over) void this.client.call(m, { id: this.id, ...p }, ANSWER_MS); }

  // ---- the connection
  private linkChanged() {
    if (this.over || !this.term) return;
    const c = this.link.client;
    if (c === this.client && c) return;
    this.client = null; this.sent = this.at; this.calls = 0; this.yours = this.asked = false;
    // (which shell what's typed was for isn't known then: it's not kept for the next)
    if (!this.run && this.sentOpen) { this.unsure = true; this.empty(); }
    if (c) { this.client = c; void this.join(c); return; }
    if (this.link.dropped) { this.end(`${this.record.name} was forgotten in this browser.`, null); return; }
    this.away();
  }
  private away() {
    this.say(this.queue.length ? "reconnecting… what you typed goes when it's back" : "reconnecting…");
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { if (!this.over && !this.link.client) void openLink(this.record, this.link).then((up) => { if (!up) this.away(); }); }, this.tries ? AGAIN_MS[Math.min(this.tries, AGAIN_MS.length) - 1] : 0);
    this.tries++;
  }
  private async join(c: HostClient) {
    if (this.opening) return;
    this.opening = true;
    let r = this.run ? await c.call("term.attach", { id: this.id, have: this.have, run: this.run }, ANSWER_MS)
      : this.back ? await c.call("term.attach", { id: this.id, have: 0 }, ANSWER_MS) : await this.start(c, this.size());
    if (!this.run && this.back && !this.quiet && !this.over && reasonOf(r) === "gone") { this.back = undefined; r = await this.start(c, this.size()); }
    this.opening = false;
    if (this.over) return;
    if (this.client !== c) { if (this.link.client) { this.client = null; this.linkChanged(); } return; }
    if (r.closed) return; // (the link says so itself)
    if (r.timeout) { this.stuck(c); return; }
    if (r.error && this.quiet && !this.run) { this.quiet(); return; }
    if (r.error) {
      if (r.error.code === -32601) this.end(`${this.record.name} runs an older version, without a terminal. On that computer run: sagebrush-host upgrade`, "Try again");
      else if (this.run && reasonOf(r) === "gone") this.end(this.signIn ? "The sign-in ended while this page was away." : "The shell ended while this page was away.", this.signIn ? null : "New shell");
      else this.end(r.error.message, "Try again");
      return;
    }
    const j = r.result as Joined;
    this.tries = 0;
    if (j.run !== this.run) this.begin(j.run);
    this.replayTo = Math.max(this.replayTo, j.joined ? j.total : 0);
    this.say(j.note ?? "");
    for (const [m, p] of this.early.splice(0)) this.told(m, p);
    this.sized(this.focused());
    this.pump();
  }
  private async start(c: HostClient, size: { cols: number; rows: number }): Promise<Reply> {
    const { folder, signIn } = this.what, o = { id: this.id, ...size };
    if (folder === undefined) { this.sentOpen = true; return c.call("term.open", { ...o, ...(signIn ? { signIn } : {}) }, ANSWER_MS); }
    const h = await c.call("fs.home", {}, ANSWER_MS), home = (h.result as { home?: unknown } | undefined)?.home;
    if (typeof home !== "string") return h.result ? { error: { code: 0, message: "The host didn't say where its home folder is." } } : h;
    this.sentOpen = true;
    return c.call("term.open", { ...o, cwd: home.replace(/\/+$/, "") + folder }, ANSWER_MS);
  }
  /** Another run of it than this page had: nothing of the last one's screen or typing carries over. */
  private begin(run: string) {
    if (this.run) { this.term!.reset(); this.empty(); }
    this.run = run; this.have = this.acked = this.replayTo = 0; this.unsure = false;
  }
  private empty() { this.queue = new Uint8Array(0); this.src = rid(); this.at = this.sent = 0; }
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
    if (at > this.have && this.have) this.term!.write("\x18\x1b[0m\r\n\x1b[2m[some output was skipped]\x1b[0m\r\n");
    this.have = at + b.length;
    const end = this.have, run = this.run;
    this.drawing.push(this.yours && at >= this.replayTo);
    this.term!.write(b, () => {
      this.drawing.shift();
      if (run === this.run && end - this.acked >= ACK_EVERY) { this.acked = end; this.call("term.ack", { at: end }); }
    });
  }

  // ---- what's typed
  type(d: Uint8Array) {
    if (this.over || !d.length) return;
    if (this.unsure) { this.say("Not typed: the terminal isn't open yet."); return; }
    // (typed here: this is the page in use now. That the terminal lost the focus, told to a program that asked, isn't typing)
    if (this.run && this.client && !this.yours) { if (d.length === 3 && d[0] === 27 && d[1] === 91 && d[2] === 79) return; if (!this.asked) this.sized(true); }
    if (this.queue.length + d.length > WAIT_MAX && (this.queue.length || !this.client)) { this.say("Not typed: too much is waiting to go already."); return; }
    const q = new Uint8Array(this.queue.length + d.length);
    q.set(this.queue); q.set(d, this.queue.length);
    this.queue = q;
    if (!this.client) this.say("reconnecting… what you typed goes when it's back");
    this.pump();
  }
  private pump() {
    const c = this.client, src = this.src;
    if (!c || !this.run || this.opening || this.hold !== undefined) return;
    while (this.calls < AT_ONCE && this.sent < this.at + this.queue.length) {
      const from = this.sent, d = this.queue.slice(from - this.at, from - this.at + CALL_MAX);
      this.sent += d.length; this.calls++;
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
        }
        // (gone: its end is told by itself, after its last output)
      });
    }
  }

  // ---- its end
  private end(words: string, again: string | null) {
    if (this.over) return;
    this.over = true; this.again = again;
    this.forget();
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
    if (this.over) return;
    if (!c || !this.run) { toast(`${this.record.name} isn't connected: the shell goes on there.`, 4000); return; }
    const r = await c.call("term.end", { id: this.id, run: this.run }, ANSWER_MS);
    // (not ended: it was over already, which it's told by itself)
    if (!this.over && (r.result as { ended?: boolean } | undefined)?.ended) this.end("Ended.", "New shell");
  }
  /** can its end be told to the host now? */
  get reached() { return !!this.client; }
  /** Taken out of the page: one of this browser's own ends on the host (the shell goes on). */
  drop() {
    if (!this.over) this.call("term.close", {});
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
  restart(changed = this.changed) { return new Session(this.record, linkOf(this.record), this.what, this.name, changed); }
  fit() { if (this.term) { this.term.options.theme = theme(); try { this.view!.fit.fit(); } catch {} } }
}

// ---- the dock: the terminals open in this page, one shown
const CSS = `
#host-term { --t-bg: #0e1116; --t-head: #1b212b; --t-ink: #e6edf3; --t-muted: #9aa7b4; --t-line: #303a47; position: fixed; z-index: 40; display: flex; flex-direction: column; box-sizing: border-box; background: var(--t-bg); color: var(--t-ink); border: 1px solid var(--t-line); border-radius: 12px; box-shadow: 0 12px 40px #00000059; overflow: hidden; }
#host-term.light { --t-bg: #fbfbf8; --t-head: #eceee9; --t-ink: #1f2328; --t-muted: #57606a; --t-line: #cfd4cb; }
#host-term[hidden] { display: none; }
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
#host-term .ht-tabs { display: flex; gap: 2px; min-width: 0; overflow-x: auto; }
#host-term button { font: inherit; background: none; border: 0; color: inherit; padding: 4px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
#host-term button:hover, #host-term button:focus-visible { background: var(--t-line); color: var(--t-ink); }
#host-term .ht-tab[aria-selected=true] { color: var(--t-ink); font-weight: 600; }
#host-term .ht-say { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#host-term .ht-body { flex: 1; min-height: 0; padding: 6px 4px 6px 10px; }
#host-term .ht-body[hidden], #host-term .ht-body[hidden] + .ht-keys { display: none; }
#host-term .ht-menu { position: absolute; right: 8px; top: 36px; z-index: 7; display: flex; flex-direction: column; min-width: 180px; padding: 4px; background: var(--t-head); border: 1px solid var(--t-line); border-radius: 10px; box-shadow: 0 8px 28px #0000004a; }
#host-term .ht-menu button { text-align: left; }
.ht-open:not([hidden]) { display: inline-flex; align-items: center; margin-left: 6px; }
body.chat-on-host #lp-term-btn { display: none; }`;

let dock: ReturnType<typeof makeDock> | null = null;
function makeDock() {
  document.head.append(el("style", { textContent: CSS }));
  const sessions: Session[] = [];
  let shown: Session | null = null, k: Kit | null = null, hidden = 0;
  const tabs = el("div", { className: "ht-tabs", role: "tablist" }), say = el("span", { className: "ht-say", role: "status" });
  const again = el("button", { type: "button", className: "ht-again", hidden: true }), more = el("button", { type: "button", className: "ht-more", textContent: "⋯", title: "More" }), hide = el("button", { type: "button", className: "ht-hide", textContent: "✕", title: "Hide the terminal (its shell goes on)" });
  more.setAttribute("aria-label", "More for this terminal"); more.setAttribute("aria-haspopup", "menu"); hide.setAttribute("aria-label", "Hide the terminal");
  const look2 = el("button", { type: "button", className: "ht-look" }), whole = el("button", { type: "button", className: "ht-full" });
  const grips = ["n", "s", "w", "e", "nw", "ne", "sw", "se"].map((k) => { const g = el("div", { className: `ht-grip ht-${k}` }); g.dataset.edge = k; return g; });
  const head = el("div", { className: "ht-head", title: "Drag to move" }, tabs, say, again, look2, whole, more, hide);
  const root = el("section", { id: "host-term", hidden: true }, head, ...grips);
  root.setAttribute("aria-label", "Terminal");
  document.body.append(root);
  // ---- its place and size, kept in this browser; always wholly on the screen, however small the window is now
  type Box = { x: number; y: number; w: number; h: number };
  const box = (): Box => { const r = root.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const first = (): Box => { const w = Math.min(760, innerWidth - 24), h = Math.min(480, innerHeight - 90); return { x: innerWidth - w - 12, y: 60, w, h }; };
  const place = (b?: Box, save = false) => {
    if (!b) { try { const k = JSON.parse(get(PLACE) ?? "null"); if (k && [k.x, k.y, k.w, k.h].every(Number.isFinite)) b = k as Box; } catch {} }
    b ??= first();
    const w = Math.max(Math.min(MIN_W, innerWidth), Math.min(b.w, innerWidth)), h = Math.max(Math.min(MIN_H, innerHeight), Math.min(b.h, innerHeight));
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
  const fullOr = () => { root.classList.toggle("full"); dress(); if (shown) show(shown); };
  look2.onclick = () => { set(LOOK, look() === "light" ? "dark" : "light"); dress(); shown?.term?.focus(); };
  whole.onclick = fullOr;
  const draw = () => {
    for (const s of sessions) {
      const on = s === shown;
      if (s.tab.textContent !== s.name) s.tab.textContent = s.name;
      s.tab.setAttribute("role", "tab"); s.tab.setAttribute("aria-selected", String(on)); s.box.hidden = !on;
    }
    say.textContent = shown ? shown.words || (shown.attached > 1 && !shown.over ? `Open in ${shown.attached} windows` : "") : ""; say.title = say.textContent;
    again.hidden = !shown?.again; again.textContent = shown?.again ?? "";
  };
  const show = (s: Session) => { shown = s; draw(); s.fit(); s.term?.focus(); };
  const hideIt = () => {
    root.hidden = true; root.classList.remove("full"); dress(); hidden++;
    // (one that's over has nothing more to show)
    for (const s of sessions.filter((x) => x.over)) remove(s);
  };
  const remove = (s: Session) => {
    s.drop(); sessions.splice(sessions.indexOf(s), 1);
    if (shown === s) { shown = null; if (sessions.length && !root.hidden) show(sessions.at(-1)!); else if (!sessions.length) hideIt(); }
    draw();
  };
  const put = (s: Session, at = sessions.length, front = true) => { sessions.splice(at, 0, s); tabs.insertBefore(s.tab, tabs.children[at] ?? null); s.tab.onclick = () => show(s); root.append(s.box); s.box.hidden = !front; s.mount(k!); if (front) show(s); else draw(); };
  hide.onclick = hideIt;
  again.onclick = () => { const s = shown; if (!s) return; const at = sessions.indexOf(s), n = s.restart(); s.drop(); sessions.splice(at, 1); shown = null; put(n, at); };
  more.onclick = () => {
    const was = root.querySelector(".ht-menu");
    if (was) { was.remove(); return; }
    const s = shown, item = (label: string, run: () => void) => { const b = el("button", { type: "button", textContent: label }); b.setAttribute("role", "menuitem"); b.onclick = () => { close(); run(); }; return b; };
    const m = el("div", { className: "ht-menu", role: "menu" });
    const out = (e: Event) => { if (!m.contains(e.target as Node) && e.target !== more) close(); };
    const close = () => { m.remove(); removeEventListener("pointerdown", out, true); };
    m.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); more.focus(); } };
    if (s && !s.over) m.append(s.signIn ? item("Stop the sign-in", () => { if (!s.reached) toast(`${s.record.name} isn't connected: the sign-in goes on there, 10 minutes at most.`, 5000); remove(s); }) : item("End this shell", () => { if (confirm(`End this shell on ${s.record.name}? What runs in it stops.`)) void s.stop(); }));
    if (s?.over) m.append(item("Close this one", () => remove(s)));
    root.append(m);
    addEventListener("pointerdown", out, true);
    (m.firstElementChild as HTMLElement | null)?.focus();
  };
  addEventListener("resize", () => { if (!root.hidden) place(); });
  dress();
  return {
    async open(record: HostRecord, what: What, name: string, done?: () => void) {
      root.hidden = false; place();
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
  hooks.start.push(() => {
    const b = el("button", { type: "button", className: "ghost ht-open", hidden: true }, icon());
    let of: HostRecord | undefined;
    hooks.headerRender.push((t) => {
      const h = hostAgents?.hosts().find((x) => x.chats.some((c) => c.id === t.id));
      of = h && ourHosts()?.find((r) => r.id === h.id);
      b.hidden = !of;
      // (the in-browser agents' own terminal isn't this chat's)
      document.body.classList.toggle("chat-on-host", !!of);
      if (of) { b.title = `Terminal on ${of.name}`; b.setAttribute("aria-label", b.title); }
    });
    b.onclick = () => { if (!of) return; if (dock?.shows(of.id)) dock.hide(); else openHostShell(of); };
    (document.getElementById("who") ?? document.body).after(b);
  });
  // (as the page starts it may not know yet whose the hosts are: nothing is forgotten for that)
  const gone = () => { const now = ourHosts(); if (now) keep((l) => l.filter((x) => now.some((r) => r.id === x.host))); dock?.gone(); };
  for (const e of [HOSTS_CHANGED, HOSTS_FORGOTTEN]) window.addEventListener(e, gone);
  // (in another tab too)
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) gone(); });
}
