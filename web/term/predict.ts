// What's typed at a prompt far away, shown at once: drawn over the terminal where its echo is expected, until the echo is
// there (as mosh does; nothing of it is taken from there). Never in the terminal's own buffer, so a wrong guess leaves
// nothing behind: it's gone with the output that shows it was wrong.
//   - Only characters of one cell, and the backspace over what was typed here, at the end of a line, one key at a time.
//     Any other key (Enter, Tab, an arrow, a paste) ends it, until all that was typed has arrived.
//   - Only where the echo has been seen: a line's first character is shown once it came back, and those after it at once;
//     or from the first, at a prompt that is the very one where it was seen before, if the host says when typing is hidden.
//   - Never where typing isn't echoed. The host says when the terminal is asking for a password (`hidden`); without that,
//     a character that arrived and didn't come back ends it. Not in a full-screen program, nor in one that takes the mouse.
//   - Only when the host is far enough away to notice; underlined, as not there yet, when it's very far.
import type { Terminal } from "./xterm-view";

/** Shown from this round trip on (and until it's this low again), and underlined from this one, in ms. */
export const FAR_MS = 20, NEAR_MS = 15, UNDERLINE_MS = 100;
/** How long after it arrived a character may take to come back; how long a half-drawn line is waited for; what has to be
 *  free after the caret for it to be the line's end (a prompt's right side is further on). */
const ECHO_MS = 150, HALF_MS = 40, FREE = 8;
/** Prompts remembered where typing was echoed; wrong guesses in a row, then nothing is guessed for so long. */
const PROMPTS = 16, WRONG_MAX = 3, WRONG_MS = 30_000;

type Key = { ch: string; end: number; at: number; taken?: number };
type Line = { marker: { line: number; dispose(): void }; x: number; text: string };

/** One character that takes one cell. (Latin with its accents, Greek, Cyrillic: nothing that joins, or is wide) */
const ONE = /^[\x20-\x7e\u00a1-\u00ac\u00ae-\u02ff\u0370-\u0373\u0384-\u03ff\u0400-\u0482\u048a-\u052f]$/;

