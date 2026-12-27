// The preview's chunks in the page (editor.ts): the list the worker's replies change, each chunk in a wrapper (.ch) of its
// own, its pieces (.pc) in it. What a reply changed is built out of sight a few milliseconds a frame, then put in place in
// one step, and what the person is reading stays where it is on the screen. Of a long document (over DRAW.all) only what is
// near the window is drawn: every other chunk is a box of about its height with its words in it, unseen but found by the
// browser's own find, drawn as it comes near, and made a box again when much else has been drawn since.
import type { Fresh } from "./preview-result";
import { applyChanges } from "./diff";
import { printing } from "./print";

declare const __SB_LATEX_TEST__: boolean | undefined;

export const PATCH_BUDGET = { items: 200, bytes: 512 * 1024, ms: 8 };
/** In UTF-8 bytes of HTML: a document up to `all` is drawn whole; of a longer one about `keep` stays drawn. */
export const DRAW = { all: 1.5 * 2 ** 20, keep: 6 * 2 ** 20 };

// (laid: its pieces have the heights they were laid out with; else they stand about as high as the renderer guessed)
type Chunk = Fresh & { el: HTMLElement; n: number; drawn: boolean; laid: boolean; in: boolean; old: Chunk | null };
type Diff = { from: number; drop: number; add: Fresh[] }[];

const el = (cls: string) => { const e = document.createElement("div"); e.className = cls; return e; };
// (a chunk hidden takes no room: the page's ".page .ch { display: block }" would show it, beside its replacement)
const hide = (w: HTMLElement, h: boolean) => { w.hidden = h; w.style.display = h ? "none" : ""; };
const R = (e: Element) => e.getBoundingClientRect();

// A placeholder has one text node. asWords folds spaces and omits MathML and SVG, so match a
// selection endpoint by its non-space character on the selected side of the boundary.
function keepSelection(cs: Chunk[]) {
  const s = getSelection();
  if (s?.type !== "Range") return;
  let changed = false;
  const range = s.getRangeAt(0);
  const point = (node: Node, off: number) => {
    const el = cs.find((c) => c.el.firstChild === node)?.el;
    if (!el) return (): [Node, number] => [node, off];
    changed = true;
    const end = node === range.endContainer && off === range.endOffset;
    let left = (node.textContent!.slice(0, off).match(/\S/g)?.length ?? 0) + (end ? 0 : 1);
    return (): [Node, number] => {
      if (!left) return [el, 0];
      const it = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n; (n = it.nextNode());) {
        if (n.parentElement?.closest("math,svg")) continue;
        for (const m of n.textContent!.matchAll(/\S/g)) if (--left === 0) return [n, m.index + (end ? 1 : 0)];
      }
      return [el, el.childNodes.length];
    };
  };
  const a = point(s.anchorNode!, s.anchorOffset), b = point(s.focusNode!, s.focusOffset);
  if (changed) return () => s.setBaseAndExtent(...a(), ...b());
}

const SIGN_CSS = `/* (a long document's first pages alone: what a reference to a later part is isn't known yet, not missing) */
.tex-page .tex-right[data-redraw="first"] .missing { color: inherit; font-weight: inherit; opacity: .5; }`;

