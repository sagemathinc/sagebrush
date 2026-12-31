// A terminal on one of your hosts: its own chunk, sagebrush-remote-terminal.js (web/build.ts), loaded only when a
// terminal is opened.  It draws the host's shell in xterm (the @xterm/xterm 6.0 the console already ships, with
// @xterm/addon-fit); the bytes come over the host's channel, which the page hands in (this chunk never loads it).
//
// xterm renders the shell's bytes as text into its own DOM in this page, so its escape-sequence parser is the trust
// boundary (terminals build plan r1, OUT-ISO): the rules are web/term/xterm-view.ts's, shared with the page's other
// terminals (no image addons; OSC 52 swallowed; the title as text in the panel's header; links http(s) only, on a click).
import { Terminal, FitAddon, TOOLBAR_CSS, BUTTON_CSS, ensureXtermCss, safeTerminal, themeFromCss } from "../term/xterm-view.ts";

// (the module's own check of a link, under xterm's OSC 8 filter: the page test imports it from this chunk)
export { webHref, webLinksIn } from "../term/xterm-view.ts";
// (and what the Agents page's terminal on a host is made of: web/agents/page/host-term.ts, which loads this chunk)
export { ensureXtermCss, extraKeysRow } from "../term/xterm-view.ts";
// (what's typed far away, shown before its echo is here)
export { predictor } from "../term/predict.ts";
/** The extra-keys row's look, for the row of this class. */
export const KEYS_CSS = (row: string) => `${row}{${TOOLBAR_CSS} flex:none}${row} button{${BUTTON_CSS}}`;

// Ported from CoCalc packages/frontend/frame-editors/terminal-editor/connected-terminal.ts (SageMath, Inc.; relicensed by the copyright owner, Nov 7 2026)
// (lines 73-74 @2265acac)
const SCROLLBACK = 5000;

/** Nothing but escape sequences: CSI (the mouse's three bytes after ESC [ M included), SS3, and OSC or DCS up to its end.
 *  Each kind is told by its first characters, so no text is tried in two ways (a paste of ESC [ M over and over would take
 *  the page minutes).  Every answer of xterm's is one, but for its device attributes under the termName "linux": that name
 *  is never to be set here. */
