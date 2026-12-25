// A terminal on one of your computers (terminal addendum T1.4, build step T-3): its own chunk,
// sagebrush-remote-terminal.js (web/build.ts), loaded by the notebook page only when ⋯ ▸ Terminal on your computer…
// is chosen (offered on the site when the account can use it).  The site and the app serve it, though only the site
// offers it; the CLI's page doesn't (it can't reach a relay).  It lists your enrolled computers (GET
// /api/remote/v1/peers, kind "runner"),
// and draws one's shell in xterm (the @xterm/xterm 6.0 the console already ships, with @xterm/addon-fit), over the
// relay's terminal page leg (remote-terminal.js: the protocol, the page's DPoP key and proofs, credit and acks).
//
// xterm renders the runner's bytes as text into its own DOM in this page, so its escape-sequence parser is the trust
// boundary (terminals build plan r1, OUT-ISO): the rules are web/term/xterm-view.ts's, shared with the page's other
// terminals (no image addons; OSC 52 swallowed; the title as text in the panel's header; links http(s) only, on a click).
import { Terminal, FitAddon, TOOLBAR_CSS, BUTTON_CSS, ensureXtermCss, extraKeysRow, safeTerminal, themeFromCss } from "../term/xterm-view.ts";
import { RemoteTerminal, terminalKey } from "./remote-terminal.js";
import { listRunners, pageLegUrl as sharedLegUrl, type Runner } from "../workspace/remote-runners";

// (the module's own check of a link, under xterm's OSC 8 filter: the page test imports it from this chunk)
export { webHref, webLinksIn } from "../term/xterm-view.ts";
// (and what the Agents page's terminal on a host is made of: web/agents/page/host-term.ts, which loads this chunk)
export { ensureXtermCss, extraKeysRow } from "../term/xterm-view.ts";
/** The extra-keys row's look, for the row of this class. */
export const KEYS_CSS = (row: string) => `${row}{${TOOLBAR_CSS} flex:none}${row} button{${BUTTON_CSS}}`;

// Ported from CoCalc packages/frontend/frame-editors/terminal-editor/connected-terminal.ts (SageMath, Inc.; relicensed by the copyright owner, Nov 7 2026)
// (lines 73-74 @2265acac; the other two constants there, the local history and the auto-response buffer, have no
// use here: the runner keeps the history and replays it)
const SCROLLBACK = 5000;


const PANEL_CSS = `
#rterm { position: fixed; left: 0; right: 0; bottom: 0; height: 42vh; min-height: 160px; display: flex; flex-direction: column; background: var(--code); border-top: 1px solid var(--line); box-shadow: 0 -4px 18px rgba(0,0,0,.12); z-index: 6; }
html.phone #rterm { bottom: calc(var(--bar-h, 56px) + var(--sb-preview-gutter, 0px)); height: 50vh; }
#rterm .rhead { display: flex; gap: 10px; align-items: center; padding: 4px 12px; font-size: 13px; color: var(--muted); flex: none; min-width: 0; }
#rterm .rhead b { color: var(--fg); white-space: nowrap; }
#rterm .rhead .rtitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
#rterm .rhead .sp { flex: 1; }
#rterm .rhead button { padding: 1px 8px; font-size: 12px; }
#rterm .rstatus { padding: 0 12px 4px; font-size: 13px; color: var(--fg); flex: none; }
#rterm .rstatus:empty { display: none; }
#rterm .rkeys { ${TOOLBAR_CSS} flex: none; }
#rterm .rkeys button { ${BUTTON_CSS} }
#rterm .rpick { padding: 6px 12px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
#rterm .rbody { flex: 1; min-height: 0; padding: 0 0 0 8px; }
`;

// (your computers: the shared listing, web/workspace/remote-runners.ts, as the Agents page's Chat here uses it)
export { listRunners, type Runner } from "../workspace/remote-runners";

/** The relay's terminal page leg for a remote, on this site. */
export function pageLegUrl(remoteId: string, loc: { protocol: string; host: string } = location): string {
  return sharedLegUrl(remoteId, "terminal", loc);
}