export function predictor(term: Terminal, o: { rtt: () => number | undefined }) {
  /** the keys guessed and not there yet; the line as it was when they began: its text from `floor` to the caret */
  let keys: Key[] = [], line: Line | null = null, floor = 0;
  /** the echo was seen here; and where: the same line is trusted until an Enter, or until it changes by itself */
  let seen = false, proof: Line["marker"] | null = null;
  /** a key that can't be guessed was typed: nothing more is, until all of it has arrived */
  let over = false, hidden = false, says = false, far = false;
  /** bytes typed, and taken by the host */
  let typed = 0, took = 0;
  let wrong = 0, restUntil = 0, half: ReturnType<typeof setTimeout> | undefined, late: ReturnType<typeof setTimeout> | undefined;
  const prompts: string[] = [];
  const box = document.createElement("div");
  box.className = "sb-predict";
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, { position: "absolute", pointerEvents: "none", zIndex: "6", display: "none", whiteSpace: "pre", overflow: "hidden" });
  term.element?.querySelector(".xterm-screen")?.append(box);

  const buf = () => term.buffer.active;
  const row = () => buf().baseY + buf().cursorY;
  /** The line's cells from `a` to `b`, a character each. */
  const cells = (y: number, a: number, b: number) => { const l = buf().getLine(y); let s = ""; for (let x = a; x < b; x++) s += l?.getCell(x)?.getChars() || " "; return s; };
  const plain = () => buf().type === "normal" && term.modes.mouseTrackingMode === "none" && !term.modes.insertMode;
  const free = (y: number, x: number) => !cells(y, x, Math.min(term.cols, x + FREE)).trim();
  /** What the line has from `floor` once these keys are in. */
  const after = (text: string, l: Key[]) => { for (const k of l) text = k.ch ? text + k.ch : text.slice(0, -1); return text; };

  function doubt() { proof?.dispose(); proof = null; seen = false; }
  function forget() { keys = []; line?.marker.dispose(); line = null; clearTimeout(half); clearTimeout(late); half = late = undefined; draw(); }
  /** Nothing more is guessed on this line. */
  function stop() { over = true; doubt(); forget(); }
  function missed() {
    if (seen && ++wrong >= WRONG_MAX) { wrong = 0; restUntil = performance.now() + WRONG_MS; }
    // (a prompt that has another program behind it now: the echo has to be seen again)
    if (line) { const i = prompts.indexOf(cells(line.marker.line, 0, floor)); if (i >= 0) prompts.splice(i, 1); }
    stop();
  }
  /** Guesses start from where the caret is now. */
  function mark(): boolean {
    const marker = term.registerMarker(0);
    if (!marker) return false;
    line?.marker.dispose();
    line = { marker, x: buf().cursorX, text: cells(row(), floor, buf().cursorX) };
    return true;
  }

  /** Whether this key's echo can be guessed. `arrived`: all that was typed before it is with the host. */
  function guess(ch: string, arrived: boolean): boolean {
    if (over && !arrived) return false;
    if (over) { over = false; forget(); }
    if (!keys.length) {
      const x = buf().cursorX, y = row();
      if (!line || line.marker.line !== y || line.x !== x) {
        floor = x;
        seen = proof?.line === y || (says && x > 1 && prompts.includes(cells(y, 0, x)));
      }
      if (!mark()) return false;
    }
    const now = after(line!.text, keys), end = floor + now.length;
    return free(line!.marker.line, Math.max(line!.x, end)) && (ch ? end + 2 < term.cols : now.length > 0);
  }

  function check(again = false) {
    clearTimeout(half); half = undefined;
    const y = row(), x = buf().cursorX;
    if (!line || !keys.length) {
      // (it changed though nothing was typed: another program may be asking now)
      if (!over && (!line || line.marker.line !== y || line.x !== x)) { doubt(); forget(); }
      return;
    }
    const text = y === line.marker.line && x >= floor ? cells(y, floor, x) : null;
    const fits: number[] = [];
    if (text !== null && plain()) for (let k = 0; k <= keys.length; k++) if (after(line.text, keys.slice(0, k)) === text) fits.push(k);
    if (!fits.length) {
      // (the line may be half drawn; not so when another one has begun)
      if (over) forget();
      else if (!again && text !== null) half = setTimeout(() => check(true), HALF_MS);
      else missed();
      return;
    }
    const arrived = keys.filter((k) => k.end <= took).length;
    const n = fits.filter((k) => k && k <= arrived).at(-1) ?? fits[0];
    if (!n) return;
    if (keys.slice(0, n).some((k) => k.ch.trim())) {
      if (!proof) { proof = term.registerMarker(0) ?? null; const p = cells(y, 0, floor); if (p.trim() && !prompts.includes(p)) { prompts.unshift(p); prompts.length = Math.min(prompts.length, PROMPTS); } }
      seen = true; wrong = 0;
    }
    keys.splice(0, n);
    mark();
    draw(); wait();
  }
  /** What arrived and doesn't come back wasn't echoed. */
  function wait() {
    clearTimeout(late); late = undefined;
    const k = keys[0];
    if (!k) return;
    const left = (k.taken !== undefined ? k.taken + ECHO_MS : k.at + 3 * (o.rtt() ?? 0) + 1000) - performance.now();
    if (left > 0) late = setTimeout(wait, left + 1); else if (over) forget(); else missed();
  }

  function draw() {
    const y = line ? line.marker.line - buf().viewportY : -1;
    if (!seen || !line || !keys.length || hidden || y < 0 || y >= term.rows || !plain()) { box.style.display = "none"; return; }
    const was = line.text, now = after(was, keys);
    let a = 0;
    while (a < was.length && a < now.length && was[a] === now[a]) a++;
    if (was === now) { box.style.display = "none"; return; }
    const screen = box.parentElement as HTMLElement, w = screen.clientWidth / term.cols, h = screen.clientHeight / term.rows, end = Math.max(was.length, now.length);
    const t = term.options.theme ?? {}, bg = t.background ?? "#000", ink = t.foreground ?? "#fff";
    Object.assign(box.style, { display: "block", left: `${(floor + a) * w}px`, top: `${y * h}px`, height: `${h}px`, lineHeight: `${h}px`, background: bg, color: ink, fontFamily: String(term.options.fontFamily), fontSize: `${term.options.fontSize}px`, width: `${(end - a + 1) * w}px` });
    const unsure = (o.rtt() ?? 0) > UNDERLINE_MS;
    box.replaceChildren(...Array.from({ length: end - a + 1 }, (_, i) => {
      const s = document.createElement("span"), at = a + i;
      s.textContent = now[at] ?? " ";
      Object.assign(s.style, { display: "inline-block", width: `${w}px`, height: `${h}px`, verticalAlign: "top", overflow: "hidden", ...(at === now.length ? { background: t.cursor ?? ink } : at < now.length && unsure ? { textDecoration: "underline", textUnderlineOffset: "2px" } : {}) });
      return s;
    }));
  }

  const offs = [term.onResize(() => stop()), term.onScroll(() => draw())];
  return {
    /** The person typed `d` (as the terminal gives it); `end`: all that was typed so far, in bytes. */
    typed(d: string, end: number) {
      const before = typed, ms = o.rtt(), t = performance.now();
      typed = end;
      far = ms !== undefined && ms >= (far ? NEAR_MS : FAR_MS);
      // (an Enter, or a key that stops a program: what reads the next line may be another)
      if (/[\r\n\x03\x04\x1a\x1c]/.test(d)) { proof?.dispose(); proof = null; }
      const ch = d === "\x7f" ? "" : ONE.test(d) ? d : null;
      if (ch === null || !far || hidden || t < restUntil || !plain() || !guess(ch, took >= before)) { over = true; if (!keys.length) forget(); return; }
      keys.push({ ch, end, at: t });
      draw(); wait();
    },
    /** The host has taken the first `n` bytes of it. */
    taken(n: number) {
      took = Math.max(took, n);
      for (const k of keys) if (k.end <= took) k.taken ??= performance.now();
      wait();
    },
    /** Some of its output was drawn. */
    wrote: () => check(),
    /** Whether typing is hidden now (it's asking for a password), as the host says; undefined: a host that doesn't. */
    hide(on: boolean | undefined) { if (on && !hidden) stop(); hidden = on === true; says = on !== undefined; },
    /** Another connection, or another shell: what was typed is counted from `n` on. */
    clear(n = 0) { typed = took = n; stop(); },
    /** (tests) what's shown ahead of the host now */
    get shown() { return box.style.display === "none" ? "" : box.textContent ?? ""; },
    dispose() { stop(); for (const f of offs) f.dispose(); box.remove(); },
  };
}
export type Predictor = ReturnType<typeof predictor>;
