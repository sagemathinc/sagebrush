// A color picker: a square of saturation and brightness, a hue strip, the color typed (hex, a CSS name, rgb(),
// hsl()) or as red, green and blue, the screen's eyedropper where the browser has one, a palette and the colors used
// lately. One popover, shared: a notebook's ColorPicker widget (web/notebook/notebook.js) and a board's pen
// (web/board/pen.ts) open it. It lives in <body>, placed by the button that opened it, and styles itself
// (color-picker.css, from the page's --bg, --fg, --line, --cell and --accent where the page sets them).
//
// openColorPicker() calls `input` while the color changes (a drag, a key, a field typed), and `change` when a choice
// is made (the drag ends, a swatch or the eyedropper, Enter in a field); Esc puts back the color it opened with.
// Colors come out as #rrggbb.

import css from "./color-picker.css" with { type: "text" };

export interface Rgb { r: number; g: number; b: number }
export interface Hsv { h: number; s: number; v: number }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const hex2 = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
export const toHex = ({ r, g, b }: Rgb) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/** HSV (h in degrees, s and v in 0..1) as RGB in 0..255. */
export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return { r: f(5) * 255, g: f(3) * 255, b: f(1) * 255 };
}

/** RGB in 0..255 as HSV; a gray keeps `hue` (the hue it had: a gray has none of its own). */
export function rgbToHsv({ r, g, b }: Rgb, hue = 0): Hsv {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = hue;
  if (d > 0) {
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
}

let probe: CanvasRenderingContext2D | null | undefined;
/** A CSS color the browser knows by name (or any other CSS form), as it computes it; null: not a color. */
function named(s: string): string | null {
  if (probe === undefined) {
    try { probe = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d"); } catch { probe = null; }
  }
  if (!probe) return null;
  // (an unknown color leaves fillStyle as it was: set from two different colors, a real one gives the same)
  probe.fillStyle = "#000000"; probe.fillStyle = s; const a = String(probe.fillStyle);
  probe.fillStyle = "#ffffff"; probe.fillStyle = s; const b = String(probe.fillStyle);
  return a === b ? a : null;
}

/** A CSS color (#rgb, #rrggbb, with or without alpha, rgb()/rgba(), hsl()/hsla(), a name) as RGB; null: not one.
 *  Alpha is dropped: the picker's colors are opaque. */
export function parseColor(input: string): Rgb | null {
  const s = String(input ?? "").trim().toLowerCase();
  if (!s) return null;
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) {
    const x = m[1].length <= 4 ? [...m[1]].map((c) => c + c).join("") : m[1];
    return { r: parseInt(x.slice(0, 2), 16), g: parseInt(x.slice(2, 4), 16), b: parseInt(x.slice(4, 6), 16) };
  }
  const num = (t: string, scale: number) => (t.endsWith("%") ? (parseFloat(t) / 100) * scale : parseFloat(t));
  m = /^rgba?\(\s*([^)]*)\)$/.exec(s);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3 || p.slice(0, 3).some((t) => !/^-?[\d.]+%?$/.test(t))) return null;
    const [r, g, b] = p.slice(0, 3).map((t) => clamp(num(t, 255), 0, 255));
    return { r, g, b };
  }
  m = /^hsla?\(\s*([^)]*)\)$/.exec(s);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3 || !/^-?[\d.]+(deg)?$/.test(p[0]) || !/^[\d.]+%$/.test(p[1]) || !/^[\d.]+%$/.test(p[2])) return null;
    return hslToRgb(((parseFloat(p[0]) % 360) + 360) % 360, clamp(parseFloat(p[1]) / 100, 0, 1), clamp(parseFloat(p[2]) / 100, 0, 1));
  }
  if (!/^[a-z]+$/.test(s)) return null;
  const n = named(s);
  return n ? parseColor(n) : null;
}

/** The palette: twelve hues, each strong and light, and grays. */
export const SWATCHES: string[] = [
  "#d32f2f", "#e8590c", "#f59f00", "#fab005", "#82c91e", "#2f9e44", "#0ca678", "#1098ad", "#1c7ed6", "#4263eb", "#7048e8", "#ae3ec9",
  "#ffa8a8", "#ffc078", "#ffe066", "#fff3bf", "#d8f5a2", "#b2f2bb", "#96f2d7", "#99e9f2", "#a5d8ff", "#bac8ff", "#d0bfff", "#eebefa",
  "#000000", "#343a40", "#495057", "#868e96", "#adb5bd", "#dee2e6", "#f1f3f5", "#ffffff",
];

