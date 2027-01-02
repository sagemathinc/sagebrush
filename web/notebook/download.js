// What an interpreter's start downloads, for the page to say: its bytes so far, their total, the time left once the
// speed is steady, and whether nothing comes any more (issue #28140: on a slow connection a cell said only
// "running… 24.0 s" while the engine and the library were on their way). The page fetches every file of the sandboxed
// runner (web/notebook/runner-worker.js), so it counts here; web/notebook/worker-kernel.js passes it on ("download"),
// and web/notebook/notebook.js draws it at the cell that waits.
//
// - Bytes are the files' own (a fetch gives them unpacked), so the totals are the build's own sizes of the files, never
//   a Content-Length, which is the packed length of a compressed answer. A file whose size isn't known: no total, no bar.
// - Only what the interpreter waits for is a download to tell (`ask`). A file fetched ahead (`begin` alone) is counted
//   in the total when it was planned with the one waited for, and is told by itself only once it is waited for.
// - Nothing is told for SHOW_MS, so a start from the browser's cache tells nothing.

export const SHOW_MS = 1000;
/** Nothing arriving for this long is said, with the offer to try again. The fetch's own bound is STALL_LIMIT_MS (20 s). */
export const QUIET_MS = 6000;
/** How often it is told anew at most, and how long after the last file another may still follow as the same download
 * (the interpreter asks for one file after another). */
const EVERY_MS = 250, GAP_MS = 300;
// The time left: from the last WINDOW_MS, once they are there, and their two halves went about equally fast
const WINDOW_MS = 4000, STEADY = 1.35;

/** The seconds left from `samples` ([ms, bytes], oldest first, over WINDOW_MS) for `left` bytes, or null: not steady. */
export function secondsLeft(samples, left) {
  if (samples.length < 4) return null;
  const [t0, b0] = samples[0], [t1, b1] = samples.at(-1);
  if (t1 - t0 < WINDOW_MS * 0.9) return null;
  const mid = samples.reduce((a, s) => (Math.abs(s[0] - (t0 + t1) / 2) < Math.abs(a[0] - (t0 + t1) / 2) ? s : a));
  const v1 = (mid[1] - b0) / (mid[0] - t0), v2 = (b1 - mid[1]) / (t1 - mid[0]);
  if (!(v1 > 0 && v2 > 0) || Math.max(v1, v2) / Math.min(v1, v2) > STEADY) return null;
  return left / ((b1 - b0) / (t1 - t0)) / 1000;
}

