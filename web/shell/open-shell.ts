// ⋯ ▸ Terminal (plan-bash-shell r8c E5, step 6): a bash shell on this browser's workspace's files, in a bottom dock,
// one for both pages that offer it from a notebook's ⋯ menu: the notebook page (index.html) and the Agents page's
// notebooks that run in this browser (agents/notebook-chrome.ts). As index.html's.
// The shell's set: the build's own (shell/preview-set.json), else the site's latest (pkgset/latest.json); one shell per
// page tab, made at the first open, its folder and commands kept in the workspace (term-keep.ts) and given back.
import { termKeep } from "./term-keep.ts";

/** The shell's package set: the build's own, else the site's latest (relative to `base`: the page's, by default). */
export async function shellSet(base?: string): Promise<string | null> {
  for (const f of ["shell/preview-set.json", "pkgset/latest.json"]) {
    const url = base ? new URL(f, base).href : f;
    try {
      const r = await fetch(url, { cache: "no-store", redirect: "error" });
      if (!r.ok) continue;
      const j = await r.json();
      const S = j?.S ?? j?.id ?? (typeof j === "string" ? j : null);
      if (typeof S === "string" && /^[0-9a-f]{64}$/.test(S)) return S;
    } catch {}
  }
  return null;
}

/**
 * The Terminal: toggle() opens it (made the first time, on the workspace `ws()` gives) or hides it again. `place(root)`
 * puts its panel in the page; `open(path)` and `here()` are its open and ps commands' (index.html's); `say(text)` the
 * page's word when it can't open. `opened(term)`, `ended()` and `toggled(term)`: the page's own after each.
 */
export function shellTerminal(o: {
  ws(): Promise<any>; tab: string; open(path: string): Promise<string>; here(): Promise<object[]>;
  place(root: HTMLElement): void; say(text: string): void;
  opened?(term: any): void; ended?(): void; toggled?(term: any): void;
  /** where the site's files are (the shell's set, its module and engine): the page's directory by default */
  base?: string;
}) {
  let term: any = null, clearing: Promise<unknown> = Promise.resolve();
  async function toggle() {
    if (!term) {
      const w = await o.ws();
      if (!w) { o.say("the terminal needs this browser's workspace, which isn't open"); return; }
      const S = await shellSet(o.base);
      if (!S) { o.say("the terminal: this site has no shell package set"); return; }
      // (the module, from this page's directory: a variable, so the bundler leaves it to the browser)
      const mod = o.base ? new URL("shell/terminal.js", o.base).href : "./shell/terminal.js";
      let openTerminal: any;
      try { ({ openTerminal } = await import(/* @vite-ignore */ mod)); } catch (e) { o.say("the terminal didn't load: " + ((e as Error)?.message ?? e)); return; }
      if (term) return void term.toggle();
      // (H9: the folder and commands this workspace's Terminal kept, given back, and kept again as commands end)
      // (an End session's clear finished first, and none since what was read: never cleared commands in the new Terminal;
      //  an End meanwhile (another Open's Terminal, ended) makes a new clear, so what was read is read again after it)
      let keep: any, was: Promise<unknown>;
      do {
        await (was = clearing);
        keep = await termKeep(w);
        if (term) return void term.toggle();
      } while (was !== clearing);
      term = openTerminal({ ws: w, S, open: o.open, here: o.here, tab: o.tab, ...(o.base ? { base: o.base } : {}) });
      o.place(term.root);
      keep.attach(term);
      term.onEnd = () => {
        term = null;
        o.ended?.();
        clearing = keep.clear().then((ok: boolean) => { if (!ok) o.say("The commands kept in this browser couldn't be cleared"); });
      };
      o.opened?.(term);
    }
    term.toggle();
    o.toggled?.(term);
  }
  return { toggle, get term() { return term; }, endAsk: () => term?.endAsk() };
}