const RECENT_KEY = "sagebrush-recent-colors";
const RECENT_MAX = 10;
export function recentColors(): string[] {
  try {
    const r = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(r) ? r.filter((c) => typeof c === "string" && /^#[0-9a-f]{6}$/.test(c)).slice(0, RECENT_MAX) : [];
  } catch { return []; }
}
function remember(c: string) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([c, ...recentColors().filter((x) => x !== c)].slice(0, RECENT_MAX))); } catch {}
}

let styled = false;
function style() {
  if (styled || typeof document === "undefined") return;
  styled = true;
  const s = document.createElement("style");
  s.dataset.sbcp = "";
  s.textContent = css;
  document.head.append(s);
}

export interface PickerOptions {
  /** the button it is placed by; the focus goes back to it when it closes */
  anchor: HTMLElement;
  /** the color it opens with (any CSS color; black if it isn't one) */
  value: string;
  /** what it is for, read out (e.g. "Pick a color") */
  label?: string;
  /** colors offered first (e.g. a board's pen colors), before the palette */
  swatches?: string[];
  input?: (hex: string) => void;
  change?: (hex: string) => void;
  /** `reverted`: closed with Esc (the color put back), not with a choice kept */
  close?: (hex: string, reverted: boolean) => void;
}

export interface Picker { el: HTMLElement; anchor: HTMLElement; value(): string; set(c: string): void; /** shown without telling input or change: the owner's own correction */ quiet(c: string): void; close(): void }