// (the runner's errors, terminal.py, and the client's own, remote-terminal.js, in words: after the computer's name)
const ERRORS: Record<string, string> = {
  hello: "didn't accept a terminal. Its Sagebrush may predate terminals: update it, then Reconnect.",
  protocol: "sent something unexpected. Reconnect starts afresh.",
  spawn: "couldn't start a shell.",
  refused: "refused to open the terminal.",
  not_open: "has no terminal open on this connection. Reconnect.",
  expired: "ended this session.",
  // (remote-terminal.js: 2 pings to the relay unanswered)
  relay: "isn't answering: the connection went quiet.",
};
// (the errors after which the page tries again by itself: the leg went quiet, or the runner lost the attachment.  The
// others are the computer's answer (a refusal, its session limit, an old Sagebrush), and trying again would get it again)
const RETRY_ERRORS = new Set(["relay", "not_open", "protocol"]);

// Reconnecting by itself (the tab in the background: the browser slows its timers, the relay counts the leg dead after
// 40 s without a ping and closes it): after a leg is lost, again after these waits, the same session reattached; at most
// this many tries in a row without an open, then only the Reconnect button.  While the tab is hidden nothing is tried;
// when it's shown again, a probe checks a leg that looks open, and a lost one is reattached at once.
export const RECONNECT = { waitsMs: [1000, 2000, 4000, 8000, 15000], probeMs: 5000 };

const SESSION_KEY = (remoteId: string) => "sagebrush-rterm:" + remoteId;

/** Nothing but escape sequences: CSI (the mouse's three bytes after ESC [ M included), SS3, and OSC or DCS up to its end.
 *  Each kind is told by its first characters, so no text is tried in two ways (a paste of ESC [ M over and over would take
 *  the page minutes).  Every answer of xterm's is one, but for its device attributes under the termName "linux": that name
 *  is never to be set here. */
const SEQUENCES = /^(\x1b(\[M[^]{3}|\[(?!M)[0-?]*[ -/]*[@-~]|O[^]|[\]P][^\x07\x1b]*(\x07|\x1b\\)))+$/;

/**
 * xterm in `body`, as every terminal here draws one: the safe options (web/term/xterm-view.ts), copy and paste keys,
 * pastes as plain text, keys sent while a replay draws, and the fit to its box.  The caller disconnects the observer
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
  unreachable: "couldn't reach the host.",
  refused: "was refused: the host didn't accept this device.",
  timeout: "timed out reaching the host.",
  limit: "wasn't opened: the host already runs as many terminals for this page as it allows. Close one.",
  forbidden: "was refused by the host.",
  protocol: "ended: the host sent something unexpected.",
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

export interface RemoteTerminalPanel {
  /** the panel (the page puts it in front of, or behind, the console) */
  el: HTMLElement;
  focus(): void;
  /** the page's theme again (it changed): the console's colors, as web/console.ts setTheme */
  setTheme(): void;
  close(): void;
}

/**
 * The panel: first your computers to choose from (none to choose when there is one), then its terminal.  ✕ detaches
 * (the session keeps running on the computer, and this tab reattaches to it next time); End session stops it.
 */