export class Downloads {
  /**
   * @param {(s: null | {name: string, first: boolean, got: number, total: number | null, left: number | null, stalled: boolean, step: string, line: string}) => void} tell
   *   what to say now, `line` with the figures, `step` without; null: what was told is over
   * @param {() => number} [now]
   */
  constructor(tell, now = () => performance.now()) {
    this.tell = tell;
    this.now = now;
    this.items = new Map(); // key -> what is on its way, or was in this download
    this.since = null; // when the download being told began
    this.shown = false;
    this.timer = null;
    // when the interpreter really waited, [from, to] each: what is told as one download may have code between its files
    this.waited = [];
  }
  /** A file on its way. `size`: its bytes, or null; `name`: what it is, in words; `first`: kept, so fetched only once;
   * `whole`: it arrives in one piece at its end, so its bytes say nothing before. `again`: starts its fetch anew. */
  begin(key, { size = null, name, first = true, whole = false, again } = {}) {
    const it = { size: whole ? null : size, name, first, whole, again, got: 0, over: false, at: this.now() };
    this.items.set(key, it);
    const mine = () => this.items.get(key) === it;
    return {
      size: (n) => { it.size = n; },
      got: (n) => { if (n > it.got) it.at = this.now(); it.got = n; },
      end: () => { if (!mine()) return; it.over = true; this.settle(); },
    };
  }
  /** The interpreter waits for `key` from now on; the function returned: no longer. */
  ask(key) {
    const waits = this.waits ??= new Map();
    if (!waits.size && !this.closed) this.waited.push([this.now(), null]);
    waits.set(key, (waits.get(key) ?? 0) + 1);
    this.start(key);
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      const n = waits.get(key) - 1;
      if (n) waits.set(key, n);
      else waits.delete(key);
      if (!waits.size) this.endWait();
      this.settle();
    };
  }
  endWait() {
    const w = this.waited.at(-1);
    if (w && w[1] === null) w[1] = this.now();
  }
  /** How many of the milliseconds since `t0` the interpreter waited for its files. */
  waitedMs(t0) {
    const now = this.now();
    let ms = 0;
    for (let i = this.waited.length - 1; i >= 0; i--) {
      const [a, b] = this.waited[i];
      if (b !== null && b <= t0) break;
      ms += Math.max(0, (b ?? now) - Math.max(a, t0));
    }
    return ms;
  }
  start(key) {
    clearTimeout(this.gap);
    this.gap = null;
    if (this.since !== null || this.closed) return;
    this.since = this.now();
    // (a file of the download said before, still on its way when nothing waited for it for a while, the engine say: that
    // download goes on, said at once and of the same total)
    this.goesOn = !!this.left?.has(key) && this.items.get(key)?.over === false;
    if (!this.goesOn) {
      this.samples = [];
      for (const [k, it] of this.items) if (it.over) this.items.delete(k);
    }
    this.left = null;
    this.timer = setInterval(() => this.tick(), EVERY_MS);
    this.timer?.unref?.();
  }
  settle() {
    if (this.since === null || this.waits?.size || this.gap) return;
    this.gap = setTimeout(() => this.over(), GAP_MS);
    this.gap?.unref?.();
  }
  over() {
    clearInterval(this.timer);
    clearTimeout(this.gap);
    this.gap = this.timer = null;
    if (this.since === null) return;
    this.since = null;
    const shown = this.shown;
    this.shown = false;
    this.left = shown ? new Set([...this.items].filter(([, it]) => !it.over).map(([k]) => k)) : null; // (what of it is still to come)
    if (shown) this.tell(null);
  }
  tick() {
    const now = this.now(), all = [...this.items.values()];
    let got = 0, total = 0, known = all.length > 0;
    for (const it of all) {
      got += it.got;
      // (never less than what came: the bar never passes its end)
      if (it.over) total += it.got;
      else if (it.size === null) known = false;
      else total += Math.max(it.size, it.got);
    }
    this.samples.push([now, got]);
    while (this.samples.length > 2 && now - this.samples[1][0] >= WINDOW_MS) this.samples.shift();
    // (a file started anew: the bytes are fewer than they were, and the speed is measured anew)
    if (this.samples.some(([, b]) => b > got)) this.samples = [[now, got]];
    if ((now - this.since < SHOW_MS && !this.goesOn) || this.gap) return;
    const moving = all.filter((it) => !it.over);
    if (!moving.length) return;
    // (more than half there within the first second or two: it is over before it could be read)
    if (!this.shown && !this.goesOn && known && got * 2 > total && now - this.since < 2 * SHOW_MS) return;
    this.shown = true;
    const main = moving.reduce((a, it) => ((it.size ?? 0) > (a.size ?? 0) ? it : a));
    const stalled = moving.every((it) => !it.whole && now - it.at >= QUIET_MS);
    // (one that goes on keeps its name: the bar is the whole download's)
    if (!this.goesOn) this.name = this.what ?? main.name ?? "a file";
    const d = {
      name: this.name, first: moving.every((it) => it.first), got, total: known ? total : null,
      left: known && !stalled ? secondsLeft(this.samples, total - got) : null, stalled,
    };
    this.tell({ ...d, step: downloadStep(d), line: downloadLine(d) });
  }
  /** Every file still on its way asked for anew. */
  again() {
    for (const it of [...this.items.values()]) if (!it.over) it.again?.();
  }
  close() {
    this.closed = true;
    this.endWait();
    this.over();
  }
}

const mb = (n) => (n < 9.95e6 ? (n / 1e6).toFixed(1) : String(Math.round(n / 1e6)));
/** "about 20 s left": in steps of 5 s, then 10 s, then minutes; "" for null. */
export function leftText(s) {
  if (s === null || !(s >= 0)) return "";
  if (s <= 5) return "a few seconds left";
  if (s < 57.5) return `about ${Math.ceil(s / 5) * 5} s left`;
  if (s < 90) return "about a minute left";
  return `about ${Math.round(s / 60)} min left`;
}
/** The step alone, for the status line (read aloud at each change, so without the figures; and short, as that line is). */
export const downloadStep = (d) => (d.stalled ? `The download of ${d.name} has stopped` : `Downloading ${d.name}…`);
/** The line at the cell, with the figures. */
export function downloadLine(d) {
  if (d.stalled) return `The download of ${d.name} has stopped${d.total === null ? "" : ` at ${mb(d.got)} of ${mb(d.total)} MB`}: nothing has come for a while.`;
  const far = d.total === null ? (d.got > 1e5 ? `${mb(d.got)} MB so far` : "") : `${mb(d.got)} of ${mb(d.total)} MB`;
  const left = leftText(d.left);
  return `Downloading ${d.name}${d.first ? " (first time only)" : ""}${far ? `: ${far}` : "…"}${left ? `, ${left}` : ""}`;
}

/** What one of the interpreter's files is, in words, by its address. */
export function fileName(url) {
  const f = url.split("?")[0].split("/").pop() ?? "";
  if (/^sagebrush-(engine|raster|nd|mp|skltree)\.wasm$/.test(f)) return "the math engine";
  if (f === "sagebrush-worker.js") return "Sagebrush";
  if (/\/(pkg|pkgset)\/[0-9a-f]{64}\.json$/.test(url)) return "packages";
  const g = /^([a-z0-9_-]+?)(?:-more|-plot)?\.(?:src|pre)\.[0-9a-f]{16}\.json$/i.exec(f)?.[1];
  const modes = { sage: "Sage", matlab: "MATLAB", magma: "Magma", rill: "R", sci: "the scientific Python library", core: "Sagebrush" };
  if (g && Object.hasOwn(modes, g)) return modes[g];
  const pkg = g && /^pkg(?:-pypi)?-(.+)$/.exec(g)?.[1];
  return pkg ?? "part of the library";
}