const SEQUENCES = /^(\x1b(\[M[^]{3}|\[(?!M)[0-?]*[ -/]*[@-~]|O[^]|[\]P][^\x07\x1b]*(\x07|\x1b\\)))+$/;

/**
 * xterm in `body`, as every terminal here draws one: the safe options (web/term/xterm-view.ts), copy and paste keys,
 * pastes as plain text, what's typed or pasted sent while a replay draws, and the fit to its box.  The caller disconnects the observer
 * and disposes the terminal.
 */
export function attachXterm(body: HTMLElement, o: { onTitle: (t: string) => void; input: (data: string | Uint8Array) => void; replaying?: () => boolean; onResize: (rows: number, cols: number) => void }): { term: Terminal; fit: FitAddon; observer: ResizeObserver } {
  const replaying = o.replaying ?? (() => false);
  const term = safeTerminal({ scrollback: SCROLLBACK, onTitle: o.onTitle });
  // (a paste is sent as its text, never between bracketed-paste markers: a program that turned the mode on and was
  // killed before turning it off leaves it on, and a shell without bracketed paste (bash before 5.1, or one configured
  // off) then shows the markers as ^[[200~ … ~.  The page can't tell a stale mode from a live one)
  term.options.ignoreBracketedPasteMode = true;
  // Ported from CoCalc packages/frontend/frame-editors/terminal-editor/connected-terminal.ts (SageMath, Inc.; relicensed by the copyright owner, Nov 7 2026)
  // (initKeyHandler, lines 1975-1989 @a06a9ef1: Ctrl+C (Cmd+C) with text selected copies it, the
  // browser's copy, instead of an interrupt; without a selection it is ^C as always; Ctrl+V (Cmd+V) is always the
  // browser's paste, which xterm takes from the paste event.  Returning false: xterm does nothing with the key, and the
  // browser does what it does with it)
  term.attachCustomKeyEventHandler((event: KeyboardEvent) => {
    if (event.type !== "keydown") return true;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && term.hasSelection()) return false;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") return false;
    return true;
  });
  // Ported from CoCalc packages/frontend/frame-editors/terminal-editor/connected-terminal.ts (SageMath, Inc.; relicensed by the copyright owner, Nov 7 2026)
  // (onKey / onData, lines 527-548 @2265acac: while output is being drawn, keys still go through onKey, or typing
  // "123456789" across the number row drops a "4".  There, it is while any output renders, because CoCalc's
  // terminals are collaborative; here, one tab holds a session, so it is only during the replay.  What the person enters
  // and isn't a key (a paste, an input method's text, most phone keyboards) comes only as data, and goes through too:
  // only what is nothing but escape sequences is let go then, xterm's answers to the old output and the mouse)
  let byKey = "";
  term.onKey(({ key }: { key: string }) => {
    if (!replaying()) return;
    byKey = key;
    o.input(key);
  });
  term.onData((data: string) => {
    if (replaying()) {
      // (xterm gives a key as data too, right after onKey)
      const key = byKey;
      byKey = "";
      if (data === key || SEQUENCES.test(data)) return;
    }
    o.input(data);
  });
  term.onBinary((data: string) => {
    if (replaying()) return;
    o.input(Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff));
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(body);
  fit.fit();
  term.onResize(({ rows, cols }: { rows: number; cols: number }) => o.onResize(rows, cols));
  const observer = new ResizeObserver(() => { try { fit.fit(); } catch {} });
  observer.observe(body);
  return { term, fit, observer };
}

/** A shell on an agent host, as the host channel's openHostTerminal gives one (the shape only: this
 *  chunk never loads the channel). */
export interface HostTerminalSource {
  listen(on: { output: (bytes: Uint8Array) => void | Promise<void>; exit?: (e: { code: number | null; signal: string | null }) => void; end?: (e: { reason: string; detail?: string }) => void }): void;
  input(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  close(): void;
}

export interface HostTerminalView {
  focus(): void;
  /** the page's theme again (it changed) */
  setTheme(): void;
  /** ends the shell (the host ends it and what it started) and empties `el` */
  close(): void;
}

// (openHostTerminal's refusals and a stream's end detail, in words: after "The terminal")
const HOST_ERRORS: Record<string, string> = {
  unreachable: "couldn't reach that computer.",
  refused: "was refused: that computer didn't accept this device.",
  timeout: "timed out reaching that computer.",
  limit: "wasn't opened: that computer already runs as many terminals for this page as it allows. Close one.",
  forbidden: "was refused by that computer.",
  protocol: "ended: that computer sent something unexpected.",
  backlog: "ended: too much typed input was waiting to be sent.",
  expired: "ended: this page fell too far behind the shell's output.",
};

/**
 * A terminal on an agent host, drawn in `el` (the page gives it its size): a status line, a New terminal button, and
 * xterm.  `getTerminal` opens a shell (openHostTerminal on the host's channel); it's called at once, and again for each
 * New terminal.  There is no reattach: a shell lives as long as its stream, so closing this ends it.
 */
export function mountHostTerminal(el: HTMLElement, getTerminal: () => Promise<HostTerminalSource>): HostTerminalView {
  ensureXtermCss();
  if (!document.getElementById("hterm-css")) document.head.appendChild(Object.assign(document.createElement("style"), { id: "hterm-css", textContent: HOST_CSS }));
  const mk = (tag: string, props: Record<string, any> = {}) => Object.assign(document.createElement(tag), props);
  const head = mk("div", { className: "hthead" });
  const title = mk("span", { className: "httitle" });
  const status = mk("span", { className: "htstatus" });
  status.setAttribute("role", "status");
  const again = mk("button", { type: "button", textContent: "New terminal", hidden: true });
  head.append(status, title, mk("span", { className: "sp" }), again);
  const body = mk("div", { className: "htbody" });
  el.classList.add("hterm");
  el.replaceChildren(head, body);
  const say = (t: string) => { status.textContent = t; };

  let closed = false, src: HostTerminalSource | null = null, gen = 0;
  let term!: Terminal, observer: ResizeObserver | null = null;
  // (each shell gets a fresh xterm: nothing of the last one's parser carries over, no half-sent escape sequence, no
  //  partial character, no title)
  const fresh = () => {
    observer?.disconnect();
    term?.dispose();
    body.replaceChildren();
    title.textContent = "";
    ({ term, observer } = attachXterm(body, {
      onTitle: (t) => { title.textContent = t; },
      input: (data) => src?.input(data),
      onResize: (rows, cols) => src?.resize(cols, rows),
    }));
    term.focus();
  };
  fresh();

  function open(): void {
    if (closed) return;
    const mine = ++gen;
    src?.close();
    src = null;
    again.hidden = true;
    say("Connecting…");
    // (a getTerminal that throws is a refused open, as one that rejects)
    new Promise<HostTerminalSource>((r) => r(getTerminal())).then((t) => {
      if (closed || mine !== gen) return t.close();
      src = t;
      say("");
      t.listen({
        // (written into xterm (its parser has taken it), then the next: the host waits on the page's credit; a stale
        //  shell's output is dropped, never drawn into the new one)
        output: (bytes) => (mine === gen ? new Promise<void>((r) => term.write(bytes, r)) : undefined),
        exit: (e) => { if (mine === gen) say(`The shell ended${e.code != null ? ` (exit code ${e.code})` : e.signal ? ` (${e.signal})` : ""}.`); },
        end: (e) => {
          if (closed || mine !== gen) return;
          src = null;
          again.hidden = false;
          // (the exit already said why; "done" is the shell's end, and "cancel" this page's)
          if (e.reason !== "done" && e.reason !== "cancel") say(`The terminal ${HOST_ERRORS[e.detail ?? ""] ?? `ended${e.detail ? `: ${String(e.detail).slice(0, 200)}` : ` (${String(e.reason).slice(0, 40)})`}.`}`);
          else if (!status.textContent) say("The terminal ended.");
        },
      });
      t.resize(term.cols, term.rows);
      term.focus();
    }, (err: any) => {
      if (closed || mine !== gen) return;
      again.hidden = false;
      const code = typeof err?.code === "string" ? err.code : "";
      say(`The terminal ${HOST_ERRORS[code] ?? `couldn't open: ${String(err?.message ?? err).slice(0, 200)}`}`);
    });
  }
  again.addEventListener("click", () => { fresh(); open(); });
  open();

  return {
    focus: () => term.focus(),
    setTheme: () => { term.options.theme = themeFromCss(); },
    close: () => {
      if (closed) return;
      closed = true;
      gen++;
      src?.close();
      src = null;
      observer?.disconnect();
      term.dispose();
      el.replaceChildren();
      el.classList.remove("hterm");
    },
  };
}

const HOST_CSS = `
.hterm { display: flex; flex-direction: column; min-height: 160px; background: var(--code); }
.hterm .hthead { display: flex; gap: 10px; align-items: center; padding: 4px 12px; font-size: 13px; color: var(--muted); flex: none; min-width: 0; }
.hterm .hthead .httitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.hterm .hthead .htstatus { color: var(--fg); }
.hterm .hthead .sp { flex: 1; }
.hterm .hthead button { padding: 1px 8px; font-size: 12px; }
.hterm .htbody { flex: 1; min-height: 0; padding: 0 0 0 8px; }
`;
