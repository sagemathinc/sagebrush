// The page's xterm setup, shared by its terminals (plan-term-xterm r2.6 PR 1: moved here unchanged from
// web/notebook/remote-terminal-view.ts, the terminal on your computer; the just-bash Terminal follows in PR 2).
//
// xterm renders a terminal's bytes as text into its own DOM in the page, so its escape-sequence parser is the trust
// boundary (terminals build plan r1, OUT-ISO).  Therefore, for every terminal made here:
// - no image or graphics addons (sixel, iTerm): only addon-fit, and the version is the lockfile's (6.0.0);
// - OSC 52 (clipboard writes) is swallowed: nothing in the output can write the clipboard;
// - a title (OSC 0/2) goes to the caller as text, for textContent, never markup;
// - links, OSC 8 or a plain web address, are http(s) only, opened only on a click, in a new tab with noopener and
//   noreferrer (the page's own way to open a tab: board/page.ts, code/boot.ts);
// - nothing in the output is evaluated or set as HTML.
import { Terminal } from "@xterm/xterm";
import css from "@xterm/xterm/css/xterm.css" with { type: "text" };

export { Terminal };
export { FitAddon } from "@xterm/addon-fit";

// Ported from CoCalc packages/frontend/frame-editors/terminal-editor/mobile-terminal-toolbar.tsx (SageMath, Inc.; relicensed by the copyright owner, Nov 7 2026)
// (KEYS, lines 35-44, and TOOLBAR_STYLE and BUTTON_STYLE, lines 16-33 @2265acac, as CSS)
export const KEYS: { label: string; title: string; data: string }[] = [
  { label: "Enter", title: "Enter", data: "\r" },
  { label: "Esc", title: "Escape", data: "\x1b" },
  { label: "Tab", title: "Tab", data: "\x09" },
  { label: "^C", title: "Control+C", data: "\x03" },
  { label: "`", title: "Backtick", data: "`" },
  { label: "←", title: "Left arrow", data: "\x1b[D" },
  { label: "↑", title: "Up arrow", data: "\x1b[A" },
  { label: "↓", title: "Down arrow", data: "\x1b[B" },
  { label: "→", title: "Right arrow", data: "\x1b[C" },
];
export const TOOLBAR_CSS = "align-items: center; background: rgba(248, 248, 248, 0.96); border-bottom: 1px solid #d9d9d9; display: flex; gap: 4px; min-height: 34px; overflow-x: auto; padding: 3px 6px; -webkit-overflow-scrolling: touch;";
export const BUTTON_CSS = "flex: 0 0 auto; min-width: 34px; padding-left: 6px; padding-right: 6px;";

/** xterm's own stylesheet, once per page. */
export function ensureXtermCss(): void {
  if (!document.getElementById("xterm-css")) {
    const style = Object.assign(document.createElement("style"), { id: "xterm-css", textContent: css });
    document.head.appendChild(style);
  }
}

/** An http(s) URL, as the absolute href to open, or null for anything else (javascript:, data:, file:, …). */
export function webHref(text: string): string | null {
  try {
    const u = new URL(text);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function openWeb(text: string): void {
  const href = webHref(text);
  if (href) window.open(href, "_blank", "noopener,noreferrer");
}

// (plain web addresses in a line of the buffer: the link provider below; the closing punctuation of a sentence isn't part of one)
const WEB_RE = /https?:\/\/[^\s"'<>`]+/g;
export function webLinksIn(line: string): { start: number; text: string }[] {
  const out: { start: number; text: string }[] = [];
  for (const m of line.matchAll(WEB_RE)) {
    const text = m[0].replace(/[.,;:!?)\]}]+$/, "");
    if (webHref(text)) out.push({ start: m.index!, text });
  }
  return out;
}

/** Where the row's Paste puts its field, and what it gives. */
export interface PasteTo {
  /** the terminal's element: the field opens above it, where a phone's keyboard never covers it */
  above: HTMLElement;
  /** takes the text, as pasted; false: it can't now, and the text stays in the field */
  paste: (text: string) => boolean;
  /** several lines pasted here don't run by themselves (else they wait in the field for Send) */
  lines?: boolean;
}
/** `closePaste`: the field gone, and a clipboard still awaited let go; true: there was something in it, or awaited */
export type KeysRow = HTMLElement & { closePaste?: () => boolean };