// (the eyedropper's icon, built as elements: no markup from strings)
function eyeIcon(): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of [["viewBox", "0 0 24 24"], ["width", "18"], ["height", "18"], ["aria-hidden", "true"]]) svg.setAttribute(k, v);
  const path = svg.appendChild(document.createElementNS(NS, "path"));
  for (const [k, v] of [["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["d", "M14.5 4.5l5 5M17 2.5a2.1 2.1 0 0 1 3 3l-2.5 2.5-3-3zM15 6.5l-9.5 9.5-1 4 4-1L18 9.5"]]) path.setAttribute(k, v);
  return svg;
}

let open: Picker | null = null;
/** The picker open now, if one is. */
export const openPicker = () => open;
/** Close the open picker if the element it was opened by is inside `node` (its owner redrawn or removed: a widget's
 * control redrawn by Python's correction, a notebook output cleared), keeping what was chosen. */
export function closePickerWithin(node: Node) { if (open && node.contains(open.anchor)) open.close(); }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", props: Record<string, unknown> = {}) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return Object.assign(e, props);
};

/** Open the picker by `o.anchor` (closing one open elsewhere). */
export function openColorPicker(o: PickerOptions): Picker {
  style();
  open?.close();
  const start = toHex(parseColor(o.value) ?? { r: 0, g: 0, b: 0 });
  let hsv = rgbToHsv(parseColor(start)!);
  let last = start;
  const root = el("div", "sbcp");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", o.label ? `Color: ${o.label}` : "Color");
  // (saturation left to right, brightness bottom to top, of the hue chosen below)
  const sv = root.appendChild(el("div", "sbcp-sv", { tabIndex: 0 }));
  sv.setAttribute("role", "slider");
  sv.setAttribute("aria-label", "Saturation and brightness (arrow keys; Shift moves further)");
  sv.setAttribute("aria-valuemin", "0");
  sv.setAttribute("aria-valuemax", "100");
  const knob = sv.appendChild(el("div", "sbcp-knob"));
  const row = root.appendChild(el("div", "sbcp-row"));
  const Eye = (globalThis as any).EyeDropper;
  const eye = Eye ? row.appendChild(el("button", "sbcp-eye", { type: "button", title: "Pick a color from the screen" })) : null;
  if (eye) { eye.setAttribute("aria-label", "Pick a color from the screen"); eye.append(eyeIcon()); }
  const preview = row.appendChild(el("div", "sbcp-preview"));
  const was = preview.appendChild(el("button", "sbcp-was", { type: "button", title: "The color before: click to put it back" }));
  was.setAttribute("aria-label", `Put back ${start}`);
  was.style.background = start;
  const now = preview.appendChild(el("span", "sbcp-now"));
  const hue = row.appendChild(el("input", "sbcp-hue", { type: "range", min: "0", max: "359", step: "1" }));
  hue.setAttribute("aria-label", "Hue");
  const fields = root.appendChild(el("div", "sbcp-fields"));
  const field = (cls: string, label: string, props: Record<string, unknown>) => {
    const l = fields.appendChild(el("label", "sbcp-f " + cls));
    const i = l.appendChild(el("input", "", { spellcheck: false, autocomplete: "off", ...props }));
    l.appendChild(el("span", "", { textContent: label }));
    return i;
  };
  const hex = field("sbcp-hexf", "Hex or name", { type: "text" });
  const rgbIn = (["R", "G", "B"] as const).map((n) => field("sbcp-n", n, { type: "number", min: "0", max: "255", step: "1", inputMode: "numeric" }));
  rgbIn.forEach((i, k) => i.setAttribute("aria-label", ["Red", "Green", "Blue"][k]));
  const sw = (title: string, list: string[]) => {
    if (!list.length) return;
    const g = root.appendChild(el("div", "sbcp-sw"));
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", title);
    if (title === "Recent") g.appendChild(el("span", "sbcp-swl", { textContent: "Recent" }));
    for (const c of list) {
      const b = g.appendChild(el("button", "sbcp-s", { type: "button", title: c }));
      b.setAttribute("aria-label", c);
      b.dataset.color = c;
      b.style.background = c;
      b.onclick = () => { set(c); commit(); };
    }
  };
  const offered = [...new Set((o.swatches ?? []).map((c) => parseColor(c)).filter(Boolean).map((c) => toHex(c!)))];
  sw("Colors", [...offered, ...SWATCHES.filter((c) => !offered.includes(c))]);
  sw("Recent", recentColors());

  const rgb = () => hsvToRgb(hsv);
  const value = () => toHex(rgb());
  // (draw it all from hsv; `skip`: the field being typed in, left as typed)
  const paint = (skip?: HTMLInputElement) => {
    const c = rgb(), x = toHex(c);
    sv.style.setProperty("--hue", `hsl(${hsv.h} 100% 50%)`);
    knob.style.left = `${hsv.s * 100}%`;
    knob.style.top = `${(1 - hsv.v) * 100}%`;
    knob.style.background = x;
    sv.setAttribute("aria-valuetext", `saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%, ${x}`);
    sv.setAttribute("aria-valuenow", String(Math.round(hsv.v * 100)));
    if (skip !== hue) hue.value = String(Math.round(hsv.h) % 360);
    hue.setAttribute("aria-valuetext", `${Math.round(hsv.h)} degrees`);
    root.style.setProperty("--hue", `hsl(${hsv.h} 100% 50%)`);
    now.style.background = x;
    if (skip !== hex) hex.value = x;
    [c.r, c.g, c.b].forEach((n, k) => { if (skip !== rgbIn[k]) rgbIn[k].value = String(Math.round(n)); });
  };
  const changed = (skip?: HTMLInputElement) => {
    paint(skip);
    const x = value();
    if (x !== last) { last = x; o.input?.(x); }
  };
  let committed = start;
  const commit = () => { const x = value(); if (x !== committed) { committed = x; o.change?.(x); } };
  const set = (c: string) => { const p = parseColor(c); if (p) { hsv = rgbToHsv(p, hsv.h); changed(); } };

  // the square: a drag (the pointer captured), or arrow keys
  const fromPointer = (e: PointerEvent) => {
    const r = sv.getBoundingClientRect();
    hsv = { h: hsv.h, s: clamp((e.clientX - r.left) / r.width, 0, 1), v: clamp(1 - (e.clientY - r.top) / r.height, 0, 1) };
    changed();
  };
  let dragging = false;
  sv.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sv.focus();
    dragging = true;
    try { sv.setPointerCapture(e.pointerId); } catch {}
    fromPointer(e);
  };
  sv.onpointermove = (e) => { if (dragging) fromPointer(e); };
  sv.onpointerup = sv.onpointercancel = () => { if (dragging) { dragging = false; commit(); } };
  sv.onkeydown = (e) => {
    const by = e.shiftKey ? 0.1 : 0.01;
    const d = ({ ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    hsv = { h: hsv.h, s: clamp(hsv.s + d[0], 0, 1), v: clamp(hsv.v + d[1], 0, 1) };
    changed();
    commit();
  };
  hue.oninput = () => { hsv = { ...hsv, h: +hue.value }; changed(hue); };
  hue.onchange = commit;
  // (typed: taken as it is typed when it is a color; Enter or leaving the field chooses it)
  hex.oninput = () => { const p = parseColor(hex.value); if (p) { hsv = rgbToHsv(p, hsv.h); changed(hex); } };
  hex.onchange = () => { paint(); commit(); };
  rgbIn.forEach((i) => {
    i.oninput = () => {
      const [r, g, b] = rgbIn.map((x) => +x.value);
      if ([r, g, b].every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) { hsv = rgbToHsv({ r, g, b }, hsv.h); changed(i); }
    };
    i.onchange = () => { paint(); commit(); };
  });
  was.onclick = () => { set(start); commit(); };
  if (eye) eye.onclick = async () => {
    try { const r = await new Eye().open(); if (r?.sRGBHex) { set(r.sRGBHex); commit(); } } catch {}
  };

  // closing: Esc puts back the color it opened with; a click outside, or the focus leaving, keeps the choice
  const close = (revert = false) => {
    if (open !== picker) return;
    open = null;
    if (revert) { set(start); }
    commit();
    if (committed !== start) remember(committed);
    document.removeEventListener("pointerdown", outside, true);
    removeEventListener("resize", place);
    removeEventListener("scroll", place, true);
    root.remove();
    if (root.contains(document.activeElement) || document.activeElement === document.body) o.anchor.focus();
    o.close?.(committed, revert);
  };
  // (the press that closes it does nothing else: on a board, it would draw a dot)
  const outside = (e: Event) => {
    if (root.contains(e.target as Node) || o.anchor.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopPropagation();
    // (its whole press: the up and the click too, so that what is under it sees none of it, never an up without a down)
    const id = (e as PointerEvent).pointerId;
    const eat = (u: Event) => { if ((u as PointerEvent).pointerId === undefined || (u as PointerEvent).pointerId === id) { u.preventDefault(); u.stopPropagation(); } };
    for (const t of ["pointerup", "pointercancel", "click", "mouseup"]) document.addEventListener(t, eat, true);
    const done = () => setTimeout(() => { for (const t of ["pointerup", "pointercancel", "click", "mouseup"]) document.removeEventListener(t, eat, true); }, 0);
    document.addEventListener("pointerup", done, { capture: true, once: true });
    document.addEventListener("pointercancel", done, { capture: true, once: true });
    close();
  };
  // (its keys are its own: not the page's below it (a board's arrows move what is selected there))
  root.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); commit(); if (!(e.target instanceof HTMLInputElement)) close(); }
  };
  root.addEventListener("focusout", (e) => { const to = e.relatedTarget as Node | null; if (to && !root.contains(to) && !o.anchor.contains(to)) close(); });

  // placed under its button, or over it if there's no room below; kept on the screen
  const place = () => {
    if (!o.anchor.isConnected) return close();
    const a = o.anchor.getBoundingClientRect(), w = root.offsetWidth, h = root.offsetHeight, m = 6;
    let top = a.bottom + m;
    if (top + h > innerHeight - m && a.top - m - h >= m) top = a.top - m - h;
    root.style.left = `${clamp(a.left, m, Math.max(m, innerWidth - w - m))}px`;
    root.style.top = `${clamp(top, m, Math.max(m, innerHeight - h - m))}px`;
  };

  // (a value its owner corrected (a widget's observer): shown, and taken as what was last sent, so nothing is sent back)
  const quiet = (c: string) => { const p = parseColor(c); if (!p) return; hsv = rgbToHsv(p, hsv.h); paint(); last = committed = value(); };
  const picker: Picker = { el: root, anchor: o.anchor, value, set, quiet, close: () => close() };
  open = picker;
  document.body.append(root);
  paint();
  place();
  document.addEventListener("pointerdown", outside, true);
  addEventListener("resize", place);
  addEventListener("scroll", place, true);
  sv.focus({ preventScroll: true });
  return picker;
}