export function drawnList(o: { right: HTMLElement; preview: HTMLElement;
  /** the page's one pass over the renderer's HTML (safe-preview.ts safePreviewHtml): nothing goes in without it */
  safe(html: string): string;
  /** more was drawn, or put away, with no change of the document */
  drew(): void }) {
  const { right, preview } = o;
  if (!document.getElementById("sb-tex-sign")) document.head.append(Object.assign(document.createElement("style"), { id: "sb-tex-sign", textContent: SIGN_CSS }));
  const limit = () => (typeof __SB_LATEX_TEST__ !== "undefined" && __SB_LATEX_TEST__ ? (globalThis as any).__sbTexDraw : 0) || DRAW;
  let list: Chunk[] = [], shown: Chunk[] = [];   // the last reply's chunks; those in the page now
  const of = new WeakMap<Element, Chunk>();
  let far = false, over = false, held = 0, seq = 0, scale = 1, real = 0, guess = 0;
  // (the patches' own longest step and swap, the most bytes parsed in one step, which stop ended each: preview.dataset)
  let stepMax = 0, swapMs = 0, bytesMax = 0;
  const stops = { items: 0, bytes: 0, ms: 0 };

  const chunk = (f: Fresh): Chunk => { const c = { ...f, el: el("ch"), n: f.bs.reduce((a, b) => a + b, 0), drawn: false, laid: false, in: false, old: null }; of.set(c.el, c); return c; };
  // (the renderer's HTML, checked once more as the preview's own markup before the page has it: safe-preview.ts)
  const utf8 = new TextDecoder(), html = (h: string | Uint8Array) => (typeof h === "string" ? h : utf8.decode(h));
  const piece = (h: string | Uint8Array) => { const p = el("pc"); p.innerHTML = o.safe(html(h)); return p; };
  const box = (c: Chunk, h: number) => {
    c.drawn = c.laid = false;
    c.el.style.cssText = `height:${Math.max(1, Math.round(h))}px;overflow:hidden;color:transparent;contain:strict;content-visibility:auto`;
    c.el.textContent = c.t;
    if (c.in) io.observe(c.el);
  };
  const drawn = (c: Chunk) => { c.drawn = true; io.unobserve(c.el); };
  // laid out now, contained as content-visibility's pieces are, then released with the height it has: a piece
  // content-visibility skips keeps that height, not the 600 px the page's CSS gives a new one (swap: about its own)
  const lay = (ps: HTMLElement[]) => { for (const p of ps) p.style.cssText = "content-visibility:visible;contain:content"; };
  const release = (ps: HTMLElement[]) => { const h = ps.map((p) => p.offsetHeight); ps.forEach((p, i) => { p.style.cssText = `contain-intrinsic-size:auto ${h[i]}px`; }); };
  const kids = (c: Chunk) => [...(c.el.children as HTMLCollectionOf<HTMLElement>)];
  const draw = (cs: Chunk[]) => {
    cs = cs.filter((c) => !c.drawn);
    const restore = keepSelection(cs);
    for (const c of cs) {
      c.el.replaceChildren(...c.ps.map(piece)); c.el.style.cssText = ""; drawn(c); lay(kids(c));
    }
    restore?.();
    // Measure every piece before changing any of their styles, so a print batch shares a layout.
    release(cs.flatMap(kids));
    for (const c of cs) c.laid = true;
    for (const c of cs) if (c.px) { real += c.el.offsetHeight; guess += c.px; }
    if (guess > 2000) scale = Math.min(3, Math.max(0.3, real / guess));
  };

  // ---- where the person is: the first chunk that begins in view keeps its place on the screen through `f` (none: the one
  // that fills the view), whatever `f` changes above it or in it
  const firstBelow = (y: number) => { let a = 0, b = shown.length; while (a < b) { const m = (a + b) >> 1; if (R(shown[m].el).top >= y) b = m; else a = m + 1; } return a; };
  const anchor = () => { const v = R(right), i = firstBelow(v.top); return i < shown.length && (R(shown[i].el).top < v.bottom || !i) ? i : i - 1; };
  const still = (f: () => void, to?: (c: Chunk) => Chunk | null) => {
    const c = shown[anchor()], y = c && R(c.el).top;
    f();
    const now = c && (to ? to(c) : c);
    if (now) right.scrollTop += R(now.el).top - y;
  };

  // (the page made narrower or wider, by a chat opened beside it or the comments' margin: every chunk's height is another, and
  // what was read last is kept where it was while it is laid out again, for half a second or till the person moves it)
  const width = () => preview.clientWidth, off = new AbortController();
  let read: { c: Chunk; y: number } | null = null, wide = width(), asked = false, keepTill = 0;
  const top = (c: Chunk) => R(c.el).top - R(right).top;
  const seen = () => { if (asked) return; asked = true; requestAnimationFrame(() => { asked = false; const c = width() === wide && performance.now() > keepTill && shown[anchor()]; if (c) read = { c, y: top(c) }; }); };
  right.addEventListener("scroll", seen, { passive: true, signal: off.signal });
  for (const e of ["wheel", "pointerdown", "touchstart", "keydown"]) right.addEventListener(e, () => { keepTill = 0; }, { passive: true, signal: off.signal });
  const keep = () => {
    if (over || performance.now() > keepTill) return;
    if (read?.c.in && right.scrollTop) { const d = top(read.c) - read.y; if (Math.abs(d) >= 1) right.scrollTop += d; }
    requestAnimationFrame(keep);
  };
  const resized = new ResizeObserver(() => {
    if (width() === wide || !width()) return;
    wide = width();
    const going = performance.now() < keepTill;
    keepTill = performance.now() + 500;
    if (!going) keep();
  });
  resized.observe(preview);

  // ---- drawn as it comes near: two screens before it is in view
  const want = new Set<Chunk>();
  let pumping = false;
  const io = new IntersectionObserver((es) => {
    for (const e of es) { const c = of.get(e.target); if (c && e.isIntersecting) want.add(c); else if (c) want.delete(c); }
    if (want.size) pump();
  }, { root: right, rootMargin: "200% 0px" });
  const pump = () => { if (!pumping) { pumping = true; requestAnimationFrame(tick); } };
  const tick = () => {
    pumping = false;
    if (over) return;
    const v = R(right), mid = (v.top + v.bottom) / 2, t0 = performance.now();
    const cs = [...want].filter((c) => c.in && !c.drawn).map((c) => { const r = R(c.el); return { c, d: Math.max(r.top - mid, mid - r.bottom, 0), seen: r.top < v.bottom && r.bottom > v.top }; }).sort((a, b) => a.d - b.d);
    want.clear();
    // (several at a time, laid out once: what is in view together, then as many as a frame has room for)
    still(() => {
      while (cs.length && performance.now() - t0 < PATCH_BUDGET.ms) {
        const some: Chunk[] = [];
        for (let n = 0; cs.length && n < (cs[0].seen ? PATCH_BUDGET.bytes : 2 ** 16);) { const { c } = cs.shift()!; some.push(c); n += c.n; }
        draw(some);
      }
    });
    for (const x of cs) want.add(x.c);
    if (want.size) pump();
    putAway();
    if (v.height) o.drew();
  };
  /** What must stay drawn: the person works in it, or has selected it. */
  const inUse = () => {
    const s = getSelection(), chosen = s?.type === "Range" ? s.getRangeAt(0) : null, focus = document.activeElement;
    return (c: Chunk) => c.el.contains(focus) || !!chosen?.intersectsNode(c.el) || !!c.el.querySelector(".sageinteract");
  };
  // (much drawn: what is farthest from the view is a box again, but never what the person has selected or works in)
  const putAway = () => {
    let bytes = shown.reduce((a, c) => a + (c.drawn ? c.n : 0), 0);
    if (!far || held || bytes <= limit().keep) return;
    const at = anchor(), used = inUse(), v = R(right), H = v.height * 3;
    // (where each is, how high, and what is selected, read before any is changed: each such question lays the page out
    //  again once something in it has changed)
    const cs = shown.map((c, i) => ({ c, d: Math.abs(i - at) })).filter((x) => x.c.drawn).sort((a, b) => b.d - a.d).map(({ c }) => ({ c, r: R(c.el), h: c.el.offsetHeight }));
    still(() => {
      for (const { c, r, h } of cs) {
        if (bytes <= limit().keep * 0.7) break;
        if (r.bottom > v.top - H && r.top < v.bottom + H) break;
        if (used(c)) continue;
        bytes -= c.n; box(c, h);
      }
    });
  };

  // ---- a reply: the list changed, then the page from the list it shows to the new one
  /** The changes `diff` makes to the last reply's list (`base` null: all of it is here). `all`: drawn whole whatever its size. */
  const change = (diff: Diff, base: number | null, all: boolean) => {
    const was = base === null ? [] : list, gone = base === null ? list : null;
    // (a new chunk stands for the one it replaces: about as high, and in its place on the screen)
    const add = diff.map((d) => ({ from: d.from, drop: d.drop, add: d.add.map((f, k) => {
      const c = chunk(f), w = gone ? gone[k] : k < d.drop ? was[d.from + k] : null;
      c.old = w ? (w.in ? w : w.old) : null;
      return c;
    }) }));
    list = applyChanges(was, add, (c) => c);
    far = !all && list.reduce((a, c) => a + c.n, 0) > limit().all;
  };
  /** The page brought to the list as it is now; `done` once it is there (not when a newer one overtook this). */
  const patch = (done: () => void) => {
    const mine = ++seq, next = list, stays = new Set(next);
    // the new ones to have drawn before they're put in place: all, or those that will be in view and a screen around it
    let todo = next.filter((c) => !c.drawn);
    if (far && !held) {
      const at = new Map(next.map((c, i) => [c, i]));
      let i = shown.length ? anchor() : 0, back = 0;
      while (i >= 0 && shown[i] && !at.has(shown[i])) { i--; back++; }
      const c0 = Math.min(next.length - 1, i >= 0 && shown[i] ? at.get(shown[i])! + back : back), H = right.clientHeight || 1000;
      const tall = (c: Chunk) => (c.in ? c.el.offsetHeight : c.old?.in ? c.old.el.offsetHeight : c.px * scale);
      const near = new Set<Chunk>();
      for (let k = c0, h = 0; k >= 0 && h < H; k--) { near.add(next[k]); if (k < c0) h += tall(next[k]); }
      for (let k = c0 + 1, h = 0; k < next.length && h < 2 * H; k++) { near.add(next[k]); h += tall(next[k]); }
      todo = todo.filter((c) => !c.in && near.has(c));
    }
    let g = 0;
    const step = () => {
      if (mine !== seq || over) return;
      const t0 = performance.now(); let count = 0, n = 0;
      const pause = (why: keyof typeof stops) => { stops[why]++; stepMax = Math.max(stepMax, performance.now() - t0); bytesMax = Math.max(bytesMax, n); requestAnimationFrame(step); };
      for (; g < todo.length; g++) {
        const c = todo[g];
        // (one already in the page, a box: drawn there)
        if (c.in) { still(() => draw([c])); continue; }
        for (let k = c.el.childElementCount; k < c.ps.length; k++) {
          const b = c.bs[k];
          if (count >= PATCH_BUDGET.items) return pause("items");
          if (n + b > PATCH_BUDGET.bytes && count) return pause("bytes");
          if (performance.now() - t0 > PATCH_BUDGET.ms) return pause("ms");
          c.el.append(piece(c.ps[k])); count++; n += b;
        }
        if (!c.drawn) drawn(c);
      }
      stepMax = Math.max(stepMax, performance.now() - t0); bytesMax = Math.max(bytesMax, n);
      swap(next, stays);
      done();
    };
    step();
  };
  // all that has to be drawn is: put in place in one step (the old hidden, the new put in: nothing parsed), never two
  // versions of a chunk at once; the old are taken out afterwards, a few milliseconds a frame, never seen with the new
  const swap = (next: Chunk[], stays: Set<Chunk>) => {
    const t = performance.now(), was = shown, old = was.filter((c) => !stays.has(c)), v = R(right);
    const near = new Set(old.filter((c) => { const r = R(c.el); return r.bottom > v.top - v.height && r.top < v.bottom + v.height; }));
    const now: HTMLElement[] = [], used = inUse();
    const fit = (c: Chunk) => { c.laid = true; lay(kids(c)); now.push(...kids(c)); };
    // (a long document's first pages were drawn before it was known to be long: those near the view get the heights they
    //  have, the rest are boxes again, drawn as they come near. Else each would change its height once it is in view)
    const guessed = far ? next.filter((c) => c.in && c.drawn && !c.laid).map((c) => { const r = R(c.el); return { c, stay: !!held || (r.bottom > v.top - 2 * v.height && r.top < v.bottom + 2 * v.height) || used(c) }; }) : [];
    still(() => {
      for (const { c, stay } of guessed) if (stay) fit(c); else box(c, c.px * scale);
      const tall = new Map(old.map((c) => [c, c.el.offsetHeight]));
      for (const c of old) { hide(c.el, true); io.unobserve(c.el); c.in = false; }
      for (let i = next.length - 1, before: HTMLElement | null = null; i >= 0; before = next[i--].el) {
        const c = next[i];
        if (c.in) continue;
        if (!c.drawn) box(c, (c.old && tall.get(c.old)) || c.px * scale);
        else if (far || (c.old && near.has(c.old))) fit(c);
        else { const ps = kids(c); for (const p of ps) p.style.cssText = `contain-intrinsic-size:auto ${Math.max(1, Math.round(c.px * scale / ps.length))}px`; }
        preview.insertBefore(c.el, before);
        c.in = true;
        if (!c.drawn) io.observe(c.el);
      }
      shown = next;
      if (far) release(now.splice(0));
    }, (a) => {
      if (stays.has(a)) return a;
      const i = next.findIndex((c) => c.old === a);
      if (i >= 0) return next[i];
      // (gone with nothing in its place: what came after it)
      return was.slice(was.indexOf(a) + 1).find((c) => stays.has(c)) ?? null;
    });
    if (now.length) requestAnimationFrame(() => release(now));
    // Replacing the paragraph being read needn't cause a scroll. Keep the resize
    // observer's place attached to its replacement even when no scroll event follows.
    for (const c of next) {
      if (read && c.old === read.c) read.c = c;
      c.old = null;
    }
    if (read && !read.c.in) { read = null; seen(); }
    // (a piece at a time: a large chunk's whole subtree is never torn down in one task)
    const drop = () => {
      const c = old[old.length - 1];
      if (!c) return;
      const t1 = performance.now();
      while (c.el.lastChild && performance.now() - t1 < PATCH_BUDGET.ms) c.el.lastChild.remove();
      if (!c.el.lastChild) { c.el.remove(); old.pop(); }
      requestAnimationFrame(drop);
    };
    requestAnimationFrame(drop);
    swapMs = Math.max(swapMs, performance.now() - t);
    Object.assign(preview.dataset, { patchMaxMs: String(Math.round(stepMax)), swapMaxMs: String(Math.round(swapMs)), stepBytesMax: String(bytesMax), stops: JSON.stringify(stops) });
  };

  /** All of it drawn, and kept so until the function given back is called: for what reads or prints the whole document.
   *  `now`: in one go; else a few milliseconds a frame. */
  const whole = async (now = false): Promise<() => void> => {
    held++;
    for (let k = 0, t = performance.now(); k < shown.length;) {
      const batch: Chunk[] = [];
      let bytes = 0;
      while (k < shown.length) {
        const c = shown[k++];
        if (c.drawn) continue;
        batch.push(c); bytes += c.n;
        if (!now && (batch.length >= PATCH_BUDGET.items || bytes >= PATCH_BUDGET.bytes)) break;
      }
      if (batch.length) still(() => draw(batch));
      if (!now && performance.now() - t > 30) { await new Promise((r) => setTimeout(r)); t = performance.now(); if (over) break; }
    }
    let done = false;
    return () => { if (!done) { done = true; held--; putAway(); } };
  };

  return {
    change, patch,
    els: () => shown.map((c) => c.el),
    /** whether only a part of it is drawn */
    long: () => far,
    indexOf: (e: Element | null) => { const c = e && of.get(e); return c ? shown.indexOf(c) : -1; },
    /** the k-th chunk's wrapper, drawn */
    at: (k: number): HTMLElement | undefined => { const c = shown[k]; if (c && !c.drawn) { still(() => draw([c])); o.drew(); } return c?.el; },
    /** the element with an id (the renderer's own: letters, digits, "-" and "_"), drawn */
    find: (id: string): HTMLElement | null => {
      const is = `id="${id}"`;
      for (const c of shown) if (c.ps.some((h) => html(h).includes(is))) { if (!c.drawn) { still(() => draw([c])); o.drew(); } const e = c.el.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`); if (e) return e; }
      return null;
    },
    whole, ...printing(whole, () => far),
    stop: () => { over = true; io.disconnect(); resized.disconnect(); off.abort(); },
  };
}

export { namedFiles, namesIn } from "./named";