/**
 * The extra-keys row (Enter, Esc, Tab, ^C, `, arrows) on a touch screen or the phone layout, else null.  `send` gets a
 * key's bytes; `refocus` gives the focus back to the terminal.  With `to`, on a touch screen, a Paste button before the
 * keys (pasteField); the caller calls `closePaste` as the terminal goes from sight or ends.
 */
export function extraKeysRow(className: string, send: (data: string) => void, refocus: () => void, to?: PasteTo): KeysRow | null {
  const touch = matchMedia("(pointer: coarse)").matches;
  if (!(touch || document.documentElement.classList.contains("phone"))) return null;
  const row: KeysRow = Object.assign(document.createElement("div"), { className });
  row.setAttribute("role", "toolbar");
  row.setAttribute("aria-label", "Extra keys");
  for (const k of KEYS) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: k.label, title: k.title });
    b.setAttribute("aria-label", k.title);
    b.dataset.key = k.title;
    keepFocus(b);
    b.addEventListener("click", () => { send(k.data); refocus(); });
    row.append(b);
  }
  if (to && touch) pasteField(row, refocus, to);
  return row;
}

// (a button that never takes the focus, so a phone's keyboard stays up.  Not at pointerdown: WebKit then gives a tap no click)
const keepFocus = (b: HTMLElement) => b.addEventListener("mousedown", (e) => e.preventDefault());

// (16px: under that an iPhone zooms the page in as the field is tapped; 44px: a thumb's)
const PASTE_CSS = "flex: none; display: flex; align-items: center; gap: 6px; padding: 4px 6px;";
const FIELD_CSS = "flex: 1; min-width: 0; box-sizing: border-box; height: 44px; margin: 0; padding: 10px; font: 16px/20px system-ui, sans-serif; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 8px; resize: none;";
const PASTE_BUTTON_CSS = "flex: none; min-width: 44px; height: 44px; padding: 0 8px; font: 16px system-ui, sans-serif;";

/**
 * Pasting on a touch screen, where a long press on xterm offers no Paste (xterm.js issue 3727).  The row's Paste asks the
 * browser for the clipboard, on that press only (Safari shows its own small Paste to confirm), and the text goes to the
 * terminal.  Where the browser refuses, can't, or has no text there, an ordinary text field opens, where a long press does
 * offer it; so it does with several lines a terminal would run, which go with Send.  No control characters but tab and
 * new line go, so nothing in the text passes for keys, and no new line at its end: the person's own Enter runs it.  The
 * text is kept nowhere: the field is made as it opens, and emptied and taken away as it closes.  What the terminal doesn't
 * take stays in the field.
 */
