// The Agents page (web/agents/page.ts): a workspace file in the pane, and a .tex in the LaTeX editor's frame.
import { BlockEditor } from "../../board/blocks";
import { blockLang } from "../code-color";
import { drawTokens, tokensOf } from "../../code/tokens";
import { langOf } from "../../code/langs";
import { modeKey, modeOf, rememberMode, type DocMode } from "../../doc-mode";
import type { Artifact } from "../../workspace/agent-chat/events";
import { guardGestures, type Guard } from "../notebook-artifact";
import { toast } from "./dom";
import { md, typeset } from "./render";
import { workspace } from "./state";
import { uiNext } from "./ui-flag";

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;

export const LATEX_URL = new URL("../sagebrush-latex.js", import.meta.url).href;

// An artifact that is a workspace file: the file itself, editable here (saved as the person, with its revision as
// base, so a change the agent made meanwhile is never overwritten). Markdown in the block editor, LaTeX in the LaTeX
// editor where this build has it (web/latex, /sagebrush-latex.js), other text as text. (ART-C3, C4:) The editor
// appears once the file and its revision are read, so no write goes without a base and no late read replaces an
// edit; writes are tracked, so flush waits for them; after a conflict nothing more is written (the text stays
// here); dispose saves the editor's latest text (the LaTeX editor's own debounce included), then destroys it.
/** A text file's copy beside it, never over another: "name (copy).ext", "name (copy 2).ext", ... */
async function keepFileCopy(path: string, text: string, signal?: AbortSignal): Promise<string> {
  const m = /^(.*?)(\.[^./]*)?$/.exec(path)!;
  for (let i = 1; ; i++) {
    const name = `${m[1]} (copy${i > 1 ? ` ${i}` : ""})${m[2] ?? ""}`;
    try {
      await workspace!.create(name, { content: text, ...(signal ? { signal } : {}) });
      return name;
    } catch (e) {
      if ((e as { code?: string }).code !== "exists" || i >= 50) throw e;
    }
  }
}
export type Released = { ok: true } | { ok: false; why: string };
type FileHost = { text: () => string; flush: () => Promise<void>; release: () => Promise<Released>; dispose: () => Promise<void>; download: () => { name: string; text: string; type: string } | null };
// (a code or text file's colours, as the code page's (web/code/tokens.ts): up to this many characters; plain above)
const FILE_COLOR_MAX = 256 * 1024;
export function mountFile(a: Artifact, box: HTMLElement, saved: HTMLElement): FileHost {
  const path = a.path!;
  // (✎ Edit / View, before the status: shown for a code or text file, below)
  const toggle = Object.assign(document.createElement("button"), { type: "button", className: "mode-toggle", hidden: true });
  saved.before(toggle);
  let alive = true;
  let open = true; // (this host's writer: closed at release, after which no write of its is admitted, ART-C4)
  let rev = -1; // (the revision the shown text is based on: known before anything is written)
  let fid: string | undefined; // (the file's identity: a write goes only to this file, never to another at its path, ART-C3)
  let text = a.body; // (the editor's text as last told)
  let savedText: string | null = null; // (the text the file has, as far as this host knows)
  let timer = 0;
  let inflight: Promise<void> = Promise.resolve();
  let stopped = false; // (a conflict or refusal: nothing more is written from here)
  let latest: () => string = () => text; // (the editor's current text, its unsent edits included)
  // (an editor may give the file's text in a form of its own: without its last line end, with \n for \r\n. `drawn`: the
  //  file's text as this one gives it, so one that's untouched is never taken for an edit; `asFile`: an edited text with
  //  the file's own line ends)
  let drawn: string | null = null, asFile = (t: string) => t;
  const drew = () => {
    const t = savedText ?? "", d = (drawn = latest()), end = t.startsWith(d) ? t.slice(d.length) : "";
    const crlf = !end && t !== d && t.replace(/\r\n/g, "\n") === d && !/(^|[^\r])\n/.test(t);
    asFile = crlf ? (x) => x.replace(/\r?\n/g, "\r\n") : /^(\r?\n)+$/.test(end) ? (x) => (/\n$/.test(x) ? x : x + end) : (x) => x;
  };
  /** The text as the file would have it: the file's own where nothing was edited. */
  const value = () => { const t = latest(); return t === drawn && savedText !== null ? savedText : asFile(t); };
  let destroyEditor: () => void = () => {};
  const say = (s: string) => alive && (saved.textContent = s);
  // (refused under the workspace's lock, where the write would happen, once this host's writer is closed)
  const admit = () => {
    if (!open) throw Object.assign(new Error("this file's pane was closed"), { code: "closed" });
  };
  const write = () => {
    clearTimeout(timer);
    const raw = latest(), now = value(); // (the text as it is now: what this write writes, whenever its turn comes)
    inflight = inflight.then(async () => {
      if (!open || stopped || rev < 0) return;
      // (nothing new to write: said as saved once the text shown is the file's, so no "Saving…" stays, #1617)
      if (now === savedText) return void (value() === savedText && guard === "open" && say("Saved"));
      try {
        const r = await workspace!.write(path, now, { base: rev, ...(fid ? { fid } : {}), admit });
        rev = r.rev;
        savedText = now;
        drawn = raw;
        if (guard === "open") say(value() === now ? "Saved" : "Saving…");
      } catch (e) {
        if (!open) return; // (closed meanwhile: refused by design)
        stopped = true;
        const code = (e as { code?: string }).code;
        say(code === "conflict" ? "Not saved: changed or replaced elsewhere since (your text stays here; reopen to see that version)" : `Not saved: ${(e as Error).message}`);
      }
    });
    return inflight;
  };
  const changed = (value: string) => {
    if (!alive) return;
    text = value;
    // (not over why a write failed (nothing more is written from here), nor over Closing…)
    if (!stopped && guard === "open") say("Saving…");
    clearTimeout(timer);
    timer = window.setTimeout(() => void write(), 700);
  };
  say("Loading…");
  const tex = /\.tex$/i.test(path);
  type Latex = { mountEditor?: (root: HTMLElement, o: { text: string; onChange?(t: string): void; layout?: "split" | "preview" }) => { getText(): string; destroy(): void } };
  const latexMod: Promise<Latex | null> = tex && __SB_LATEX__ ? import(/* @vite-ignore */ LATEX_URL).catch(() => null) : Promise.resolve(null);
  /** A file's content as text, or null: a data file's is its bytes, shown here only if they are UTF-8 text. */
  const textOf = (c: unknown): string | null => {
    if (typeof c === "string") return c;
    if (c instanceof Uint8Array) try { return new TextDecoder("utf-8", { fatal: true }).decode(c); } catch {}
    return null;
  };
  // (the next UI: changed elsewhere (another tab, an agent) while it's shown, and nothing typed here that the file hasn't:
  //  shown as it is now. With something typed, it stays as it is, and its write says so)
  let draw: ((t: string) => void) | null = null; // (the editor given another text; none: it can't be)
  let looking: Promise<void> | null = null, again = false;
  const clean = () => alive && open && !stopped && guard === "open" && rev >= 0 && value() === savedText;
  const look = () => {
    if (looking) { again = true; return; }
    looking = (async () => {
      do {
        again = false;
        await inflight;
        if (!draw || !clean()) return;
        const r = await workspace!.read(path);
        if (!clean() || (r.rev === rev && r.entry.kind === "file" && r.entry.fid === fid)) continue;
        const t = textOf(r.content);
        if (t === null) return;
        rev = r.rev;
        fid = r.entry.kind === "file" ? r.entry.fid : undefined;
        if (t === savedText) continue;
        text = savedText = t;
        draw(t);
        drew();
      } while (again);
    })().catch(() => {}).finally(() => { looking = null; });
  };
  const unwatch = uiNext() ? workspace!.watch(look) : () => {};
  // (the file as it is now: the agent may have written it again since this artifact)
  void Promise.all([workspace!.read(path), latexMod]).then(
    ([r, m]) => {
      if (!alive) return;
      const content = textOf(r.content);
      if (content === null) return say("(not a text file)");
      rev = r.rev;
      fid = r.entry.kind === "file" ? r.entry.fid : undefined;
      text = savedText = content;
      say("Saved");
      if (a.kind === "markdown") {
        const ed = new BlockEditor(text, { render: md, typeset: (el) => typeset(el), onChange: changed });
        ed.el.classList.add("doc");
        box.append(ed.el);
        latest = () => ed.value;
        draw = (t) => { ed.value = t; };
      } else if (m?.mountEditor) {
        const host = document.createElement("div");
        host.className = "tex-host";
        box.append(host);
        const ed = m.mountEditor(host, { text, onChange: changed, layout: "split" });
        latest = () => ed.getText();
        destroyEditor = () => ed.destroy();
      } else {
        // (code and text: in colour by its language, read only, with ✎ Edit to write in it here, the colours behind the
        //  text as it is typed; opened as the person last left this file, View by default, as the code page opens it
        //  (web/doc-mode.ts), #1618)
        const lang = langOf(path) ?? blockLang(text, /\.([^./]+)$/.exec(path)?.[1] ?? "");
        const paint = (el: HTMLElement, t: string) => (t.length <= FILE_COLOR_MAX ? drawTokens(el, tokensOf(t, lang)) : (el.textContent = t));
        const key = fid ? modeKey("file", fid) : null;
        let mode: DocMode = key ? modeOf(key) : "view";
        const view = Object.assign(document.createElement("pre"), { className: "code code-view" });
        const wrap = Object.assign(document.createElement("div"), { className: "code-wrap" });
        const hl = Object.assign(document.createElement("pre"), { className: "code code-hl" });
        hl.setAttribute("aria-hidden", "true");
        const ta = Object.assign(document.createElement("textarea"), { className: "code-edit", spellcheck: false, wrap: "off" });
        ta.setAttribute("aria-label", path);
        wrap.append(hl, ta);
        // (the colours end where the field's text does, short of its scrollbars, and scroll with it)
        const fit = () => {
          hl.style.right = `${ta.offsetWidth - ta.clientWidth}px`;
          hl.style.bottom = `${ta.offsetHeight - ta.clientHeight}px`;
          hl.scrollTop = ta.scrollTop;
          hl.scrollLeft = ta.scrollLeft;
        };
        ta.oninput = () => {
          paint(hl, ta.value + "\n");
          fit();
          changed(ta.value);
        };
        ta.onscroll = fit;
        // (and again when the field's size changes: a tab shown, full screen, the window)
        const resized = new ResizeObserver(fit);
        resized.observe(ta);
        // (let go with the editor, when the pane lets this file go)
        destroyEditor = () => resized.disconnect();
        const show = () => {
          // (its label says what it does: no aria-pressed beside it, which would say the opposite)
          toggle.textContent = mode === "edit" ? "View" : "✎ Edit";
          toggle.title = mode === "edit" ? "Back to reading it" : "Edit it here (saved as you type)";
          if (mode === "edit") {
            ta.value = text;
            paint(hl, text + "\n");
            box.replaceChildren(wrap);
            fit();
          } else {
            paint(view, text);
            box.replaceChildren(view);
          }
        };
        toggle.hidden = false;
        toggle.onclick = () => {
          // (not while the pane closes: its text is frozen then)
          if (guard !== "open") return;
          const same = latest() === drawn;
          mode = mode === "edit" ? "view" : "edit";
          if (key) rememberMode(key, mode);
          show();
          if (same) drew();
          if (mode === "edit") ta.focus();
        };
        latest = () => (mode === "edit" ? ta.value : text);
        draw = (t) => {
          if (mode !== "edit") return paint(view, t);
          const at = [ta.selectionStart, ta.selectionEnd];
          ta.value = t; ta.setSelectionRange(at[0], at[1]);
          paint(hl, t + "\n"); fit();
        };
        show();
      }
      drew();
    },
    () => {
      if (!alive) return;
      say("(not in this browser's workspace)");
      const pre = document.createElement("pre");
      pre.className = "code";
      pre.textContent = a.body;
      box.append(pre);
    },
  );
  const dispose = async () => {
    if (!alive) return;
    open = false;
    alive = false;
    unwatch();
    clearTimeout(timer);
    destroyEditor();
    destroyEditor = () => {};
  };
  // (no edits while it closes: the editor inert (no focus, no input) and read only, and it says so, ART-C2b/C4 r4)
  let guard: Guard = "open";
  let keptText: string | null = null; // (the text a failed close kept frozen, for Download a copy)
  // (gestures inside the editor stopped at its box, before the editor's own handlers, as the guard says)
  guardGestures(box, () => guard);
  const freeze = () => {
    guard = "closing";
    box.inert = true;
    for (const t of box.querySelectorAll<HTMLTextAreaElement>("textarea")) t.readOnly = true;
    say("Closing…");
  };
  let releasing: Promise<Released> | null = null; // (one release at a time)
  const doRelease = async (): Promise<Released> => {
    {
      if (!alive) return { ok: true };
      // (0) frozen first, before anything is awaited: the text kept below is the text shown
      freeze();
      // (1) the latest text, edits inside the editor's own debounce included, written: 3 s at most
      if (open && !stopped && rev >= 0 && value() !== savedText) await Promise.race([write(), new Promise((r) => setTimeout(r, 3000))]);
      // (2) then this host's writer is closed: a write still queued or waiting for the lock is refused where it would write
      open = false;
      clearTimeout(timer);
      // (3) text the file doesn't have is kept as a copy before the editor goes; if it can't be, the editor stays
      const now = value();
      if (rev >= 0 && now !== savedText) {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 5000);
        try {
          const name = await keepFileCopy(path, now, ctl.signal);
          toast(`${path}: your last changes weren't saved there; they were kept as ${name}.`, 8000);
        } catch (e) {
          const why = ctl.signal.aborted ? "the workspace is busy" : (e as Error).message;
          say("Not saved, nor kept as a copy");
          // (readable again: not inert, selectable and copyable by hand; still read only, BAC-8)
          keptText = now;
          guard = "kept";
          box.inert = false;
          return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${why}).` };
        } finally {
          clearTimeout(t);
        }
      }
      await dispose();
      return { ok: true };
    }
  };
  return {
    text: () => value(),
    flush: () => (alive && open && value() !== savedText ? write() : inflight),
    // (one at a time: a Close, a thread switch and a Try again share the one under way)
    release: () => (releasing ??= doRelease().finally(() => (releasing = null))),
    dispose,
    download: () => (keptText === null ? null : { name: path.split("/").pop()!.replace(/^(.*?)(\.[^.]*)?$/, "$1 (copy)$2"), text: keptText, type: "text/plain;charset=utf-8" }),
  };
}

// A .tex in the pane: the LaTeX editor's own page, /?tex=<fid>&latex=1&embed=1, in a frame of this site (its page's
// frame-ancestors 'self'): no header, Agent or pairing of its own there, the document alone by default. Made only when
// its tab is opened (mountHost), dropped with it. The pane asks it before closing, {t: "may-close", id}, and the
// editor's leave guard answers, its edit written or the person asked ({t: "may-close", id, ok}); only from that frame,
// of this very origin. The file is the editor's to write: nothing here writes it.
const TEX_CLOSE_MS = 30_000;
export function mountTexFrame(path: string, box: HTMLElement): FileHost {
  let alive = true;
  let frame: HTMLIFrameElement | null = null;
  let text = "";
  const host = document.createElement("div");
  host.className = "tex-host";
  box.append(host);
  void workspace!.stat(path).then(
    (e) => {
      if (!alive) return;
      if (!e || e.kind !== "file" || !e.fid) return void (host.textContent = "(not in this browser's workspace)");
      frame = document.createElement("iframe");
      frame.className = "tex-frame";
      frame.title = path.split("/").pop()!;
      frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fff";
      frame.src = "/?tex=" + encodeURIComponent(e.fid) + "&latex=1&embed=1";
      host.append(frame);
    },
    () => alive && (host.textContent = "(not in this browser's workspace)"),
  );
  // (Copy: the file as read at open; the editor in the frame has the latest)
  void workspace!.read(path).then((r) => { if (typeof r.content === "string") text = r.content; else if (r.content instanceof Uint8Array) text = new TextDecoder().decode(r.content); }, () => {});
  const mayClose = (): Promise<boolean> => new Promise((done) => {
    const w = frame?.contentWindow;
    // (no editor in the frame yet: nothing typed there to keep)
    if (!w || !frame?.contentDocument?.querySelector(".tex-page .tex-main")) return done(true);
    const id = crypto.randomUUID();
    const t = setTimeout(() => { removeEventListener("message", on); done(false); }, TEX_CLOSE_MS);
    const on = (e: MessageEvent) => {
      if (e.source !== w || e.origin !== location.origin || e.data?.t !== "may-close" || e.data.id !== id) return;
      clearTimeout(t);
      removeEventListener("message", on);
      done(e.data.ok === true);
    };
    addEventListener("message", on);
    w.postMessage({ t: "may-close", id }, location.origin);
  });
  const dispose = async () => {
    alive = false;
    frame?.remove();
    frame = null;
  };
  let releasing: Promise<Released> | null = null;
  return {
    text: () => (frame?.contentDocument?.querySelector<HTMLTextAreaElement>(".tex-src")?.value ?? text),
    flush: async () => {},
    release: () => (releasing ??= mayClose().then(async (ok): Promise<Released> => {
      if (!ok) return { ok: false, why: `${path}: the LaTeX editor didn't confirm it could close (its last edit isn't written yet, you chose to stay, or it didn't answer within 30 seconds).` };
      await dispose();
      return { ok: true };
    }).finally(() => (releasing = null))),
    dispose,
    download: () => null,
  };
}

