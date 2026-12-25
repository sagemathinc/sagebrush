// A window of the Agents page's next UI over the person's computers (activity/view.ts): a dialog drawn from what is known
// now, whenever that changed. What the person is at stays as it is through that: the button pressed (its click comes
// first), the caret, how far each part was scrolled. Its words are text, never markup. And the small words such windows
// say times and counts in.
import { loadRemotePicture } from "../../safe-html";
import css from "./window.css" with { type: "text" };

export type Kid = Node | string | null | undefined | false;
export type Props = Record<string, unknown>;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, props: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(props)) if (v === undefined || v === null) continue; else if (k.includes("-") || k === "role") e.setAttribute(k, String(v)); else (e as any)[k] = v;
  e.append(...kids.filter((x): x is Node | string => x !== null && x !== undefined && x !== false));
  return e;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
export const span = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "under a minute" : m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`; };
export const ago = (at: number) => (Date.now() - at < 60_000 ? "just now" : `${span(Date.now() - at)} ago`);
export const when = (at: number) => new Date(at).toLocaleString("en-US", { ...(new Date(at).toDateString() === new Date().toDateString() ? {} : { weekday: "short", month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" });
export const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What doesn't show in a text, as the computer counts it (host/src/checks/checks.ts); and the two line separators, which
 *  end a comment in JavaScript and show as nothing here. */
export const HIDDEN_SRC = "\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\p{Cf}\\u{E0000}-\\u{E007F}\\uFE00-\\uFE0F\\u{E0100}-\\u{E01EF}\\u180B-\\u180F\\u034F\\u115F\\u1160\\u3164\\uFFA0\\u2800";
export const HIDDEN = new RegExp(`[${HIDDEN_SRC}\\u2028\\u2029]`, "gu");
/** A text's parts: as it is, or a character that doesn't show, by its name. */
export function written(text: string): { text: string; hidden?: true }[] {
  const out: { text: string; hidden?: true }[] = [];
  let at = 0;
  for (const m of text.matchAll(HIDDEN)) {
    // (a line's end as Windows writes it)
    if (m[0] === "\r" && text[m.index! + 1] === "\n") continue;
    if (m.index! > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: `U+${m[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`, hidden: true });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
/** A text shown whole, in its parts (each with its class): what doesn't show in it marked by its name. */
export const whole = (parts: [string, string][]): Node[] => parts.flatMap(([cls, t]) => written(t).map((w) => (w.hidden ? el("mark", "", { title: "A character that doesn't show" }, w.text) : el("span", cls, {}, w.text))));

/** An element that is on the page and in the next drawing too, never taken off between them: taken off, it would lose its
 *  focus and whatever hangs on that. It stands in for the element in what body() gives. */
const standIns = new WeakMap<Element, HTMLElement>();
export function stays(e: HTMLElement): HTMLElement {
  if (!e.isConnected) return e;
  const x = el("div", "", { "data-stays": "" });
  standIns.set(x, e);
  return x;
}
/** `box` gets what is in `next`; around an element that stays, what holds it stays too, with the new one's attributes and
 *  the new things beside it. */
function fill(box: HTMLElement, next: DocumentFragment) {
  const x = next.querySelector("[data-stays]"), e = x && standIns.get(x), was: Element[] = [], now: Element[] = [];
  if (x && e) {
    for (let p: Element | null = e; p && p !== box; p = p.parentElement) was.push(p);
    for (let p: Element | null = x; p; p = p.parentElement) now.push(p);
    if (!box.contains(e) || was.length !== now.length || was.some((p, i) => i > 0 && p.tagName !== now[i].tagName)) x.replaceWith(e);
    else {
      for (const [i, p] of was.entries()) {
        for (const y of [...p.parentNode!.childNodes]) if (y !== p) y.remove();
        const l = [...now[i].parentNode!.childNodes], at = l.indexOf(now[i]);
        p.before(...l.slice(0, at)); p.after(...l.slice(at + 1));
        if (i) { for (const a of [...p.attributes]) if (!now[i].hasAttribute(a.name)) p.removeAttribute(a.name); for (const a of now[i].attributes) p.setAttribute(a.name, a.value); }
      }
      return;
    }
  }
  box.replaceChildren(next);
}

export type WindowOptions = {
  label: string;
  /** all that is drawn now, in one string: it's drawn again when that is another one */
  sig: () => string;
  title: () => Kid[];
  body: () => Kid[];
  /** what was last said, at its foot; read out */
  said: () => string;
  /** something in it is pressed: true when that alone changes what's drawn (a menu left) */
  press?: (target: Element) => boolean;
  /** Escape: true when something in the window took it (the window stays) */
  escape?: () => boolean;
  /** drawn; `was`: the key of what had the caret before */
  drawn?: (was: string | undefined) => void;
  closed: () => void;
};
/** A window: what can be pressed or typed in has a data-key of its own, what scrolls a data-scroll. */
export function makeWindow(o: WindowOptions) {
  if (!document.getElementById("window-css")) document.head.append(el("style", "", { id: "window-css" }, css));
  let d: HTMLDialogElement | null = null, pressed = false, composing = false, owed = false, was = "", after: (() => void)[] = [];
  /** (what an input method composes is in now, or lost) */
  const composed = () => { composing = false; for (const f of after.splice(0)) f(); };
  const close = () => d?.close();
  function draw() {
    if (!d) return;
    if (pressed || composing) { owed = true; return; }
    const now = o.sig();
    if (now === was) return;
    was = now;
    const body = d.querySelector<HTMLElement>(".win-body")!, focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".win [data-key]"), key = focus?.dataset.key, typed = focus instanceof HTMLInputElement || focus instanceof HTMLTextAreaElement ? [focus.selectionStart, focus.selectionEnd] as const : null;
    const scrolls = new Map([...body.querySelectorAll<HTMLElement>("[data-scroll]")].map((e) => [e.dataset.scroll!, e.scrollTop])), y = body.scrollTop, some = (k: Kid): k is Node | string => !!k;
    d.querySelector(".win-title")!.replaceChildren(...o.title().filter(some));
    const next = document.createDocumentFragment();
    next.append(...o.body().filter(some));
    fill(body, next);
    const said = d.querySelector(".win-said")!, words = o.said();
    if (said.textContent !== words) said.textContent = words;
    for (const e of body.querySelectorAll<HTMLElement>("[data-scroll]")) e.scrollTop = scrolls.get(e.dataset.scroll!) ?? 0;
    body.scrollTop = y;
    if (key && !document.activeElement?.closest(".win [data-key]")) {
      const e = d.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
      e?.focus({ preventScroll: true });
      if (typed && (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement)) try { e.setSelectionRange(...typed); } catch {}
    }
    o.drawn?.(key);
  }
  function open() {
    was = "";
    if (!d) {
      const x = el("button", "win-x", { type: "button", "data-key": "close", "aria-label": "Close" }, "✕");
      x.onclick = close;
      const me = (d = el("dialog", "win", { "aria-label": o.label }, el("div", "win-top", {}, el("h3", "win-title"), x), el("div", "win-body"), el("div", "win-said", { role: "status" })));
      const later = () => { if (owed && !pressed && !composing) { owed = false; setTimeout(draw); } };
      const up = () => { if (!pressed) return; pressed = false; later(); };
      // (an input method at work in a box: drawn once what it composes is in)
      me.addEventListener("compositionstart", () => { composing = true; });
      me.addEventListener("compositionend", () => { composed(); later(); });
      me.addEventListener("pointerdown", (e) => { pressed = true; if (o.press?.(e.target as Element)) owed = true; });
      addEventListener("pointerup", up); addEventListener("pointercancel", up);
      // (a picture of another site in Markdown there: its button loads it)
      me.addEventListener("click", loadRemotePicture, true);
      me.addEventListener("cancel", (e) => { if (o.escape?.()) { e.preventDefault(); draw(); } });
      // (a click outside it closes it; one that began in it, words being selected, doesn't)
      let outside = false;
      const out = (e: MouseEvent) => { const r = me.getBoundingClientRect(); return e.target === me && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
      me.addEventListener("pointerdown", (e) => { outside = out(e); });
      me.addEventListener("click", (e) => { if (outside && out(e)) close(); });
      me.addEventListener("close", () => { removeEventListener("pointerup", up); removeEventListener("pointercancel", up); me.remove(); if (d === me) d = null; pressed = owed = false; o.closed(); composed(); });
      document.body.append(me);
      me.showModal();
    }
    draw();
  }
  return { open, close, draw, /** once an input method that is at work in it is done */ quiet: () => (composing ? new Promise<void>((r) => { after.push(r); }) : Promise.resolve()), get shown() { return !!d; }, find: <E extends HTMLElement = HTMLElement>(q: string) => d?.querySelector<E>(q) ?? null, top: () => d?.querySelector(".win-body")?.scrollTo(0, 0) };
}