function pasteField(row: KeysRow, refocus: () => void, to: PasteTo): void {
  const button = (textContent: string, cssText: string) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent });
    b.style.cssText = cssText;
    keepFocus(b);
    return b;
  };
  const open = button("Paste", "");
  open.dataset.key = "Paste";
  open.setAttribute("aria-expanded", "false");
  row.prepend(open);
  let close: (() => boolean) | null = null;
  // (the press whose clipboard is awaited: one that comes after the terminal went from sight, or after another press, is let go)
  let asked = 0, waits = false;
  row.closePaste = () => { const had = waits; asked++; waits = false; return !!close?.() || had; };
  const clean = (t: string) => t.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").replace(/\n+$/, "");
  const runs = (text: string) => !to.lines && text.includes("\n");
  const give = (text: string) => {
    if (!text || !to.paste(text)) return false;
    close?.();
    refocus();
    return true;
  };
  open.addEventListener("click", async () => {
    if (close) { close(); refocus(); return; }
    const mine = ++asked, from = document.activeElement;
    let text = "";
    // (pressed again while the browser hasn't answered: the field)
    if (!waits) {
      waits = true;
      // (the person going on meanwhile: a key or text anywhere, also where they were, or another of the row's keys)
      let wrote = false;
      const over = new AbortController();
      for (const t of ["keydown", "beforeinput", "input", "paste", "compositionstart", "click"]) addEventListener(t, (e) => { if (e.isTrusted && (t !== "click" || row.contains(e.target as Node))) wrote = true; }, { capture: true, signal: over.signal });
      try { text = clean((await navigator.clipboard.readText()) ?? ""); } catch {}
      over.abort();
      if (mine !== asked) return;
      waits = false;
      // (they write elsewhere by now, which on an iPhone also puts Safari's Paste away: nothing, and the keyboard stays there)
      const now = document.activeElement;
      if (wrote || (now !== from && now && now !== document.body && !to.above.contains(now))) return;
    }
    waits = false;
    if (runs(text) || !give(text)) show(text);
  });
  const show = (text: string) => {
    const bar = Object.assign(document.createElement("div"), { className: "term-paste" });
    bar.style.cssText = PASTE_CSS;
    const field = Object.assign(document.createElement("textarea"), { rows: 1, placeholder: "Hold here to paste", autocomplete: "off", autocapitalize: "none", spellcheck: false });
    field.style.cssText = FIELD_CSS;
    field.setAttribute("autocorrect", "off");
    field.setAttribute("aria-label", "Text for the terminal");
    const send = button("Send", PASTE_BUTTON_CSS), cancel = button("Cancel", PASTE_BUTTON_CSS);
    close = () => { const had = !!field.value; close = null; field.value = ""; bar.remove(); open.setAttribute("aria-expanded", "false"); return had; };
    const label = () => { const n = to.lines ? 1 : clean(field.value).split("\n").length; send.textContent = n > 1 ? `Send ${n} lines` : "Send"; };
    send.addEventListener("click", () => { if (!give(clean(field.value))) field.focus(); });
    cancel.addEventListener("click", () => { close?.(); refocus(); });
    field.addEventListener("input", label);
    // (into the empty field: on its way with no Send, and never put in the field too)
    field.addEventListener("paste", (e) => {
      const text = clean(e.clipboardData?.getData("text/plain") ?? "");
      if (!field.value && !runs(text) && give(text)) e.preventDefault();
    });
    field.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") { e.preventDefault(); give(clean(field.value)); } else if (e.key === "Escape") { e.preventDefault(); cancel.click(); }
    });
    // (the page's own keys and pastes aren't for what is written here)
    for (const t of ["keydown", "keypress", "keyup", "beforeinput", "input", "paste"]) bar.addEventListener(t, (e) => e.stopPropagation());
    bar.append(field, send, cancel);
    to.above.before(bar);
    open.setAttribute("aria-expanded", "true");
    field.value = text;
    label();
    field.focus();
  };
}

/**
 * A Terminal with the OUT-ISO rules above in place: OSC 52 swallowed, the title to `onTitle` as text, OSC 8 and plain
 * web addresses http(s) only and opened on a click.  Not yet opened: the caller loads its addons and opens it.
 */
export function safeTerminal(o: { scrollback: number; onTitle: (title: string) => void }): Terminal {
  const term = new Terminal({
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: 14,
    cursorBlink: true,
    scrollback: o.scrollback,
    theme: themeFromCss(),
    // (any colour a program draws is shown at least at this contrast with its background, WCAG AA's 4.5:1, as xterm
    // computes it: a prompt in bold white on the light theme was invisible, white on white)
    minimumContrastRatio: 4.5,
    // (OSC 8: http(s) only (allowNonHttpProtocols is false), opened on a click)
    linkHandler: { activate: (_e: MouseEvent, text: string) => openWeb(text), allowNonHttpProtocols: false },
  });
  // OSC 52, a clipboard write: swallowed (handled, so xterm does nothing more with it)
  term.parser.registerOscHandler(52, () => true);
  term.onTitleChange((t: string) => o.onTitle(t.slice(0, 120)));
  term.registerLinkProvider({
    provideLinks: (y: number, cb: (links: any[] | undefined) => void) => {
      const line = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? "";
      const links = webLinksIn(line).map((l) => ({
        text: l.text,
        range: { start: { x: l.start + 1, y }, end: { x: l.start + l.text.length, y } },
        activate: (_e: MouseEvent, text: string) => openWeb(text),
      }));
      cb(links.length ? links : undefined);
    },
  });
  return term;
}

// (the console's colors: web/console.ts)
export function themeFromCss() {
  const v = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const dark = v("--scheme") === "dark";
  return {
    background: v("--code"),
    foreground: v("--fg"),
    cursor: v("--fg"),
    selectionBackground: dark ? "#3d4a3f" : "#cfe0c8",
    red: v("--err"),
    green: v("--accent"),
    // (light: the two whites as greys that read on it; bold white is drawn as bright white, as most prompts use it)
    ...(dark ? {} : { brightBlack: "#5d645f", white: "#5d645f", brightWhite: "#3b413d" }),
  };
}