export function openRemoteTerminal(o: { onEnd?: () => void; fetch?: typeof fetch; WebSocket?: any } = {}): RemoteTerminalPanel {
  ensureXtermCss();
  if (!document.getElementById("rterm-css")) document.head.appendChild(Object.assign(document.createElement("style"), { id: "rterm-css", textContent: PANEL_CSS }));
  const el = (tag: string, props: Record<string, any> = {}) => Object.assign(document.createElement(tag), props);
  const panel = el("section", { id: "rterm" });
  panel.setAttribute("aria-label", "Terminal on your computer");
  const head = el("div", { className: "rhead" });
  const label = el("b", { textContent: "Terminal" });
  const title = el("span", { className: "rtitle" });
  const reconnectB = el("button", { type: "button", textContent: "Reconnect", hidden: true });
  const endB = el("button", { type: "button", textContent: "End session", hidden: true, title: "Stop this shell and everything it runs" });
  const closeB = el("button", { type: "button", textContent: "✕", title: "Close (the session keeps running on your computer)" });
  closeB.setAttribute("aria-label", "Close the terminal");
  head.append(label, title, el("span", { className: "sp" }), reconnectB, endB, closeB);
  const status = el("div", { className: "rstatus" });
  status.setAttribute("role", "status");
  const body = el("div", { className: "rbody" });
  panel.append(head, status, body);
  document.body.appendChild(panel);
  const say = (t: string) => { status.textContent = t; };

  let ended = false, term: Terminal | null = null, fit: FitAddon | null = null, client: RemoteTerminal | null = null, observer: ResizeObserver | null = null;
  let runner: Runner | null = null, keyP: Promise<any> | null = null;
  // (while the runner replays a session's past output, what xterm answers to that output's queries (a cursor position,
  // its attributes) is not sent: those were asked long ago.  Keys typed meanwhile still are, through onKey.)
  let replaying = false;
  // (reconnecting by itself: wanted after a start until a stop the person or the computer chose; tries counts the
  // attempts since the last open; a lost leg in a hidden tab waits for the tab to be shown)
  let auto = false, tries = 0, retryTimer: ReturnType<typeof setTimeout> | null = null, lostWhileHidden = false;
  const clearRetry = () => { if (retryTimer !== null) clearTimeout(retryTimer); retryTimer = null; };

  const close = () => {
    if (ended) return;
    ended = true;
    clearRetry();
    document.removeEventListener("visibilitychange", onShown);
    window.removeEventListener("online", onShown);
    window.removeEventListener("pageshow", onShown);
    client?.close();
    observer?.disconnect();
    term?.dispose();
    panel.remove();
    o.onEnd?.();
  };
  closeB.addEventListener("click", close);

  function connect(): void {
    if (!runner || !term || ended) return;
    const r = runner;
    clearRetry();
    lostWhileHidden = false;
    tries++;
    reconnectB.hidden = true;
    say(`Connecting to ${r.name}…`);
    const session = sessionStorage.getItem(SESSION_KEY(r.remote_id)) ?? undefined;
    keyP ??= terminalKey();
    keyP.then((key) => {
      if (ended || runner !== r) return;
      const old = client;
      client = null; // (its own close isn't news)
      old?.close();
      let errored = false;
      const t: RemoteTerminal = new RemoteTerminal({
        url: pageLegUrl(r.remote_id), remoteId: r.remote_id, key, rows: term!.rows, cols: term!.cols, session,
        WebSocket: o.WebSocket,
        view: {
          // Ported from CoCalc packages/frontend/frame-editors/terminal-editor/connected-terminal.ts (SageMath, Inc.; relicensed by the copyright owner, Nov 7 2026)
          // (render, lines 1842-1872 @2265acac: output goes to xterm in arrival order through write's callback, which
          // is when it has been drawn: remote-terminal.js acks it then)
          write: (bytes: Uint8Array, done: () => void) => term!.write(bytes, done),
          reset: () => { replaying = true; },
          // (the replay's last bytes drawn, then one turn, as render's delay(0) before it counts down)
          live: () => term!.write(new Uint8Array(0), () => setTimeout(() => { if (client === t) replaying = false; }, 0)),
        },
        on: (e: any) => {
          if (client !== t || ended) return;
          if (e.t === "opened") {
            tries = 1;
            sessionStorage.setItem(SESSION_KEY(r.remote_id), e.session);
            endB.hidden = false;
            say("");
          } else if (e.t === "exit") {
            auto = false;
            sessionStorage.removeItem(SESSION_KEY(r.remote_id));
            endB.hidden = true;
            reconnectB.textContent = "New session";
            reconnectB.hidden = false;
            say(`The shell ended${e.code != null ? ` (exit code ${e.code})` : e.signal ? ` (${e.signal})` : ""}.`);
          } else if (e.t === "elsewhere") {
            auto = false;
            reconnectB.textContent = "Take it back";
            reconnectB.hidden = false;
            endB.hidden = true;
            say("This session was opened in another tab or window.");
          } else if (e.t === "error" && (e.error === "unknown_session" || e.error === "expired") && session) {
            // (the session this tab remembered is gone: a new one)
            sessionStorage.removeItem(SESSION_KEY(r.remote_id));
            connect();
          } else if (e.t === "error") {
            errored = true;
            if (!RETRY_ERRORS.has(e.error)) auto = false;
            // (no reason after the relay's sentence: "no pong" is the event's and the close's, not a person's (board, #853))
            const why = e.reason && e.error !== "relay" ? ` (${String(e.reason).slice(0, 200)})` : "";
            // (the session limit is the runner's own number, terminal.py TERMINAL_LIMITS)
            const text = e.error === "sessions" ? `already runs ${e.limit == null ? "as many terminals as it allows" : e.limit === 1 ? "1 terminal" : `${e.limit} terminals`}. End one there, then Reconnect.` : ERRORS[e.error];
            say(text ? `${r.name} ${text}${why}` : `${r.name}: ${String(e.error).slice(0, 60)}${why}`);
          } else if (e.t === "closed" && !t.exited && !t.closedFor) {
            endB.hidden = true;
            reconnectB.textContent = "Reconnect";
            reconnectB.hidden = false;
            // (an error already said why)
            if (!errored) say(`Not connected to ${r.name}${e.why ? `: ${String(e.why).slice(0, 200)}` : ""}.`);
            retryLater(r);
          }
        },
      });
      client = t;
      replaying = false;
      t.start();
    }, (err) => say(`The terminal couldn't start in this browser: ${err?.message ?? err}`));
  }
  // (the leg lost: try again after the next wait, or once the tab is shown; after the last wait, only the button)
  function retryLater(r: Runner): void {
    if (!auto || ended || runner !== r) return;
    if (document.hidden) { lostWhileHidden = true; return; }
    // (tries: the opens attempted since the last one that worked, that one counted as 1: the waits run 1, 2, 4, 8, 15 s,
    // whether a working leg was lost or the first open failed)
    const n = Math.max(0, tries - 1);
    if (n >= RECONNECT.waitsMs.length) return say(`${status.textContent} Press Reconnect to try again.`.trim());
    const ms = RECONNECT.waitsMs[n];
    say(`${status.textContent} Reconnecting in ${Math.round(ms / 1000)} s…`.trim());
    clearRetry();
    // (a tab hidden while it waits: no open now; the tab shown again reattaches, onShown)
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (document.hidden) { lostWhileHidden = true; return; }
      connect();
    }, ms);
  }
  // (the tab shown again, back online, or restored from the back-forward cache: a lost leg is reattached now; one that
  // looks open is probed, and one that doesn't answer is closed, which reattaches it)
  function onShown(): void {
    if (ended || !auto || !runner) return;
    // (hidden: a retry waiting is put off until the tab is shown again)
    if (document.hidden) {
      if (retryTimer !== null) { clearRetry(); lostWhileHidden = true; }
      return;
    }
    const t = client;
    if (lostWhileHidden || retryTimer !== null || !t || t.state === "ended") {
      if (lostWhileHidden || retryTimer !== null) { tries = 0; connect(); }
      return;
    }
    if (t.state !== "attached") return;
    t.probe(RECONNECT.probeMs).then((alive: boolean) => {
      if (alive || client !== t || ended) return;
      t.close(4003, "no answer after the tab was shown");
    });
  }
  document.addEventListener("visibilitychange", onShown);
  window.addEventListener("online", onShown);
  window.addEventListener("pageshow", onShown);
  reconnectB.addEventListener("click", () => { auto = true; tries = 0; connect(); });
  endB.addEventListener("click", () => client?.kill());

  function start(r: Runner): void {
    runner = r;
    label.textContent = `Terminal · ${r.name}`;
    body.replaceChildren();
    const row = extraKeysRow("rkeys", (data) => client?.input(data), () => term?.focus());
    if (row) panel.insertBefore(row, body);
    ({ term, fit, observer } = attachXterm(body, {
      onTitle: (t) => { title.textContent = t; },
      input: (data) => client?.input(data),
      replaying: () => replaying,
      onResize: (rows, cols) => client?.resize(rows, cols),
    }));
    term.focus();
    auto = true;
    tries = 0;
    connect();
  }

  say("Finding your computers…");
  listRunners(o.fetch ?? fetch).then((list) => {
    if (ended) return;
    if (!list.length) return say("None of your computers is set up for this. On one, run: sagebrush remote login");
    if (list.length === 1) return start(list[0]);
    say("Open a terminal on:");
    const pick = el("div", { className: "rpick" });
    for (const r of list) {
      const b = el("button", { type: "button", textContent: r.name });
      b.addEventListener("click", () => { say(""); start(r); });
      pick.append(b);
    }
    body.replaceChildren(pick);
    (pick.firstElementChild as HTMLElement | null)?.focus();
  }, (e) => { if (!ended) say(`Your computers: ${e?.message ?? e}`); });

  return {
    el: panel,
    setTheme: () => { if (term) term.options.theme = themeFromCss(); },
    focus: () => { term ? term.focus() : (panel.querySelector(".rpick button") as HTMLElement | null)?.focus(); },
    close,
  };
}
